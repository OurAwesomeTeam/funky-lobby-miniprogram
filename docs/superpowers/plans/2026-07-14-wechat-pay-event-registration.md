# 活动报名接入微信支付 — 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `priceMode === 'paid'` 的活动在报名时必须通过微信支付完成缴费；下单即占座（15 分钟超时释放）、取消自动全额退款；free/pwyc 报名路径零改动。

**Architecture:** 云开发「云调用支付」（`cloudPay.*`）+ 支付 provider seam（`wxpay`/`mock`/`disabled`，按 envId 选择）+ 新 `orders` 集合 + `registrations` 增加 `pending` 状态占座 + 惰性过期清理（挂在 `order.create` 与 `event.get` 上，不建定时触发器）。支付成功的唯一处理入口是幂等的 `finalizeOrder`，回调/客户端确认/mock 三个入口共用。设计文档：`docs/superpowers/specs/2026-07-10-wechat-pay-event-registration-design.md`。

**Tech Stack:** 微信小程序原生 + CloudBase 云函数（`api` 网关，`{domain, action}` 分发）+ wx-server-sdk 云调用支付；单元测试是裸 node 脚本（`tests/unit/*.test.js`，非 jest）经 `lib-db` seam 注入内存假数据库；e2e 是 Jest+Gherkin（`docs/BDD/features` 驱动，cloud1 环境）。

## Global Constraints

- **镜像纪律**：`cloudfunctions/api/constants.js` 与 `utils/contract.js` 自 `const DOMAINS` 起逐字一致（头部注释各表身份，允许不同）。
- **云函数文件必须扁平**（`lib-*` / `domain-*` 前缀，不建子目录）：微信 CLI 云端部署不递归子目录。
- **集合句柄在调用时获取**（`() => db.collection(...)`），不得在模块顶层持有——lib-db 的 adapter 注入依赖这一点。
- **金额单位是分（int）**，只在服务端由 `event.priceAmount`（字符串，单位元）换算，绝不信任客户端传入金额。
- **支付窗口 15 分钟**（`ORDER_TTL_MS = 15 * 60 * 1000`）。
- **环境 → provider**：`cloud1-d5gbek9nyfa557917` → `mock`；`funky-lobby-release-env-d3a9637e` → `disabled`（商户号开通后改 `wxpay`）；未知环境 → `disabled`。
- **单元测试是裸 node 脚本**，用文件内局部 `test()` 帮手，经 `npm run test:unit` 的命令链执行；绝不能被 jest 抓到。
- **改了云函数必须重新部署对应环境才生效**（cloud1 走 tcb 临时 cloudbaserc 流程，release 走 CloudBase MCP，见项目 CLAUDE.md）。
- 中文文案遵守 plain-chinese 规范；技术术语默认英文。
- 每个任务完成即 commit；commit message 末尾带 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`。
- 工作目录（worktree）：`/Users/chengdagong/Documents/Projects/funky-lobby-miniprogram/.claude/worktrees/wechat-payment-event-registration-cc5433`，所有编辑用该绝对路径。

---

### Task 1: 契约与 schema 常量（ORDER domain、ORDERS 集合、cloudPay 出口）

**Files:**
- Modify: `cloudfunctions/api/constants.js`
- Modify: `utils/contract.js`
- Modify: `cloudfunctions/api/lib-schema.js`
- Modify: `cloudfunctions/api/lib-db.js`
- Modify: `cloudfunctions/seed/index.js:12`
- Modify: `package.json:6`（test:unit 链）
- Test: `tests/unit/payment.test.js`（新建，本任务起逐任务扩充）

**Interfaces:**
- Produces: `DOMAINS.ORDER === 'order'`、`DOMAIN_OF.order === 'order'`（两镜像）；`COLLECTIONS.ORDERS === 'orders'`；`lib-db` 的 `cloud.cloudPay` getter（转发 `wx-server-sdk` 的 `cloudPay`，可被 `setCloud` 注入替代）。
- Consumes: 现有 `lib-db` 的 adapter seam 与 `tests/unit/helpers/fake-db.js`。

- [ ] **Step 1: 写失败的测试**

新建 `tests/unit/payment.test.js`：

```js
// 支付链路的单元测试:契约镜像、金额换算、provider 选择、订单状态机与各域动作。
// 经 lib-db 的数据访问 seam 注入内存假数据库(tests/unit/helpers/fake-db.js)。
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const libDb = require(path.join(ROOT, 'cloudfunctions/api/lib-db.js'));
const { createFakeDb, createFakeCloud } = require('./helpers/fake-db.js');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

const E2E_ENV = 'cloud1-d5gbek9nyfa557917';
const RELEASE_ENV = 'funky-lobby-release-env-d3a9637e';

// 注入假 adapter;env 决定 lib-pay 的 provider 选择。
function useDb(db, env) {
  libDb.setDatabase(db);
  libDb.setCloud(createFakeCloud({
    getWXContext: () => ({ OPENID: 'fake-openid', ENV: env || E2E_ENV }),
  }));
  return db;
}

async function testContractMirror() {
  const a = fs.readFileSync(path.join(ROOT, 'cloudfunctions/api/constants.js'), 'utf8');
  const b = fs.readFileSync(path.join(ROOT, 'utils/contract.js'), 'utf8');
  // 头部注释各表身份,允许不同;自 DOMAINS 起必须逐字一致。
  const from = (s) => s.slice(s.indexOf('const DOMAINS'));
  assert.strictEqual(from(a), from(b), 'constants.js 与 contract.js 自 DOMAINS 起必须逐字一致');
  const { DOMAINS, DOMAIN_OF } = require(path.join(ROOT, 'cloudfunctions/api/constants.js'));
  assert.strictEqual(DOMAINS.ORDER, 'order');
  assert.strictEqual(DOMAIN_OF.order, 'order');
  const { COLLECTIONS } = require(path.join(ROOT, 'cloudfunctions/api/lib-schema.js'));
  assert.strictEqual(COLLECTIONS.ORDERS, 'orders');
}

