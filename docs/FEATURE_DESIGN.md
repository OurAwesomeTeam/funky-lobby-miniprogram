# Funky Lobby · 云端化功能设计文档（Feature Design Document）

> 版本 v1.0 · 2026-05-29
> 范围：把当前的静态原型升级为**真正可增删查改**的小程序，数据落到**微信云开发**（云数据库 + 云函数 + 云存储）。
> 后端选型：**微信云开发（WeChat Cloud Development）**——已确认。

---

## 1. 背景与现状

项目起点是一个**纯静态原型**：

- 旧版数据来自 `utils/data.js` 里的内存单例。
- 旧版 `utils/store.js` 把收藏、报名、管理员/引导标志、心动资料可见性、匿名喜欢已读数持久化到本地 `wx.setStorageSync`。
- **没有任何云端**：无 `cloudfunctions/` 目录，`app.js` 没有 `wx.cloud.init`，`project.config.json` 里没有 `cloudfunctionRoot`。
- 数据**重启即丢/仅本机可见**：报名只在本地标记 `registered=true`；管理员"编辑活动"页（`admin-edit`）的容量加减、价格模式改动**完全不保存**；心动资料、喜欢/匹配全是写死的假数据，无法新增或修改。

因此以下功能**只有 UI 外壳、没有真实逻辑**，需要补齐云端 + 本地双向打通：

| 模块 | 现状 | 缺失 |
|---|---|---|
| 活动（Events） | 列表/详情/编辑页存在 | 新增、保存编辑、删除、发布/下架、真实容量与报名数 |
| 报名（Registration） | 报名页只 `redirectTo` 成功页 | 真实写入报名记录、查看/取消报名、管理员看报名名单 |
| 心动资料（Heart Profile） | 我的资料只读展示 | 创建/编辑/删除自己的资料、上传照片、发布/隐藏 |
| 谁对谁的态度（Attitude/Match） | 划卡 like/skip 只切下一张 | 真实记录喜欢和屏蔽态度、互相喜欢生成匹配、查看收到的喜欢、撤销喜欢 |

---

## 2. 目标与范围

### 2.1 目标
1. 引入微信云开发，建立云数据库集合、云函数和云存储。
2. 为四大模块实现完整 CRUD，并在现有页面上接入真实数据与交互。
3. 区分**普通用户**与**管理员**两种角色的权限。
4. 提供从 `data.js` 种子数据到云数据库的一次性初始化脚本。

### 2.2 本期范围内
- 活动 CRUD + 发布状态管理。
- 报名 CRUD（用户报名/取消，管理员查看名单/导出概览）。
- 心动资料 CRUD + 照片上传 + 可见性。
- 喜欢/匹配的写入、查询、撤销，互相喜欢自动成对。

### 2.3 暂不在本期范围
- 实时聊天 / IM（匹配后聊天）。
- 支付的 release 启用（商户号开通、provider 切 `wxpay`）——链路已实现，见 `docs/superpowers/specs/2026-07-10-wechat-pay-event-registration-design.md`。
- 消息推送 / 订阅消息（当前后台消息为云端聚合，不做推送）。
- 复杂的内容审核机器流程（保留管理员手动 `flag` 字段）。

---

## 3. 技术架构（微信云开发）

```
小程序前端 (pages/*)
   │  调用
   ▼
utils/cloud.js  ← 统一封装 wx.cloud.callFunction / 数据库查询
   │
   ├── 云函数 (cloudfunctions/)            写操作、需鉴权或事务的逻辑
   │     ├── login           取 openid，建/取 user
   │     ├── event           活动 create/update/delete/publish
   │     ├── registration    报名 create/cancel + 容量校验（事务）
   │     ├── heartProfile    心动资料 upsert/delete/setVisibility
   │     ├── like            喜欢 create/cancel + 互相喜欢生成 match（事务）
   │     └── seed            初始化种子数据（仅管理员/一次性）
   │
   └── 云数据库直读 (db.collection().get())  公开的读操作（活动列表、卡片）
   │
   └── 云存储 (cloud://...)                 心动资料照片、活动封面上传
```

