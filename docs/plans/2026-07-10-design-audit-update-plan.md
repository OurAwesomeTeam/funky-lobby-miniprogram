# Funky Lobby 设计稿 ↔ 小程序实现 差异审计与更新计划（决议定稿）

日期：2026-07-10。比对三方：claude.ai/design 云端项目最新文件、2026-06-12 本地设计基线（`.design-ref/project`）、小程序实现（main @ bf61c4d）。9 个领域分组并行审计 + 人工复核；随后经逐题盘问敲定全部决策（本文即定稿，取代此前的「待决策」版本）。

## 决议总表（2026-07-10 盘问敲定）

| # | 议题 | 决议 |
|---|---|---|
| 1 | 范围 | 四条主线全部采纳（邀约、心动并入个人中心、时间模型、管理后台） |
| 2 | 活动生命周期 | 纯日期推导，废除手动 complete；publish/unpublish 保留；存量 completed 视同"日期已过"（ADR 0003；2026-07-15 审查修正：用户列表收紧为「未过期非草稿」+ 服务端报名日期闸门，经 settings/testTime 在 e2e 固定「今天」） |
| 3 | 焦点卡门牌 | 「№ 房号」元素整个删除，实现不做、设计稿同删 |
| 4 | candidate 屏 | 云端版式判为意外回退；实现保持全屏形态（CONTEXT.md 既定）；只吸收 matched 底栏「返回 + 邀请约会/查看约会」双 pill |
| 5 | 心动浏览/活动页 | 旧平铺浏览页删除（含 BDD 更新）；专门活动页不做（设计里亦无入口）；**事件模型不加 heart 标志——约会时所有活动可选** |
| 6 | 活动卡头像堆 | 只显示已 Match 的人（隐私边界：赞过未回应者的行程不披露）；「+N」只数 match |
| 7 | 抵扣券 | 最小实体：约成时服务端发券，金额随出镜；无卡包页，「查看约会」的约成态即查看/核销界面；「已存入卡包」文案两侧改掉 |
| 8 | 出镜选择 | 每人各选一次，券额各自独立；invite 文档按参与方各存 onCamera 与券额 |
| 9 | 邀约状态机 | pending → confirmed / declined / withdrawn / replaced；**无 expiresAt**——持续有效直到撤回或候选活动全部过期（读取时按日期派生，部分过期则剩余场次仍可确认）；snoozed 是收到方标记（snoozedAt，存服务端）非生命周期状态；换提议置 replaced 并反向新建（counterOf 保留历史）；**同一对人同时只允许一条 pending** |
| 10 | 通知 | 订阅消息不做；**站内启动检查做两类**：收到方有待回应（含 snoozed）→ 弹 respond；发出方邀约已确认且未看过（confirmedSeenAt 空）→ 弹约成页（出镜选择发生于此）；多条可弹项改开邀请列表；婉拒不弹、列表 badge 呈现；「并通知你」文案两侧删 |
| 11 | 报名页邀请同行 | 同一 invite 实体（eventIds=[当前场]）；「仅发送邀请」=不报名、TA 确认后双方自动报名（服务端对已报名者去重）；已有 pending 邀约的 Match 行禁用 |
| 12 | 星座 | **保留展示**（设计侧误删）；实现不动，设计稿恢复三处 meta 行星座及数据来源 |
| 13 | 曝光权重 | 文案删除（不做机制也不软化）：heart-wizard 两处、heart-edit 一处；设计稿图例与规格同删 |
| 14 | 管理端 Likes 指标 | 采纳「今日心动」（按 Asia/Shanghai 历法日；attitudes 时间戳是真实时间，e2e 种子当天写入，故用真实时钟而非 TEST_NOW——实现修正）；同步 admin-heart.feature |
| 15 | 操作日志 | 不做；设计稿删掉那句承诺 |
| 16 | 夹具同步 | 同步四处漂移（Screenplay Salon 5/15、删 funky-open-night、Disco registered、加五场心动周常活动），时机提前到 Phase 3 开工前；e2eTestHelper 重部署 cloud1、相关 feature 断言与基线更新 |

## 分阶段实施计划（依决议修订）

**Phase 1 —— 无依赖的 UI 跟进（约 1–2 天）**
1. 发现页按日期过滤（utils/events-store.js / discover.js，读 config.TEST_NOW）。
2. 卡片「已结束」优先级高于「已报名」+ dot 圆点（event-card.wxml、app.wxss）；同步 my-events.feature 断言，基线重录。
3. 详情页 schedule 为空时整块隐藏（detail.wxml 加 wx:if）。
4. 发现页 chips 只按 category 生成 + 选中失效回退「全部」（discover.js buildFilters/refresh）。
5. fl-section__title 22px→18px/字重 500（app.wxss:259），改后核对设计基线。
6. admin 工作台改版：Command Desk hero + 日期标签（读 TEST_NOW）、全宽新建 CTA、顶栏「+」移除、「Today · 今日数据」小节标题、Up Next 焦点卡（**无门牌元素**）。
7. 报名票面单列、只留姓名。
8. 活动生命周期改纯日期推导（决议 2）：废除 complete 动作、用户端拉非 draft 并按日期分桶（domain-event.js、events-store.js、myEvents.js、admin 端 statusOf）；云函数部署两个环境。