(async () => {
  await test('契约镜像一致且含 ORDER domain 与 orders 集合', testContractMirror);
  console.log('\npayment: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
```

- [ ] **Step 2: 运行确认失败**

Run: `node tests/unit/payment.test.js`
Expected: FAIL（`DOMAINS.ORDER` 为 undefined 的断言差异）

- [ ] **Step 3: 最小实现**

`cloudfunctions/api/constants.js` 的 `DOMAINS` 增加一行（放 `REGISTRATION` 之后），`DOMAIN_OF` 增加一行：

```js
const DOMAINS = {
  WHOAMI: 'whoami',
  USERS: 'users',
  EVENT: 'event',
  HEART: 'heart',
  LIKE: 'like',
  REGISTRATION: 'registration',
  ORDER: 'order',
};
```

```js
const DOMAIN_OF = {
  whoami: DOMAINS.WHOAMI,
  users: DOMAINS.USERS,
  event: DOMAINS.EVENT,
  heartProfile: DOMAINS.HEART,
  like: DOMAINS.LIKE,
  registration: DOMAINS.REGISTRATION,
  order: DOMAINS.ORDER,
};
```

`utils/contract.js` 做完全相同的两处修改（保持自 `const DOMAINS` 起逐字一致）。

`cloudfunctions/api/lib-schema.js` 的 `COLLECTIONS` 增加：

```js
const COLLECTIONS = {
  USERS: 'users',
  EVENTS: 'events',
  REGISTRATIONS: 'registrations',
  ORDERS: 'orders',
  SETTINGS: 'settings',
  HEART_PROFILES: 'heartProfiles',
  ATTITUDES: 'attitudes',
};
```

`cloudfunctions/api/lib-db.js` 的 `cloud` 对象在 `openapi` getter 后增加（同样按调用时机转发，供 lib-pay 的 wxpay provider 使用、供测试注入）：

```js
  // 微信支付云调用(unifiedOrder/queryOrder/refund/closeOrder)。getter 同 openapi:
  // 生产 adapter 懒初始化,测试 adapter 可经 setCloud({ cloudPay: ... }) 注入。
  get cloudPay() { return currentCloud().cloudPay; },
```

`cloudfunctions/seed/index.js:12` 的集合清单加 `'orders'`：

```js
const COLLECTIONS = ['users', 'events', 'registrations', 'orders', 'heartProfiles', 'attitudes', 'settings'];
```

`package.json` 的 `test:unit` 命令链末尾追加 `&& node tests/unit/payment.test.js`。

- [ ] **Step 4: 运行确认通过**

Run: `node tests/unit/payment.test.js`
Expected: `✓ 契约镜像一致且含 ORDER domain 与 orders 集合` / `payment: 1 passed`

- [ ] **Step 5: Commit**

```bash
git add cloudfunctions/api/constants.js utils/contract.js cloudfunctions/api/lib-schema.js cloudfunctions/api/lib-db.js cloudfunctions/seed/index.js package.json tests/unit/payment.test.js
git commit -m "feat(order): 网关契约与 schema 增加 order domain 与 orders 集合

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 2: lib-pay — 金额换算与支付 provider seam

**Files:**
- Create: `cloudfunctions/api/lib-pay.js`
- Test: `tests/unit/payment.test.js`（追加）

**Interfaces:**
- Produces: `toFen(priceAmount: string) => int|null`（正数、最多两位小数，否则 null）；`getProvider() => { name, unifiedOrder(order, ev), queryOrder(order), refund(order), closeOrder(order) } | null`（disabled 环境返回 null）。`unifiedOrder` resolve `{ payment }`；`queryOrder` resolve `{ paid: boolean, transactionId: string }`；`refund` resolve boolean。
- Consumes: `lib-db` 的 `cloud`（`getWXContext().ENV`、`cloudPay`）。

- [ ] **Step 1: 写失败的测试**（`payment.test.js` 追加函数与 runner 两行）

```js
async function testToFen() {
  const pay = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  assert.strictEqual(pay.toFen('88'), 8800);
  assert.strictEqual(pay.toFen('88.5'), 8850);
  assert.strictEqual(pay.toFen('88.55'), 8855);
  assert.strictEqual(pay.toFen('0'), null);
  assert.strictEqual(pay.toFen('-1'), null);
  assert.strictEqual(pay.toFen('abc'), null);
  assert.strictEqual(pay.toFen(''), null);
  assert.strictEqual(pay.toFen('88.555'), null);
  assert.strictEqual(pay.toFen(null), null);
}

async function testProviderByEnv() {
  const pay = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  useDb(createFakeDb({}), E2E_ENV);
  assert.strictEqual(pay.getProvider().name, 'mock');
  useDb(createFakeDb({}), RELEASE_ENV);
  assert.strictEqual(pay.getProvider(), null, 'release 商户号开通前 provider 应为 disabled(null)');
  useDb(createFakeDb({}), 'unknown-env');
  assert.strictEqual(pay.getProvider(), null, '未知环境必须视为 disabled');
}
```

runner 里追加：

```js
  await test('金额换算:元字符串→分,非法输入返回 null', testToFen);
  await test('provider 按环境选择:cloud1=mock,release/未知=disabled', testProviderByEnv);
```

- [ ] **Step 2: 运行确认失败**

Run: `node tests/unit/payment.test.js`
Expected: FAIL with `Cannot find module '.../lib-pay.js'`

- [ ] **Step 3: 实现 `cloudfunctions/api/lib-pay.js`**

```js
// 支付 provider seam — 微信支付「云调用」的统一出入口。三种 provider:
//   wxpay    真实支付(cloudPay 云调用),商户号开通并绑定后才可用
//   mock     e2e/开发环境的内存模拟,不出网
//   disabled 未开通支付的环境:事件的 payable 恒为 false,order.create 直接拒绝
// 按运行环境(getWXContext().ENV)选择;把 release 切到真实支付只改 PROVIDER_BY_ENV
// 一行 + 填 SUB_MCH_ID,再重新部署。
const { cloud } = require('./lib-db');

// 商户号开通后填写(公众平台绑定的微信支付子商户号)。
const SUB_MCH_ID = '';

const PROVIDER_BY_ENV = {
  'cloud1-d5gbek9nyfa557917': 'mock', // e2e 测试环境
  'funky-lobby-release-env-d3a9637e': 'disabled', // 商户号开通后改 'wxpay'
};

// priceAmount 字符串(元)→ 分。要求正数、最多两位小数;不合法返回 null。
function toFen(priceAmount) {
  const s = String(priceAmount == null ? '' : priceAmount).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const fen = Math.round(parseFloat(s) * 100);
  return fen > 0 ? fen : null;
}

function currentEnv() {
  const ctx = cloud.getWXContext() || {};
  return ctx.ENV || '';
}

// 真实支付。参数与响应字段按微信支付云调用文档编写;商户号开通后的首次真机验证
// 必须逐一核对(unifiedOrder 参数是 camelCase,query/refund/close 是 snake_case,
// 这是官方接口的历史差异)。
const wxpayProvider = {
  name: 'wxpay',
  async unifiedOrder(order, ev) {
    const res = await cloud.cloudPay.unifiedOrder({
      body: ((ev && ev.title) || '活动报名').slice(0, 60),
      outTradeNo: order.outTradeNo,
      spbillCreateIp: '127.0.0.1',
      subMchId: SUB_MCH_ID,
      totalFee: order.amountFen,
      envId: currentEnv(),
      functionName: 'api', // 支付结果回调投递回网关,index.js 识别后路由到 handlePayNotify
    });
    if (!res || !res.payment) throw new Error('unified_order_failed');
    return { payment: res.payment };
  },
  async queryOrder(order) {
    const res = await cloud.cloudPay.queryOrder({
      sub_mch_id: SUB_MCH_ID,
      out_trade_no: order.outTradeNo,
    });
    const paid = !!res && res.returnCode === 'SUCCESS' && res.tradeState === 'SUCCESS';
    return { paid, transactionId: (res && res.transactionId) || '' };
  },
  async refund(order) {
    const res = await cloud.cloudPay.refund({
      sub_mch_id: SUB_MCH_ID,
      out_trade_no: order.outTradeNo,
      out_refund_no: order.outTradeNo + '-R1',
      total_fee: order.amountFen,
      refund_fee: order.amountFen,
    });
    return !!res && res.returnCode === 'SUCCESS' && res.resultCode === 'SUCCESS';
  },
  async closeOrder(order) {
    await cloud.cloudPay.closeOrder({ sub_mch_id: SUB_MCH_ID, out_trade_no: order.outTradeNo });
  },
};

// 模拟支付:下单返回带 mock 标记的假参数,客户端据此改调 order.mockPay;
// queryOrder 以订单文档状态为准 —— 伪造的支付回调因此推不动状态(防欺骗与真实同构)。
const mockProvider = {
  name: 'mock',
  async unifiedOrder(order) {
    return { payment: { mock: true, outTradeNo: order.outTradeNo } };
  },
  async queryOrder(order) {
    return {
      paid: order.status === 'paid',
      transactionId: order.transactionId || ('MOCK-' + order.outTradeNo),
    };
  },
  async refund() { return true; },
  async closeOrder() {},
};

function getProvider() {
  const name = PROVIDER_BY_ENV[currentEnv()] || 'disabled';
  if (name === 'mock') return mockProvider;
  if (name === 'wxpay') return wxpayProvider;
  return null;
}

module.exports = { toFen, getProvider };
```

- [ ] **Step 4: 运行确认通过**

Run: `node tests/unit/payment.test.js`
Expected: `payment: 3 passed`

- [ ] **Step 5: Commit**

```bash
git add cloudfunctions/api/lib-pay.js tests/unit/payment.test.js
git commit -m "feat(order): 支付 provider seam(wxpay/mock/disabled)与金额换算

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 3: lib-orders — finalize 与惰性过期清理

**Files:**
- Create: `cloudfunctions/api/lib-orders.js`
- Test: `tests/unit/payment.test.js`（追加）

**Interfaces:**
- Produces: `ORDER_TTL_MS`；`newOutTradeNo() => string`；`finalizeOrder(orderId, transactionId) => Promise<'paid'|'paid_but_released'>`（幂等）；`sweepExpiredForEvent(eventId) => Promise<void>`。
- Consumes: `lib-pay.getProvider()`、`COLLECTIONS.ORDERS/REGISTRATIONS/EVENTS`。

- [ ] **Step 1: 写失败的测试**（`payment.test.js` 追加）

```js
function paidEvent(over) {
  return Object.assign({
    _id: 'evt-paid', title: 'Paid Night', status: 'published',
    capacity: 3, going: 1, price: '¥ 88', priceMode: 'paid', priceAmount: '88',
  }, over);
}

// 一单占座中的标准场景:pending 订单 ord1 + pending 报名 reg1,going 已含占座。
function seedPaidFlowDb(over) {
  return createFakeDb(Object.assign({
    users: [],
    events: [paidEvent()],
    registrations: [{
      _id: 'reg1', _openid: 'u1', eventId: 'evt-paid', status: 'pending', orderId: 'ord1',
    }],
    orders: [{
      _id: 'ord1', _openid: 'u1', eventId: 'evt-paid', regId: 'reg1', outTradeNo: 'FL1',
      amountFen: 8800, status: 'pending', provider: 'mock', payment: null,
      expireAt: new Date(Date.now() + 60000),
    }],
  }, over));
}

async function testFinalizePaid() {
  const { finalizeOrder } = require(path.join(ROOT, 'cloudfunctions/api/lib-orders.js'));
  const db = useDb(seedPaidFlowDb(), E2E_ENV);
  const outcome = await finalizeOrder('ord1', 'TX1');
  assert.strictEqual(outcome, 'paid');
  assert.strictEqual(db.__store.orders[0].status, 'paid');
  assert.strictEqual(db.__store.orders[0].transactionId, 'TX1');
  assert.strictEqual(db.__store.registrations[0].status, 'active');
  // 幂等:重复 finalize 结果一致、不重复改状态。
  assert.strictEqual(await finalizeOrder('ord1', 'TX1'), 'paid');
  assert.strictEqual(db.__store.registrations[0].status, 'active');
}

async function testFinalizeReleased() {
  const { finalizeOrder } = require(path.join(ROOT, 'cloudfunctions/api/lib-orders.js'));
  const db = useDb(seedPaidFlowDb(), E2E_ENV);
  // 名额已被过期清理释放(报名 cancelled),支付才到账 → 自动退款。
  db.__store.registrations[0].status = 'cancelled';
  const outcome = await finalizeOrder('ord1', 'TX1');
  assert.strictEqual(outcome, 'paid_but_released');
  assert.strictEqual(db.__store.orders[0].status, 'refunded');
  assert.strictEqual(db.__store.registrations[0].status, 'cancelled');
}

async function testSweepExpired() {
  const { sweepExpiredForEvent } = require(path.join(ROOT, 'cloudfunctions/api/lib-orders.js'));
  const db = useDb(seedPaidFlowDb(), E2E_ENV);
  db.__store.orders[0].expireAt = new Date(Date.now() - 1000); // 已超时
  await sweepExpiredForEvent('evt-paid');
  assert.strictEqual(db.__store.orders[0].status, 'expired');
  assert.strictEqual(db.__store.registrations[0].status, 'cancelled');
  assert.strictEqual(db.__store.registrations[0].cancelReason, 'payment_timeout');
  assert.strictEqual(db.__store.events[0].going, 0, '占座应释放');
  // 幂等:再扫一遍不重复扣 going。
  await sweepExpiredForEvent('evt-paid');
  assert.strictEqual(db.__store.events[0].going, 0);
}

async function testSweepKeepsFreshOrders() {
  const { sweepExpiredForEvent } = require(path.join(ROOT, 'cloudfunctions/api/lib-orders.js'));
  const db = useDb(seedPaidFlowDb(), E2E_ENV);
  await sweepExpiredForEvent('evt-paid'); // 未超时,不应动
  assert.strictEqual(db.__store.orders[0].status, 'pending');
  assert.strictEqual(db.__store.events[0].going, 1);
}
```

runner 追加：

```js
  await test('finalize:订单转 paid、报名转 active,幂等', testFinalizePaid);
  await test('finalize:名额已释放则自动退款(paid_but_released)', testFinalizeReleased);
  await test('过期清理:订单 expired、报名释放、going 回落,幂等', testSweepExpired);
  await test('过期清理不动未超时订单', testSweepKeepsFreshOrders);
```

- [ ] **Step 2: 运行确认失败**

Run: `node tests/unit/payment.test.js`
Expected: FAIL with `Cannot find module '.../lib-orders.js'`

- [ ] **Step 3: 实现 `cloudfunctions/api/lib-orders.js`**

```js
// 订单状态机的共同入口:支付成功 finalize 与超时占座的惰性清理。
// domain-order / domain-event / domain-registration 共用。两个函数都幂等:
// 回调、confirmPaid、mockPay、清理以任意顺序重复触达,结果一致。
const { db, _ } = require('./lib-db');
const { COLLECTIONS } = require('./lib-schema');
const pay = require('./lib-pay');

const ORDER_TTL_MS = 15 * 60 * 1000; // 支付窗口:下单占座 15 分钟

const orders = () => db.collection(COLLECTIONS.ORDERS);

function newOutTradeNo() {
  return 'FL' + Date.now() + Math.random().toString(36).slice(2, 8).toUpperCase();
}

// 支付成功的唯一处理入口。返回:
//   'paid'              订单已(或本次)确认支付,报名转 active
//   'paid_but_released' 支付到账但名额已被释放,已自动退款(退款失败时订单停在
//                       paid + 报名 cancelled,人工可从订单记录追查)
async function finalizeOrder(orderId, transactionId) {
  const outcome = await db.runTransaction(async (t) => {
    const order = (await t.collection(COLLECTIONS.ORDERS).doc(orderId).get()).data;
    if (!order) throw 'order_not_found';
    if (order.status === 'paid') return 'already_paid';
    if (order.status === 'refunded') return 'already_refunded';
    const reg = (await t.collection(COLLECTIONS.REGISTRATIONS).doc(order.regId).get()).data;
    await t.collection(COLLECTIONS.ORDERS).doc(orderId).update({
      data: { status: 'paid', transactionId: transactionId || '', paidAt: db.serverDate() },
    });
    if (reg && reg.status === 'pending') {
      await t.collection(COLLECTIONS.REGISTRATIONS).doc(order.regId).update({ data: { status: 'active' } });
      return 'paid';
    }
    return 'released_needs_refund';
  });
  if (outcome === 'released_needs_refund') {
    const doc = await orders().doc(orderId).get().catch(() => null);
    const order = doc && doc.data;
    const provider = pay.getProvider();
    const refunded = order && provider ? await provider.refund(order).catch(() => false) : false;
    if (refunded) {
      await orders().doc(orderId).update({ data: { status: 'refunded', refundedAt: db.serverDate() } });
    }
    return 'paid_but_released';
  }
  if (outcome === 'already_refunded') return 'paid_but_released';
  return 'paid';
}

// 惰性过期清理:释放该活动所有超时未支付的占座。挂在 order.create 与 event.get 上,
// 无过期订单时只是一次空查询,不构成写放大。
async function sweepExpiredForEvent(eventId) {
  const res = await orders()
    .where({ eventId, status: 'pending', expireAt: _.lte(new Date()) })
    .get();
  const provider = pay.getProvider();
  for (const order of (res.data || [])) {
    const swept = await db.runTransaction(async (t) => {
      const cur = (await t.collection(COLLECTIONS.ORDERS).doc(order._id).get()).data;
      if (!cur || cur.status !== 'pending') return false; // 竞态:已被支付/取消
      await t.collection(COLLECTIONS.ORDERS).doc(order._id).update({ data: { status: 'expired' } });
      const reg = (await t.collection(COLLECTIONS.REGISTRATIONS).doc(cur.regId).get()).data;
      if (reg && reg.status === 'pending') {
        await t.collection(COLLECTIONS.REGISTRATIONS).doc(cur.regId).update({
          data: { status: 'cancelled', cancelledAt: db.serverDate(), cancelReason: 'payment_timeout' },
        });
        await t.collection(COLLECTIONS.EVENTS).doc(eventId).update({ data: { going: _.inc(-1) } });
      }
      return true;
    }).catch(() => false);
    // closeOrder 防迟到支付;若微信侧其实已支付,迟到的回调/confirmPaid 会走
    // finalizeOrder 的 released 分支自动退款。
    if (swept && provider) await provider.closeOrder(order).catch(() => null);
  }
}

module.exports = { ORDER_TTL_MS, newOutTradeNo, finalizeOrder, sweepExpiredForEvent };
```

- [ ] **Step 4: 运行确认通过**

Run: `node tests/unit/payment.test.js`
Expected: `payment: 7 passed`

- [ ] **Step 5: Commit**

```bash
git add cloudfunctions/api/lib-orders.js tests/unit/payment.test.js
git commit -m "feat(order): 订单 finalize 与超时占座惰性清理(幂等)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 4: domain-order — 下单/确认/模拟支付/取消 + 网关接线

**Files:**
- Create: `cloudfunctions/api/domain-order.js`
- Modify: `cloudfunctions/api/index.js`
- Test: `tests/unit/payment.test.js`（追加）

**Interfaces:**
- Produces: `order` domain actions：
  - `create({ eventId, userSnapshot }) → ok({ orderId, regId, amountFen, payment, mock })`；错误 `missing_eventId/pay_unavailable/not_found/not_open/not_payable/invalid_price/already_registered/full/pay_create_failed`
  - `confirmPaid({ orderId }) → ok({ status:'paid' })`；错误 `order_not_found/order_closed/not_paid/paid_but_released`
  - `mockPay({ orderId })` 同 confirmPaid，但仅 mock provider 允许（否则 `mock_forbidden`）
  - `cancel({ orderId }) → ok({ status })`
  - 模块级导出 `handlePayNotify(event)`（非 action，客户端不可经分发调用）
- Consumes: Task 2 `pay.toFen/getProvider`、Task 3 `lib-orders` 全部导出、`ensureUser(openid, { profile })`。

- [ ] **Step 1: 写失败的测试**（`payment.test.js` 追加）

```js
function orderDomain() {
  return require(path.join(ROOT, 'cloudfunctions/api/domain-order.js'));
}

// 干净的下单起点:只有活动,没有订单/报名。
function seedEventOnlyDb(evOver) {
  return createFakeDb({ users: [], events: [paidEvent(evOver)], registrations: [], orders: [] });
}

async function testOrderCreateHappyPath() {
  const db = useDb(seedEventOnlyDb(), E2E_ENV);
  const res = await orderDomain().actions.create(
    { eventId: 'evt-paid', userSnapshot: { nickName: 'Kai' } }, { OPENID: 'u1' },
  );
  assert.strictEqual(res.code, 0, JSON.stringify(res));
  assert.strictEqual(res.data.amountFen, 8800);
  assert.strictEqual(res.data.mock, true);
  assert.strictEqual(res.data.payment.mock, true);
  assert.strictEqual(db.__store.events[0].going, 2, '下单即占座');
  assert.strictEqual(db.__store.registrations[0].status, 'pending');
  assert.strictEqual(db.__store.orders[0].status, 'pending');
  assert.strictEqual(db.__store.registrations[0].orderId, db.__store.orders[0]._id);
  assert.ok(db.__store.orders[0].expireAt > new Date(), 'expireAt 应在未来');
}

async function testOrderCreateReusesPending() {
  const db = useDb(seedEventOnlyDb(), E2E_ENV);
  const first = await orderDomain().actions.create({ eventId: 'evt-paid' }, { OPENID: 'u1' });
  const second = await orderDomain().actions.create({ eventId: 'evt-paid' }, { OPENID: 'u1' });
  assert.strictEqual(second.code, 0);
  assert.strictEqual(second.data.orderId, first.data.orderId, '未过期 pending 订单应复用');
  assert.strictEqual(db.__store.events[0].going, 2, '复用不得重复占座');
}

async function testOrderCreateRejects() {
  useDb(seedEventOnlyDb({ priceMode: 'free', price: 'FREE', priceAmount: '0' }), E2E_ENV);
  let res = await orderDomain().actions.create({ eventId: 'evt-paid' }, { OPENID: 'u1' });
  assert.strictEqual(res.msg, 'not_payable');

  useDb(seedEventOnlyDb({ priceAmount: 'abc' }), E2E_ENV);
  res = await orderDomain().actions.create({ eventId: 'evt-paid' }, { OPENID: 'u1' });
  assert.strictEqual(res.msg, 'invalid_price');

  useDb(seedEventOnlyDb(), RELEASE_ENV); // disabled 环境
  res = await orderDomain().actions.create({ eventId: 'evt-paid' }, { OPENID: 'u1' });
  assert.strictEqual(res.msg, 'pay_unavailable');

  const db = useDb(seedEventOnlyDb({ capacity: 1, going: 1 }), E2E_ENV); // 满员
  res = await orderDomain().actions.create({ eventId: 'evt-paid' }, { OPENID: 'u1' });
  assert.strictEqual(res.msg, 'full');
  assert.strictEqual(db.__store.orders.length, 0, '满员不得残留订单');
}

async function testMockPayThenIdempotentConfirm() {
  const db = useDb(seedEventOnlyDb(), E2E_ENV);
  const created = await orderDomain().actions.create({ eventId: 'evt-paid' }, { OPENID: 'u1' });
  const payRes = await orderDomain().actions.mockPay({ orderId: created.data.orderId }, { OPENID: 'u1' });
  assert.strictEqual(payRes.code, 0);
  assert.strictEqual(db.__store.orders[0].status, 'paid');
  assert.strictEqual(db.__store.registrations[0].status, 'active');
  // confirmPaid 在已支付订单上幂等成功(mock 的 queryOrder 以订单状态为准)。
  const confirm = await orderDomain().actions.confirmPaid({ orderId: created.data.orderId }, { OPENID: 'u1' });
  assert.strictEqual(confirm.code, 0);
  // 他人的订单不可操作。
  const stranger = await orderDomain().actions.mockPay({ orderId: created.data.orderId }, { OPENID: 'u2' });
  assert.strictEqual(stranger.msg, 'order_not_found');
}

async function testOrderCancelReleases() {
  const db = useDb(seedEventOnlyDb(), E2E_ENV);
  const created = await orderDomain().actions.create({ eventId: 'evt-paid' }, { OPENID: 'u1' });
  const res = await orderDomain().actions.cancel({ orderId: created.data.orderId }, { OPENID: 'u1' });
  assert.strictEqual(res.code, 0);
  assert.strictEqual(db.__store.orders[0].status, 'cancelled');
  assert.strictEqual(db.__store.registrations[0].status, 'cancelled');
  assert.strictEqual(db.__store.registrations[0].cancelReason, 'user_abandoned');
  assert.strictEqual(db.__store.events[0].going, 1, '占座应释放');
}

async function testPayNotifySpoofProof() {
  const db = useDb(seedPaidFlowDb(), E2E_ENV);
  // 伪造回调:订单未支付,mock 的 queryOrder 核实为未支付 → 状态不得被推动。
  await orderDomain().handlePayNotify({ outTradeNo: 'FL1', returnCode: 'SUCCESS', resultCode: 'SUCCESS' });
  assert.strictEqual(db.__store.orders[0].status, 'pending', '未经核实的回调不得 finalize');
  assert.strictEqual(db.__store.registrations[0].status, 'pending');
}
```

runner 追加：

```js
  await test('order.create:占座+pending 订单+mock 支付参数', testOrderCreateHappyPath);
  await test('order.create:未过期 pending 订单复用,不重复占座', testOrderCreateReusesPending);
  await test('order.create:not_payable/invalid_price/pay_unavailable/full', testOrderCreateRejects);
  await test('mockPay finalize 后 confirmPaid 幂等;他人订单不可操作', testMockPayThenIdempotentConfirm);
  await test('order.cancel 释放占座并关单', testOrderCancelReleases);
  await test('支付回调防伪造:未经 provider 核实不 finalize', testPayNotifySpoofProof);
```

- [ ] **Step 2: 运行确认失败**

Run: `node tests/unit/payment.test.js`
Expected: FAIL with `Cannot find module '.../domain-order.js'`

- [ ] **Step 3: 实现 `cloudfunctions/api/domain-order.js` 并接线 `index.js`**

`domain-order.js`：

```js
// order domain — 付费活动的下单/支付确认/取消。占座模型:下单事务内写 pending
// 报名占名额,支付成功(finalizeOrder)转 active,超时/放弃则释放。
// 免费与 PWYC 活动不走本域(not_payable),报名走 registration.create 原路径。
const { db, _ } = require('./lib-db');
const { ok, fail } = require('./lib-respond');
const { ensureUser } = require('./lib-users');
const { COLLECTIONS } = require('./lib-schema');
const pay = require('./lib-pay');
const { ORDER_TTL_MS, newOutTradeNo, finalizeOrder, sweepExpiredForEvent } = require('./lib-orders');

const orders = () => db.collection(COLLECTIONS.ORDERS);
const regs = () => db.collection(COLLECTIONS.REGISTRATIONS);

// 事务外 unifiedOrder 失败时的补偿:撤销占座与订单。
async function releaseCreated(created, eventId) {
  await db.runTransaction(async (t) => {
    await t.collection(COLLECTIONS.ORDERS).doc(created.orderId).update({ data: { status: 'cancelled' } });
    await t.collection(COLLECTIONS.REGISTRATIONS).doc(created.regId).update({
      data: { status: 'cancelled', cancelledAt: db.serverDate(), cancelReason: 'pay_create_failed' },
    });
    await t.collection(COLLECTIONS.EVENTS).doc(eventId).update({ data: { going: _.inc(-1) } });
  }).catch(() => null);
}

async function create(event, ctx) {
  const eventId = event.eventId;
  if (!eventId) return fail(400, 'missing_eventId');
  const provider = pay.getProvider();
  if (!provider) return fail(403, 'pay_unavailable');

  const evDoc = await db.collection(COLLECTIONS.EVENTS).doc(eventId).get().catch(() => null);
  const ev = evDoc && evDoc.data;
  if (!ev) return fail(404, 'not_found');
  if (ev.status !== 'published') return fail(409, 'not_open');
  if (ev.priceMode !== 'paid') return fail(400, 'not_payable');
  const amountFen = pay.toFen(ev.priceAmount);
  if (amountFen == null) return fail(500, 'invalid_price');

  const dup = await regs().where({ _openid: ctx.OPENID, eventId, status: 'active' }).count();
  if (dup.total > 0) return fail(409, 'already_registered');

  // 同 registration.create:把资料卡上的昵称/头像持久化到 users(预填与个人中心)。
  const snap = event.userSnapshot || {};
  if (snap.nickName) {
    const profile = { nickName: snap.nickName };
    if (/^cloud:\/\//.test(snap.avatar || '')) profile.avatar = snap.avatar;
    await ensureUser(ctx.OPENID, { profile }).catch(() => null);
  }

  await sweepExpiredForEvent(eventId);

  // 未过期的 pending 订单直接复用(支付参数有效期 2 小时 > 15 分钟占座窗口)。
  const existing = await orders().where({ _openid: ctx.OPENID, eventId, status: 'pending' }).get();
  if (existing.data.length) {
    const o = existing.data[0];
    return ok({ orderId: o._id, regId: o.regId, amountFen: o.amountFen, payment: o.payment, mock: provider.name === 'mock' });
  }

  const outTradeNo = newOutTradeNo();
  let created;
  try {
    created = await db.runTransaction(async (t) => {
      const cur = (await t.collection(COLLECTIONS.EVENTS).doc(eventId).get()).data;
      if (!cur) throw 'not_found';
      if (cur.status !== 'published') throw 'not_open';
      const cap = cur.capacity || 0;
      const going = cur.going || 0;
      if (cap > 0 && going >= cap) throw 'full';
      await t.collection(COLLECTIONS.EVENTS).doc(eventId).update({ data: { going: _.inc(1) } });
      const reg = await t.collection(COLLECTIONS.REGISTRATIONS).add({
        data: {
          _openid: ctx.OPENID, eventId, status: 'pending',
          userSnapshot: event.userSnapshot || {}, formData: event.formData || {},
          createdAt: db.serverDate(),
        },
      });
      const order = await t.collection(COLLECTIONS.ORDERS).add({
        data: {
          _openid: ctx.OPENID, eventId, regId: reg._id, outTradeNo,
          amountFen, status: 'pending', provider: provider.name, payment: null,
          createdAt: db.serverDate(), expireAt: new Date(Date.now() + ORDER_TTL_MS),
        },
      });
      await t.collection(COLLECTIONS.REGISTRATIONS).doc(reg._id).update({ data: { orderId: order._id } });
      return { orderId: order._id, regId: reg._id };
    });
  } catch (err) {
    const reason = typeof err === 'string' ? err : (err && err.message);
    if (reason === 'full') return fail(409, 'full');
    if (reason === 'not_open') return fail(409, 'not_open');
    if (reason === 'not_found') return fail(404, 'not_found');
    throw err;
  }

  let payment;
  try {
    const r = await provider.unifiedOrder({ outTradeNo, amountFen }, ev);
    payment = r.payment;
  } catch (e) {
    await releaseCreated(created, eventId);
    return fail(502, 'pay_create_failed');
  }
  await orders().doc(created.orderId).update({ data: { payment } });
  return ok({ orderId: created.orderId, regId: created.regId, amountFen, payment, mock: provider.name === 'mock' });
}

// 归属校验:订单存在且属于当前用户。
async function myOrder(orderId, openid) {
  const doc = await orders().doc(orderId || '').get().catch(() => null);
  const order = doc && doc.data;
  if (!order || order._openid !== openid) return null;
  return order;
}

// 支付完成后的服务端核实:不信任客户端「说自己付了」,一律向 provider 查单。
async function confirmPaid(event, ctx) {
  const provider = pay.getProvider();
  if (!provider) return fail(403, 'pay_unavailable');
  const order = await myOrder(event.orderId, ctx.OPENID);
  if (!order) return fail(404, 'order_not_found');
  if (order.status === 'refunded') return fail(409, 'paid_but_released');
  if (order.status === 'cancelled' || order.status === 'expired') return fail(409, 'order_closed');
  const q = await provider.queryOrder(order);
  if (order.status !== 'paid' && !q.paid) return fail(409, 'not_paid');
  const outcome = await finalizeOrder(order._id, q.transactionId);
  if (outcome === 'paid_but_released') return fail(409, 'paid_but_released');
  return ok({ status: 'paid' });
}

// e2e/开发环境的模拟支付:仅 mock provider 允许,直接 finalize。
async function mockPay(event, ctx) {
  const provider = pay.getProvider();
  if (!provider || provider.name !== 'mock') return fail(403, 'mock_forbidden');
  const order = await myOrder(event.orderId, ctx.OPENID);
  if (!order) return fail(404, 'order_not_found');
  if (order.status === 'cancelled' || order.status === 'expired') return fail(409, 'order_closed');
  const outcome = await finalizeOrder(order._id, 'MOCK-' + order.outTradeNo);
  if (outcome === 'paid_but_released') return fail(409, 'paid_but_released');
  return ok({ status: 'paid' });
}

// 用户放弃支付:关单并释放占座。
async function cancel(event, ctx) {
  const order = await myOrder(event.orderId, ctx.OPENID);
  if (!order) return fail(404, 'order_not_found');
  if (order.status === 'cancelled' || order.status === 'expired') return ok({ status: order.status });
  if (order.status !== 'pending') return fail(409, 'order_closed');
  await db.runTransaction(async (t) => {
    const cur = (await t.collection(COLLECTIONS.ORDERS).doc(order._id).get()).data;
    if (!cur || cur.status !== 'pending') return;
    await t.collection(COLLECTIONS.ORDERS).doc(order._id).update({ data: { status: 'cancelled' } });
    const reg = (await t.collection(COLLECTIONS.REGISTRATIONS).doc(cur.regId).get()).data;
    if (reg && reg.status === 'pending') {
      await t.collection(COLLECTIONS.REGISTRATIONS).doc(cur.regId).update({
        data: { status: 'cancelled', cancelledAt: db.serverDate(), cancelReason: 'user_abandoned' },
      });
      await t.collection(COLLECTIONS.EVENTS).doc(cur.eventId).update({ data: { going: _.inc(-1) } });
    }
  });
  const provider = pay.getProvider();
  if (provider) await provider.closeOrder(order).catch(() => null);
  return ok({ status: 'cancelled' });
}

// 支付结果回调(unifiedOrder 的 functionName 指向 api,index.js 识别后路由到这里)。
// 恶意客户端也能以同样报文直接调云函数,所以绝不信任报文 —— 一律向微信侧查单
// 核实后才 finalize。按微信支付要求返回 { errcode: 0 }。
async function handlePayNotify(event) {
  const outTradeNo = event.outTradeNo;
  if (outTradeNo) {
    const found = await orders().where({ outTradeNo }).get().catch(() => ({ data: [] }));
    const order = found.data[0];
    const provider = pay.getProvider();
    if (order && provider && order.status === 'pending') {
      const q = await provider.queryOrder(order).catch(() => ({ paid: false }));
      if (q.paid) await finalizeOrder(order._id, q.transactionId);
    }
  }
  return { errcode: 0, errmsg: '' };
}

module.exports = {
  actions: { create, confirmPaid, mockPay, cancel },
  handlePayNotify,
};
```

`cloudfunctions/api/index.js` 两处修改——registry 增加一行：

```js
const registry = {
  [DOMAINS.WHOAMI]: require('./domain-whoami'),
  [DOMAINS.USERS]: require('./domain-users'),
  [DOMAINS.EVENT]: require('./domain-event'),
  [DOMAINS.HEART]: require('./domain-heart'),
  [DOMAINS.LIKE]: require('./domain-like'),
  [DOMAINS.REGISTRATION]: require('./domain-registration'),
  [DOMAINS.ORDER]: require('./domain-order'),
};
```

`exports.main` 里 keepWarm 判断之后、`getWXContext` 之前插入：

```js
  // 微信支付回调:平台以支付结果报文直接调用本函数(无 domain 字段)。
  // handlePayNotify 内部会向微信侧查单核实,不信任报文本身。
  if (event && !event.domain && event.outTradeNo && event.returnCode) {
    return require('./domain-order').handlePayNotify(event);
  }
```

- [ ] **Step 4: 运行确认通过**

Run: `node tests/unit/payment.test.js`
Expected: `payment: 13 passed`

- [ ] **Step 5: Commit**

```bash
git add cloudfunctions/api/domain-order.js cloudfunctions/api/index.js tests/unit/payment.test.js
git commit -m "feat(order): order domain(下单/确认/模拟支付/取消)与支付回调接线

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 5: domain-registration — 付费活动免密报名封堵 + 取消自动退款

**Files:**
- Modify: `cloudfunctions/api/domain-registration.js`
- Test: `tests/unit/payment.test.js`（追加）

**Interfaces:**
- Produces: `registration.create` 对「`priceMode==='paid'` 且 provider 可用」的活动返回 `fail(409,'payment_required')`（provider disabled 时保持现状可免费报名——这就是 release 的上线开关）；`registration.cancel` 对带已支付订单的报名先退款再释放（失败 `fail(502,'refund_failed')`，报名保持 active）。
- Consumes: `pay.getProvider()`、`COLLECTIONS.ORDERS`。

- [ ] **Step 1: 写失败的测试**（`payment.test.js` 追加）

```js
function regDomain() {
  return require(path.join(ROOT, 'cloudfunctions/api/domain-registration.js'));
}

async function testRegistrationCreateBlocksPayable() {
  useDb(seedEventOnlyDb(), E2E_ENV); // mock provider 可用 → 必须走支付
  const res = await regDomain().actions.create({ eventId: 'evt-paid' }, { OPENID: 'u1' });
  assert.strictEqual(res.msg, 'payment_required');

  const db = useDb(seedEventOnlyDb(), RELEASE_ENV); // provider disabled → 保持现状
  const okRes = await regDomain().actions.create({ eventId: 'evt-paid' }, { OPENID: 'u1' });
  assert.strictEqual(okRes.code, 0, 'disabled 环境付费活动应仍可直接报名(现状)');
  assert.strictEqual(db.__store.registrations[0].status, 'active');
}

async function testRegistrationCancelRefunds() {
  const db = useDb(seedPaidFlowDb(), E2E_ENV);
  db.__store.orders[0].status = 'paid';
  db.__store.registrations[0].status = 'active';
  const res = await regDomain().actions.cancel({ eventId: 'evt-paid' }, { OPENID: 'u1' });
  assert.strictEqual(res.code, 0);
  assert.strictEqual(db.__store.orders[0].status, 'refunded');
  assert.strictEqual(db.__store.registrations[0].status, 'cancelled');
  assert.strictEqual(db.__store.events[0].going, 0);
}

async function testRegistrationCancelRefundFailureKeepsActive() {
  const db = useDb(seedPaidFlowDb(), E2E_ENV);
  db.__store.orders[0].status = 'paid';
  db.__store.registrations[0].status = 'active';
  // 经 require cache 暂时替换 provider,模拟退款失败。
  const pay = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  const orig = pay.getProvider;
  pay.getProvider = () => ({ name: 'mock', refund: async () => false, closeOrder: async () => {} });
  try {
    const res = await regDomain().actions.cancel({ eventId: 'evt-paid' }, { OPENID: 'u1' });
    assert.strictEqual(res.msg, 'refund_failed');
    assert.strictEqual(db.__store.registrations[0].status, 'active', '退款失败必须保持报名生效');
    assert.strictEqual(db.__store.orders[0].status, 'paid');
    assert.strictEqual(db.__store.events[0].going, 1, '退款失败不得释放名额');
  } finally {
    pay.getProvider = orig;
  }
}

async function testRegistrationCancelFreePathUnchanged() {
  const db = useDb(createFakeDb({
    events: [paidEvent({ _id: 'evt-free', priceMode: 'free', price: 'FREE', priceAmount: '0' })],
    registrations: [{ _id: 'reg1', _openid: 'u1', eventId: 'evt-free', status: 'active' }],
    orders: [],
  }), E2E_ENV);
  const res = await regDomain().actions.cancel({ eventId: 'evt-free' }, { OPENID: 'u1' });
  assert.strictEqual(res.code, 0);
  assert.strictEqual(db.__store.registrations[0].status, 'cancelled');
}
```

runner 追加：

```js
  await test('registration.create:payable 活动拒绝免密报名;disabled 环境保持现状', testRegistrationCreateBlocksPayable);
  await test('registration.cancel:已支付报名先退款再释放', testRegistrationCancelRefunds);
  await test('registration.cancel:退款失败保持 active 不释放名额', testRegistrationCancelRefundFailureKeepsActive);
  await test('registration.cancel:免费报名路径不变', testRegistrationCancelFreePathUnchanged);
```

- [ ] **Step 2: 运行确认失败**

Run: `node tests/unit/payment.test.js`
Expected: FAIL（`payment_required` 断言不成立——现在会直接报名成功）

- [ ] **Step 3: 实现**

`domain-registration.js` 顶部 require 增加：

```js
const pay = require('./lib-pay');
```

`create` 的事务前计算一次 provider 可用性（`const payRequired = !!pay.getProvider();`，放在 dup 检查之后即可），事务内 `not_open` 检查之后插入：

```js
      // 付费活动在支付可用的环境必须走 order.create;这里封住绕过支付的直接报名。
      if (ev.priceMode === 'paid' && payRequired) throw 'payment_required';
```

`create` 的错误映射增加：

```js
    if (reason === 'payment_required') return fail(409, 'payment_required');
```

`cancel` 整体替换为：

```js
async function cancel(event, ctx) {
  const eventId = event.eventId;
  const found = await regs().where({ _openid: ctx.OPENID, eventId, status: 'active' }).get();
  if (!found.data.length) return fail(404, 'not_registered');
  const reg = found.data[0];

  // 已支付的报名先退款,退款成功才释放名额;失败保持 active,让用户重试或找主办方。
  if (reg.orderId) {
    const orderDoc = await db.collection(COLLECTIONS.ORDERS).doc(reg.orderId).get().catch(() => null);
    const order = orderDoc && orderDoc.data;
    if (order && order.status === 'paid') {
      const provider = pay.getProvider();
      const refunded = provider ? await provider.refund(order).catch(() => false) : false;
      if (!refunded) return fail(502, 'refund_failed');
      await db.collection(COLLECTIONS.ORDERS).doc(reg.orderId).update({
        data: { status: 'refunded', refundedAt: db.serverDate() },
      });
    }
  }

  await db.runTransaction(async (t) => {
    await t.collection(COLLECTIONS.REGISTRATIONS).doc(reg._id).update({ data: { status: 'cancelled', cancelledAt: db.serverDate() } });
    await t.collection(COLLECTIONS.EVENTS).doc(eventId).update({ data: { going: _.inc(-1) } });
  });
  return ok({ eventId });
}
```

- [ ] **Step 4: 运行确认通过**

Run: `node tests/unit/payment.test.js`
Expected: `payment: 17 passed`

- [ ] **Step 5: Commit**

```bash
git add cloudfunctions/api/domain-registration.js tests/unit/payment.test.js
git commit -m "feat(order): 付费活动封堵免密报名,取消报名自动全额退款

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 6: domain-event — payable 计算字段与详情读取时的惰性清理

**Files:**
- Modify: `cloudfunctions/api/domain-event.js`
- Test: `tests/unit/payment.test.js`（追加）

**Interfaces:**
- Produces: `event.get` / `event.list` 返回的活动带 `payable: boolean`（`priceMode==='paid'` 且 provider 非 disabled）；`event.get` 前先 `sweepExpiredForEvent(id)`。
- Consumes: Task 2 `pay.getProvider()`、Task 3 `sweepExpiredForEvent`。

- [ ] **Step 1: 写失败的测试**（`payment.test.js` 追加）

```js
function eventDomain() {
  return require(path.join(ROOT, 'cloudfunctions/api/domain-event.js'));
}

async function testEventPayableFlag() {
  useDb(createFakeDb({
    users: [],
    events: [paidEvent(), paidEvent({ _id: 'evt-free', priceMode: 'free', price: 'FREE', priceAmount: '0' })],
  }), E2E_ENV);
  let res = await eventDomain().actions.get({ id: 'evt-paid' });
  assert.strictEqual(res.data.payable, true);
  res = await eventDomain().actions.get({ id: 'evt-free' });
  assert.strictEqual(res.data.payable, false);
  const list = await eventDomain().actions.list({}, { OPENID: 'u1' });
  assert.ok(list.data.every((e) => typeof e.payable === 'boolean'), 'list 每条都应带 payable');

  useDb(createFakeDb({ users: [], events: [paidEvent()] }), RELEASE_ENV);
  res = await eventDomain().actions.get({ id: 'evt-paid' });
  assert.strictEqual(res.data.payable, false, 'disabled 环境 payable 恒为 false');
}

async function testEventGetSweepsExpired() {
  const db = useDb(seedPaidFlowDb(), E2E_ENV);
  db.__store.orders[0].expireAt = new Date(Date.now() - 1000);
  const res = await eventDomain().actions.get({ id: 'evt-paid' });
  assert.strictEqual(res.code, 0);
  assert.strictEqual(res.data.going, 0, 'get 返回的 going 应是清理后的值');
  assert.strictEqual(db.__store.orders[0].status, 'expired');
}
```

runner 追加：

```js
  await test('event.get/list 附带 payable 计算字段', testEventPayableFlag);
  await test('event.get 触发该活动的惰性过期清理', testEventGetSweepsExpired);
```

- [ ] **Step 2: 运行确认失败**

Run: `node tests/unit/payment.test.js`
Expected: FAIL（`payable` 为 undefined）

- [ ] **Step 3: 实现**

`domain-event.js` 顶部 require 增加：

```js
const pay = require('./lib-pay');
const { sweepExpiredForEvent } = require('./lib-orders');
```

`withId` 附近增加：

```js
// 客户端只看 payable 决定是否走支付流程,不自己判断价格模式:
// release 在商户号开通前 provider 为 disabled → payable 恒 false,行为与现状一致。
function withPayable(e) {
  return Object.assign({}, e, { payable: e.priceMode === 'paid' && !!pay.getProvider() });
}
```

`list` 的返回改为：

```js
  return ok((res.data || []).map(withPayable));
```

`get` 改为：

```js
async function get(event) {
  // 详情读取顺带释放该活动超时未支付的占座(惰性清理,无过期订单时只是一次空查询)。
  await sweepExpiredForEvent(event.id).catch(() => null);
  const res = await events().doc(event.id).get().catch(() => null);
  if (!res || !res.data) return fail(404, 'not_found');
  return ok(withPayable(res.data));
}
```

- [ ] **Step 4: 运行确认通过**

Run: `node tests/unit/payment.test.js`
Expected: `payment: 19 passed`

- [ ] **Step 5: 全量单测回归 + Commit**

Run: `npm run test:unit`
Expected: 全部脚本 exit 0

```bash
git add cloudfunctions/api/domain-event.js tests/unit/payment.test.js
git commit -m "feat(order): event.get/list 附带 payable,详情读取触发惰性清理

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 7: 客户端 — 支付分叉、按钮文案、取消弹窗与 API 封装

**Files:**
- Modify: `utils/api.js`
- Modify: `pages/register/register.logic.js:57-88`
- Modify: `pages/register/register.wxml:73-77`
- Modify: `pages/detail/detail.logic.js:107-126`

**Interfaces:**
- Consumes: Task 1 契约（`DOMAIN_OF.order`）、Task 4 的 `order` actions、服务端 `ev.payable`。
- Produces: `api.createOrder(eventId, userSnapshot)` / `api.confirmOrderPaid(orderId)` / `api.mockPayOrder(orderId)` / `api.cancelOrder(orderId)`；register 页付费分叉（mock 直付 / requestPayment / 放弃即关单）。

- [ ] **Step 1: `utils/api.js` 在 Registrations 段后增加**

```js
// ── Orders(付费报名)──
function createOrder(eventId, userSnapshot) {
  return cloud.callFn('order', { action: 'create', eventId, userSnapshot: userSnapshot || {} });
}
function confirmOrderPaid(orderId) { return cloud.callFn('order', { action: 'confirmPaid', orderId }); }
function mockPayOrder(orderId) { return cloud.callFn('order', { action: 'mockPay', orderId }); }
function cancelOrder(orderId) { return cloud.callFn('order', { action: 'cancel', orderId }); }
```

`module.exports` 的 registration 行后追加：

```js
  createOrder, confirmOrderPaid, mockPayOrder, cancelOrder,
```

- [ ] **Step 2: `pages/register/register.logic.js` 替换 `confirm()` 并新增 `_payOrder()`**

```js
  confirm() {
    if (this.data.submitting || !this.data.ev) return;
    const nickName = (this.data.user.nickName || '').trim();
    if (!nickName) { wx.showToast({ title: '请填写昵称', icon: 'none' }); return; }
    // The display avatar already on the card (a chooseAvatar local path or the
    // https URL prefilled from whoami) is what renders in-session; the server
    // gets the uploaded cloud fileID.
    const displayAvatar = this.data.user.avatar || null;
    const payable = !!this.data.ev.payable;
    this.setData({ submitting: true });
    this.stopEventWatch();
    wx.showLoading({ title: payable ? '正在下单' : '报名中', mask: true });
    this._uploadAvatar(displayAvatar)
      .then((avatar) => (payable
        ? api.createOrder(this.data.ev.id, { nickName, avatar }).then((order) => this._payOrder(order))
        : api.registerEvent(this.data.ev.id, { nickName, avatar })))
      .then(() => {
        // registration/order 已把资料持久化到 users;镜像进 session 让个人中心与
        // 下次报名预填立即反映(ADR 0001)。
        session.setDisplayProfile({ nickName, avatar: displayAvatar });
        wx.hideLoading();
        overlayRouter.replace('/pages/success/success?id=' + this.data.ev.id);
      })
      .catch((e) => {
        wx.hideLoading();
        this.setData({ submitting: false });
        const msg = e && e.msg;
        const text = msg === 'full' ? '名额已满'
          : msg === 'already_registered' ? '你已报名该活动'
            : msg === 'not_open' ? '活动未开放报名'
              : msg === 'pay_cancelled' ? '未完成支付，报名未生效'
                : msg === 'paid_but_released' ? '名额已被释放，票款将原路退回'
                  : msg === 'pay_unavailable' ? '支付暂不可用，请稍后再试'
                    : msg === 'invalid_price' ? '活动价格配置有误'
                      : payable ? '支付失败，请重试' : '报名失败，请重试';
        wx.showToast({ title: text, icon: 'none' });
      });
  },

  // 付费下单后的支付环节。mock 环境(e2e/开发)直接走模拟支付;真实环境拉起微信
  // 支付,成功后由服务端向微信侧核实(confirmPaid)。用户取消/失败则关单释放占座。
  _payOrder(order) {
    if (order.mock) return api.mockPayOrder(order.orderId);
    return new Promise((resolve, reject) => {
      wx.requestPayment(Object.assign({}, order.payment, { success: resolve, fail: reject }));
    }).then(
      () => api.confirmOrderPaid(order.orderId),
      () => api.cancelOrder(order.orderId)
        .catch(() => null)
        .then(() => { throw { msg: 'pay_cancelled' }; }),
    );
  },
```

- [ ] **Step 3: `pages/register/register.wxml` 的 CTA 文案分叉**

```xml
  <view class="fl-cta-bar">
    <view class="fl-cta" style="height:62px;font-size:16px;letter-spacing:0.22em;" data-testid="register-confirm-button" bindtap="confirm">
      {{ev.payable ? '支付并报名 ¥' + ev.priceAmount : '确认报名 · Confirm'}} <fl-icon name="flower" size="14" color="#000000"></fl-icon>
    </view>
  </view>
```

- [ ] **Step 4: `pages/detail/detail.logic.js` 的 `cancelRegister()` 弹窗与错误文案**

```js
  cancelRegister() {
    const ev = this.data.ev;
    if (!ev) return;
    // payable 且已报名 ⇒ 本次报名经微信支付完成,取消将自动全额退款。
    const paid = !!(ev.payable && ev.registered);
    wx.showModal({
      title: '取消报名',
      content: paid
        ? '取消后票款将原路退回，确定要取消「' + ev.title + '」的报名吗？'
        : '确定要取消「' + ev.title + '」的报名吗？',
      confirmText: '取消报名', confirmColor: '#d9534f', cancelText: '再想想',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '处理中', mask: true });
        this.stopEventWatch();
        api.cancelRegistration(ev.id)
          .then(() => {
            wx.hideLoading();
            overlayRouter.replace('/pages/success/success?id=' + ev.id + '&mode=cancel');
          })
          .catch((e) => {
            wx.hideLoading();
            const msg = e && e.msg;
            const text = msg === 'refund_failed' ? '退款失败，请稍后重试或联系主办方' : (msg || '取消失败');
            wx.showToast({ title: text, icon: 'none' });
          });
      },
    });
  },
