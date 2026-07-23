# E2E 自动化测试（Jest + Gherkin）

> 想知道「都测了什么」请读 [TESTING.md](TESTING.md)（全部测试项目的人类可读总览）；本文是运行与排障手册。

端到端测试完全由 **中文 Gherkin 行为规格驱动**：`docs/BDD/features/*.feature` 既是行为文档也是可执行测试。
Jest 是唯一 runner；每个 feature 由 `tests/e2e/specs/**` 下的同名 spec 绑定，步骤定义在
`tests/e2e/steps/`，自动化仍经 `miniprogram-automator` 驱动微信开发者工具模拟器。

```
docs/BDD/features/*.feature      行为规格(单一真相源,zh-CN Gherkin;一文件一功能)
docs/BDD/migration-map.md        旧 run.js 用例 → 场景 的迁移映射 + 规格修正记录
tests/e2e/jest.config.js         e2e 专用 Jest 配置(务必经 -c 运行,勿在仓库根裸跑 jest)
tests/e2e/global-setup.js        启动一次 DevTools(固定自动化端口,见下),写连接状态文件
tests/e2e/global-teardown.js     关闭 DevTools + 还原窗口
tests/e2e/gherkin/               parser/步骤注册表/world/binder/list(零 cucumber 运行时依赖)
tests/e2e/steps/                 步骤定义(按域分文件;index.js 统一注册)
tests/e2e/screens.js             屏幕注册表(中文屏名→路由+就绪谓词;视觉/设计屏清单与种子组)
tests/e2e/specs/<套件>/<feature>.spec.js   3 行绑定文件(路径过滤即套件过滤)
tests/e2e/harness.js             automator 工具库(relaunch/tap/waitForData/resetData/...)
tests/e2e/flows.js               导航流转换图(SPECS) + 阶段执行器(flows.feature 由它生成)
```

## 前置条件

- 使用 `cloud1-d5gbek9nyfa557917` 作为自动化测试环境；发布环境 `funky-lobby-release-env-d3a9637e` 被脚本与 helper 双重拦截。
- 测试环境需部署业务网关 `api` 与 `cloudfunctions/e2eTestHelper`（改动 helper 后必须重新部署到测试环境，否则会出现 `unknown_action`/种子缺字段类失败）。
- 测试环境 `heartProfiles` 集合读写规则：`{"read":"doc.visible == true || doc._openid == auth.openid","write":"doc._openid == auth.openid"}`（实时补卡场景依赖客户端 watch）。
- 测试环境 `attitudes` 集合自定义规则：`{"read":"doc._openid == auth.openid || doc.toOpenid == auth.openid","create":false,"update":false,"delete":false}`（写入仍是服务端专属）。**Match 庆祝弹层统一由该机制驱动**（先点/后点双方都经"互相列表新增成员"判定，先点赞方靠 attitudes watch 推送促发），所以这条规则是 Match 弹层类场景的硬前提；正式环境 `funky-lobby-release-env-d3a9637e` 已配置同样规则（2026-06-10，原为 PRIVATE）。注意：自定义规则下客户端 watch 的查询条件必须可被读规则覆盖，所以客户端查询自限定为 `{toOpenid: <本人 openid>, attitude: 'like'}`——裸查询会被拒，且失败重试循环会干扰同一连接上的其他 realtime watch（表象是 heartProfiles watch 也收不到变更）。互赞判定本身已改为以资料 `_id`（`fromProfileId / toProfileId`）为主键（见 [ADR 0002](adr/0002-likes-are-profile-to-profile.md)），但读规则与 watch 仍按 openid——云开发规则只能比对 `auth.openid`、无法比对资料 `_id`，故 attitude 双键并存。
- 微信开发者工具需开启安全设置里的 CLI/HTTP 服务。

## 运行

```sh
npm install
npm run test:e2e                 # 全量(串行,一个 DevTools 实例跑完所有 spec)
```

按套件（Jest 路径过滤）：

