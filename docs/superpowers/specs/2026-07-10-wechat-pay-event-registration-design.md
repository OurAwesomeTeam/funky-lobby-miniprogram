# 活动报名接入微信支付 — 设计文档

日期：2026-07-10
状态：已经用户评审通过（brainstorming 流程）

## 1. 背景与目标

活动已有三态价格模型（`price` 展示串、`priceMode: free|paid|pwyc`、`priceAmount` 字符串），但支付从未接入，付费活动只展示价格文案（`docs/FEATURE_DESIGN.md:45`）。本设计让 `priceMode === 'paid'` 的活动在报名时必须完成微信支付；`free` 与 `pwyc` 活动的报名行为保持不变（PWYC 现场随意付）。

已确认的产品决定：

1. **商户号尚未开通**。先实现完整链路（下单、支付、回调、退款），用可切换的支付 provider 做测试；商户号开通并绑定后，改一处配置即启用真实支付。
2. **仅 `paid` 收费**。`free`、`pwyc` 不走订单。
3. **取消已付费报名时自动全额退款**。
4. **下单即占座 + 超时释放**。创建订单时就占一个名额（报名记录置 `pending`），15 分钟未支付自动释放，避免「付完发现满员」。

## 2. 技术选型

选 **云开发「云调用支付」**（`wx-server-sdk` 的 `cloudPay.unifiedOrder / queryOrder / refund / closeOrder`）：签名、证书、密钥全部由平台托管，支付结果回调投递到指定云函数，与本项目「`api` 网关 + 云开发」架构一致。

放弃的替代方案：

- **微信支付 API v3 直连**：要自管商户私钥、APIv3 密钥、平台证书，回调要自建 HTTPS 入口。对本项目是纯负担。
- **订单字段挂在 registration 文档上（不建 orders 集合）**：一次报名可能对应多次下单尝试，两个状态机搅在一起，退款与对账难做。

## 3. 数据模型

### 3.1 新集合 `orders`

客户端不直接读写（全部经云函数），ACL 设为仅管理端可读写；不会被客户端 watch，不触碰已知的 PRIVATE 规则连接问题。

| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | auto | |
| `_openid` | string | 下单用户 |
| `eventId` | string | → `events._id` |
| `regId` | string | → `registrations._id`（同事务创建的 pending 报名） |
| `outTradeNo` | string | 商户订单号，`FL` + 时间戳 + 随机段，全局唯一 |
| `amountFen` | int | 金额，单位分；服务端从 `event.priceAmount` 换算，绝不信任客户端 |
| `status` | string | `pending` / `paid` / `expired` / `cancelled` / `refunded` |
| `payment` | object | `unifiedOrder` 返回的小程序支付参数，15 分钟窗口内重入复用 |
| `transactionId` | string | 微信支付单号（支付成功后写入） |
| `provider` | string | `wxpay` / `mock`，记账用，标明这单走的哪个实现 |
| `createdAt` / `expireAt` / `paidAt` / `refundedAt` | date | `expireAt = createdAt + 15 分钟` |

订单状态机：

```
pending ──支付成功──▶ paid ──取消报名并退款成功──▶ refunded
   │
   ├─用户放弃支付──▶ cancelled
   └─超时清理────▶ expired
```

### 3.2 `registrations` 扩展

- `status` 增加一种取值 `pending`（现有 `active | cancelled`）。`pending` 占名额（`going` 计数已包含它），支付成功转 `active`。
- 新增字段 `orderId`（关联订单；免费报名没有该字段）。
- `isRegistered / listMine / listByEvent` 语义不变，仍只认 `active`。`going` 数字在 15 分钟支付窗口内可能包含未支付的占座，属预期行为。

### 3.3 集合登记

`ORDERS: 'orders'` 加入三处集合清单：`cloudfunctions/api/lib-schema.js`、`cloudfunctions/e2eTestHelper/index.js`、`cloudfunctions/seed` 的 COLLECTIONS。**云开发不会自动建集合**，两个环境都要手工创建（见第 8 节）。

## 4. 服务端

### 4.1 支付 provider 层 `cloudfunctions/api/lib-pay.js`

统一接口：`{ unifiedOrder, queryOrder, refund, closeOrder }`。

- **`wxpay`**：调 `cloudPay.*`。`subMchId` 放在配置里，当前留占位并注释「商户号开通后填写」。
- **`mock`**：不出网，直接在订单文档上模拟；`unifiedOrder` 返回带 `mock: true` 标记的假支付参数。
- **`disabled`**：`order.create` 返回 `pay_unavailable`；同时事件的 `payable` 计算字段为 false，客户端根本不会发起下单（见 5.1）。

按 envId 选择 provider（配置文件内映射）：

