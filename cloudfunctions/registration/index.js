// registration — sign up / cancel / list. Capacity is kept consistent via a
// transaction that atomically checks capacity, bumps events.going, and writes
// the registration row.
//
// actions:
//   create      { eventId, userSnapshot?, formData? } → sign up
//   cancel      { eventId }                            → cancel own active reg
//   listMine    {}                                     → events I'm registered for
//   isRegistered{ eventId }                            → { registered }
//   listByEvent { eventId }                            → admin; active registrations
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

async function getRole(openid) {
  const r = await db.collection('users').doc(openid).get().catch(() => null);
  return (r && r.data && r.data.role) || 'user';
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const action = event.action;
  const regs = db.collection('registrations');

  try {
    if (action === 'create') {
      const eventId = event.eventId;
      if (!eventId) return { code: 400, msg: 'missing_eventId' };
      const dup = await regs.where({ _openid: OPENID, eventId, status: 'active' }).count();
      if (dup.total > 0) return { code: 409, msg: 'already_registered' };

      try {
        const res = await db.runTransaction(async (t) => {
          const evDoc = await t.collection('events').doc(eventId).get();
          const ev = evDoc.data;
          if (!ev) throw 'not_found';
          if (ev.status !== 'published') throw 'not_open';
          const cap = ev.capacity || 0;
          const going = ev.going || 0;
          if (cap > 0 && going >= cap) throw 'full';
          await t.collection('events').doc(eventId).update({ data: { going: _.inc(1) } });
          const add = await t.collection('registrations').add({
            data: {
              _openid: OPENID, eventId, status: 'active',
              userSnapshot: event.userSnapshot || {}, formData: event.formData || {},
              createdAt: db.serverDate(),
            },
          });
          return { regId: add._id, going: going + 1 };
        });
        return { code: 0, data: res };
      } catch (err) {
        const reason = typeof err === 'string' ? err : (err && err.message);
        if (reason === 'full') return { code: 409, msg: 'full' };
        if (reason === 'not_open') return { code: 409, msg: 'not_open' };
        if (reason === 'not_found') return { code: 404, msg: 'not_found' };
        throw err;
      }
    }

    if (action === 'cancel') {
      const eventId = event.eventId;
      const found = await regs.where({ _openid: OPENID, eventId, status: 'active' }).get();
      if (!found.data.length) return { code: 404, msg: 'not_registered' };
      const regId = found.data[0]._id;
      await db.runTransaction(async (t) => {
        await t.collection('registrations').doc(regId).update({ data: { status: 'cancelled', cancelledAt: db.serverDate() } });
        await t.collection('events').doc(eventId).update({ data: { going: _.inc(-1) } });
      });
      return { code: 0, data: { eventId } };
    }

    if (action === 'listMine') {
      const mine = await regs.where({ _openid: OPENID, status: 'active' }).get();
      const ids = mine.data.map((r) => r.eventId);
      if (!ids.length) return { code: 0, data: [] };
      const evs = await db.collection('events').where({ _id: _.in(ids) }).get();
      return { code: 0, data: evs.data };
    }

    if (action === 'isRegistered') {
      const c = await regs.where({ _openid: OPENID, eventId: event.eventId, status: 'active' }).count();
      return { code: 0, data: { registered: c.total > 0 } };
    }

    if (action === 'listByEvent') {
      const role = await getRole(OPENID);
      if (role !== 'admin') return { code: 403, msg: 'forbidden' };
      const list = await regs.where({ eventId: event.eventId, status: 'active' }).orderBy('createdAt', 'asc').get();
      return { code: 0, data: list.data };
    }

    return { code: 400, msg: 'unknown_action' };
  } catch (e) {
    return { code: 500, msg: (e && e.message) || 'reg_failed' };
  }
};