```sh
npm run test:e2e:list            # 列出全部功能/场景/标签(含绑定守卫,不启动 DevTools)
npm run test:e2e:steps           # 静态检查:每个非跳过场景的步骤都有定义
npm run test:e2e:events
npm run test:e2e:heart
npm run test:e2e:profile
npm run test:e2e:ui
npm run test:e2e:admin
npm run test:e2e:flows
npm run test:e2e:visual-regression
npm run test:e2e:design-baseline
```

跑单个场景用 Jest 的 `-t`（匹配消歧后的场景名，场景大纲会带 `· 例N [参数]` 后缀）：

```sh
npx jest -c tests/e2e/jest.config.js specs/heart -t "互相心动弹层"
npx jest -c tests/e2e/jest.config.js specs/events/discover -t "按分类筛选 · 例2"
```

执行模型：`globalSetup` 复制临时项目到 `.e2e-tmp/project`（写入固定测试环境 ID 与 `TEST_NOW=2026-06-01`，
并把 `projectname` 设为 `funky-lobby-e2e-<checkout 哈希>` 以区分你自己打开的窗口与其他 checkout 的 e2e 窗口）
→ 启动 DevTools（自动化端口默认从 9420 起探测，可用 `WECHAT_DEVTOOLS_PORT` 固定）→ 等小程序就绪 + 字体预热
→ 各 spec 文件按 `ws://127.0.0.1:<port>` 复连同一实例（`maxWorkers:1` 串行）→ `globalTeardown` 关闭 DevTools。
若小程序迟迟不就绪（如 IDE 残留真机调试会话），setup 会自动退出 IDE（确认进程真正退出后换端口）重启一次。

**跨 checkout 互斥**：微信开发者工具是单实例应用——主仓与各 worktree 的 e2e 共用同一个 IDE 进程，
并发跑会互相杀掉对方的 IDE/抢自动化端口。`globalSetup` 先拿机器级锁（`$TMPDIR/wechat-devtools-e2e.lock`，
含 pid 存活检测与心跳，崩溃残留的锁会被自动夺取），另一套 e2e 在跑时本轮排队等待（上限 15 分钟）。
注意：锁只对装了这套 harness 的 checkout 生效；旧分支的 checkout 不会排队。

## 写/改场景与步骤

- 规格改动直接编辑 `docs/BDD/features/*.feature`；新 feature 文件需要在 `tests/e2e/specs/<套件>/` 下加一个
  3 行 spec 绑定（`npm run test:e2e:list` 的守卫会确保 1:1 绑定不漏）。
- 运行遇到未定义步骤时,错误信息会给出**可直接粘贴**的步骤定义骨架（中文正则,含引号/数字捕获组）。
- 步骤匹配不看关键字（假如/当/那么/而且/但是 等价），正则与精确字符串均可；同文本命中多个定义时
  "零捕获组的精确句式"胜过参数化句式，其余二义直接报错。
- 跳过标签（运行报告中始终可见，绝不静默）：`@manual` 物理不可自动化、`@spec-gap` 规格描述了未实现的行为、
  `@skip` 已知环境问题、`@pending` 迁移中暂未实现；`@timeout:<ms>` 可调单场景超时。
- `flows.feature` 是生成产物（来源 `tests/e2e/flows.js` SPECS）：改 SPECS 后跑 `npm run gen:features:flows`，
  specs/flows 里的漂移检查会在忘记重新生成时失败。

## 测试数据

场景的 Given 步骤把种子需求合并进 world（懒种子），首个导航/动作步骤触发恰好一次 `e2eTestHelper.reset`：

- `designFixture: true`（由「当前时间为 2026-06-01」隐含）：设计原型的 11 个活动（2026-07 夹具同步：
  Screenplay Salon 5/15、无 funky-open-night、五场心动周常活动）+ dj-night-1999 /
  screenplay-salon 两条报名；`designFixture: 'bare'` 同数据集但不预置报名（“我没有任何已报名活动”类场景）。
