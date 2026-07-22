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

async function testTruncateBytesLimitsByUtf8Length() {
  const pay = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  // 中文字符在 UTF-8 下通常占 3 字节;微信支付 body 上限是 128 字节,按字符数
  // slice(0, 60) 对纯中文标题仍可能超限,必须按字节数截断且不能切碎多字节字符。
  const zh = '中'.repeat(50); // 150 字节
  const cut = pay.truncateBytes(zh, 120);
  assert.strictEqual(cut, '中'.repeat(40), '应精确截到 40 个中文字符(120 字节),不切半个字');
  assert.strictEqual(Buffer.byteLength(cut, 'utf8'), 120);

  const ascii = 'DJ Night 1999';
  assert.strictEqual(pay.truncateBytes(ascii, 120), ascii, '未超限的短字符串应原样返回');
}

async function testProviderByEnv() {
  const pay = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  useDb(createFakeDb({}), E2E_ENV);
  assert.strictEqual(pay.getProvider().name, 'mock');
  // release 映射到 wxpay,但 subMchId 未配置时必须等同 disabled——配置缺失不能把
  // 线上推进半启用状态。
  useDb(createFakeDb({}), RELEASE_ENV);
  const origSubMchId = pay.config.subMchId;
  try {
    pay.config.subMchId = '';
    assert.strictEqual(pay.getProvider(), null, 'subMchId 未配置时 release 应等同 disabled');
    pay.config.subMchId = '1900009231';
    assert.strictEqual(pay.getProvider().name, 'wxpay', 'subMchId 配好后 release 走真实支付');
  } finally {
    pay.config.subMchId = origSubMchId;
  }
  useDb(createFakeDb({}), 'unknown-env');
  assert.strictEqual(pay.getProvider(), null, '未知环境必须视为 disabled');
}

// 支付回调/控制台调用没有微信调用方上下文,getWXContext().ENV 为空;provider 选择
// 必须回退到 SCF 注入的环境变量(TCB_ENV/SCF_NAMESPACE),否则回调里选不到 provider、
// 迟到支付对账失效。
async function testProviderEnvFallbackForCallbacks() {
  const pay = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  libDb.setDatabase(createFakeDb({}));
  libDb.setCloud(createFakeCloud({ getWXContext: () => ({}) })); // 无 ENV(回调场景)
  const origTcb = process.env.TCB_ENV;
  try {
    process.env.TCB_ENV = E2E_ENV;
    assert.strictEqual(pay.getProvider().name, 'mock', '无 WX 上下文时应回退 TCB_ENV 选 provider');
  } finally {
    if (origTcb === undefined) delete process.env.TCB_ENV; else process.env.TCB_ENV = origTcb;
  }
}

// 逐字段核对 wxpay provider 对云调用四个接口的参数形状(官方文档口径:
// unifiedOrder 为 camelCase 且必填 nonceStr/tradeType;query/refund/close 为
// snake_case 且必填 nonce_str;refund 还必须带退款回调 functionName/envId)。
async function testWxpayProviderApiShapes() {
  const pay = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  const calls = {};
  const fakeCloudPay = {
    unifiedOrder: async (p) => { calls.unifiedOrder = p; return { returnCode: 'SUCCESS', payment: { appId: 'wxapp', timeStamp: '1', nonceStr: 'N', package: 'prepay_id=wx123', signType: 'MD5', paySign: 'S' } }; },
    queryOrder: async (p) => { calls.queryOrder = p; return { returnCode: 'SUCCESS', trade_state: 'SUCCESS', transaction_id: 'TX9' }; },
    refund: async (p) => { calls.refund = p; return { returnCode: 'SUCCESS', result_code: 'SUCCESS' }; },
    closeOrder: async (p) => { calls.closeOrder = p; return { returnCode: 'SUCCESS' }; },
  };
  libDb.setDatabase(createFakeDb({}));
  libDb.setCloud(createFakeCloud({
    getWXContext: () => ({ OPENID: 'u1', ENV: RELEASE_ENV }),
    cloudPay: fakeCloudPay,
  }));
  const origSubMchId2 = pay.config.subMchId;
  pay.config.subMchId = '1900009231';
  try {
    const provider = pay.getProvider();
    assert.strictEqual(provider.name, 'wxpay');
    const order = { outTradeNo: 'FLTEST1', amountFen: 12000, status: 'pending' };

    const uo = await provider.unifiedOrder(order, { title: 'DJ Night · 1999' });
    assert.strictEqual(uo.payment.package, 'prepay_id=wx123');
    assert.strictEqual(calls.unifiedOrder.subMchId, '1900009231');
    assert.strictEqual(calls.unifiedOrder.tradeType, 'JSAPI');
    assert.strictEqual(calls.unifiedOrder.totalFee, 12000);
    assert.ok(/^[A-Z0-9]{32}$/.test(calls.unifiedOrder.nonceStr), 'nonceStr 应为 32 位随机串');
    assert.strictEqual(calls.unifiedOrder.envId, RELEASE_ENV);
    assert.strictEqual(calls.unifiedOrder.functionName, 'api');

    const q = await provider.queryOrder(order);
    assert.strictEqual(q.paid, true);
    assert.strictEqual(q.transactionId, 'TX9');
    assert.strictEqual(calls.queryOrder.sub_mch_id, '1900009231');
    assert.strictEqual(calls.queryOrder.out_trade_no, 'FLTEST1');
    assert.ok(calls.queryOrder.nonce_str, 'queryOrder 必须带 nonce_str');

    assert.strictEqual(await provider.refund(order), true);
    assert.strictEqual(calls.refund.out_refund_no, 'FLTEST1-R1');
    assert.strictEqual(calls.refund.total_fee, 12000);
    assert.strictEqual(calls.refund.refund_fee, 12000);
    assert.ok(calls.refund.nonce_str, 'refund 必须带 nonce_str');
    assert.strictEqual(calls.refund.functionName, 'api');
    assert.strictEqual(calls.refund.envId, RELEASE_ENV);

    await provider.closeOrder(order);
    assert.ok(calls.closeOrder.nonce_str, 'closeOrder 必须带 nonce_str');
    assert.strictEqual(calls.closeOrder.out_trade_no, 'FLTEST1');
  } finally {
    pay.config.subMchId = origSubMchId2;
  }
}

