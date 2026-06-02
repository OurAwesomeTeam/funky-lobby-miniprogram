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
//   favoriteList {}             → current user's favorite event ids
//   favoriteToggle { eventId }  → toggle one favorite for current user
//   settingsGet {}              → venue settings
//   adminDashboard {}           → admin metrics + generated messages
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

async function ensureUser(openid) {
  const users = db.collection('users');
  const found = await users.doc(openid).get().catch(() => null);
  if (found && found.data) return found.data;
  const doc = {
    _id: openid,
    role: 'user',
    onboarded: false,
    nickName: '',
    avatar: null,
    initial: 'U',
    favorites: [],
    createdAt: db.serverDate(),
    updatedAt: db.serverDate(),
  };
  await users.add({ data: doc }).catch(async () => {
    const retry = await users.doc(openid).get().catch(() => null);
    if (retry && retry.data) return retry.data;
    throw new Error('user_create_failed');
  });
  const saved = await users.doc(openid).get().catch(() => null);
  return (saved && saved.data) || doc;
}

function withId(e) {
  return Object.assign({}, e, { id: e._id });
}

async function listEventsByStatus(status) {
  const where = status ? { status } : {};
  const res = await db.collection('events').where(where).orderBy('date', 'asc').limit(100).get();
  return res.data || [];
}

function message(kind, title, desc, time) {
  return { id: kind + ':' + title + ':' + desc, unread: true, kind, title, desc, time: time || '最近' };
}

async function getEventTitleMap() {
  const all = await db.collection('events').limit(200).get();
  const map = {};
  (all.data || []).forEach((e) => { map[e._id] = e.title || e._id; });
  return map;
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const action = event.action;
  const col = db.collection('events');

  try {
    if (action === 'settingsGet') {
      const res = await db.collection('settings').doc('venue').get().catch(() => null);
      if (!res || !res.data) return { code: 404, msg: 'settings_missing' };
      return { code: 0, data: res.data };
    }

    if (action === 'list') {
      const role = await getRole(OPENID);
      let status = event.status;
      if (role !== 'admin') status = 'published'; // users only ever see published
      const where = status ? { status } : {};
      const res = await col.where(where).orderBy('date', 'asc').limit(100).get();
      return { code: 0, data: res.data };
    }

    if (action === 'favoriteList') {
      if (!OPENID) return { code: 401, msg: 'no_openid' };
      const user = await ensureUser(OPENID);
      return { code: 0, data: user.favorites || [] };
    }

    if (action === 'favoriteToggle') {
      if (!OPENID) return { code: 401, msg: 'no_openid' };
      const eventId = event.eventId;
      if (!eventId) return { code: 400, msg: 'missing_eventId' };
      const ev = await col.doc(eventId).get().catch(() => null);
      if (!ev || !ev.data) return { code: 404, msg: 'event_not_found' };
      const user = await ensureUser(OPENID);
      const favorites = (user.favorites || []).slice();
      const i = favorites.indexOf(eventId);
      const isFav = i === -1;
      if (isFav) favorites.push(eventId); else favorites.splice(i, 1);
      await db.collection('users').doc(OPENID).update({ data: { favorites, updatedAt: db.serverDate() } });
      return { code: 0, data: { favorites, isFav } };
    }

    if (action === 'get') {
      const res = await col.doc(event.id).get().catch(() => null);
      if (!res || !res.data) return { code: 404, msg: 'not_found' };
      return { code: 0, data: res.data };
    }

    // ---- admin-only writes ----
    const role = await getRole(OPENID);
    if (role !== 'admin') return { code: 403, msg: 'forbidden' };

    if (action === 'adminDashboard') {
      const settings = await db.collection('settings').doc('venue').get().catch(() => null);
      if (!settings || !settings.data) return { code: 404, msg: 'settings_missing' };
      const published = await listEventsByStatus('published');
      const drafts = await listEventsByStatus('draft');
      const completed = await listEventsByStatus('completed');
      const all = published.concat(drafts, completed)
        .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
      const titleMap = {};
      all.forEach((e) => { titleMap[e._id] = e.title || e._id; });
      const messages = [];

      published.forEach((e) => {
        const cap = e.capacity || 0;
        const going = e.going || 0;
        if (cap > 0 && going >= Math.ceil(cap * 0.8)) {
          messages.push(message('full', (e.title || '活动') + ' 接近满员', '当前 ' + going + '/' + cap + '，可考虑加名额或关闭报名。'));
        }
      });
      drafts.forEach((e) => {
        messages.push(message('draft', '草稿待发布', (e.title || '未命名活动') + ' 仍在草稿状态。'));
      });

      const regs = db.collection('registrations');
      const recentActive = await regs.where({ status: 'active' }).orderBy('createdAt', 'desc').limit(5).get().catch(() => ({ data: [] }));
      const recentCancelled = await regs.where({ status: 'cancelled' }).orderBy('cancelledAt', 'desc').limit(5).get().catch(() => ({ data: [] }));
      if ((recentActive.data || []).length || (recentCancelled.data || []).length) {
        const remoteTitles = await getEventTitleMap();
        Object.assign(titleMap, remoteTitles);
      }
      (recentActive.data || []).forEach((r) => {
        const name = (r.userSnapshot && r.userSnapshot.nickName) || '用户';
        messages.push(message('signup', '新报名', name + ' 报名了「' + (titleMap[r.eventId] || r.eventId || '活动') + '」。'));
      });
      (recentCancelled.data || []).forEach((r) => {
        messages.push(message('cancel', '一个报名取消', '「' + (titleMap[r.eventId] || r.eventId || '活动') + '」有用户取消报名。'));
      });

      return {
        code: 0,
        data: {
          publishedCount: published.length,
          draftCount: drafts.length,
          completedCount: completed.length,
          totalReg: all.reduce((s, e) => s + (e.going || 0), 0),
          venue: settings.data,
          events: all.map(withId),
          messages: messages.slice(0, 12),
        },
      };
    }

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
