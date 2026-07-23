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
//   'paid_but_released' 支付到账但名额已被释放;本次已尝试退款,退款失败时订单
//                       停在 paid + 报名 cancelled,下次调用会重新尝试退款
async function finalizeOrder(orderId, transactionId) {
  const outcome = await db.runTransaction(async (t) => {
    const order = (await t.collection(COLLECTIONS.ORDERS).doc(orderId).get()).data;
    if (!order) throw 'order_not_found';
    if (order.status === 'refunded') return 'already_refunded';
    if (order.status === 'paid') {
      // 订单已是 paid:可能是正常重复调用,也可能是上次自动退款失败后的重试——
      // 后者必须重新走 released_needs_refund,不能谎报 already_paid。
      const reg = (await t.collection(COLLECTIONS.REGISTRATIONS).doc(order.regId).get()).data;
      return reg && reg.status === 'active' ? 'already_paid' : 'released_needs_refund';
    }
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