// unifiedOrder 通信成功但业务失败时,SDK 仍会拼出 package 为空 prepay 的 payment
// (真机已复现:JSAPI 收到空 package 报「缺少参数: total_fee」)。provider 必须把它
// 判为失败并把 err_code/err_code_des 抛出来,而不是把空参数放给客户端。
async function testWxpayUnifiedOrderRejectsEmptyPrepay() {
  const pay = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  libDb.setDatabase(createFakeDb({}));
  libDb.setCloud(createFakeCloud({
    getWXContext: () => ({ OPENID: 'u1', ENV: RELEASE_ENV }),
    cloudPay: {
      unifiedOrder: async () => ({
        returnCode: 'SUCCESS',
        payment: {
          appId: 'wxapp', timeStamp: '1', nonceStr: 'N', package: 'prepay_id=',
          signType: 'MD5', paySign: 'S', result_code: 'FAIL',
          err_code: 'NOAUTH', err_code_des: '商户无此接口权限',
        },
      }),
    },
  }));
  const origSub = pay.config.subMchId;
  pay.config.subMchId = '1900009231';
  try {
    await assert.rejects(
      () => pay.getProvider().unifiedOrder({ outTradeNo: 'FLX', amountFen: 10 }, { title: 'T' }),
      (e) => /unified_order_failed/.test(e.message) && /NOAUTH/.test(e.message) && /商户无此接口权限/.test(e.message),
      '空 prepay 必须抛错并带业务错误码',
    );
  } finally {
    pay.config.subMchId = origSub;
  }
}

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

