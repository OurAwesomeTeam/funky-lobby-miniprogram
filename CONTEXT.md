# CONTEXT — Funky Lobby 小程序

按 `docs/agents/domain.md` 的约定，本文件在术语真正被敲定时增量生长，不预先铺陈。

## 心动 Lobby · 屏幕术语表

围绕"看一个人的资料"，**内容只有一份实现，载体有两个，一律全屏形态，底部动作由关系决定**：

- **profile-detail（共享资料内容组件）** — `components/profile-detail/`。全屏资料详情的唯一内容实现：照片轮播 + 关系印记、信息行、资料分区、危险区（取消点赞/屏蔽）及其确认弹窗。宿主只负责外壳（头部/顶栏、底部浮动按钮）并响应组件事件（photochange / unlike / block）。
- **资料页（Candidate Page）** — `pages/candidate/candidate`，独立路由页，按 `?id=` 调云函数拉取任意一人的公开资料。**一律渲染为全屏形态**（设计稿 07/07b：姓名+年龄+性别头部、无 Logo 顶栏/子导航/主导航）；关系只决定印记与底部动作——matched/liked 为黄色"← 返回"胶囊，未配对为点赞/跳过。点赞页条目、发现平铺卡片、**以及 Match 弹层的"查看 TA 的资料"都导航到这里** —— 弹层的 match 是异步产生的，对象未必是当前卡，所以一律按 id 走资料页。BDD/flows 里写作"candidate 资料页"。
- **划卡页（Heart Deck）** — `components/home-views/heart/`。宿主在 `pages/home/home` 里的滑卡视图；牌组、It's a Match 弹层、划卡内详情都属于它。
- **划卡内详情（Deck Detail）** — 划卡页内部的 `fl-heart-detail` 覆盖层，**仅用于未配对卡片在滑卡过程中的展开浏览**（零跳转、零请求，内容同样内嵌 profile-detail，relation 恒为 none）。不再承担 matched 形态。
- **全屏资料详情（Fullscreen Profile Detail）** — 设计稿 07/07b 定义的**视觉形态**名称，描述长相不描述载体；当前唯一以该形态出现的载体是资料页（所有入口、所有关系一律此形态，含未配对的发现入口）。

注意：页面里引入新自定义组件需注册三处 json（页面、宿主组件、`components/page-overlays/<page>/` 副本），漏注册会静默渲染为空。
