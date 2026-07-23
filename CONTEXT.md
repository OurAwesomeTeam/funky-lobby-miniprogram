# CONTEXT — Funky Lobby 小程序

按 `docs/agents/domain.md` 的约定，本文件在术语真正被敲定时增量生长，不预先铺陈。

## 心动 Lobby · 屏幕术语表

围绕"看一个人的资料"，**内容只有一份实现，载体有两个，一律全屏形态，底部动作由关系决定**：

- **profile-detail（共享资料内容组件）** — `components/profile-detail/`。全屏资料详情的唯一内容实现：照片轮播 + 关系印记、信息行、资料分区、危险区（取消点赞/屏蔽）及其确认弹窗。宿主只负责外壳（头部/顶栏、底部浮动按钮）并响应组件事件（photochange / unlike / block）。
- **资料页（Candidate Page）** — `pages/candidate/candidate`，独立路由页，按 `?id=` 调云函数拉取任意一人的公开资料。**一律渲染为全屏形态**（设计稿 07/07b：姓名+年龄+性别头部、无 Logo 顶栏/子导航/主导航）；关系只决定印记与底部动作——matched/liked 为黄色"← 返回"胶囊，未配对为点赞/跳过。点赞页条目**以及 Match 弹层的"查看 TA 的资料"都导航到这里**（2026-07 设计更新:发现平铺页已删除,不再是入口） —— 弹层的 match 是异步产生的，对象未必是当前卡，所以一律按 id 走资料页。BDD/flows 里写作"candidate 资料页"。
- **划卡页（Heart Deck）** — `components/home-views/heart/`。宿主在 `pages/home/home` 里的划卡视图；牌组、It's a Match 弹层、划卡内详情都属于它。
- **划卡内详情（Deck Detail）** — 划卡页内部的 `fl-heart-detail` 覆盖层，**仅用于未配对卡片在划卡过程中的展开浏览**（零跳转、零请求，内容同样内嵌 profile-detail，relation 恒为 none）。不再承担 matched 形态。
- **全屏资料详情（Fullscreen Profile Detail）** — 设计稿 07/07b 定义的**视觉形态**名称，描述长相不描述载体；当前唯一以该形态出现的载体是资料页（所有入口、所有关系一律此形态，含未配对的发现入口）。
- **点赞页（Likes Page）** — `pages/heart-likes/heart-likes`。心动结果的独立页：收到点赞 / 我的 Match / 赞过谁三个分类。**入口在个人中心的「Heart Lobby · 心动」区块**（2026-07 设计更新:心动 sub-nav 已删除,心动 tab 只剩划卡;点赞页/我的资料页的 tabbar 高亮归属改为「个人中心」）。
- **我的资料页（My Profile Page）** — `pages/heart-my-profile/heart-my-profile`。本人心动资料的独立页，编辑入口在此。
- 两页都是 **heart-mine 共享面板**（`components/heart-mine/`）的薄宿主，内容与数据加载只实现一次。**不存在"我的心动 / My Heart"页**——旧版合并页已于 2026-06-12 拆分删除，`pages/my-heart` 路由不复存在，文档与测试一律用"点赞页 / 我的资料页"。

## 心动 Lobby · 邀约术语（2026-07-10 敲定，实现见 Phase 3 计划）

- **邀约（Date Invite）** — 一方向已 Match 的另一方发出的约会提议：1–3 场候选活动 + 可选留言。同一对人**同时只允许一条待回应邀约**，无论从划卡侧还是报名侧发起。
- **邀约生命周期** — pending（待回应）→ confirmed（约成）/ declined（婉拒，终态）/ withdrawn（发出方撤回，终态）/ replaced（对方换提议，本条终止、反向新建一条并保留指回引用）。**没有过期字段**：邀约持续有效，直到撤回或候选活动全部过期（按日期派生判定；部分过期则剩余场次仍可确认）。「稍后回应」（snooze）是收到方的标记，不是生命周期状态，只影响启动时是否自动重弹。**启动检查按冷启动执行一次**（app.bootstrap 重置、home 挂载后拉取；热启动/切后台返回不重复检查，见 app.js 注释）。
- **约成（Date Confirmed）** — 收到方从候选中确认一场。连带效果：双方对该场次自动报名（已报名者去重）、各发一张专属抵扣券。发出方在下次打开小程序时自动看到约成页（以「发出方是否已看过确认结果」标记驱动）。
- **出镜选择（onCamera）** — 约成页的必选项，**每人各选一次**、互不代选；券额随各自选择（不出镜基础额 / 愿意出镜升级额）。
- **专属抵扣券（Date Voucher）** — 约成时服务端发放的最小实体（有记录、可核销），**没有卡包页面**；查看与核销界面就是资料页「查看约会」打开的约成态。
- **同行头像堆** — 活动卡上显示「已 Match 且报名了该活动的人」的头像组；**只披露 Match 关系的行程**，赞过而未回应者的行程不披露（隐私边界，与"收到点赞只给数字"同源）。溢出计数只数 match。

