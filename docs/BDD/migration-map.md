# e2e 迁移映射：旧 run.js 用例 → Gherkin 场景

> 2026-06 的 Jest + Gherkin 重构：`tests/e2e/run.js`（自研 runner）退役，
> 所有 e2e 由 `docs/BDD/features/*.feature` 驱动（Jest binder 见 `tests/e2e/gherkin/`）。
> 本表记录旧用例的断言落点，以及迁移中对规格文本的修正。

## 旧用例 → 场景落点

| 旧 run.js 用例 | 承接的 Gherkin 场景（feature 文件） |
|---|---|
| 活动 CRUD | 部分由「有一个活动的日期恰好等于当前时间」走管理端编辑页创建（event-time-model）；管理端进入编辑由 admin-workbench / admin-event-list 的「进入活动编辑」覆盖。完整 CRUD 场景未在原规格中，删除路径由 admin-edit 的发布/删除按钮在上述场景中间接覆盖 |
| 收藏、报名与撤销 | event-favorites「切换收藏/持久化/相互独立」、event-registration 全部场景、event-detail「取消已报名活动」 |
| 过往活动页 | my-events「过往活动子列表」「过往活动为空」 |
| 详情页取消报名 | event-detail「取消已报名活动」（含 going 回退、active 记录清除断言） |
| 个人中心统计区 | profile「资料与统计」「从统计/账户行进入对应子列表」 |
| 心动资料 CRUD | heart-my-profile 两场景、heart-edit「保存与取消」 |
| 个人中心心动入口显隐 | 已随产品改版移除入口；不再保留代码态回归断言（个人中心可见内容由 profile 场景与视觉基线覆盖） |
| 心动候选可见性 | heart-swipe「候选可见性遵循双向匹配且排除隐藏与草稿」（含 403 断言，新固化场景） |
| 心动空 deck 实时补卡 | heart-swipe「空牌组收到资料更新后实时补卡」（新固化场景） |
| 心动资料门禁 | tab-navigation「点击心动 Tab 时按是否已有资料分流」、heart-onboarding「首次进入展示介绍页」 |
| 喜欢、跳过、屏蔽与互相心动 | heart-swipe「用按钮点赞或跳过」、heart-match 规则三场景（含 attitudes 纯净性断言）、heart-candidate「取消点赞/屏蔽二次确认」、heart-likes「我的 Match」 |
| 管理员心动管理可见互相心动 | admin-heart「互相心动明细」「概览指标」 |
| 通过子导航打开我的心动 | （2026-07 设计更新:心动子导航删除,入口迁至个人中心;heart-subnav.feature 随之删除）heart-my-profile「进入编辑资料」、heart-edit「保存与取消」（smoking 行即时显示的细粒度断言放宽为保存往返） |
| ui·心动按钮行布局 | ui-invariants「心动按钮行布局（等宽不重叠）」 |
| ui·UI 不被系统区域遮挡 | ui-invariants「UI 不被系统区域遮挡」 |
| visual-regression 快照 | visual-regression.feature（14 屏，场景大纲） |
| design-baseline 对比 | design-baseline.feature（20 屏 × 4 种子组，场景大纲） |
| flows 导航流（自动生成） | flows.feature（由 `npm run gen:features:flows` 从 `tests/e2e/flows.js` SPECS 生成，含漂移检查） |

## 迁移中的规格修正（原文 → 修正，含理由）

