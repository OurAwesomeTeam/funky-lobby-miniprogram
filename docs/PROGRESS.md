# Funky Lobby · 开发进度文档

> 更新时间：2026-06-04
> 配套文档：功能设计见 [`FEATURE_DESIGN.md`](./FEATURE_DESIGN.md)；云端部署见 [`../cloudfunctions/README.md`](../cloudfunctions/README.md)

## 一、总览

Funky Lobby 是一个微信小程序（活动报名 + 心动 Lobby 交友 + 后台管理）。
起点是一个**纯静态原型**（数据写死在 `utils/data.js`），现已完成 **Phase 0 / 1 / 2 / 3 / 4** 的云端化与主界面改造：
活动、报名、心动资料、喜欢/匹配四大模块的核心增删查改全部落到**微信云开发**，并通过自动化在真机模拟器上逐项验证；
身份即 OpenID（ADR 0001）：没有登录步骤，需要展示资料（昵称/头像）的场景（如报名）就地填写。

- **AppID**：`wxa4421a8af0d815d2`
- **发布环境**：`funky-lobby-release-env-d3a9637e`（写在 `config.js`；用户可见数据依赖云端）
- **自动化测试环境**：`cloud1-d5gbek9nyfa557917`
- **架构**：读写都走云函数（集合保持"仅云函数可访问"，无需手工配安全规则）；前端统一经 `utils/api.js`，云端文档 `_id` 归一为 `id` 兼容旧 WXML。
- **主界面模式**：底部主导航现在由 `pages/home/home` 单页宿主管理，`utils/store.js` 持久化 `appMode=user/admin`。`Events@Lobby` 进入普通用户 UI，`Staff Entrance` 进入管理员 UI；账号的管理员权限仍由 `isAdmin` 单独表示。
- **返回页策略**：带 `Back` 顶栏的二级页面已改为 `pages/home/home` 内部 overlay。用户从主界面进入详情、报名、我的活动、候选资料、编辑页和管理详情时，不再触发小程序系统页面回退动画；旧页面路由仍保留给直达和自动化。

## 二、技术架构

```
小程序前端 (pages/*)
  → utils/api.js（数据层，云端）
  → utils/cloud.js（wx.cloud 封装：callFn / db / available）
  → 云函数 cloudfunctions/*（鉴权、事务、CRUD）
  → 云数据库（6 集合）+ 云存储（图片 fileID）
```

### 云函数（3 个：`api` 网关 + `seed` + `migrateImages`）
业务逻辑收敛在 `api` 网关，按 `{domain, action}` 分发，统一鉴权 / try-catch / 返回信封；
客户端按旧函数名调用，`utils/cloud.js` 经 `DOMAIN_OF` 自动路由到 `api`（契约见 `utils/contract.js`）。

| 函数 / domain | 作用 | 鉴权 |
|---|---|---|
| `api ↳ whoami` | 身份解析（ADR 0001）：取 openid、首次接触幂等建档，返回 role 与展示资料（nickName/avatar） | 任意微信调用者 |
| `api ↳ event` | 活动 list/get/create/update/delete/publish、收藏、settings、dashboard | 读公开 / 写管理员 |
| `api ↳ registration` | 报名 create/cancel/listMine/isRegistered/listByEvent（容量事务；create 顺带把报名昵称/头像持久化到 `users`） | 本人 / 名单限管理员 |
| `api ↳ heart` | 心动资料 mine/upsert/delete/setVisibility/browse/get/adminList/adminUpdate | 按数据有无（`no_profile`）/ 管理员 |
| `api ↳ like` | 喜欢 like/block/cancel + 基于双向 like attitude 推导互相心动、receivedCount/myMatches/adminRecent/adminSeedLike | 按数据有无 / 管理员 |
| `seed` | 一次性：建集合 + 示例心动资料 + settings + 设管理员（幂等；不生成活动） | 一次性 |
| `migrateImages` | 维护工具：把图片引用批量改为云存储 fileID | 管理员 |

> 身份即 OpenID（ADR 0001）：不存在产品内登录态，门禁一律按「该 OpenID 名下有没有对应数据」判断。
> Staff Entrance / 后台权限只看当前 `openid` 对应的 `users.role === 'admin'`。
> 前端通过 `utils/session.js` 镜像本次云端 `whoami` 结果，本地 storage 不保存 `role`。

### 云数据库集合（6 个）
`users` · `events` · `registrations` · `heartProfiles` · `attitudes` · `settings`
（由 `seed` 自动创建）

旧版 `matches` 集合已废弃；历史匹配记录可以丢弃。

## 三、已完成功能（Phase 0 / 1 / 2 / 3 / 4）