## 活动 · 术语

- **已结束（completed）** — 活动的派生状态：活动日在「今天」之前即已结束，活动日当天仍算即将到来。由日期推导，**不存在手动"标记结束"动作**（2026-07-10 敲定，废除旧的 complete 流转；draft/published 仍由管理员手动控制）。已结束活动不从用户端消失，而是归入「过往活动」。存量文档里的 status='completed' 是遗留数据，读取时视同"日期已过"。

## 后端(api 云函数)· 术语

- **数据访问 seam** — `cloudfunctions/api/lib-db.js`。domain 代码取得数据库/云 API 的唯一位置,按调用时机转发到「当前 adapter」:生产为 wx-server-sdk(懒初始化),测试经 `setDatabase()/setCloud()` 注入内存假实现(`tests/unit/helpers/fake-db.js`)。**不要在模块顶层持有 `db.collection(...)` 的返回值**(会把当时的 adapter 固定进句柄,之后注入新 adapter 也换不掉),集合句柄一律写成 `() => db.collection(...)`。
- **互赞关系读取(lib-relations)** — `cloudfunctions/api/lib-relations.js`。attitudes 集合读取侧的唯一实现;「互为 match ⟺ 双向最新 attitude 均为 like」这条规则只实现在这里且必须始终成立(由此 A 能查到与 B 配对,B 就必然能查到与 A 配对,不存在单边可见的 match),任何读取动作不得重复实现双向查询。写入侧(writeAttitude/cancel)在 domain-like.js。
- **lib-schema.js** — 集合名与心动域状态枚举的唯一定义处。不放 constants.js(那是 utils/contract.js 的字节级镜像,只承载网关契约)。

## 客户端实时数据 · 术语

- **Live Query seam** — `utils/live-query.js`。客户端订阅集合实时变更的唯一位置(与服务端 lib-db.js 的数据访问 seam 同一精神):页面只调 `subscribe({collection, where, onData, ...}) → unsubscribe()`,启停去重(按 collection+canonical(where) 共享 channel、引用计数)、重试退避(5s→15s→60s,连续 5 次失败且从未拿到快照则进入 failed 态停止重试)、ready 超时、轮询退化全部收在实现内部。被安全规则拒绝的查询因此不可能进入紧循环毒化 SDK 共享的 realtime 连接。**不要在页面里直接调 `utils/realtime.js`** —— 它只是 live-query 的每 channel 引擎,测试经 `_setEngine()/_setTimers()` 注入假实现。heart-lobby-session 经 adapter 注入 `liveQuery`,自身只保留 domain 级判断(openid 未就绪延后订阅)与 e2e 调试字段。

## Overlay 宿主机制 · 术语

- **overlay 清单（Overlay Manifest）** — `utils/overlay-router.js` 的 `OVERLAY_ROUTES`。哪些路由能以 overlay 形态开在 home 宿主之上，唯一的注册处就是这份清单。
- **overlay 生成产物** — `components/page-overlays/<page>/` 四件套、`pages/home/home.json` 的 `overlay-*` 条目、`pages/home/home.wxml` 的 `gen:overlay-stack` 标记区，全部由 `npm run gen:overlays`（`tools/gen-overlays.js`）从清单与页面源文件生成，**不要手改**。`tests/unit/overlayArtifacts.test.js` 做漂移检查：改了清单、页面 json 或页面 wxss 之后必须重跑生成器，否则单测失败。

注意：页面里引入新自定义组件仍需注册页面 json 与宿主组件 json；overlay 副本的 json 已由生成器从页面 json 派生（重跑 `npm run gen:overlays` 即可），漏注册前两处仍会静默渲染为空。