```

- [ ] **Step 5: 语法体检 + Commit**（页面逻辑没有独立单测挂钩，行为由 Task 10 的 e2e 验证）

Run: `node --check utils/api.js && node --check pages/register/register.logic.js && node --check pages/detail/detail.logic.js && npm run test:unit`
Expected: 无输出（--check 通过）、单测全过

```bash
git add utils/api.js pages/register/register.logic.js pages/register/register.wxml pages/detail/detail.logic.js
git commit -m "feat(order): 报名页支付分叉与取消报名退款文案

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 8: e2eTestHelper — orders 集合纳入 reset/snapshot,新增 expireOrders

**Files:**
- Modify: `cloudfunctions/e2eTestHelper/index.js:15`（COLLECTIONS）、`:540-556`（snapshot）、`:601-621`（dispatch）

**Interfaces:**
- Produces: `snapshot()` 返回值新增 `orders` 数组；新 action `expireOrders`（把所有 pending 订单的 `expireAt` 改到过去，供超时场景测试）；reset 的 `ensureCollections` 自动建 `orders` 集合（cloud1 无需手工建）。
- Consumes: 无新依赖。

- [ ] **Step 1: 修改 COLLECTIONS（`index.js:15`）**

```js
const COLLECTIONS = ['users', 'events', 'registrations', 'orders', 'heartProfiles', 'attitudes', 'settings'];
```