### Phase 0 — 云环境地基 ✅
- `config.js`（CLOUD_ENV）、`utils/cloud.js`、`app.js` 启动调 `login`
- `login` / `seed` 云函数；6 集合 + 示例心动资料 + `settings/venue`；当前微信号设为管理员

### Phase 1 — 活动 + 报名 ✅
| 功能 | 状态 |
|---|---|
| 活动 增/删/查/改、发布状态流转 | ✅ |
| `admin-edit` 完整编辑器（输入框、日期/时间选择器、保存/发布/删除） | ✅ |
| 封面上传到云存储（chooseMedia + uploadFile） | ✅ |
| `discover` / `detail` / `admin-events` 云端读 | ✅ |
| 报名 / 取消（容量原子事务、去重） | ✅ |
| `my-events` 我的报名、`detail` 已报名状态 | ✅ |
| 管理员报名名单页 `admin-registrations` | ✅ |
| 工作台 `admin` 真实聚合指标 | ✅ |
| 收藏云端保存（不再使用本地收藏） | ✅ |
| 门店地址 / 订座入口走 `settings/venue` | ✅ |

### Phase 2 — 心动 Lobby ✅
| 功能 | 状态 |
|---|---|
| 心动资料 创建/编辑/删除（新页 `heart-edit`：性别/年龄/收入选择器、想认识多选、照片上传） | ✅ |
| `my-heart` 资料展示 + 空态 + 编辑/删除 | ✅ |
| 资料可见性：用户自管 + 管理员复核（`admin-heart` / `admin-heart-profile`） | ✅ |
| 划卡浏览（`heart` 云端候选队列，排除自己 + 已喜欢/屏蔽） | ✅ |
| 喜欢 / 跳过 / 屏蔽 / 撤回（`candidate`、划卡） | ✅ |
| 互相喜欢由双向 like attitude 推导 | ✅ |
| 收到的喜欢（匿名计数）、互相心动列表 | ✅ |
| 管理员：当前有效喜欢 / 匹配明细 | ✅ |

### Phase 3 — 匿名浏览 + 登录门禁 ✅
| 功能 | 状态 |
|---|---|
| 欢迎页直接进入 `discover`，不再强制登录（移除旧 `signin` 页） | ✅ |
| 新组件 `login-sheet`（`chooseAvatar` 取头像 + 输入昵称）+ `utils/auth.js` 的 `ensureLogin` | ✅ |
| 身份动作前置登录门禁：报名 `register`、心动资料 `heart-edit`、喜欢/屏蔽（`heart` / `candidate`） | ✅ |
| `login` 云函数：携带 `profile` 时把用户标记为 `onboarded=true` | ✅ |
| `profile` 页未登录态展示 + 登录按钮 | ✅ |
| 欢迎页：wordmark 换成门店 logo（2/3 宽）、更新 CTA 文案 | ✅ |

### Phase 4 — 单页主界面 + UI 模式 ✅
| 功能 | 状态 |
|---|---|
| 新增 `pages/home/home` 作为底部主导航宿主，`discover` / `heart` / `profile` / `admin` / `admin-heart` 作为子组件常驻切换 | ✅ |
| 新增 `utils/router.js`，底部 tab 点击优先在当前宿主内切换视图，子页面返回宿主时同步目标视图 | ✅ |
| 删除微信原生 `custom-tab-bar`，改为宿主页内的 `components/tabbar` | ✅ |
| `appMode=user/admin` 区分当前 UI 面向普通用户还是管理员；`isAdmin` 只表示账号权限 | ✅ |
| 修复自定义组件上 `hidden` 不稳定导致的多视图叠加，改用原生 `<view hidden>` 包裹子组件 | ✅ |
| `utils/cloud.js` 的 `wx.cloud.callFunction` 包装增加 `complete` 兜底，避免 DevTools 下成功写库但页面 Promise 没收口 | ✅ |
| 所有带 `Back` 的二级页面接入 `utils/overlay-router.js`，在宿主页内作为右滑 overlay 打开/收起，避免返回动画边缘闪屏 | ✅ |

### 资源与打包 ✅
- 内容图片（活动/人物照）移出主包到 `cloud-assets/`（已排除打包），并上传云存储用 fileID
- topbar logo 压缩（210K→45K）；主包恢复达标（无 >200K 资源）

### 入口页订座按钮 ✅（务实方案）
- 「Book a Table · 订座/菜单」弹出**美团门店小程序码海报**，长按识别进店
- 背景：美团对第三方 `navigateToMiniProgram` 深链有风控，公开链接也拿不到带签名的 path；
  长按识别正规小程序码是当前唯一稳定可用的方式（详见本文件"决策记录"）

## 四、验证方式

全程用 `miniprogram-automator` 驱动开发者工具模拟器做端到端验证：
逐个云函数调用 + 逐页 `reLaunch` 后读取页面 data。已验证：活动全 CRUD、报名容量增减/去重、
心动资料 CRUD、浏览排除逻辑、**真实互相心动推导**、各页面数据正确反映。