async function testFinalizeReleasedRefundRetry() {
  const db = useDb(seedPaidFlowDb(), E2E_ENV);
  db.__store.registrations[0].status = 'cancelled';
  const pay = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  const orig = pay.getProvider;
  let refundOk = false;
  pay.getProvider = () => ({ name: 'mock', refund: async () => refundOk, closeOrder: async () => {} });
  try {
    const { finalizeOrder } = require(path.join(ROOT, 'cloudfunctions/api/lib-orders.js'));
    // 第一次:退款失败 → 订单停在 paid,结果是 paid_but_released
    assert.strictEqual(await finalizeOrder('ord1', 'TX1'), 'paid_but_released');
    assert.strictEqual(db.__store.orders[0].status, 'paid');
    // 重试(退款仍失败):结果必须一致,不得谎报 paid
    assert.strictEqual(await finalizeOrder('ord1', 'TX1'), 'paid_but_released');
    assert.strictEqual(db.__store.orders[0].status, 'paid');
    // 退款恢复:重试补做退款
    refundOk = true;
    assert.strictEqual(await finalizeOrder('ord1', 'TX1'), 'paid_but_released');
    assert.strictEqual(db.__store.orders[0].status, 'refunded');
  } finally {
    pay.getProvider = orig;
  }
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
  assert.strictEqual(db.__store.orders[0].payment.mock, true, '支付参数应整体写回订单文档');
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

  // disabled 场景:release 已映射 wxpay,显式清空 subMchId 构造「未配置=等同 disabled」。
  const pay = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  const origSubMchId = pay.config.subMchId;
  useDb(seedEventOnlyDb(), RELEASE_ENV);
  pay.config.subMchId = '';
  try {
    res = await orderDomain().actions.create({ eventId: 'evt-paid' }, { OPENID: 'u1' });
    assert.strictEqual(res.msg, 'pay_unavailable');
  } finally {
    pay.config.subMchId = origSubMchId;
  }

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

async function testLatePaymentAfterExpiryRefunds() {
  const pay = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  const orig = pay.getProvider;
  pay.getProvider = () => ({
    name: 'mock',
    queryOrder: async () => ({ paid: true, transactionId: 'TX-LATE' }),
    refund: async () => true,
    closeOrder: async () => {},
  });
  try {
    // 场景:过期清理已把订单标 expired、报名标 cancelled 之后,用户仍在微信侧完成
    // 了支付(prepay 参数 2 小时有效,远长于 15 分钟占座窗口)。迟到的支付回调必须
    // 向 provider 查单核实、finalize 后自动退款,而不是被旧的 status !== 'pending'
    // 闸拦住,变成钱到账但订单永远停在 expired 的孤儿订单。
    let db = useDb(seedPaidFlowDb(), E2E_ENV);
    db.__store.orders[0].status = 'expired';
    db.__store.registrations[0].status = 'cancelled';
    await orderDomain().handlePayNotify({ outTradeNo: 'FL1', returnCode: 'SUCCESS' });
    assert.strictEqual(db.__store.orders[0].status, 'refunded', '迟到支付经回调应自动退款');

    // confirmPaid 同理:过期/取消的订单不能直接短路 order_closed,必须先查单核实。
    db = useDb(seedPaidFlowDb(), E2E_ENV);
    db.__store.orders[0].status = 'expired';
    db.__store.registrations[0].status = 'cancelled';
    const res = await orderDomain().actions.confirmPaid({ orderId: 'ord1' }, { OPENID: 'u1' });
    assert.strictEqual(res.msg, 'paid_but_released');
    assert.strictEqual(db.__store.orders[0].status, 'refunded');
  } finally {
    pay.getProvider = orig;
  }
}

function regDomain() {
  return require(path.join(ROOT, 'cloudfunctions/api/domain-registration.js'));
}

function eventDomain() {
  return require(path.join(ROOT, 'cloudfunctions/api/domain-event.js'));
}

async function testRegistrationCreateBlocksPayable() {
  useDb(seedEventOnlyDb(), E2E_ENV); // mock provider 可用 → 必须走支付
  const res = await regDomain().actions.create({ eventId: 'evt-paid' }, { OPENID: 'u1' });
  assert.strictEqual(res.msg, 'payment_required');

  // disabled 场景:显式清空 subMchId(release 已映射 wxpay)→ 保持免密报名现状。
  const pay = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  const origSubMchId = pay.config.subMchId;
  const db = useDb(seedEventOnlyDb(), RELEASE_ENV);
  pay.config.subMchId = '';
  try {
    const okRes = await regDomain().actions.create({ eventId: 'evt-paid' }, { OPENID: 'u1' });
    assert.strictEqual(okRes.code, 0, 'disabled 环境付费活动应仍可直接报名(现状)');
    assert.strictEqual(db.__store.registrations[0].status, 'active');
  } finally {
    pay.config.subMchId = origSubMchId;
  }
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

async function testIsRegisteredReportsPaidOrder() {
  // 已支付的报名带 orderId → paidOrder 应为 true(取消弹层据此判定退款提示,
  // 不能再用「活动是否 payable」代替——活动上线后从免费/PWYC 切到付费,老报名
  // 没有 orderId,不该被误判为已支付)。
  useDb(createFakeDb({
    events: [paidEvent()],
    registrations: [{ _id: 'reg1', _openid: 'u1', eventId: 'evt-paid', status: 'active', orderId: 'ord1' }],
    orders: [{ _id: 'ord1', _openid: 'u1', eventId: 'evt-paid', regId: 'reg1', status: 'paid' }],
  }), E2E_ENV);
  let res = await regDomain().actions.isRegistered({ eventId: 'evt-paid' }, { OPENID: 'u1' });
  assert.strictEqual(res.data.registered, true);
  assert.strictEqual(res.data.paidOrder, true);

  // 免费报名没有 orderId → paidOrder 应为 false。
  useDb(createFakeDb({
    events: [paidEvent({ _id: 'evt-free', priceMode: 'free', price: 'FREE', priceAmount: '0' })],
    registrations: [{ _id: 'reg2', _openid: 'u1', eventId: 'evt-free', status: 'active' }],
    orders: [],
  }), E2E_ENV);
  res = await regDomain().actions.isRegistered({ eventId: 'evt-free' }, { OPENID: 'u1' });
  assert.strictEqual(res.data.registered, true);
  assert.strictEqual(res.data.paidOrder, false);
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

  // disabled 场景:显式清空 subMchId(release 已映射 wxpay)→ payable 恒 false。
  const pay2 = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  const origSubMchId2 = pay2.config.subMchId;
  useDb(createFakeDb({ users: [], events: [paidEvent()] }), RELEASE_ENV);
  pay2.config.subMchId = '';
  try {
    res = await eventDomain().actions.get({ id: 'evt-paid' });
    assert.strictEqual(res.data.payable, false, 'disabled 环境 payable 恒为 false');
  } finally {
    pay2.config.subMchId = origSubMchId2;
  }
}

async function testEventGetSweepsExpired() {
  const db = useDb(seedPaidFlowDb(), E2E_ENV);
  db.__store.orders[0].expireAt = new Date(Date.now() - 1000);
  const res = await eventDomain().actions.get({ id: 'evt-paid' });
  assert.strictEqual(res.code, 0);
  assert.strictEqual(res.data.going, 0, 'get 返回的 going 应是清理后的值');
  assert.strictEqual(db.__store.orders[0].status, 'expired');
}

(async () => {
  await test('契约镜像一致且含 ORDER domain 与 orders 集合', testContractMirror);
  await test('金额换算:元字符串→分,非法输入返回 null', testToFen);
  await test('truncateBytes:按 UTF-8 字节数截断,不切碎多字节字符', testTruncateBytesLimitsByUtf8Length);
  await test('provider 按环境选择:cloud1=mock,release=wxpay(需 subMchId),未知=disabled', testProviderByEnv);
  await test('wxpay provider 四接口参数形状与官方文档一致', testWxpayProviderApiShapes);
  await test('回调场景无 WX 上下文时 provider 按 TCB_ENV 回退选择', testProviderEnvFallbackForCallbacks);
  await test('unifiedOrder 空 prepay 判为业务失败并抛出错误码', testWxpayUnifiedOrderRejectsEmptyPrepay);
  await test('finalize:订单转 paid、报名转 active,幂等', testFinalizePaid);
  await test('finalize:名额已释放则自动退款(paid_but_released)', testFinalizeReleased);
  await test('finalize:退款失败后的重试结果一致并补做退款', testFinalizeReleasedRefundRetry);
  await test('过期清理:订单 expired、报名释放、going 回落,幂等', testSweepExpired);
  await test('过期清理不动未超时订单', testSweepKeepsFreshOrders);
  await test('order.create:占座+pending 订单+mock 支付参数', testOrderCreateHappyPath);
  await test('order.create:未过期 pending 订单复用,不重复占座', testOrderCreateReusesPending);
  await test('order.create:not_payable/invalid_price/pay_unavailable/full', testOrderCreateRejects);
  await test('mockPay finalize 后 confirmPaid 幂等;他人订单不可操作', testMockPayThenIdempotentConfirm);
  await test('order.cancel 释放占座并关单', testOrderCancelReleases);
  await test('支付回调防伪造:未经 provider 核实不 finalize', testPayNotifySpoofProof);
  await test('迟到支付:过期/取消后回调与 confirmPaid 查单核实并自动退款', testLatePaymentAfterExpiryRefunds);
  await test('registration.create:payable 活动拒绝免密报名;disabled 环境保持现状', testRegistrationCreateBlocksPayable);
  await test('registration.cancel:已支付报名先退款再释放', testRegistrationCancelRefunds);
  await test('registration.cancel:退款失败保持 active 不释放名额', testRegistrationCancelRefundFailureKeepsActive);
  await test('registration.cancel:免费报名路径不变', testRegistrationCancelFreePathUnchanged);
  await test('registration.isRegistered:附带该报名是否关联已支付订单', testIsRegisteredReportsPaidOrder);
  await test('event.get/list 附带 payable 计算字段', testEventPayableFlag);
  await test('event.get 触发该活动的惰性过期清理', testEventGetSweepsExpired);
  console.log('\npayment: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
