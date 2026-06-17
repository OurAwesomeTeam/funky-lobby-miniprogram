# 云开发部署指南（Phase 0）

本目录是微信云开发的云函数根目录（已在 `project.config.json` 配置 `cloudfunctionRoot`）。
以下步骤需要在**微信开发者工具**里手动完成（命令行无法代劳）。

## 1. 准备 AppID 与云环境

1. `project.config.json` 的 `appid` 已设为 `wxa4421a8af0d815d2`（真实小程序号，云开发必需）。
2. 开发者工具左侧点 **云开发** → 开通 → 记下**环境 ID**（形如 `funky-lobby-prod-1a2b3c`）。
3. 把环境 ID 填到项目根目录 `config.js` 的 `CLOUD_ENV`。
   - 小程序用户可见数据依赖云端；不要留空。

## 2. 创建数据库集合（已自动化）

**无需手动创建**：`seed` 云函数运行时会通过 `db.createCollection` 自动建好这 6 个集合：

```
users  events  registrations  heartProfiles  attitudes  settings
```

（如需手动，也可在 云开发控制台 → 数据库 新建，名字必须一致。）

## 3. 配置集合安全规则（Phase 1 再做）

> Phase 0 只用到 `login` / `seed` 两个云函数，它们以管理员权限访问数据库、**不受安全规则限制**，
> 所以现在可以先跳过本节。等 Phase 1 开始用「客户端直读数据库」时再来配置。

控制台里逐个集合 → **权限设置 → 自定义安全规则**，粘贴下面对应的 JSON。
（写操作一律走云函数，云函数以管理员权限访问数据库，不受这些规则限制。）

**events**（所有人可读已发布活动；写仅云函数）
```json
{ "read": "doc.status == 'published'", "write": false }
```

**heartProfiles**（可读公开可见资料或本人资料；写仅云函数/本人）
```json
{ "read": "doc.visible == true || doc._openid == auth.openid", "write": "doc._openid == auth.openid" }
```

**users / registrations / attitudes / settings**（客户端不直读；统一走云函数）
```json
{ "read": false, "write": false }
```

## 4. 部署云函数

业务逻辑（login/event/registration/heartProfile/like）统一收敛在 **`api` 网关函数**里，按
`{ domain, action }` 分发；`seed` / `migrateImages` 仍是独立函数。客户端按旧函数名调用，
`utils/cloud.js` 通过 `DOMAIN_OF` 自动改走 `api`（见 `utils/contract.js`）。

**方式 A — 命令行（需先在 设置 → 安全设置 → 开启「服务端口」）：**
```
CLI=/Applications/wechatwebdevtools.app/Contents/MacOS/cli
"$CLI" cloud functions deploy --e <环境ID> --n api   --r --project <项目路径>
"$CLI" cloud functions deploy --e <环境ID> --n seed  --r --project <项目路径>
"$CLI" cloud functions deploy --e <环境ID> --n migrateImages --r --project <项目路径>
```
（`--r` = 云端安装依赖。）

**方式 B — 开发者工具内：**
对 `cloudfunctions/` 下的 `api`、`seed`、`migrateImages` 文件夹：
右键文件夹 → **上传并部署：云端安装依赖（不上传 node_modules）**。

> 改了 domain/action 契约？`cloudfunctions/api/constants.js` 与 `utils/contract.js` 是镜像，
> 必须**同步两处**，否则会路由到 `unknown_domain`。

## 5. 初始化数据（seed）

1. 确保已用真实 AppID + 已登录开发者工具账号。
2. 部署 `seed` 后，在控制台**云函数 → seed → 测试**，或在小程序里临时调用一次：
   ```js
   wx.cloud.callFunction({ name: 'seed' })
   ```
3. `seed` 会把**当前调用者提升为管理员**，写入示例心动资料和 `settings/venue`。活动不再由 seed 生成，真实活动在后台管理里创建。
   - 想换管理员：用目标微信在真机/工具上调用一次 `seed`。
   - 新版心动资料不兼容旧 `heartProfiles`。确认要清旧数据后，可测试调用：
     ```js
     wx.cloud.callFunction({ name: 'seed', data: { resetHeartData: true } })
     ```
     这只会删除并重建 `heartProfiles` / `attitudes`，不会改活动、报名和门店设置。