设计原则：
- **读多写少的公开数据**（活动列表、详情、可见的心动卡片）走**前端直接读云数据库**（配只读安全规则），减少云函数调用。
- **所有写操作**和**涉及 openid 鉴权 / 容量与匹配事务**的逻辑走**云函数**，前端不可信。
- `openid` 一律由云函数 `cloud.getWXContext().OPENID` 取得，**不接收前端传入的身份**。

### 3.1 需要新增的工程结构

```
project.config.json   → 增加 "cloudfunctionRoot": "cloudfunctions/"
app.js                → onLaunch 中 wx.cloud.init({ env, traceUser:true })
cloudfunctions/
  login/  event/  registration/  heartProfile/  like/  seed/
utils/
  cloud.js            → 前端云调用封装（callFn、db、上传文件）
  store.js            → 只保留本地 UI 模式等轻量状态；登录态和权限以云端为准
docs/FEATURE_DESIGN.md（本文件）
```

---

## 4. 数据模型（云数据库集合）

字段沿用 `data.js` 的命名，新增 `_id` / `_openid` / 时间戳等系统字段。

### 4.1 `users` — 用户
| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | 用 openid 作为 `_id`，天然唯一 |
| `_openid` | string | 微信 openid（写入时自动） |
| `nickName` | string | 昵称 |
| `avatar` | string | 头像 fileID 或 null |
| `initial` | string | 名字首字母（展示用） |
| `role` | string | `'user'` \| `'admin'` |
| `createdAt` / `updatedAt` | date | |

> 管理员身份由 `users.role` 决定。本地不缓存 `role`，启动后以 `whoami` 云函数返回为准（身份即 OpenID，见 ADR 0001；`onboarded` 概念已于 2026-06-12 移除）。

### 4.2 `events` — 活动
由 `seed` 初始化，之后以云数据库为准。
| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | 沿用现有 `id`（如 `funky-open-night`），或云端自动 |
| `title` / `subtitle` / `blurb` | string | |
| `date` | string | `YYYY-MM-DD` |
| `weekday` / `shortDate` | string | 展示用，可由 `date` 派生 |
| `startTime` / `endTime` | string | |
| `category` | string | |
| `tags` | array | |
| `cover` | string | 封面 fileID 或本地 `/images/` 路径 |
| `capacity` | number | 容量（0 表示不限） |
| `going` | number | **已报名人数**——由报名事务维护，非手填 |
| `price` | string | `FREE` / `PWYC` / `¥ 88` 等 |
| `priceMode` | string | `free` \| `pwyc` \| `paid`（编辑页用） |
| `priceAmount` | string | 金额（paid 时） |
| `schedule` | array | `[{time,title}]` |
| `status` | string | `'published'` \| `'draft'` \| `'completed'` |
| `createdAt` / `updatedAt` | date | |

> `going` 不再写死，改为聚合 `registrations` 里 `status='active'` 的计数（或由报名云函数原子自增）。`registered`（当前用户是否已报名）属于"用户视角派生字段"，前端按 `registrations` 判断，不存 `events`。

### 4.3 `registrations` — 报名记录
新集合，替代当前只在本地数组里塞 id 的做法。
| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | 自动 |
| `_openid` | string | 报名人 |
| `eventId` | string | 关联 `events._id` |
| `userSnapshot` | object | 报名时的昵称/头像快照（便于管理员看名单） |
| `status` | string | `'active'` \| `'cancelled'` |
| `formData` | object | 预留：报名表单字段（人数、备注等） |
| `createdAt` / `cancelledAt` | date | |

唯一约束（逻辑层）：同一 `_openid + eventId` 同时只能有一条 `active`。