- [ ] **Step 2: `snapshot()` 增加 orders**

在 `const registrations = ...` 行后加：

```js
  const orders = await db.collection('orders').limit(100).get();
```

返回对象里 `registrations: registrations.data || [],` 后加：

```js
    orders: orders.data || [],
```

- [ ] **Step 3: 新增 `expireOrders`（放在 `updateHeartProfile` 之后）与 dispatch 行**

```js
// 把所有 pending 订单的 expireAt 改到过去 —— 供「未支付订单超时释放」场景把
// 15 分钟窗口压缩成立即过期,再由业务侧的惰性清理(order.create/event.get)收割。
async function expireOrders() {
  const found = await db.collection('orders').where({ status: 'pending' }).get();
  const past = new Date(Date.now() - 60 * 1000);
  for (const row of found.data || []) {
    await db.collection('orders').doc(row._id).update({ data: { expireAt: past } });
  }
  return ok({ expired: (found.data || []).length });
}
```

dispatch（`exports.main`）里 `updateHeartProfile` 行后加：

```js
    if (action === 'expireOrders') return await expireOrders();
```

- [ ] **Step 4: 语法体检 + Commit**

Run: `node --check cloudfunctions/e2eTestHelper/index.js`
Expected: 无输出

```bash
git add cloudfunctions/e2eTestHelper/index.js
git commit -m "test(e2e): e2eTestHelper 纳入 orders 集合并支持订单过期压缩

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 9: 部署 cloud1（api + e2eTestHelper）

**Files:**
- Create（临时，用完即删）: `cloudbaserc.json`

**Interfaces:**
- Produces: cloud1 环境的 `api` 与 `e2eTestHelper` 为新代码（Task 10 的 e2e 依赖）。

- [ ] **Step 1: 写临时 `cloudbaserc.json`（仓库根）**

```json
{
  "envId": "cloud1-d5gbek9nyfa557917",
  "functionRoot": "cloudfunctions",
  "functions": [
    { "name": "api",           "runtime": "Nodejs16.13", "handler": "index.main", "timeout": 3,  "memorySize": 256, "installDependency": true, "ignore": ["node_modules", "node_modules/**"] },
    { "name": "e2eTestHelper", "runtime": "Nodejs16.13", "handler": "index.main", "timeout": 20, "memorySize": 256, "installDependency": true, "ignore": ["node_modules", "node_modules/**"] }
  ]
}
```

- [ ] **Step 2: 临时移开本地依赖，只传代码**

```bash
mv cloudfunctions/api/node_modules /tmp/api_node_modules 2>/dev/null || true
mv cloudfunctions/e2eTestHelper/node_modules /tmp/e2e_node_modules 2>/dev/null || true
```

- [ ] **Step 3: 部署（tcb 写操作有人工授权闸，若卡住等待用户授权）**

```bash
yes '' | npx tcb fn deploy api           --force -e cloud1-d5gbek9nyfa557917
yes '' | npx tcb fn deploy e2eTestHelper --force -e cloud1-d5gbek9nyfa557917
```

- [ ] **Step 4: 还原并删除临时文件（同一回合内完成，防止未跟踪文件被自动提交）**

```bash
mv /tmp/api_node_modules cloudfunctions/api/node_modules 2>/dev/null || true
mv /tmp/e2e_node_modules cloudfunctions/e2eTestHelper/node_modules 2>/dev/null || true
rm cloudbaserc.json
```

- [ ] **Step 5: 验证**

```bash
npx tcb fn detail api -e cloud1-d5gbek9nyfa557917 --json | head -30
npx tcb fn detail e2eTestHelper -e cloud1-d5gbek9nyfa557917 --json | head -30
```

Expected: 两者 `Status: Active`，api `CodeSize` ~14.5MB（云端装依赖后）。不需要 commit（无代码变更）。

---

### Task 10: BDD feature、步骤定义与 e2e 验证

**Files:**
- Create: `docs/BDD/features/event-payment.feature`
- Create: `tests/e2e/specs/events/event-payment.spec.js`
- Modify: `tests/e2e/steps/events.steps.js`（顶部 require 增加 `helper`，文件尾追加步骤）

**Interfaces:**
- Consumes: Task 4 的 order actions（经 `callCloudRaw(miniProgram, 'order', ...)`，`DOMAIN_OF.order` 已在 Task 1 加入契约）、Task 8 的 `expireOrders` 与 snapshot.orders、mock provider（cloud1）。
- Produces: 5 个可执行场景，覆盖按钮文案、mock 支付成报、放弃释放、超时释放、取消退款。

- [ ] **Step 1: 新建 `docs/BDD/features/event-payment.feature`**

```gherkin
# language: zh-CN
# 付费活动报名(cloud1 环境为 mock 支付 provider)。活动数据集见 event-time-model.feature。
# DJ Night · 1999 为 paid ¥120 的未来活动。