**Phase 2 —— 个人中心整合与管理端心动详情（约 2–3 天）**
1. 个人中心加「Heart Lobby · 心动」区块（心动资料 / 我的点赞两行入口，副题计数走既有接口）+ 统计组布局 1fr 1fr（Invites 组在 Phase 3 接数据，先占位或后加）。
2. 五个心动子页 tabbar 归属 heart→profile、顶部返回键、标题改「心动资料 / 我的点赞」。
3. 删心动 sub-nav（组件四件套、四处引用、样式、heart-subnav/ui-invariants/flows 断言）。**顺序：先 1 后 3**。
4. 删旧平铺浏览页 pages/heart-discover（决议 5；heart-browse.feature、深链守卫断言更新）。
5. admin 心动资料详情页改版：状态条 + 头像 hero + About + 可见性操作卡 + TabBar；删手机号格、加性别格；复用 styles/screens.wxss 294-322 遗留样式；同步 admin.steps.js 断言。**不写操作日志**（决议 15）。
6. 管理端 Likes 指标改「今日心动」（决议 14）：服务端按 attitudes 当日更新计数，读 TEST_NOW；admin-heart.feature 同步。
7. match-takeover 按钮基类 gap 与样式簇准备（--date 变体随 Phase 3 启用）。

**Phase 3 —— 邀约完整流程（约 1–1.5 周）**

前置：夹具同步（决议 16）——种子四处漂移一次付清，e2eTestHelper 重部署 cloud1，相关 feature 与基线更新。

1. 服务端 domain-invite（决议 9/10/11 语义）：invites 集合（fromProfileId/toProfileId/eventIds[1..3]/message/createdAt/status/confirmedEventId/confirmedBy/camera{profileId:{onCamera,voucherAmount}}/counterOf/snoozedAt/confirmedSeenAt）；actions：create（校验一对一 pending 唯一）、listMine（双向、过期按日期派生）、withdraw、decline、confirm（校验场次未过期；服务端事务：双方报名去重补齐 + 发券 + 置 confirmed）、counter（置 replaced + 反向新建）、snooze、markConfirmedSeen、setCamera。抵扣券最小实体（决议 7）。集合在 release 配 CUSTOM 读规则或仅云函数读写；部署两个环境。
2. date-overlay 组件四态（pick/sent/respond/done）；done 态含出镜必选（每人各选一次）与券卡（文案不提卡包）。
3. 邀请列表页 pages/heart-invites（三处注册：app.json + OVERLAY_ROUTES + gen:overlays）；点行直接全屏开对应邀约，关闭/婉拒/稍后回应返回列表。
4. 入口：match-takeover 按钮组改「去约会（主）/ 查看 TA 的资料 / 返回上一页」；资料页 matched 底栏双 pill「返回 + 邀请约会/查看约会」（fl-heart-pill--back 样式）；个人中心 Invites 统计组接数据。
5. 启动检查（决议 10）：一次查询两类可弹项（待回应含 snoozed / 已确认未看过），单条直开 overlay、多条开邀请列表。
6. 报名页「邀请同行」多选块 + 纵向双按钮 CTA（决议 11）；已有 pending 的行禁用。
7. BDD：新增 heart-date-invites.feature（先补 Gherkin 场景再实现）；e2e 全链验证。

**Phase 4 —— 基线与设计稿同步（约 1 天）**
1. 设计稿回改批次（经 DesignSync，见下）。
2. .design-ref 基线重同步、设计基线 PNG 重渲染、视觉基线逐张核对。
3. 请设计方把 specs/funky-lobby.feature 更新到与 JSX 及本决议一致。

## 设计稿回改批次（第 1–9 项已于 2026-07-10 提交到云端设计项目并逐文件哈希验证；第 10 项留给设计侧）

1. admin.jsx：焦点卡删「№ {room}」元素（决议 3）；data.js 夹具的 room 字段一并清理。
2. heart-candidate.jsx：恢复 07/07b 全屏形态版本（以 2026-06-12 基线为准）或标注废弃（决议 4）；Key Info 删「性取向 · Orientation」行（PR #28 同步）。
3. heart-lobby.jsx：划卡卡片删「想认识」（fl-heart-card__seek，PR #28 同步）；删 48h 注释（决议 9）；sent 态「并通知你」删（决议 10）；done 态「已存入卡包」改为不涉卡包的说法（决议 7）。
4. common.jsx / discover.jsx：FL_HeartAvas 删「赞过的人」档、「+N」只数 match（决议 6）。
5. heart-profile.jsx + data.js：恢复三处 meta 行星座展示及数据来源（决议 12）。
6. heart-profile-edit.jsx：删「填得越多，曝光越靠前」图例句（决议 13）。
7. admin-heart.jsx：删「每次切换都会记录在『操作日志』」句（决议 15）。
8. profile.jsx：删 Sign Out（ADR 0001，实现无登录概念）。
9. heart-profile-edit.jsx：手机验证从短信验证码改微信手机号授权表述（与实现一致）。
10. specs/funky-lobby.feature：按以上决议与 JSX 现状重写矛盾场景（也可留给设计方）。

## 贯穿的工程纪律

云函数改动部署两个环境；新集合手动创建并配读规则；新页面三处注册；日期逻辑读 config.TEST_NOW；组件 wxss 只用 class 选择器；用户上传图用 `<image>` + withPhotoUrls；视觉基线更新逐张核对 PNG diff。