### 4.4 `heartProfiles` — 心动资料
合并当前 `HEART_ME` / `HEART_CANDIDATES` / `HEART_PROFILES`（它们其实是同一类实体的不同视图）。
| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | 自动 |
| `_openid` | string | 资料归属人（每人一份） |
| `displayName` | string | |
| `gender` | string | `male`/`female`/`non_binary_or_other` |
| `seekingGenders` | array | 期望性别 |
| `birthDate` | string | `YYYY-MM-DD`，前端/云函数派生年龄和星座 |
| `city` | string | 所在城市与区县，例如 `上海 - 徐汇` |
| `datingGoal` | string | 交友目标 |
| `education` / `industry` / `jobTitle` / `occupation` | string | `occupation` 由行业和岗位生成 |
| `mbti` | string | 16 型枚举 |
| `heightCm` / `hometown` / `livingStyle` | string | 选填 |
| `relationshipStatus` / `childrenStatus` | string | 选填 |
| `incomeRange` / `companyName` / `schoolName` | string | 选填；可被隐私开关隐藏 |
| `storeVisitFrequency` / `storeTimeSlots` | string / array | 门店专属字段 |
| `smoking` / `drinking` / `fitness` | string | 生活习惯 |
| `pets` / `languages` | array | 生活标签 |
| `marriagePlan` / `partnerQualities` | string / array | `partnerQualities` 最多 3 个 |
| `interestTags` | array | 最多 8 个 |
| `tagline` / `bio` | string | |
| `openers` / `favoriteSinger` | array / string | 匹配后开场白、音乐偏好 |
| `photos` | array | fileID 列表（云存储） |
| `photoTint` | string | 卡片色调 |
| `privacy` | object | `hideAge` / `hideIncomeEducation` / `hideDistrict` |
| `visible` | bool | 是否对外可见 |
| `flag` | string\|null | 管理员复核备注 |
| `status` | string | `'draft'` \| `'published'` |
| `createdAt` / `updatedAt` | date | |

> 派生统计 `receivedLikes` / `matchCount` 不存这里，按 `attitudes` 集合实时计算；互相心动由双方当前的 like 态度推导。

### 4.5 `attitudes` — 态度（哪份资料对哪份资料是什么态度）
新集合，记录一份资料此刻对另一份资料的态度。没有记录就表示当前没有态度。**关系以资料为主体**：态度挂在 `heartProfiles` 文档 `_id` 上，而非用户 OpenID（见 [ADR 0002](adr/0002-likes-are-profile-to-profile.md)）。
| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | 自动 |
| `fromProfileId` | string | 持有态度的资料 `_id`（互赞判定的主键） |
| `toProfileId` | string | 被持有态度的资料 `_id`（互赞判定的主键） |
| `_openid` | string | 持有态度的人（仅供读规则与客户端 watch，不参与互赞判定） |
| `toOpenid` | string | 被持有态度的人（同上） |
| `attitude` | string | `'like'` \| `'block'` |
| `createdAt` / `updatedAt` | date | |

唯一约束（逻辑层）：`fromProfileId + toProfileId` 一条。撤回喜欢时直接删除这条记录；不会保留“没点过喜欢”或“已撤回”的数据库状态。

> 双键说明：互赞判定一律用 `fromProfileId / toProfileId`；`_openid / toOpenid` 仅供云开发读规则（只能比对 `auth.openid`）与客户端实时 watch 使用。OpenID 跨「删资料 → 重建」不变，会让旧态度复活；资料 `_id` 每次重建都不同，故以它为主键，结构上杜绝复活。

### 4.6 互相喜欢的判定
不设 `matches` 集合。只要 `attitudes` 中同时存在「资料 A → 资料 B」与「资料 B → 资料 A」的 `like` 态度，即认为双方互相心动。撤销任意一方 like 后，对应 attitude 记录被删除，这组互相心动自然消失。删除资料并重建会得到新的资料 `_id`，旧态度挂的是旧 `_id`，不会再算进新资料。

