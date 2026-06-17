# Funky Lobby 小程序 — Claude 项目须知

## 云函数部署（cloud functions deploy）

两个云开发环境：

- **发布环境** `funky-lobby-release-env-d3a9637e` —— `config.js` 的 `CLOUD_ENV`，线上小程序连接。
- **e2e 测试环境** `cloud1-d5gbek9nyfa557917` —— `tests/e2e` 自动生成指向它的临时项目副本，e2e 跑这里。

业务逻辑都在网关函数 `api`（按 `{domain, action}` 分发）；e2e 另需 `e2eTestHelper`。**改了云函数必须重新部署到对应环境才生效**，否则会出现 `unknown_action` / 种子缺字段 / e2e 失败。

### 发布环境 → CloudBase MCP

```
auth          action=set_env envId=funky-lobby-release-env-d3a9637e
manageFunctions action=updateFunctionCode functionName=api functionRootPath=<repo>/cloudfunctions
```

验证：`queryFunctions getFunctionDetail functionName=api` → `Status: Active`、`CodeSize` ~15MB（依赖在位）。

### e2e 环境 cloud1 → tcb + 临时 cloudbaserc（只传代码、云端装依赖）

> **为什么不用开发者工具 CLI**：它的签名通道自 2026-06-15 起报 `getCloudAPISignedHeader: system error`，重新登录也无效；CloudBase MCP 绑定 release 后又进不去 cloud1（单向锁）。所以 cloud1 走 tcb，并且必须「只传代码 + 云端装依赖」——本地 `node_modules` 有 73MB，直传会触发 tcb 的 60 秒 COS 上传超时。

1. 仓库根写一个**临时** `cloudbaserc.json`（`timeout` 按现网保留，否则 `fn deploy` 会重置）：

   ```json
   {
     "envId": "cloud1-d5gbek9nyfa557917",
     "functionRoot": "cloudfunctions",
     "functions": [
       { "name": "api",           "runtime": "Nodejs16.13", "handler": "index.main", "timeout": 3,  "memorySize": 256, "installDependency": true, "ignore": ["node_modules", "node_modules/**"] },
       { "name": "e2eTestHelper", "runtime": "Nodejs16.13", "handler": "index.main", "timeout": 20, "memorySize": 256, "installDependency": true, "ignore": ["node_modules", "node_modules/**"] }
     ]
   }
   ```

2. 把本地 `cloudfunctions/*/node_modules` 临时移开（确保上传里只有代码）。
3. 部署（`yes ''` 应付 tcb 的交互菜单）：

   ```sh
   yes '' | npx tcb fn deploy api           --force -e cloud1-d5gbek9nyfa557917
   yes '' | npx tcb fn deploy e2eTestHelper --force -e cloud1-d5gbek9nyfa557917
   ```

4. 移回 `node_modules`，**删掉临时 `cloudbaserc.json`**（未跟踪文件，留着会被自动提交到 main）。
5. 验证：`npx tcb fn detail <name> -e cloud1-d5gbek9nyfa557917 --json` → `Status: Active`、`CodeSize` ~14.5MB；再跑 `npm run test:e2e:heart`。

> 三个登录态各看到一边：CloudBase MCP（release）、`npx tcb`（两个都能看到，但写操作受自动权限闸限制，需人工授权）、开发者工具 IDE（签名通道当前故障）。部署目录结构与历史说明见 `cloudfunctions/README.md`。