涉及 UI、布局、tab 切换和系统区域避让的问题，额外使用 `miniProgram.screenshot({ path })` 截取真实小程序画面，再人工查看截图，避免只看 route/data 而漏掉视觉层问题。

## 五、当前演示数据（验证时写入，便于真机查看）
- 你（管理员）在心动 Lobby 已有资料「戴茜 Daisy」
- 与 **Kai 凯 互相心动**、收到 1 个喜欢
- 7 个种子活动（4 已发布 / 1 草稿 / 2 已结束）、4 份种子心动资料

> ⚠️ 注意：种子活动的 `going`（如 21、64）是**静态数字**，并没有对应的报名记录，
> 所以这些活动的"报名名单"是空的、和 going 数字对不上——属预期，真实报名后才一致。

## 六、后续要做的事（TODO）

### A. 功能收尾（设计文档内、非核心）
- [ ] **管理员代取消报名**（`registration` 加 `adminCancel`，名单页加按钮）
- [x] **付费活动**：已接微信支付（云调用 + mock/disabled provider 开关）
- [ ] **付费活动 release 启用**：商户号开通后按设计文档第 8 节清单启用（填 subMchId、provider 切 wxpay、重新部署、真机验证支付与退款）
- [ ] **匹配后续**：当前匹配后无聊天/联系方式（设计上引导线下见面），可考虑订阅消息通知"有新匹配"

### B. 工程健壮性
- [x] `seedData.js` 不再生成虚拟活动；活动图片如需复用，可从云存储
      `events/seed/` 取 fileID。
- [ ] 给关键集合配**数据库索引**：清单与控制台步骤已记入 [`../cloudfunctions/README.md`](../cloudfunctions/README.md) 的「数据库索引」节，待在各环境控制台落地
- [ ] 错误与边界：弱网/超时统一提示、列表分页（活动/资料目前 limit 100/200，量大时要分页）

### C. 体验打磨
- [ ] 各列表/详情的 loading 骨架屏与空态统一
- [ ] 订座按钮：真机确认长按识别体验；若商家后台能拿到带签名的小程序外链，可换成一键直达
- [ ] `discover` 的"已报名"置顶排序依赖 `registrations`，可加缓存减少云函数调用

### D. 上线准备
- [ ] 小程序**实名认证 / 备案**（部分平台工具、正式发布需要）
- [ ] 配置正式环境的数据库安全规则复核（即便走云函数，也建议显式 deny 客户端直写）
- [ ] 体验版 → 提交审核 → 发布

## 七、关键决策记录（避免重复踩坑）
- **业务云函数收敛为单一 `api` 网关**：微信云函数按文件夹独立部署、跨目录 `require` 在云端会
  `Cannot find module`，所以共享代码只能与调用方同处一个部署单位。把 5 个业务函数合并进 `api`
  后用原生 `require('./lib-..')` 共享（getRole/信封/鉴权/ensureUser/性别校验等不再重复抄写；
  函数内保持**扁平单层**文件，因为本机版微信 CLI `--r` 部署不递归子目录）。
  客户端按旧名调用、`utils/cloud.js` 经 `DOMAIN_OF` 路由；把 `DOMAIN_OF` 清空即可回退到旧函数。
- **Back 页面 overlay 化**：`pages/home/home` 是底部主导航宿主；从宿主页打开的二级页面通过
  `utils/overlay-router.js` 进入 `overlayStack`，复用原页面的 `*.logic.js` 和
  `components/page-overlays/*`。这样 Back 只做同页 `transform` 收起，下面的主视图保持挂载，避免系统
  `navigateBack` 转场时左侧露出重绘帧。旧 `pages/*` 入口仍保留，用于直达链接和测试。
- **契约镜像两份**：`cloudfunctions/api/constants.js` 与 `utils/contract.js` 内容相同、各放一份
  （客户端与云函数打包隔离无法共享 require），改 domain/action 必须同步两处。
- **读写都走云函数**：省去手工配安全规则，且能 CLI 全程部署 + 自动化验证。
- **云函数部署**：CLI `cloud functions deploy --r`（`--r` = 云端装依赖，否则运行时报 `Cannot find module 'wx-server-sdk'`）；
  首次需在开发者工具里打开过一次云开发控制台初始化凭证，否则 CLI 签名报 `41002`。
- **CLI 无"调用云函数"命令**：用 `miniprogram-automator` 驱动模拟器 `wx.cloud.callFunction` 来调。
- **美团深链**：第三方 `navigateToMiniProgram` 到具体店铺被风控挡；普通网址二维码小程序内长按识别不了，
  只有**正规微信小程序码**可长按识别 → 故订座用小程序码海报方案。
