# E2E 自动化测试

这套测试用 `miniprogram-automator` 驱动微信开发者工具模拟器，覆盖活动、收藏、报名、Profile 统计区、过往活动页、详情页取消报名、心动资料、个人中心心动入口显隐、心动资料门禁(无资料→介绍页)、喜欢/跳过/屏蔽/互相心动、管理员心动管理页的互相心动明细，以及主要页面是否避开状态栏、灵动岛、微信右上角胶囊和底部安全区。

## 前置条件

- 使用 `cloud1-d5gbek9nyfa557917` 作为自动化测试环境。
- 不要使用发布环境 `funky-lobby-release-env-d3a9637e` 跑 e2e；测试脚本和 helper 都会拦截这个环境。
- 在测试环境部署业务网关 `api`（内含 login/event/registration/heart/like 全部 domain）。测试按旧函数名调用，`utils/contract.js` 的 `DOMAIN_OF` 会自动路由到 `api`。
- 在测试环境额外部署 `cloudfunctions/e2eTestHelper`。这个函数会清空测试集合，只能放在测试环境（它不走网关，仍按原名直连）。
- 测试环境的 `heartProfiles` 集合需要配置客户端可读规则：`{"read":"doc.visible == true || doc._openid == auth.openid","write":"doc._openid == auth.openid"}`。心动空 deck 实时补卡用例会通过客户端 `watch` 验证资料更新推送。
- 微信开发者工具需要开启自动化端口。常见做法是在工具里打开安全设置里的 CLI/HTTP 服务。

## 环境变量

```sh
export WECHAT_DEVTOOLS_CLI="/Applications/wechatwebdevtools.app/Contents/MacOS/cli"
export WECHAT_DEVTOOLS_PORT="9420"
```

`E2E_CLOUD_ENV` 已在 `tests/e2e/fixtures.js` 固定为 `cloud1-d5gbek9nyfa557917`，通常不用再设置。`WECHAT_DEVTOOLS_CLI` 和 `WECHAT_DEVTOOLS_PORT` 可以不填；脚本会尝试常见 CLI 路径。找不到时会提示你补。

## 运行

```sh
npm install
npm run test:e2e
```

脚本会复制一个临时小程序到 `.e2e-tmp/project`，把其中的 `config.js` 改成固定测试环境 ID，然后打开临时项目运行测试。不会改当前仓库里的 `config.js`。

可以按功能只跑一部分：

```sh
npm run test:e2e:list
npm run test:e2e:events
npm run test:e2e:heart
npm run test:e2e:profile
npm run test:e2e:ui
npm run test:e2e:visual-regression
npm run test:e2e:design-baseline
```

也可以直接传参数：

```sh
npm run test:e2e -- --suite=events
npm run test:e2e -- --suite=heart
npm run test:e2e -- --suite=visual-regression
npm run test:e2e -- --suite=design-baseline
npm run test:e2e -- --case=管理员心动管理可见互相心动
```

当前 suite：

- `events`：活动 CRUD、收藏/报名/撤销、过往活动、详情页取消报名。
- `profile`：个人中心统计区。
- `heart`：心动资料、入口显隐、候选可见性、空 deck 收到资料更新后补卡、资料门禁(无资料→介绍页)、喜欢/跳过/屏蔽/互相心动、管理员心动管理、上滑打开我的心动。
- `ui`：主要页面避开状态栏、灵动岛、微信右上角胶囊和底部安全区。
- `visual-regression`：小程序**自截图**回归基线,覆盖欢迎页、发现页、活动详情、报名确认、报名成功、个人中心、心动 Lobby、我的心动结果、管理员心动管理、无资料创建门禁(介绍页)。验证改动有没有意外改变小程序自身渲染。
- `design-baseline`：小程序当前渲染 vs **设计稿原型基线**(还原度)。基线由 `node tests/e2e/design-render.js` 从 `.design-ref` 渲染生成,代表「设计意图」,**不支持 `--update`**。

如果同时有多个开发流程在跑，给当前流程设置独立的 `WECHAT_DEVTOOLS_PORT`，不要复用别的 DevTools 实例正在使用的端口：

```sh
WECHAT_DEVTOOLS_PORT=19473 npm run test:e2e:heart
```

## 两套视觉测试

- **`visual-regression`（视觉回归）**：基线是小程序**自截图**(`tests/e2e/visual-regression-baselines/`),验证改动有没有意外改变小程序自身渲染,基线用 `--update-visual-regression` 刷新。
- **`design-baseline`（设计基线）**：基线是 `.design-ref` 设计稿原型的渲染(`tests/e2e/design-baselines/`,由 `node tests/e2e/design-render.js` 生成),验证小程序对设计意图的还原度。基线**只能从设计稿重渲**,本套件不支持 `--update`。

## 视觉回归 (visual-regression)

`visual-regression` suite 会把当前截图写到 `test-results/e2e-visual-regression/current/`。这个目录已被 git 忽略，用来查看本次运行结果。

```sh
WECHAT_DEVTOOLS_PORT=19475 npm run test:e2e:visual-regression
```

如果 `tests/e2e/visual-regression-baselines/` 里有同名 baseline，测试会自动做截图 diff。diff 图会写到 `test-results/e2e-visual-regression/diff/`。默认允许 1% 以内的像素差异，可以用环境变量调整：

```sh
E2E_VISUAL_MAX_DIFF_PERCENT=0.005 npm run test:e2e:visual-regression
```

第一次建立或人工确认新版视觉后，可以更新 baseline：

```sh
WECHAT_DEVTOOLS_PORT=19475 npm run test:e2e:visual-regression:update
```

如果希望缺少 baseline 时直接失败：