旧版 `matches` 集合不再参与读取或兼容。

---

## 5. 功能详细设计

> 标注：**[云]** = 需要云端实现，**[UI]** = 需要本地页面改动。每条都同时含两端。

### 5.1 活动（Events）CRUD

#### F-E1 查询活动列表 / 详情 **[云][UI]**
- **云**：`events` 集合直读。普通用户只读 `status='published'`（安全规则限制）；管理员可读全部。详情按 `_id` 读单条。
- **UI**：
  - `components/home-views/discover/discover.js`：通过云函数读取 `status:'published'` 活动；排序逻辑（报名→收藏→其他）保留，但"是否报名"改为查当前用户的 `registrations`。
  - `pages/detail/detail.js`：按 `id` 云端读单条；`isFav` 走 `users.favorites`。
  - `pages/admin-events/admin-events.js`：按 `status` 过滤改为云端 `where`。
  - 增加 loading / 空态 / 失败重试。

#### F-E2 新增活动 **[云][UI]**
- **云**：`event` 云函数 `action:'create'`。校验调用者 `role==='admin'`；写入 `events`，默认 `status='draft'`，`going=0`。
- **UI**：`admin-events` 增加"+ 新建活动"入口 → 复用 `admin-edit` 页（无 `id` 即新建模式）。`admin-edit` 当前**只有容量加减和价格模式**，需补全表单字段：标题、副标题、简介、日期/时间、分类、标签、封面上传、流程 `schedule` 编辑。

#### F-E3 编辑活动 **[云][UI]**
- **云**：`event` 云函数 `action:'update'`，按 `_id` 局部更新，校验管理员。
- **UI**：`admin-edit` 页当前改动**不保存**——需新增"保存"按钮，收集 `data` 调云函数；保存后返回列表刷新。容量、价格模式/金额、所有 F-E2 字段都纳入提交。

#### F-E4 删除 / 下架活动 **[云][UI]**
- **云**：`event` 云函数 `action:'delete'`（硬删，需先校验无 active 报名或二次确认）或 `action:'publish'`/`'unpublish'`/`'complete'` 改 `status`。
- **UI**：`admin-edit` / `admin-events` 行增加"删除""发布/下架""标记结束"操作，含 `wx.showModal` 二次确认。

#### F-E5 发布状态流转 **[云][UI]**
- `draft → published → completed`；下架回 `draft`。管理员台 `admin-events` 的三个 tab（已发布/草稿/已结束）即按 `status` 过滤。

---

### 5.2 报名（Registration）CRUD

#### F-R1 用户报名 **[云][UI]**
- **云**：`registration` 云函数 `action:'create'`。**事务**内：校验活动存在且 `published`、容量未满（`going < capacity` 或 `capacity===0`）、该用户无 active 报名；写 `registrations`，`events.going` 原子 `+1`；写用户快照。
- **UI**：`pages/register/register.js` 的 `confirm()` 当前只 `redirectTo` 成功页——改为先调云函数，成功后再跳 `success`；失败（满员/重复）给提示。`success` 页展示真实报名信息。

#### F-R2 查看我的报名 **[云][UI]**
- **云**：查 `registrations.where({_openid, status:'active'})`，联表取活动信息。
- **UI**：`pages/my-events/my-events.js` 云端查询当前用户报名记录对应的活动。

#### F-R3 取消报名 **[云][UI]**
- **云**：`registration` 云函数 `action:'cancel'`，事务内把记录置 `cancelled`、`events.going` 原子 `-1`。
- **UI**：`my-events` / `detail` 增加"取消报名"按钮 + 二次确认；取消后刷新。

#### F-R4 管理员查看报名名单 **[云][UI]**
- **云**：管理员按 `eventId` 查全部 `active` 报名（含 `userSnapshot`）。
- **UI**：`admin-edit` 或 `admin-events` 行内增加"查看报名（N 人）"，进入名单页（**新页面 `pages/admin-registrations/`**），展示报名人列表，支持管理员代取消。