功能: 活动付费报名
  作为用户
  我希望报名付费活动时通过微信支付完成缴费

  场景: 付费活动的报名按钮显示票价
    假如 我在 "DJ Night · 1999" 的报名页
    那么 报名确认按钮应显示 "支付并报名 ¥120"

  场景: 支付成功完成报名
    假如 我在 "DJ Night · 1999" 的报名页
    当 我点击 "确认报名 · Confirm"
    那么 我应进入“报名成功”页
    而且 数据库中该活动应有我的已支付订单与生效报名

  场景: 放弃支付释放名额
    假如 我为 "DJ Night · 1999" 创建了一笔未支付订单
    当 我取消该笔订单
    那么 数据库中该订单应为已取消且无占座报名残留

  场景: 未支付订单超时后被释放
    假如 我为 "DJ Night · 1999" 创建了一笔未支付订单
    当 该订单超时后有人再次查询活动详情
    那么 数据库中该订单应为已过期且无占座报名残留

  场景: 取消已支付的报名自动退款
    假如 我在 "DJ Night · 1999" 的报名页
    当 我点击 "确认报名 · Confirm"
    那么 我应进入“报名成功”页
    而且 数据库中该活动应有我的已支付订单与生效报名
    当 我从详情页取消该活动的报名
    那么 数据库中该订单应为已退款且报名已取消
