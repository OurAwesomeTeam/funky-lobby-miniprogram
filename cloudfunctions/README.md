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
users  events  registrations  heartProfiles  likes  settings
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

**users / registrations / likes / settings**（客户端不直读；统一走云函数）
```json
{ "read": false, "write": false }
```

## 4. 部署云函数

**方式 A — 命令行（需先在 设置 → 安全设置 → 开启「服务端口」）：**
```
CLI=/Applications/wechatwebdevtools.app/Contents/MacOS/cli
"$CLI" cloud functions deploy --e <环境ID> --n login --r --project <项目路径>
"$CLI" cloud functions deploy --e <环境ID> --n seed  --r --project <项目路径>
"$CLI" cloud functions deploy --e <环境ID> --n event --r --project <项目路径>
"$CLI" cloud functions deploy --e <环境ID> --n registration --r --project <项目路径>
"$CLI" cloud functions deploy --e <环境ID> --n heartProfile --r --project <项目路径>
"$CLI" cloud functions deploy --e <环境ID> --n like --r --project <项目路径>
"$CLI" cloud functions deploy --e <环境ID> --n migrateImages --r --project <项目路径>
```
（`--r` = 云端安装依赖。）

**方式 B — 开发者工具内：**
对 `cloudfunctions/` 下每个文件夹（先做 `login` 和 `seed`）：
右键文件夹 → **上传并部署：云端安装依赖（不上传 node_modules）**。

## 5. 初始化数据（seed）

1. 确保已用真实 AppID + 已登录开发者工具账号。
2. 部署 `seed` 后，在控制台**云函数 → seed → 测试**，或在小程序里临时调用一次：
   ```js
   wx.cloud.callFunction({ name: 'seed' })
   ```
3. `seed` 会把**当前调用者提升为管理员**，写入种子活动、示例心动资料和 `settings/venue`。
   - 想换管理员：用目标微信在真机/工具上调用一次 `seed`。

## 6. 验证

- 重新编译小程序：`app.js` 的 `bootstrap()` 会调用 `login`，
  控制台能看到 `users` 集合多了一条你的记录。
- `getApp().globalData.cloudReady === true` 表示云端模式已生效。

---

## 已实现的云函数

| 函数 | 说明 | 鉴权 |
|---|---|---|
| `login` | 取 openid，upsert `users`，返回 role/onboarded | 任意登录用户 |
| `seed` | 提升调用者为管理员 + 写入种子数据与 settings（幂等，可重复跑） | 一次性 |
| `event` | 活动 CRUD、收藏、门店 settings、后台 dashboard | 读公开 / 写管理员 |
| `registration` | 报名、取消、我的活动、名单 | 登录 / 管理员 |
| `heartProfile` | 心动资料 CRUD、按双向性别偏好浏览、管理员复核 | 登录 / 管理员 |
| `like` | 喜欢、不喜欢、互相心动统计；写入前校验双向性别偏好 | 登录 / 管理员 |
| `migrateImages` | 把 seed 图片路径迁到云存储 fileID | 管理员 |
