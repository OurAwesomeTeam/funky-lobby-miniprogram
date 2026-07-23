# 3. 活动生命周期由日期派生，废除手动「标记结束」

- **Status**: Accepted
- **Date**: 2026-07-10
- **Scope**: 活动（`events` 集合）的 draft / published / completed 状态

## Context

此前是双轨制：`events.status` 持久化存储，管理员经 publish / unpublish / complete 三个动作手动流转；用户端列表只拉取 `status='published'`。两个事实来源（存储的 status 与活动日期）会打架，且已产生真实缺陷：

- 活动日已过、但没人手动 complete 的活动，仍带「立即报名」出现在发现页；
- 被手动标记 completed 的活动从用户端整个消失，而产品期望它归入「过往活动」仍可见。

设计稿（2026-07 版 data.js 的 FL_eventStatus）明确「状态完全由日期派生，替代任何手工 status 字段——一个活动只属于一个桶，只由日期决定」。

## Decision

1. **completed 是派生状态，不是存储字段。** 活动日在「今天」之前即已结束（活动日当天仍算即将到来）；判断一律读 `config.TEST_NOW` 感知的「今天」（e2e 固定时间纪律）。
2. **废除手动 complete 动作**（`domain-event.js` 的 statusTransition('completed') 及管理端对应入口）。draft / published 仍由管理员手动控制（publish / unpublish 不动）；想让活动提前从用户端消失，用 unpublish。
3. **用户端查询从「只拉 published」改为「拉非 draft、按日期分桶」**：已结束活动不再从用户端消失，而是归入「过往活动」。
4. **存量数据不迁移。** 线上已有的 `status='completed'` 文档按遗留数据处理：读出口把它视同「日期已过」。

## 2026-07-15 审查修正(对第 3 条的两点收紧)

- **用户端列表进一步收紧为「未过期的非草稿」**:过往活动经「我的活动/收藏」的按 id
  读取路径可见,不依赖本列表;若历史活动长期留在列表查询里,非草稿文档只增不减,
  迟早把未来场次挤出 limit 截断。
- **必须留在服务端的日期判断经 `settings/testTime` 获得可固定的「今天」**:报名拦截
  (已结束活动直调云函数也不可报名)与上述列表过滤在服务端执行,e2e 环境由种子写入
  `settings/testTime.now = 2026-06-01`(与客户端 config.TEST_NOW 同值),生产环境无
  该文档、回落真实时钟(Asia/Shanghai)。展示层的过去/未来分桶仍全部在客户端做。

## Consequences

- 发现页 / 过往列表永不打架：一个活动恰好在一个桶里。
- 管理端失去「提前结束当天活动」的手段（可接受：改日期或 unpublish 覆盖该需求）。
- 涉及云函数查询语义，改动须部署 release 与 cloud1 两个环境；管理端 statusOf、admin-events 列表筛选随之改读派生状态。

## Alternatives considered

- **保留双轨（status 与日期任一满足即算结束）**：否决——两个事实来源的分歧窗口仍在（未 complete 的过期活动、completed 的可见性），修的是症状不是原因。
- **保留手动 complete 作为运营动作**：否决——它存在的唯一效果就是制造与日期的分歧。
