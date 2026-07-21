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

  // 已知的宽松点:下面的复用检查在事务外,同一用户极端并发下单可能短暂占两个
  // 名额;多余的占座由 15 分钟过期清理释放(客户端 submitting 闸挡住常见情形)。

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
  await orders().doc(created.orderId).update({ data: { payment: _.set(payment) } });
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
  const q = await provider.queryOrder(order);
  if (order.status === 'cancelled' || order.status === 'expired') {
    // 占座已释放不代表支付一定没到账:prepay 参数 2 小时有效,用户可能在 15 分钟
    // 占座窗口关闭后才完成支付。这里向 provider 查单核实,迟到支付走 finalize
    // 的自动退款分支,不能直接拒绝、留下钱到账但订单永远停在 expired 的孤儿订单。
    if (!q.paid) return fail(409, 'order_closed');
    await finalizeOrder(order._id, q.transactionId);
    return fail(409, 'paid_but_released');
  }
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
  // mock provider 没有真实网关,不会产生「窗口关闭后才到账」的迟到支付,这里维持
  // 原样拒绝;迟到支付的查单核实与自动退款在 confirmPaid / handlePayNotify 处理。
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
    // 除已退款外一律查单核实:订单可能在占座窗口关闭后才收到迟到支付,finalize
    // 对 expired/cancelled 的报名会自动转入退款分支,不会误发免费名额。
    if (order && provider && order.status !== 'refunded') {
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
