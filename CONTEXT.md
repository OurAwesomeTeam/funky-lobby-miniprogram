# CONTEXT — Funky Lobby 小程序

按 `docs/agents/domain.md` 的约定，本文件在术语真正被敲定时增量生长，不预先铺陈。

## 心动 Lobby · 屏幕术语表

围绕"看一个人的资料"，**内容只有一份实现，载体有两个，一律全屏形态，底部动作由关系决定**：

- **profile-detail（共享资料内容组件）** — `components/profile-detail/`。全屏资料详情的唯一内容实现：照片轮播 + 关系印记、信息行、资料分区、危险区（取消点赞/屏蔽）及其确认弹窗。宿主只负责外壳（头部/顶栏、底部浮动按钮）并响应组件事件（photochange / unlike / block）。
- **资料页（Candidate Page）** — `pages/candidate/candidate`，独立路由页，按 `?id=` 调云函数拉取任意一人的公开资料。**一律渲染为全屏形态**（设计稿 07/07b：姓名+年龄+性别头部、无 Logo 顶栏/子导航/主导航）；关系只决定印记与底部动作——matched/liked 为黄色"← 返回"胶囊，未配对为点赞/跳过。点赞页条目、发现平铺卡片、**以及 Match 弹层的"查看 TA 的资料"都导航到这里** —— 弹层的 match 是异步产生的，对象未必是当前卡，所以一律按 id 走资料页。BDD/flows 里写作"candidate 资料页"。
- **划卡页（Heart Deck）** — `components/home-views/heart/`。宿主在 `pages/home/home` 里的滑卡视图；牌组、It's a Match 弹层、划卡内详情都属于它。
- **划卡内详情（Deck Detail）** — 划卡页内部的 `fl-heart-detail` 覆盖层，**仅用于未配对卡片在滑卡过程中的展开浏览**（零跳转、零请求，内容同样内嵌 profile-detail，relation 恒为 none）。不再承担 matched 形态。
- **全屏资料详情（Fullscreen Profile Detail）** — 设计稿 07/07b 定义的**视觉形态**名称，描述长相不描述载体；当前唯一以该形态出现的载体是资料页（所有入口、所有关系一律此形态，含未配对的发现入口）。

## 后端(api 云函数)· 术语

- **数据访问 seam** — `cloudfunctions/api/lib-db.js`。domain 代码取得数据库/云 API 的唯一位置,按调用时机转发到「当前 adapter」:生产为 wx-server-sdk(懒初始化),测试经 `setDatabase()/setCloud()` 注入内存假实现(`tests/unit/helpers/fake-db.js`)。**不要在模块顶层持有 `db.collection(...)` 的返回值**(会把当时的 adapter 固定进句柄,之后注入新 adapter 也换不掉),集合句柄一律写成 `() => db.collection(...)`。
- **互赞关系读取(lib-relations)** — `cloudfunctions/api/lib-relations.js`。attitudes 集合读取侧的唯一实现;「互为 match ⟺ 双向最新 attitude 均为 like」这条规则只实现在这里且必须始终成立(由此 A 能查到与 B 配对,B 就必然能查到与 A 配对,不存在单边可见的 match),任何读取动作不得重复实现双向查询。写入侧(writeAttitude/cancel)在 domain-like.js。
- **lib-schema.js** — 集合名与心动域状态枚举的唯一定义处。不放 constants.js(那是 utils/contract.js 的字节级镜像,只承载网关契约)。

## Overlay 宿主机制 · 术语

- **overlay 清单（Overlay Manifest）** — `utils/overlay-router.js` 的 `OVERLAY_ROUTES`。哪些路由能以 overlay 形态开在 home 宿主之上，唯一的注册处就是这份清单。
- **overlay 生成产物** — `components/page-overlays/<page>/` 四件套、`pages/home/home.json` 的 `overlay-*` 条目、`pages/home/home.wxml` 的 `gen:overlay-stack` 标记区，全部由 `npm run gen:overlays`（`tools/gen-overlays.js`）从清单与页面源文件生成，**不要手改**。`tests/unit/overlayArtifacts.test.js` 做漂移检查：改了清单、页面 json 或页面 wxss 之后必须重跑生成器，否则单测失败。

注意：页面里引入新自定义组件仍需注册页面 json 与宿主组件 json；overlay 副本的 json 已由生成器从页面 json 派生（重跑 `npm run gen:overlays` 即可），漏注册前两处仍会静默渲染为空。