```

- [ ] **Step 2: 新建 spec binder `tests/e2e/specs/events/event-payment.spec.js`**

```js
const path = require('path');
const { bindFeature } = require('../../gherkin/bind-feature');

bindFeature(path.resolve(__dirname, '../../../../docs/BDD/features/event-payment.feature'));
```

- [ ] **Step 3: `tests/e2e/steps/events.steps.js` 追加步骤定义**

顶部 harness require 列表加入 `helper`（现有列表已有 `snapshot`、`callCloudRaw`、`autoConfirmModals`、`relaunch`、`tap`、`waitForData`、`waitForRoute`）。文件尾追加：

```js
// ───────────────────────── 活动付费报名 ─────────────────────────

Then(/^报名确认按钮应显示 "([^"]*)"$/, async (world, label) => {
  const el = await waitForSelector(world.page, '[data-testid="register-confirm-button"]', '报名确认按钮');
  const text = (await el.text()).replace(/\s+/g, '');
  assert(text.indexOf(label.replace(/\s+/g, '')) !== -1, `确认按钮应含「${label}」,实际「${text}」`);
});

Given(/^我为 "([^"]*)" 创建了一笔未支付订单$/, async (world, title) => {
  // 'bare':同一份 7 活动数据集但不预置任何报名,占座数学干净。
  if (world.seed.designFixture === undefined) world.mergeSeed({ designFixture: 'bare' });
  await world.ensureSeeded();
  const snap = await snapshot(world.miniProgram, world.envId);
  const event = eventByTitle(snap, title);
  const res = await callCloudRaw(world.miniProgram, 'order', {
    action: 'create', eventId: event._id, userSnapshot: { nickName: 'Kai 凯' },
  });
  assert(res && res.code === 0, `下单失败:${JSON.stringify(res)}`);
  world.vars.order = res.data;
  world.vars.detailEvent = event;
  world.vars.goingBefore = event.going;
});

