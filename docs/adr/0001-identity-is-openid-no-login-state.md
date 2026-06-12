# 1. 身份即 OpenID:小程序不存在「未登录」状态

- **Status**: Accepted
- **Date**: 2026-06-09
- **Scope**: 全部模块已落地(心动 Lobby / 活动报名 / 我的活动 / 个人中心)

## Context

本项目是微信小程序。微信小程序的运行前提是用户已登录微信,因此:

- 任何能打开本小程序的人,都已由微信完成身份认证,并对本小程序持有一个**唯一且稳定的 OpenID**。
- 服务端每次云函数调用都能拿到 `ctx.OPENID`,无需用户做任何额外动作即可识别其唯一身份。

历史实现却在 OpenID 之上又叠了**第二层「产品登录」**:`users` 集合维护一个 `onboarded` 标志(由 `<login-sheet>` 让用户「用微信资料登录」时写入),镜像到 `utils/session.js`,并通过 `utils/auth.js` 的 `isLoggedIn()` / `ensureLogin()`(前端)、`cloudfunctions/api/lib-auth.js` 的 `requireOnboarded()`(后端)做门禁。

这层概念带来的问题:

- 制造了一个现实中并不存在的「未登录」状态:无资料用户进心动 tab 看到的是**公开划卡 deck**,点赞/操作时才弹登录层。
- 与产品文案自相矛盾:心动介绍页写「先创建你的心动资料,才能开始点赞和被看到」,代码却允许「未登录」用户浏览他人卡片。
- 把「身份识别」与「是否填过某份资料」两件事混进同一个 `onboarded` 布尔,导致建过心动资料的人 `onboarded` 仍可能为 false 等不一致。

## Decision

1. **小程序不存在「未登录 / 已登录」二分。** 身份恒由 OpenID 确定;「登录」在本项目里只 = 用 OpenID 识别唯一身份,**不是**一个用户需要主动完成、可有可无的步骤。
2. **功能门禁一律按「该 OpenID 名下有没有对应数据」判断**,而非某个 `onboarded` / 登录标志。
   - 心动 Lobby:用 OpenID 查 `heartProfiles`(`heartProfile {action:'mine'}`)→ 有资料则进入划卡;无资料则展示「创建资料」门禁。**没有公开 / 匿名 deck。**
3. **不再有 `<login-sheet>` 这一前置登录步骤。** 确实需要微信昵称 / 头像的场景,在该场景按需显式获取(如 `wx.getUserProfile`),不作为进入功能的前提。

## Consequences

- 模型更简单、更贴合现实;心动介绍页文案与行为一致。
- 后端各 domain 以 `ctx.OPENID` + 数据存在性(如返回 `no_profile`)做校验,移除 `requireOnboarded`。

**已落地范围(2026-06-09,心动模块):**

- 后端 `cloudfunctions/api/domain-heart.js` / `domain-like.js` 去掉 `requireOnboarded`;`browse` 无资料时返回 `no_profile`(删除 `browsePublicProfiles` 公开 deck)。
- 前端 `utils/heart-lobby-session.js` 去掉登录概念;心动各页(`home-views/heart`、`heart-mine`、`candidate`、`heart-discover`、`heart-edit`、`heart-wizard`)去掉 `ensureLogin` 与 `<login-sheet>`。
- 测试:`tests/unit/heartLobbyAuth.test.js` 已改为断言无资料返回 `no_profile`;`tests/e2e/run.js` 的心动门禁用例与「无资料公开 deck」视觉基线需同步为「无资料 → 介绍页」。

**已落地补充(2026-06-11):** `login` domain 整体移除。app 启动时的身份解析改为 `whoami` domain(命名沿用 `kubectl auth whoami` / `npm whoami` 的业界惯例:返回当前已认证调用方的身份与属性)。行为=以 `ctx.OPENID` 解析身份与 role,首次接触幂等建档,无凭据交换、不建立会话,与本 ADR 的身份模型一致。旧产品登录仅存的两个写操作改挂 `users` domain:`onboard`(`<login-sheet>` 写昵称头像并置 `onboarded=true`)与 `offboard`(退出登录写回 `false`),供未迁移区域过渡使用,随迁移消亡。注意:移除 `login` domain 后,仍调用它的旧客户端构建(体验版等)启动时身份解析会失败,需以新构建覆盖。

**已落地补充(2026-06-12,活动报名 / 我的活动 / 个人中心):** `onboarded` 概念与 `<login-sheet>` 全部移除。

- 报名页改为在资料卡上就地填写昵称/头像(本 ADR 决议第 3 条);`registration.create` 顺带把该资料持久化到 `users`(头像仅在是 cloud fileID 时写入,临时 URL 不落库),供下次预填与个人中心展示。
- `whoami` 返回 `users` 记录上的展示资料,不再按 `onboarded` 屏蔽;`users` domain(`onboard`/`offboard`)整体删除,「退出登录」UI 随之消亡。
- 我的活动 / 活动详情 / 发现页的「已登录才查我的报名」分支删除,恒按 OpenID 查询。
- 前端 `utils/auth.js`、`session.isLoggedIn`、`globalData.onboarded`、`store.getOnboarded` 全部删除;服务端 `requireOnboarded` 删除。
- 存量 `users` 文档上的 `onboarded` 字段成为无引用的遗留数据,不再读写。

**代价 / 注意:** 任何真正需要「用户主动提供微信资料」的展示场景(昵称、头像),要在该场景显式获取,不能再依赖一次性登录步骤写入的缓存值。

**已落地补充(2026-06-12,role 本地提示值):** 此前 role 完全不持久化,welcome 页的工作台入口要等 `whoami` 往返(api 云函数 cold start 时 1~3 秒以上)才出现。现把上次 `whoami` 返回的 role 写入本地 storage(`fl:role-hint`),启动时由 `session.hydrateRoleHint()` 预填 `globalData`,入口先按提示值显示,`whoami` 返回后以权威结果纠正。权衡:

- 这**不是**重新引入登录态或本地身份:提示值只影响 UI 先显示什么,身份与权限仍恒由服务端按 `ctx.OPENID` 解析,所有 admin 接口每次调用都校验 role。
- 最坏情形是已被降权的前管理员在 `whoami` 返回前短暂看到入口并点进工作台,其后续 admin 调用全部被服务端拒绝;反向(普通用户看到入口)不会发生,因为提示值只来自服务端的权威响应。
- 提示值仅由 `applyServerUser`(即权威响应)写入与纠正;`whoami` 网络失败时不清除,避免一次失败抹掉下次启动的快速显示。