#### F-R5 报名概览统计 **[云][UI]**
- **云**：聚合各活动 `going`、总报名数。
- **UI**：`components/home-views/admin/admin.js` 工作台指标改为真实聚合数据（替代写死的统计数字）。

---

### 5.3 心动 Lobby — 个人资料（Heart Profile）CRUD

#### F-H1 查看我的资料 **[云][UI]**
- **云**：`heartProfiles.where({_openid}).get()`，无则视为未创建。
- **UI**：`pages/my-heart/my-heart.js` 的 `me` 改为云端读；无资料时显示"创建资料"引导。

#### F-H2 创建 / 编辑资料 **[云][UI]**
- **云**：`heartProfile` 云函数 `action:'upsert'`，按 `_openid` 创建或更新（每人一份）。校验昵称、照片、出生日期、性别、期望性别、所在地、交友目标、学历、行业、岗位和 MBTI。
- **UI**：`pages/heart-edit/` 使用分组表单，包含照片、基础资料、学历从业、基础补充、经济信息、门店字段、生活习惯、婚恋规划、兴趣简介和隐私开关。

#### F-H3 上传 / 管理照片 **[云][UI]**
- **云**：`wx.cloud.uploadFile` 传图到云存储，fileID 存入 `heartProfiles.photos`。删除图时清理存储。
- **UI**：编辑页用 `wx.chooseMedia` 选图、预览、排序、删除。

#### F-H4 发布 / 隐藏 / 删除资料 **[云][UI]**
- **云**：`heartProfile` 云函数 `action:'setVisibility'`（`visible` true/false，发布即 `status='published'`）、`action:'delete'`。
- **UI**：
  - 用户侧：`my-heart` 增加"发布/暂时隐藏""删除资料"。
  - 管理员侧：`pages/admin-heart-profile/admin-heart-profile.js` 的 `toggle()` 当前改本地内存（`store.toggleVisibility` 改 `data.HEART_PROFILES`）——改为调云函数改 `heartProfiles.visible` + 写 `flag`。`admin-heart` 列表改云端读。

#### F-H5 浏览候选资料（划卡） **[云][UI]**
- **云**：查 `heartProfiles.where({visible:true, status:'published', _openid: _.neq(me)})`，并排除当前用户已经有 attitude 的人（例如已 like 或未来的 block）。
- **UI**：`components/home-views/heart/heart.js` 的 `HEART_CANDIDATES` 改为云端拉取队列；`pages/candidate/candidate.js` 详情改云端读。

---

### 5.4 谁喜欢谁（Attitude / Match）CRUD

#### F-L1 发起喜欢 / 跳过 / 屏蔽 **[云][UI]**
- **云**：`like` 云函数 `action:'like'|'block'` 收到目标资料 id 后查出对方 `openid`，然后写 `attitudes` 的 `_openid → toOpenid, attitude:'like'|'block'`。若 `like` 且存在反向 like 态度，返回 `{matched:true, profile}`，不额外写匹配集合。跳过只推进本次划卡会话，不写数据库。
- **UI**：`components/home-views/heart/heart.js` 的 `onLike()` 调云函数；返回 `matched:true` 时保留当前卡片，显示金边庆祝态和「查看详情 / 继续划卡」操作。Lobby 和详情页里的跳过只切走当前人，不写入 block；详情页里的屏蔽写入 block，并从当前 deck 移除这个人。

#### F-L2 查看收到的喜欢 **[云][UI]**
- **云**：查 `attitudes.where({toOpenid: me, attitude:'like'})` 计数与列表，并剔除已与我互赞（Match）的人——这些人计入「我的 Match」，不重复计进收到点赞。匿名展示时只返回计数（对应当前 `receivedLikeCount`）。
- **UI**：`my-heart` 的"收到的喜欢"匿名提示（`computeAnon` 现基于写死的 `receivedLikeCount`）改为真实计数；可设计是否展示具体来源（产品决定，见 §9）。