| 环境 | provider |
|---|---|
| `cloud1-d5gbek9nyfa557917`（e2e） | `mock` |
| `funky-lobby-release-env-d3a9637e`（发布） | 现在 `disabled`，商户号开通后改 `wxpay` |

这就是上线开关：release 在商户号开通前，付费活动的报名行为与今天完全一致（只展示价格）。

### 4.2 新 domain `order`（`cloudfunctions/api/domain-order.js`）

注册进 `index.js` 的 registry，`ORDER` 加入 `constants.js` 与 `utils/contract.js`（两文件保持逐字镜像）。

- **`create`**：
  1. 校验事件存在、`status === 'published'`、`priceMode === 'paid'`（否则 `not_payable`）、provider 非 disabled（否则 `pay_unavailable`）、金额可解析（否则 `invalid_price`）。
  2. 若该用户已有 `active` 报名 → `already_registered`。
  3. 先对该活动做惰性过期清理（见 4.5）。
  4. 若该用户已有未过期 `pending` 订单 → 直接返回该订单与其 `payment` 参数（重入复用）。
  5. 否则在**一个事务**里：容量检查（`full`）、`going` +1、写 `pending` 报名（含 `userSnapshot`）、写 `pending` 订单；事务外调 provider `unifiedOrder`，把 `payment` 参数存回订单再返回。`unifiedOrder` 失败则回滚（撤销订单与报名、`going` −1）并报错。
- **`confirmPaid`**：客户端支付完成后调用。服务端向 provider `queryOrder` 核实已支付，然后走幂等 finalize。不信任客户端「说自己付了」。
- **`mockPay`**：仅 provider 为 `mock` 时允许（否则 403），直接走 finalize。供 e2e 与开发模拟支付成功。
- **`cancel`**：用户放弃支付。校验订单属于本人且 `pending`，事务里订单 `cancelled`、报名 `cancelled`、`going` −1，再调 provider `closeOrder`（失败不影响本地状态，closeOrder 发现已支付时转 finalize）。

### 4.3 finalize（支付成功的唯一处理入口）

幂等函数，供 `confirmPaid`、`mockPay`、支付回调三个入口共用：

1. 订单已 `paid` → 直接返回成功（幂等）。
2. 订单 `pending` 且报名仍 `pending` → 事务里订单转 `paid`（写 `transactionId`、`paidAt`），报名转 `active`。
3. 订单 `pending` 但报名已被释放（过期清理与支付到账的竞态）→ 订单转 `paid` 后立即走退款流程，返回 `paid_but_released`，客户端提示「支付已退回，名额已被释放」。

### 4.4 支付回调

`unifiedOrder` 的 `functionName` 指向 `api` 自身。`index.js` 在 `{domain, action}` 分发之前识别回调报文（含 `outTradeNo` / `returnCode` 字段、无 `domain` 字段），路由到回调处理器：按 `outTradeNo` 找订单 → finalize → 按微信支付要求返回 `{ errcode: 0 }`。商户号开通前该路径不会被触发，但代码与幂等性先就位。

### 4.5 过期释放（惰性清理，不建定时触发器）

release 环境的云函数触发器现状为空，新建 cron 计费且需另行确认，本期不依赖。改为惰性清理：

- 触发点：`order.create`（下单前，清理同一活动）与 `event.get`（读详情时，清理该活动）。
- 动作：查该活动 `status === 'pending'` 且 `expireAt < now` 的订单，逐单事务处理：订单转 `expired`、报名转 `cancelled`、`going` −1；然后调 provider `closeOrder` 防迟到支付（wxpay 下 closeOrder 报「已支付」时转 finalize 走 4.3 第 3 条）。
- 竞态的最终处理：清理刚释放名额而支付恰好到账的情形，由 finalize 第 3 条自动退款处理。

### 4.6 退款（`registration.cancel` 扩展）

现有 `cancel` 逻辑前插入：报名记录带 `orderId` 且订单 `paid` 时，先调 provider `refund`（全额）：

- 退款成功 → 事务里报名 `cancelled`、`going` −1、订单转 `refunded`（写 `refundedAt`）。
- 退款失败 → 报名保持 `active`，返回 `refund_failed`，客户端提示稍后重试或联系主办方。

免费报名（无 `orderId`）走现有路径不变。

## 5. 客户端

### 5.1 `payable` 计算字段

`event.get` / `event.list` 返回值由服务端附加 `payable: boolean`（`priceMode === 'paid'` 且 provider 非 `disabled`）。客户端只看这个字段，不自己判断价格模式。

### 5.2 报名页 `pages/register/register.logic.js`

`confirm()` 分叉：