1. **event-time-model / my-events**：Screenplay Salon 日期 `2026-05-15` → `2026-05-08`（设计原型与种子数据均为 05-08，规格笔误）。
2. **entry-login·欢迎页的三个入口**：「我打开小程序且尚未登录」→「我以管理员身份打开小程序」（Staff Entrance 仅 `canAdmin` 可见；身份模型为 OpenID，无登录概念，见 ADR 0001）。
3. **entry-login·订座二维码**：「扫描跳转美团」→ 展示层断言（扫码行为发生在微信扫码器，自动化不可达；e2e 种子补了非空 `booking.qrImage`）。
4. **profile·统计大纲**：补 Given「我打开“个人中心”」（原文依赖上一场景遗留状态）。
5. **event-detail**：Screenplay Salon「已结束/禁用」例子行与「过去活动不可报名」→ `@spec-gap`（详情页没有“已结束”禁用态，仅 报名/取消报名 两分支）。
6. **my-events·过往子列表**：「卡片右下角应显示 “已结束”」→「已报名的过往活动保留 “已报名”，仅收藏未报名的显示 “已结束”」（与设计基线 my-events-past 的实际渲染一致，原文以偏概全）。
7. **admin-event-list·列表为空**：占位文本 `<中文>` 具体化为「草稿」。
8. **admin-heart·概览指标 / 隐藏提醒条**：原型示意数字（5 / 2 隐藏 / 3 可见、今日心动/互相心动标签）→ 与云端实际数据一致 + 实现标签（Likes 当前有效喜欢 / Matches 明细）。
9. **admin-heart·公开资料时清除隐藏原因**：`@spec-gap`（管理端走 `heartProfile.adminUpdate`，不清 flag；用户自助 `setVisibility` 才清）。
10. **admin-heart·互相心动明细**：补 Given「已存在一对互相心动」。
11. **heart-swipe·背景**：「候选人依次为 小柚、Kai 凯、Mu 木子」→「候选牌组应包含 小柚、Daisy 戴茜、Mu 木子」（Kai 是当前用户本人；牌组洗牌不约定顺序）。
12. **heart-browse·网格**：同上的候选名修正。（2026-07 设计更新:发现平铺页删除,heart-browse.feature 随之删除）
13. **heart-match·先点赞的一方也同步收到弹层**：`@spec-gap`（产品没有让先点赞方被动收到弹层的机制——心动会话仅监听 heartProfiles，showMatchCelebration 只由本人点赞触发，无 attitudes 推送路径）。场景本身可自动化（测试用户反串先点赞方 + `e2eTestHelper.seedIncomingLike` 模拟对方回赞），推送实现后摘标签即可执行；**已实现部分由新增场景「先点赞的一方在对方回赞后看到 Match 结果」自动化覆盖**（我的 Match 出现对方、赞过谁移除等待项）。
14. **heart-match·非划卡页触发的 Match 弹层**（大纲 3 行）：`@spec-gap`（“返回上一页”按钮与非划卡页触发路径未实现）。
15. **heart-likes**：示意数字 14 / 2 → 与云端实际数据一致。
16. **heart-onboarding·选填曝光权重**：「每填一项提升曝光权重」→「还有三步选填资料可继续完善」（权重无可观测 UI）。
17. **heart-candidate·未配对动作**：「应返回划卡牌组」→「应返回来源页」（重设计后候选页从列表进入，动作后 navigateBack）。
18. **heart-onboarding / heart-my-profile·介绍页断言**：「含玩法步骤（点赞 / 互相 / 开始）」→「含品牌文案与创建入口」（2026-07 设计更新：Screen 05·0 介绍页从「hero + 三步玩法列表」改为全屏照片沉浸式，玩法步骤不再渲染，改断言品牌文案与 CTA。同月文案再更新：CTA 改「解锁！寻找你的约会对象」，规格措辞随之改为「创建入口」，不再引用按钮字面，避免文案微调牵动规格）。

## 跳过项盘点（运行时全部显式可见）

> 2026-06-10 第二阶段：当初的 7 个 @spec-gap 已全部实现为产品行为并解除跳过——
> 详情页“已结束”禁用态（pages/detail 第三分支 + goRegister 守卫）、非划卡页 Match
> 弹层“返回上一页”（pendingMatch 携带来源 + 弹层次按钮/子导航按来源切换，对齐
> 设计原型 heart-lobby.jsx）、管理端公开清除隐藏原因（api heartProfile.adminUpdate
> 对齐 setVisibility 语义）、先点赞方被动收到 Match 弹层（attitudes watch）。
>
> 同日收尾：Match 庆祝弹层统一为单一通知机制——先点/后点双方都经
> `checkIncomingMatch`（互相列表出现新成员）弹层，触发时机为 attitudes watch 推送 /
> 进入划卡视图 / 本人点赞响应促发；点赞响应直弹路径已删除。两个配套要点：
> ① attitudes watch 查询必须自限定为 `{toOpenid: 我, attitude: 'like'}`（CloudBase
> 自定义安全规则要求客户端查询条件可被读规则覆盖，裸查询被拒后的重试循环还会
> 干扰共享 realtime 连接，曾连带弄死 heartProfiles watch）；② 庆祝接管层显示期间
> 后台 deck 渲染不得清 matchCelebrating（activate 的并发加载曾把刚弹出的层关掉）。

- `@skip`（1）：
  - flows「报名→成功」——e2e 云环境报名 `db.runTransaction` 既有挂起问题（独立跟踪）。
- `@spec-gap`（0）/ `@manual`（0）。