#### F-L3 查看互相喜欢（匹配） **[云][UI]**
- **云**：查当前用户收到的 like 态度与发出的 like 态度，按双方关系求交集。
- **UI**：`my-heart` 的"互相心动"tab 改云端读，数量按实际列表长度显示。

#### F-L4 撤销喜欢 / 取消匹配 **[云][UI]**
- **云**：`like` 云函数 `action:'cancel'`：删除当前用户对目标用户的 `like` attitude 记录。互相心动由当前 like 态度推导，不需要额外更新匹配记录。
- **UI**：候选详情/匹配列表增加"撤销"操作 + 确认。

#### F-L5 管理员查看全站匹配流 **[云][UI]**
- **云**：管理员读取 like attitudes 后推导互相心动列表。
- **UI**：`components/home-views/admin-heart/admin-heart.js` 的 `matchPairs` 改云端读；`totalLikes` 表示当前仍有效的喜欢态度总数，`totalMatches` 表示由双向 like 推导出的互相心动总数。

---

## 6. 云函数 / 接口设计

统一约定：所有云函数入参含 `action`，返回 `{ code: 0, data }` 或 `{ code: 非0, msg }`。`openid` 来自 `cloud.getWXContext()`。

| 云函数 | action | 入参 | 鉴权 | 说明 |
|---|---|---|---|---|
| `whoami` | — | `{}` | 任意微信调用者 | 幂等建档，返回 `{ openid, role, nickName, avatar }`（见 ADR 0001） |
| `event` | `create/update/delete/publish/unpublish/complete` | 活动字段 / `id` | **admin** | 活动写操作 |
| `registration` | `create/cancel` | `{ eventId, formData? }` | 登录用户 | 事务维护 `going` |
| `registration` | `listByEvent` | `{ eventId }` | **admin** | 报名名单 |
| `heartProfile` | `upsert/delete/setVisibility` | 资料字段 / `{visible,flag}` | 本人；`setVisibility+flag` 限 admin | |
| `like` | `like/block/cancel` | `{ targetProfileId }` | 登录用户 | 写入 like/block attitude；删除 like attitude；推导 match |
| `seed` | — | — | **admin**，一次性 | 把 `data.js` 种子写入各集合 |

前端封装（`utils/cloud.js`）：
```js
function callFn(name, payload) {
  return wx.cloud.callFunction({ name, data: payload })
    .then(r => r.result)
    .then(res => { if (res.code !== 0) throw res; return res.data; });
}
```

---

## 7. 本地 UI 改动清单（按页面）

| 页面 | 当前 | 需改动 |
|---|---|---|
| `app.js` | 无云 | `wx.cloud.init`；启动调 `whoami` 取 role 与展示资料 |
| `utils/store.js` | 本地 UI 状态 | 角色由 `users.role` 决定，本地不缓存 `role` |
| `utils/data.js` | 数据源 | 降级为**枚举常量**（枚举如 `HEART_GENDERS` 仍前端用） |
| `discover` | 静态活动 | 云端读已发布活动 + 报名态 |
| `detail` | 内存读 | 云端读单条；报名/收藏接云 |
| `register` | 假跳转 | F-R1 调云函数报名 |
| `success` | 静态 | 展示真实报名 |
| `my-events` | `filter(registered)` | F-R2 云端查报名 + F-R3 取消 |
| `admin` | 写死指标 | F-R5/F-L5 真实聚合 |
| `admin-events` | 静态活动 | 云端按 status 查 + 新建入口 + 删除/发布 |
| `admin-edit` | **不保存** | F-E2/E3/E4 完整表单 + 保存/删除 + 封面上传 |
| **`admin-registrations`** (新) | — | F-R4 报名名单 |
| `heart` | 假划卡 | F-H5 云端候选 + F-L1 真实 like/skip/block attitude |
| `candidate` | 内存读 | 云端读 + 撤销喜欢 |
| `my-heart` | 写死资料/喜欢 | F-H1/H4 资料 + F-L2/L3 喜欢与匹配 |
| **`heart-edit`** (新) | — | F-H2/H3 资料编辑 + 照片上传 |
| `admin-heart` | 内存读 | F-H4/F-L5 云端读 |
| `admin-heart-profile` | 改内存 | F-H4 调云函数改可见性/flag |