- `currentProfile` / `incomingLike` / `pastEvents` / `userRole`：与旧 runner 同义。
- 心动候选种子含双向匹配 ×3、性别/取向不匹配 ×2、隐藏(带隐藏原因 flag) ×1、草稿 ×1。
- 视觉/设计套件自行管理种子（同种子组连续场景不重复 reset）。

## 两套视觉测试

- **visual-regression（视觉回归）**：基线是小程序**自截图**（`tests/e2e/visual-regression-baselines/`），
  人工确认新视觉后用 `npm run test:e2e:visual-regression:update`（即 `E2E_UPDATE_VISUAL=1`）刷新。
  flows 套件对每个流转的目的屏也做同库视觉对比（基线名带 `flow ` 前缀），同样吃 update 开关。
- **design-baseline（设计基线）**：基线是 `.design-ref` 设计稿原型渲染（`tests/e2e/design-baselines/`，
  由 `node tests/e2e/design-render.js` 生成，仅主 checkout 有 `.design-ref`），**不支持从 app 截图更新**。
  与旧 runner 等价：默认是**记录型对比**（跨引擎渲染天然有出入，差异写入 diff 报告、人工审阅，不判失败）；
  设 `E2E_DESIGN_STRICT=1` 时差异超阈值直接失败。
- 阈值环境变量与旧版一致：`E2E_VISUAL_PIXEL_THRESHOLD` / `E2E_VISUAL_MAX_DIFF_PERCENT` /
  `E2E_VISUAL_REQUIRE_BASELINE` / `E2E_DESIGN_MAX_DIFF_PERCENT` / `E2E_DESIGN_SSIM_THRESHOLD`。
- 结果目录不变：`test-results/e2e-visual-regression/{current,diff}`、`test-results/e2e-design/{current,diff}`；
  场景失败时另存页面栈 dump（控制台）与失败截图到 `test-results/e2e-failures/`。

## 截图期间的 DevTools 窗口管理

与旧版完全一致：`globalSetup`/`globalTeardown` 调 `tools/e2e-devtools-window.py`（pywinctl）把**本次 e2e
新开的** DevTools 窗口移到名为 `WechatDevMonitor` 的空闲显示器、跑完还原——窗口不被遮挡是截图稳定的根因。

```sh
python3 -m venv tools/.venv
tools/.venv/bin/pip install -r tools/requirements-e2e.txt
```

在 git worktree 里跑测试时会自动回退使用主 checkout 的 `tools/.venv`。没装依赖或没有该显示器时静默跳过
（`E2E_DEVTOOLS_MONITOR=0` 显式关闭）；macOS 需给运行测试的终端开「辅助功能」权限；没有专屏时可设
`E2E_VISUAL_FOCUS_DEVTOOLS=1` 让每张截图前置顶兜底。调试：`tools/.venv/bin/python tools/e2e-devtools-window.py debug`。

## 失败排查

- **先读调试输出再猜**：编译错误看 WeappLog（`grep -rh "msgForConsole" ~/Library/Application\ Support/微信开发者工具/*/WeappLog/logs/*.log`），
  运行时 console/异常加 `E2E_DEBUG_LOGS=1`。
- 场景失败时 runner 自动输出：失败步骤前缀的错误信息、页面栈 dump、`test-results/e2e-failures/` 截图。
- `unknown_action` / 种子字段缺失：`e2eTestHelper`（或 `api`）改了没重新部署到测试环境。
- 截图空白/超时：DevTools 窗口被遮挡——确认窗口管理 venv 可用、`WechatDevMonitor` 存在；或 `E2E_VISUAL_FOCUS_DEVTOOLS=1`。
- `小程序在 DevTools 启动后未就绪`：通常是 IDE 残留状态（如真机调试窗口）；setup 会自动退出 IDE 重启一次，
  仍失败就手动退出微信开发者工具后重跑。
- 不要在仓库根裸跑 `npx jest`：`tests/unit/*.test.js` 是裸 node 脚本，会被误抓。单元测试仍用 `npm run test:unit`。