When(/^我取消该笔订单$/, async (world) => {
  assert(world.vars.order, '缺少订单上下文');
  const res = await callCloudRaw(world.miniProgram, 'order', { action: 'cancel', orderId: world.vars.order.orderId });
  assert(res && res.code === 0, `取消订单失败:${JSON.stringify(res)}`);
});

When(/^该订单超时后有人再次查询活动详情$/, async (world) => {
  await helper(world.miniProgram, world.envId, 'expireOrders');
  const res = await callCloudRaw(world.miniProgram, 'event', { action: 'get', id: world.vars.detailEvent._id });
  assert(res && res.code === 0, `event.get 失败:${JSON.stringify(res)}`);
});

Then(/^数据库中该订单应为(已取消|已过期)且无占座报名残留$/, async (world, stateZh) => {
  const expected = stateZh === '已取消' ? 'cancelled' : 'expired';
  const snap = await snapshot(world.miniProgram, world.envId);
  const order = (snap.orders || []).find((o) => o._id === world.vars.order.orderId);
  assert(order, '快照中找不到该订单');
  assert.strictEqual(order.status, expected, `订单状态应为 ${expected},实际 ${order.status}`);
  const eventId = world.vars.detailEvent._id;
  assert(
    !(snap.registrations || []).some((r) => r.eventId === eventId && (r.status === 'pending' || r.status === 'active')),
    '仍有占座/生效的报名残留',
  );
  const ev = (snap.events || []).find((e) => e._id === eventId);
  assert.strictEqual(ev.going, world.vars.goingBefore, `going 应回落到 ${world.vars.goingBefore},实际 ${ev.going}`);
});

