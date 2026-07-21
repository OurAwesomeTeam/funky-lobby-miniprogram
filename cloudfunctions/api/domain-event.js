// event domain — CRUD for the events collection plus venue settings, favorites,
// and the admin dashboard. Reads go through here too so the collection can stay
// locked to cloud-only access.
const { db, _ } = require('./lib-db');
const { ok, fail } = require('./lib-respond');
const { getRole, requireAdmin } = require('./lib-auth');
const { ensureUser } = require('./lib-users');
const { pick } = require('./lib-shared');
const { COLLECTIONS } = require('./lib-schema');
const pay = require('./lib-pay');
const { sweepExpiredForEvent } = require('./lib-orders');

const events = () => db.collection(COLLECTIONS.EVENTS);

const EDITABLE = [
  'title', 'subtitle', 'blurb', 'date', 'weekday', 'shortDate',
  'startTime', 'endTime', 'category', 'tags', 'cover', 'capacity',
  'price', 'priceMode', 'priceAmount', 'schedule',
];

function withId(e) {
  return Object.assign({}, e, { id: e._id });
}

// 客户端只看 payable 决定是否走支付流程,不自己判断价格模式:
// release 在商户号开通前 provider 为 disabled → payable 恒 false,行为与现状一致。
function withPayable(e) {
  return Object.assign({}, e, { payable: e.priceMode === 'paid' && !!pay.getProvider() });
}

// Venue docs may still carry a legacy `room` field from older seeds; the app no
// longer has a room concept, so strip it on every read so it is never served.
function sanitizeVenue(venue) {
  if (!venue) return venue;
  const next = Object.assign({}, venue);
  delete next.room;
  return next;
}

async function listEventsByStatus(status) {
  const where = status ? { status } : {};
  const res = await events().where(where).orderBy('date', 'asc').limit(100).get();
  return res.data || [];
}

function message(kind, title, desc, time) {
  return { id: kind + ':' + title + ':' + desc, unread: true, kind, title, desc, time: time || '最近' };
}

async function getEventTitleMap() {
  const all = await events().limit(200).get();
  const map = {};
  (all.data || []).forEach((e) => { map[e._id] = e.title || e._id; });
  return map;
}

async function settingsGet() {
  const res = await db.collection(COLLECTIONS.SETTINGS).doc('venue').get().catch(() => null);
  if (!res || !res.data) return fail(404, 'settings_missing');
  return ok(sanitizeVenue(res.data));
}

async function list(event, ctx) {
  const role = await getRole(ctx.OPENID);
  let status = event.status;
  if (role !== 'admin') status = 'published'; // users only ever see published
  const where = status ? { status } : {};
  const res = await events().where(where).orderBy('date', 'asc').limit(100).get();
  return ok((res.data || []).map(withPayable));
}

async function favoriteList(event, ctx) {
  if (!ctx.OPENID) return fail(401, 'no_openid');
  const user = await ensureUser(ctx.OPENID);
  return ok(user.favorites || []);
}

// Full event docs for the current user's favorites, regardless of status. The
// `list` action hides non-published events from users, but a user must still be
// able to see their own favorited events once they end (status 'completed'), so
// this reads the docs by id directly.
async function favoriteEvents(event, ctx) {
  if (!ctx.OPENID) return fail(401, 'no_openid');
  const user = await ensureUser(ctx.OPENID);
  const ids = user.favorites || [];
  if (!ids.length) return ok([]);
  const res = await events().where({ _id: _.in(ids) }).get();
  return ok(res.data || []);
}

async function favoriteToggle(event, ctx) {
  if (!ctx.OPENID) return fail(401, 'no_openid');
  const eventId = event.eventId;
  if (!eventId) return fail(400, 'missing_eventId');
  const ev = await events().doc(eventId).get().catch(() => null);
  if (!ev || !ev.data) return fail(404, 'event_not_found');
  const user = await ensureUser(ctx.OPENID);
  const favorites = (user.favorites || []).slice();
  const i = favorites.indexOf(eventId);
  const isFav = i === -1;
  if (isFav) favorites.push(eventId); else favorites.splice(i, 1);
  await db.collection(COLLECTIONS.USERS).doc(ctx.OPENID).update({ data: { favorites, updatedAt: db.serverDate() } });
  return ok({ favorites, isFav });
}

async function get(event) {
  // 详情读取顺带释放该活动超时未支付的占座(惰性清理,无过期订单时只是一次空查询)。
  await sweepExpiredForEvent(event.id).catch(() => null);
  const res = await events().doc(event.id).get().catch(() => null);
  if (!res || !res.data) return fail(404, 'not_found');
  return ok(withPayable(res.data));
}

async function adminDashboard(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;

  const settings = await db.collection(COLLECTIONS.SETTINGS).doc('venue').get().catch(() => null);
  if (!settings || !settings.data) return fail(404, 'settings_missing');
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

  const regs = db.collection(COLLECTIONS.REGISTRATIONS);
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

  return ok({
    publishedCount: published.length,
    draftCount: drafts.length,
    completedCount: completed.length,
    totalReg: all.reduce((s, e) => s + (e.going || 0), 0),
    venue: sanitizeVenue(settings.data),
    events: all.map(withId),
    messages: messages.slice(0, 12),
  });
}

async function create(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  const doc = pick(event.data, EDITABLE);
  doc.status = 'draft';
  doc.going = 0;
  doc.createdAt = db.serverDate();
  doc.updatedAt = db.serverDate();
  const r = await events().add({ data: doc });
  return ok({ _id: r._id });
}

async function update(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  if (!event.id) return fail(400, 'missing_id');
  const patch = pick(event.data, EDITABLE);
  patch.updatedAt = db.serverDate();
  await events().doc(event.id).update({ data: patch });
  return ok({ _id: event.id });
}

async function remove(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  if (!event.id) return fail(400, 'missing_id');
  await events().doc(event.id).remove();
  return ok({ _id: event.id });
}

function statusTransition(targetStatus) {
  return async function transition(event, ctx) {
    const denied = await requireAdmin(ctx.OPENID);
    if (denied) return denied;
    if (!event.id) return fail(400, 'missing_id');
    await events().doc(event.id).update({ data: { status: targetStatus, updatedAt: db.serverDate() } });
    return ok({ _id: event.id, status: targetStatus });
  };
}

module.exports = {
  actions: {
    settingsGet,
    list,
    favoriteList,
    favoriteEvents,
    favoriteToggle,
    get,
    adminDashboard,
    create,
    update,
    delete: remove,
    publish: statusTransition('published'),
    unpublish: statusTransition('draft'),
    complete: statusTransition('completed'),
  },
};