```sh
E2E_VISUAL_REQUIRE_BASELINE=1 npm run test:e2e:visual-regression
```

## 设计基线 (design-baseline)

基线由设计稿原型渲染生成（与小程序无关，代表「设计意图」）：

```sh
node tests/e2e/design-render.js            # 渲染全部设计屏
node tests/e2e/design-render.js heart-intro   # 只渲染某一屏
```

然后跑对比（小程序当前渲染 vs 设计基线，**不支持 `--update`**）：

```sh
npm run test:e2e:design-baseline
```

## 截图期间的 DevTools 窗口管理（可选）

`visual-regression` / `design-baseline` suite 截图时，如果开发者工具窗口被最小化或被别的窗口遮挡，`miniProgram.screenshot()` 可能超时或报 `Connection closed`。`tests/e2e/run.js` 会在跑测试前后调用一个跨平台 Python 助手 `tools/e2e-devtools-window.py`，把本次 e2e 打开的那个开发者工具窗口移到一块空闲显示器上（默认名 `WechatDevMonitor`），跑完再还原回原位置。靠窗口移到“空屏”来保证不被遮挡是关键；铺满屏幕是尽力而为（macOS 上 DevTools 窗口会拒绝改大小，但截图走 SDK 渲染，与窗口像素尺寸无关）。

它用 `pywinctl` 操作窗口，macOS / Windows 通用（微信开发者工具没有 Linux 版）。一次性安装：

```sh
python3 -m venv tools/.venv
tools/.venv/bin/pip install -r tools/requirements-e2e.txt   # Windows: tools\.venv\Scripts\pip install ...
```

`run.js` 会自动探测 `tools/.venv`；也可以用 `E2E_DEVTOOLS_PYTHON` 指向别的解释器。

注意：

- **可选，失败即跳过**。没装依赖、或没有名为 `WechatDevMonitor` 的显示器时会静默跳过，不影响测试（只是截图可能因窗口被遮挡而不稳定）。用 `E2E_DEVTOOLS_MONITOR=0` 显式关闭。
- **macOS 权限**：移动别的 App 的窗口需要给「运行测试的终端」开启 系统设置 → 隐私与安全性 → 辅助功能 权限，否则窗口移不动（但不会让测试失败）。
- **识别 e2e 窗口**：launch 前会 snapshot 现有窗口，只移“新出现”的那个，绝不动你别的项目的 DevTools 窗口；同标题多窗口无法区分时宁可不动。
- 可覆盖的环境变量：专屏名 `WECHAT_DEV_MONITOR`、还原目标屏名 `WECHAT_HOME_MONITOR`、DevTools 进程名匹配 `WECHAT_DEVTOOLS_APP`。
- 单独调试：`tools/.venv/bin/python tools/e2e-devtools-window.py debug` 会打印显示器列表和当前 DevTools 窗口。

## 测试数据

每个用例开始前都会调用 `e2eTestHelper.reset`：

- 清空测试环境里的 `users`、`events`、`registrations`、`heartProfiles`、`attitudes`、`settings`。
- 写入一条发布活动 `e2e-main-event`。
- 把当前开发者工具用户设成 admin 且 onboarded。
- 写入多张心动候选资料，用于喜欢、跳过、屏蔽、互相心动、性别偏好过滤、隐藏资料和草稿资料过滤。
- 部分用例会额外写入 3 条 completed 活动：仅报名、仅收藏、既报名又收藏，用来验证过往活动页。

如果外部传入的 `E2E_CLOUD_ENV` 不是 `cloud1-d5gbek9nyfa557917`，测试脚本会拒绝执行。发布环境 `funky-lobby-release-env-d3a9637e` 也会被脚本和 helper 拦截。

## 失败排查

- `找不到微信开发者工具 CLI`：设置 `WECHAT_DEVTOOLS_CLI`。
- `云函数 e2eTestHelper 调用失败`：确认 helper 已部署到测试环境，且临时项目里的 `config.js` 指向同一个环境。
- 页面元素找不到：先确认开发者工具打开的是 `.e2e-tmp/project`，再看失败日志里打印的当前页面和 page data。
- `UI 不被系统区域遮挡` 失败：错误里会打印被遮挡元素的 `data-testid` 或 class、元素坐标和系统区域坐标。这个用例会 mock `getWindowInfo` / `getSystemInfoSync` / `getMenuButtonBoundingClientRect`，并检查主要页面里的文本、图片、按钮、CTA、自定义导航栏、固定底栏和 sheet。
- `视觉回归快照` 失败：先看 `test-results/e2e-visual-regression/current/` 和 `test-results/e2e-visual-regression/diff/`。如果视觉变化是预期的，人工确认后再运行 `npm run test:e2e:visual-regression:update` 更新 baseline。
- `视觉回归快照截图超时` / `Connection closed`：开发者工具窗口被最小化或被遮挡了。按上面《截图期间的 DevTools 窗口管理》装好 `tools/.venv`，让窗口在截图期间自动移到空闲显示器（这是默认机制，所以截图前不再每张图把 DevTools 置顶）；或手动把开发者工具窗口放到前台、别最小化；没配专屏时也可以设 `E2E_VISUAL_FOCUS_DEVTOOLS=1`，让脚本在每张截图前自动 `open -b` 置顶兜底。macOS 上还要确认终端有「辅助功能」权限。
- 发现页加载失败：检查测试环境是否部署了 `api` 网关函数，`settings` 里是否存在 `_id: "venue"`。
- 报错 `unknown_domain` / `unknown_action`：确认 `api` 已部署，且 `cloudfunctions/api/constants.js` 与 `utils/contract.js` 的 `DOMAIN_OF` 一致。