## 6. 验证

- 重新编译小程序：`app.js` 的 `bootstrap()` 会调用 `whoami`（身份解析，见 ADR 0001），
  控制台能看到 `users` 集合多了一条你的记录。
- `getApp().globalData.cloudReady === true` 表示云端模式已生效。

---

## 已实现的云函数

| 函数 | 说明 | 鉴权 |
|---|---|---|
| `api` | 业务网关，按 `{domain, action}` 分发；统一鉴权、try/catch 与返回信封 | 见各 domain |
| ↳ `domain: whoami` | 身份解析（见 ADR 0001）：取 openid，首次接触幂等建档，返回 role/onboarded 等身份属性 | 任意微信调用者 |
| ↳ `domain: users` | 旧产品登录的存留写操作（待按 ADR 0001 迁移）：`onboard` 写昵称头像并置 `onboarded=true`；`offboard` 写回 `false` | 任意微信调用者 |
| ↳ `domain: event` | 活动 CRUD、收藏、门店 settings、后台 dashboard | 读公开 / 写管理员 |
| ↳ `domain: registration` | 报名、取消、我的活动、名单 | 登录 / 管理员 |
| ↳ `domain: heart` | 心动资料 CRUD、按双向性别偏好浏览、管理员复核 | `onboarded=true` / 管理员 |
| ↳ `domain: like` | 喜欢、屏蔽、互相心动统计；写入前校验双向性别偏好 | `onboarded=true` / 管理员 |
| `seed` | 提升调用者为管理员 + 写入示例心动资料与 settings（幂等，可重复跑；不再生成活动） | 一次性 |
| `migrateImages` | 把 seed 图片路径迁到云存储 fileID | 管理员 |

> `openid` 只说明云端识别出了微信用户；产品内登录态统一看 `users.onboarded === true`。
> 用户退出登录时，`users.offboard` 会把这个字段写回 `false`。
> 后台入口和管理权限只看 `users.role === 'admin'`，和普通用户登录态分开。
> 前端不会把 `role` / `onboarded` 写入本地 storage；每次启动以 `whoami` 返回为准。

> 网关内部结构（**扁平单层**，因为本机版本的微信 CLI `--r` 部署不会递归子目录）：
> `index.js`（路由）· `lib-*.js`（db / respond / auth / users / heart / shared 共享件）·
> `domain-*.js`（whoami / users / event / heart / like / registration 业务逻辑）· `constants.js`（domain 契约）。

## 数据库索引

在 云开发控制台 → 文档型数据库 → 选集合 → **索引管理** 里手动新建以下索引，支撑高频查询：

| 集合 | 索引字段（顺序） | 支撑查询 |
|---|---|---|
| `attitudes` | `fromProfileId` ↑, `toProfileId` ↑ | like/block/cancel/currentlyLikes 按“当前资料 → 对方资料”定位同一条态度记录（互赞判定主键，见 ADR 0002） |
| `attitudes` | `toProfileId` ↑, `attitude` ↑ | receivedCount / myMatches 读取别的资料对当前资料的 like 态度 |
| `attitudes` | `fromProfileId` ↑, `attitude` ↑ | myMatches / myLikes 读取当前资料发出的 like 态度 |
| `attitudes` | `toOpenid` ↑, `attitude` ↑ | 客户端实时 watch（按 `toOpenid==我` 订阅来赞，受读规则约束只能用 openid） |
| `attitudes` | `_openid` ↑, `attitude` ↑ | browse 按 openid 从候选排除已表态对象（heartProfiles 以 `_openid` 建）；adminRecent 按 Heart 用户批量统计；删资料按 openid 清理 |
| `registrations` | `_openid` ↑, `eventId` ↑ | 报名去重 / isRegistered / cancel / listMine |
| `heartProfiles` | `_openid` ↑ | myProfile（每次 heart/like 都先查） |
| `events` | `status` ↑, `date` ↑ | list 排序 |

（如需脚本化，也可用 `db.collection(name).createIndex(...)`，对已存在索引 `.catch()` 吞错即可幂等。）