Then(/^数据库中该活动应有我的已支付订单与生效报名$/, async (world) => {
  const eventId = world.vars.detailEvent && world.vars.detailEvent._id;
  assert(eventId, '缺少活动上下文(须先经"我在 X 的报名页")');
  const snap = await snapshot(world.miniProgram, world.envId);
  const order = (snap.orders || []).find((o) => o.eventId === eventId && o.status === 'paid');
  assert(order, '应存在已支付订单');
  assert.strictEqual(order.provider, 'mock', 'cloud1 应走 mock provider');
  const reg = (snap.registrations || []).find((r) => r.eventId === eventId && r.status === 'active');
  assert(reg, '应存在 active 报名');
  assert.strictEqual(reg.orderId, order._id, '报名应关联该订单');
  world.vars.paidOrderId = order._id;
  world.vars.registeredEventId = eventId;
});

When(/^我从详情页取消该活动的报名$/, async (world) => {
  const eventId = world.vars.registeredEventId;
  assert(eventId, '缺少已报名活动上下文');
  const page = await relaunch(world.miniProgram, `/pages/detail/detail?id=${eventId}`);
  await waitForData(page, (d) => d.ev && d.ev.registered === true, '详情页已报名状态');
  await autoConfirmModals(world.miniProgram);
  await tap(page, '[data-testid="detail-cancel-button"]');
  await waitForRoute(world.miniProgram, '/pages/success/success', 15000);
  world.page = page;
});

Then(/^数据库中该订单应为已退款且报名已取消$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const order = (snap.orders || []).find((o) => o._id === world.vars.paidOrderId);
  assert(order, '快照中找不到已支付订单');
  assert.strictEqual(order.status, 'refunded', `订单状态应为 refunded,实际 ${order.status}`);
  assert(
    !(snap.registrations || []).some((r) => r.eventId === world.vars.registeredEventId && r.status === 'active'),
    '仍有 active 报名',
  );
});
```

- [ ] **Step 4: 静态门与解析健康**

Run: `npm run test:e2e:steps && npm run check:bdd-parity && npm run test:e2e:list`
Expected: 无未定义步骤；解析健康检查 ✓（旧单体已删除，parity 为健康模式）

- [ ] **Step 5: 跑 e2e（先支付套件再 events 全套）**

Run: `npx jest -c tests/e2e/jest.config.js specs/events/event-payment`
Expected: 5 个场景全 PASS

Run: `npm run test:e2e:events`
Expected: 全 PASS（含既有 event-registration 套件——DJ Night 是 paid，确认报名现在经 mock 支付路径落到成功页，行为断言不变）

失败时先读 debugger 输出（compile 错误经 WeappLog，运行时经 E2E_DEBUG_LOGS），再怀疑测试或实现；若与其他 jest 进程互杀（DevTools 单实例），安静窗口复跑。

- [ ] **Step 6: Commit**

```bash
git add docs/BDD/features/event-payment.feature tests/e2e/specs/events/event-payment.spec.js tests/e2e/steps/events.steps.js
git commit -m "test(e2e): 付费报名 BDD 场景(mock 支付/放弃/超时/退款)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 11: 回归、文档同步与 release 部署

**Files:**
- Modify: `docs/FEATURE_DESIGN.md:45`（付费活动说明）、`docs/PROGRESS.md:136`
- release 环境操作（CloudBase MCP）

**Interfaces:**
- Consumes: 前面全部任务。
- Produces: 全量回归通过；release 的 `api` 为新代码（provider=disabled，线上行为不变）；`orders` 集合在 release 存在。

- [ ] **Step 1: 全量回归**

Run: `npm run test:unit && npm run test:e2e`
Expected: 全部 PASS。若 visual-regression 中报名页快照因付费活动 CTA 文案变化而 diff：先单独复跑确认是本改动所致，仅用 `E2E_UPDATE_VISUAL=1` + `-t` 精确匹配该快照更新基线，更新后逐张核对 `git diff` 里的 PNG（视觉基线更新纪律）。

- [ ] **Step 2: 文档同步**

- `docs/FEATURE_DESIGN.md:45` 的「支付（付费活动目前只展示价格文案）。」改为：「支付：`priceMode==='paid'` 的活动经微信支付报名（订单模型与 provider 开关见 `docs/superpowers/specs/2026-07-10-wechat-pay-event-registration-design.md`）；release 在商户号开通前 provider 为 disabled，行为同仅展示。」
- `docs/PROGRESS.md:136` 的「付费活动: price 含 ¥xx，目前仅展示，未接微信支付」改为：「付费活动: 已接微信支付（云调用 + mock/disabled provider 开关）；release 待商户号开通后启用（启用清单见设计文档第 8 节）。」
- `docs/FEATURE_DESIGN.md:375` 的开放问题标记为已决策（接入，本期完成）。

- [ ] **Step 3: Commit**

```bash
git add docs/FEATURE_DESIGN.md docs/PROGRESS.md
git commit -m "docs: 付费活动支付状态说明同步(已接入,release 待商户号启用)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

- [ ] **Step 4: release 部署（CloudBase MCP;provider=disabled,线上行为不变）**

1. `auth` → `set_env envId=funky-lobby-release-env-d3a9637e`。
2. 创建 `orders` 集合（MCP 的集合管理工具或云开发控制台手工建；ACL 保持默认——客户端不直接读写、也不 watch 该集合）。
3. `manageFunctions` → `updateFunctionCode functionName=api functionRootPath=<repo>/cloudfunctions`。
4. 验证：`queryFunctions getFunctionDetail functionName=api` → `Status: Active`、`CodeSize` ~15MB；`readNoSqlDatabaseStructure` 确认 `orders` 集合存在。
5. 对照部署前核对项：本次 schema 变更只有 `orders` 集合（seed 的 COLLECTIONS 已同步）。

- [ ] **Step 5: 汇报**

向用户汇报：功能完成、两环境部署状态、商户号开通后的启用步骤（设计文档第 8 节：绑定商户号 → 云开发控制台授权 → `lib-pay.js` 填 `SUB_MCH_ID` + release 改 `'wxpay'` → 重新部署 api → 真机验证一笔支付与退款）。

---

## Self-Review 记录

- **Spec coverage**：设计文档 §3 数据模型 → Task 1/4；§4.1 provider → Task 2；§4.2 domain-order → Task 4；§4.3 finalize → Task 3；§4.4 回调 → Task 4；§4.5 惰性清理 → Task 3/6；§4.6 退款 → Task 5；§5 客户端 → Task 7;§6 错误处理 → Task 4/5/7；§7 测试 → 各任务 + Task 10；§8 部署 → Task 9/11。无缺口。
- **Type consistency**：`finalizeOrder(orderId, transactionId)` / `sweepExpiredForEvent(eventId)` / `getProvider()` / `toFen()` 名称与签名在 Task 3-6 一致；`order.create` 响应 `{ orderId, regId, amountFen, payment, mock }` 与 Task 7 客户端、Task 10 步骤一致；错误码 `payment_required/pay_cancelled/paid_but_released/pay_unavailable/invalid_price/refund_failed/not_paid/order_closed/mock_forbidden` 在服务端与客户端映射一致。
- **已知边界**（有意为之，非缺口）：客户端「requestPayment 被用户取消 → cancelOrder」分支只有真实 wxpay 环境才走得到，e2e 以直接调用 `order.cancel` 覆盖服务端等价路径；wxpay provider 的参数字段大小写在商户号开通后的真机验证中逐一核对（lib-pay 内有注释与上线清单提示）。