- `ev.payable === false` → 现有 `api.registerEvent` 路径，一行不改。
- `ev.payable === true` → 上传头像后调 `api.createOrder(eventId, { nickName, avatar })`：
  - 响应带 `mock: true` → 直接调 `api.mockPayOrder(orderId)` → 进现有 success 页。
  - 真实参数 → `wx.requestPayment(payment)`；成功 → `api.confirmOrderPaid(orderId)` → success 页；用户取消或失败 → `api.cancelOrder(orderId)` + toast「已取消支付」，留在报名页可重试。
- 付费活动按钮文案改为「支付并报名 ¥{{amount}}」。
- 错误码 → toast 映射沿用现有 catch 结构，新增 `invalid_price / not_payable / pay_unavailable / paid_but_released / refund_failed` 的中文文案。

### 5.3 详情页

付费活动的「取消报名」确认弹窗文案改为说明将自动全额退款（如「取消后票款将原路退回，确定取消？」）。

### 5.4 API 封装

`utils/api.js` 新增 `createOrder / confirmOrderPaid / mockPayOrder / cancelOrder`；`utils/contract.js` 与 `cloudfunctions/api/constants.js` 同步加 `ORDER` domain 与四个 action 名。

## 6. 错误处理汇总

| 错误码 | 场景 | 客户端表现 |
|---|---|---|
| `invalid_price` | `priceAmount` 解析失败（非正数、超两位小数、非数字） | toast「活动价格配置有误」 |
| `not_payable` | 对 free/pwyc 活动下单 | toast「该活动无需支付」 |
| `pay_unavailable` | provider disabled | 正常不可达（payable=false）；到达则 toast「支付暂不可用」 |
| `full` / `not_open` / `already_registered` | 沿用现有语义 | 沿用现有 toast |
| `paid_but_released` | 支付到账时名额已释放，已自动退款 | toast「名额已释放，票款将原路退回」 |
| `refund_failed` | 退款接口失败 | toast「退款失败，请稍后重试或联系主办方」 |

金额换算只在服务端一处实现：字符串 → 分，要求正数、最多两位小数，否则 `invalid_price`。

## 7. 测试

### 7.1 单元测试

- 金额换算边界：`'88'`、`'88.5'`、`'88.55'`、`'0'`、`'-1'`、`'abc'`、`''`、`'88.555'`。
- provider 按 envId 选择。
- finalize 状态机与过期清理的幂等性（状态转移抽成纯函数后测）。

### 7.2 e2e（mock provider，cloud1 环境）

新 BDD feature `docs/BDD/features/event-payment.feature`：

1. 付费活动报名 → mock 支付 → success 页 → 「我的活动」出现该活动；snapshot 断言订单 `paid`、报名 `active`、`going` +1。
2. 支付中取消 → 留在报名页；snapshot 断言订单 `cancelled`、无 pending 报名残留、`going` 回落。
3. 取消已付费报名 → snapshot 断言订单 `refunded`、报名 `cancelled`、名额释放。
4. 过期订单被惰性清理：e2eTestHelper 把 pending 订单的 `expireAt` 改到过去，再触发 `order.create` 或 `event.get`，断言名额释放、订单 `expired`。

`e2eTestHelper` 的 reset/snapshot 纳入 `orders` 集合，补一个 `priceMode: 'paid'` 的活动夹具，并加「篡改订单 `expireAt`」的辅助 action。

### 7.3 回归

现有免费活动报名 e2e 套件必须原样通过，证明未付费路径零改动。

## 8. 部署与上线清单

**本期部署**（改了云函数必须重新部署才生效）：

1. 两个环境各手工创建 `orders` 集合（ACL 仅管理端）。
2. `api` 部署到 release（CloudBase MCP）与 cloud1（tcb，按 CLAUDE.md 的临时 cloudbaserc 流程）。
3. `e2eTestHelper` 部署到 cloud1。
4. 跑 `npm run test:e2e`（至少 events 相关套件 + 新 payment 套件）。

**商户号开通后的启用步骤**（另行执行，不在本期）：

1. 公众平台「功能 - 微信支付」绑定商户号（需企业主体）。
2. 云开发控制台完成微信支付授权/关联。
3. `lib-pay` 配置里填入 `subMchId`，release 的 provider 由 `disabled` 改为 `wxpay`。
4. 重新部署 `api` 到 release。
5. 真机验证一笔真实支付与一笔退款（小额活动）。
6. 确认商户号具备退款权限且余额充足（退款从商户余额扣）。

## 9. 范围外（YAGNI）

- PWYC 自选金额支付、免费活动 0 元订单。
- 待支付订单在「我的活动」里展示与续付入口（放弃支付即释放，崩溃场景靠惰性清理）。
- 管理端订单列表/对账界面。
- 定时触发器清理（惰性清理已覆盖；将来若建 keepWarm 触发器可顺带挂上）。
- 多人票、优惠码、部分退款。