需在 `app.json.pages` 新增：`pages/admin-registrations/admin-registrations`、`pages/heart-edit/heart-edit`。

---

## 8. 权限与安全

- **身份**：openid 一律云函数取，前端不可伪造。
- **角色**：管理员判定看 `users.role==='admin'`；首个管理员通过 `seed` 或控制台手动置位。
- **数据库安全规则**（前端直读时）：
  - `events`：所有人可读 `status=='published'`；写操作仅云函数。
  - `heartProfiles`：可读 `visible==true`；本人可读自己全部；写仅云函数/本人。
  - `registrations` / `attitudes`：仅本人相关可读，写仅云函数。
- **校验**：所有写入做字段白名单 + 枚举校验，防止脏数据。
- **隐私**："收到的喜欢"默认匿名计数；是否暴露来源由产品确认（§9）。

---

## 9. 待产品确认的问题

1. **付费活动**：`price` 含 `¥88`/`PWYC`——本期是否接入微信支付，还是仅展示？（已决策：接入，本期完成；详见设计文档 `docs/superpowers/specs/2026-07-10-wechat-pay-event-registration-design.md`（部署与启用清单在其第 8 节））
2. **收到的喜欢是否露出来源**：匿名计数 vs 可见"谁喜欢我"。影响 F-L2 与隐私。
3. **每人是否只能一份心动资料**：当前假设一人一份（按 `_openid` upsert）。
4. **活动删除策略**：硬删 vs 软删（有 active 报名时禁止硬删？）。
5. **管理员授权方式**：控制台手动 / 邀请码 / 白名单 openid。
6. **匿名喜欢/匹配的展示文案**与互动后的后续（无聊天时，匹配后引导线下？）。

---

## 10. 分阶段实施计划

**Phase 0 — 云环境搭建**
- 开通云开发环境；`project.config.json` 加 `cloudfunctionRoot`；`app.js` 加 `wx.cloud.init`；建 6 个集合 + 安全规则；写 `login` 云函数与 `utils/cloud.js`；`seed` 导入种子数据和 settings。

**Phase 1 — 活动 + 报名（F-E*, F-R*）**
- 活动直读改造（discover/detail/admin-events）→ `event` 云函数与 `admin-edit` 完整表单 → `registration` 云函数与 register/my-events → 管理员报名名单。

**Phase 2 — 心动资料（F-H*）**
- `heartProfile` 云函数 + `heart-edit` 新页 + 照片上传 → my-heart/heart/candidate 接云 → 管理员可见性接云。

**Phase 3 — 喜欢/匹配（F-L*）**
- `like` 云函数（事务 + 匹配生成）→ heart 划卡接云 → my-heart 收到的喜欢/匹配 → 撤销 → 管理员匹配流。

**Phase 4 — 收尾**
- 真实聚合指标替换写死数据、loading/空态/错误处理、安全规则复核、`data.js` 降级为枚举与种子。

---

## 附：功能编号速查

| 编号 | 功能 | 模块 |
|---|---|---|
| F-E1~E5 | 活动 查/增/改/删/状态 | Events |
| F-R1~R5 | 报名 创建/查/取消/名单/统计 | Registration |
| F-H1~H5 | 心动资料 查/增改/照片/可见性/浏览 | Heart Profile |
| F-L1~L5 | 态度 发起喜欢/收到/匹配/撤销/管理员流 | Attitude/Match |
