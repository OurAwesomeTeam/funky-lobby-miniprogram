// registration domain — sign up / cancel / list. Capacity is kept consistent via
// a transaction that atomically checks capacity, bumps events.going, and writes
// the registration row.
const { db, _ } = require('./lib-db');
const { ok, fail } = require('./lib-respond');
const { requireAdmin } = require('./lib-auth');
const { ensureUser } = require('./lib-users');
const { COLLECTIONS } = require('./lib-schema');
const { serverToday } = require('./lib-now');
const pay = require('./lib-pay');

const regs = () => db.collection(COLLECTIONS.REGISTRATIONS);

async function create(event, ctx) {
  const eventId = event.eventId;
  if (!eventId) return fail(400, 'missing_eventId');
  const dup = await regs().where({ _openid: ctx.OPENID, eventId, status: 'active' }).count();
  if (dup.total > 0) return fail(409, 'already_registered');
  const payRequired = !!pay.getProvider();

  // Persist the supplied display profile onto the users record so the next
  // 报名 prefills and the 个人中心 header shows it. Avatar only when it is a
  // cloud fileID (fresh upload) — temp https URLs expire and must not stick.
  const snap = event.userSnapshot || {};
  if (snap.nickName) {
    const profile = { nickName: snap.nickName };
    if (/^cloud:\/\//.test(snap.avatar || '')) profile.avatar = snap.avatar;
    await ensureUser(ctx.OPENID, { profile }).catch(() => null);
  }

  // ADR 0003 废除手动 complete 后活动永远停在 published,「已结束不可报名」必须有
  // 服务端闸门(客户端只是藏入口,直调云函数仍可达):活动日已过即拒绝。
  const today = await serverToday();

  try {
    const res = await db.runTransaction(async (t) => {
      const evDoc = await t.collection(COLLECTIONS.EVENTS).doc(eventId).get();
      const ev = evDoc.data;
      if (!ev) throw 'not_found';
      if (ev.status !== 'published') throw 'not_open';
      if (ev.date && ev.date < today) throw 'event_ended';
      // 付费活动在支付可用的环境必须走 order.create;这里封住绕过支付的直接报名。
      if (ev.priceMode === 'paid' && payRequired) throw 'payment_required';
      const cap = ev.capacity || 0;
      const going = ev.going || 0;
      if (cap > 0 && going >= cap) throw 'full';
      await t.collection(COLLECTIONS.EVENTS).doc(eventId).update({ data: { going: _.inc(1) } });
      const add = await t.collection(COLLECTIONS.REGISTRATIONS).add({
        data: {
          _openid: ctx.OPENID, eventId, status: 'active',
          userSnapshot: event.userSnapshot || {}, formData: event.formData || {},
          createdAt: db.serverDate(),
        },
      });
      return { regId: add._id, going: going + 1 };
    });
    return ok(res);
  } catch (err) {
    const reason = typeof err === 'string' ? err : (err && err.message);
    if (reason === 'full') return fail(409, 'full');
    if (reason === 'not_open') return fail(409, 'not_open');
    if (reason === 'event_ended') return fail(409, 'event_ended');
    if (reason === 'not_found') return fail(404, 'not_found');
    if (reason === 'payment_required') return fail(409, 'payment_required');
    throw err;
  }
}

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

async function listMine(event, ctx) {
  const mine = await regs().where({ _openid: ctx.OPENID, status: 'active' }).get();
  const ids = mine.data.map((r) => r.eventId);
  if (!ids.length) return ok([]);
  const evs = await db.collection(COLLECTIONS.EVENTS).where({ _id: _.in(ids) }).get();
  return ok(evs.data);
}

async function isRegistered(event, ctx) {
  // 取回记录本身(而非 count)以便同时判断这次报名是否关联已支付订单——详情页
  // 取消弹层的退款提示按此判定,不能用「活动当前是否 payable」代替(活动上线后
  // 从免费/PWYC 切到付费,老报名没有 orderId,会被误判为已支付)。
  const found = await regs().where({ _openid: ctx.OPENID, eventId: event.eventId, status: 'active' }).limit(1).get();
  return ok({ registered: found.data.length > 0, paidOrder: !!(found.data[0] && found.data[0].orderId) });
}

async function listByEvent(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  const list = await regs().where({ eventId: event.eventId, status: 'active' }).orderBy('createdAt', 'asc').get();
  return ok(list.data);
}

module.exports = {
  actions: { create, cancel, listMine, isRegistered, listByEvent },
};
