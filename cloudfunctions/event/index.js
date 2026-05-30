// event — CRUD for the events collection. Reads go through here too (instead of
// client-side direct DB reads) so collections can stay locked to cloud-only
// access with no manual security-rule setup.
//
// actions:
//   list   { status? }            → events (non-admin forced to published)
//   get    { id }                 → one event
//   create { data }               → admin; new draft
//   update { id, data }           → admin; partial update
//   delete { id }                 → admin; hard delete
//   publish|unpublish|complete { id } → admin; status transition
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const EDITABLE = [
  'room', 'title', 'subtitle', 'blurb', 'date', 'weekday', 'shortDate',
  'startTime', 'endTime', 'category', 'tags', 'cover', 'capacity',
  'price', 'priceMode', 'priceAmount', 'schedule',
];

function pick(obj, keys) {
  const o = {};
  keys.forEach((k) => { if (obj && obj[k] !== undefined) o[k] = obj[k]; });
  return o;
}

async function getRole(openid) {
  const r = await db.collection('users').doc(openid).get().catch(() => null);
  return (r && r.data && r.data.role) || 'user';
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const action = event.action;
  const col = db.collection('events');

  try {
    if (action === 'list') {
      const role = await getRole(OPENID);
      let status = event.status;
      if (role !== 'admin') status = 'published'; // users only ever see published
      const where = status ? { status } : {};
      const res = await col.where(where).orderBy('date', 'asc').limit(100).get();
      return { code: 0, data: res.data };
    }

    if (action === 'get') {
      const res = await col.doc(event.id).get().catch(() => null);
      if (!res || !res.data) return { code: 404, msg: 'not_found' };
      return { code: 0, data: res.data };
    }

    // ---- admin-only writes ----
    const role = await getRole(OPENID);
    if (role !== 'admin') return { code: 403, msg: 'forbidden' };

    if (action === 'create') {
      const doc = pick(event.data, EDITABLE);
      doc.status = 'draft';
      doc.going = 0;
      doc.createdAt = db.serverDate();
      doc.updatedAt = db.serverDate();
      const r = await col.add({ data: doc });
      return { code: 0, data: { _id: r._id } };
    }

    if (action === 'update') {
      if (!event.id) return { code: 400, msg: 'missing_id' };
      const patch = pick(event.data, EDITABLE);
      patch.updatedAt = db.serverDate();
      await col.doc(event.id).update({ data: patch });
      return { code: 0, data: { _id: event.id } };
    }

    if (action === 'delete') {
      if (!event.id) return { code: 400, msg: 'missing_id' };
      await col.doc(event.id).remove();
      return { code: 0, data: { _id: event.id } };
    }

    if (action === 'publish' || action === 'unpublish' || action === 'complete') {
      if (!event.id) return { code: 400, msg: 'missing_id' };
      const status = action === 'publish' ? 'published' : (action === 'unpublish' ? 'draft' : 'completed');
      await col.doc(event.id).update({ data: { status, updatedAt: db.serverDate() } });
      return { code: 0, data: { _id: event.id, status } };
    }

    return { code: 400, msg: 'unknown_action' };
  } catch (e) {
    return { code: 500, msg: e.message || 'event_failed' };
  }
};
