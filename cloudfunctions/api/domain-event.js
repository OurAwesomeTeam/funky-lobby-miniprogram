// event domain — CRUD for the events collection plus venue settings, favorites,
// and the admin dashboard. Reads go through here too so the collection can stay
// locked to cloud-only access.
const { db, _ } = require('./lib-db');
const { ok, fail } = require('./lib-respond');
const { requireAdmin } = require('./lib-auth');
const { ensureUser } = require('./lib-users');
const { pick } = require('./lib-shared');
const { COLLECTIONS } = require('./lib-schema');
const { serverToday } = require('./lib-now');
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

async function listAllEvents() {
  const res = await events().orderBy('date', 'asc').limit(1000).get();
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
  // ADR 0003 + 审查修正:用户列表 = 未过期的非草稿,且不因角色而异——本动作是
  // 用户侧读出口(发现页/邀约候选),管理员在发现页同样不该看到草稿;工作台整表
  // 另走 adminDashboard,当前没有任何调用方需要按角色放宽。过往活动不走本列表——
  // 「我的活动/收藏」经 listMine/favoriteEvents 按 id 直读,照样可见;若把
  // 历史活动也留在这里,非草稿文档只增不减,迟早把未来场次挤出 limit 截断。
  // 「今天」取 serverToday(e2e 经 settings/testTime 固定,生产为真实时钟);
  // 活动日当天 date == today,gte 判为未过期(当天算即将到来)。
  const today = await serverToday();
  const where = { status: _.in(['published', 'completed']), date: _.gte(today) };
  const res = await events().where(where).orderBy('date', 'asc').limit(100).get();
  return ok((res.data || []).map(withPayable));
}

async function favoriteList(event, ctx) {
  if (!ctx.OPENID) return fail(401, 'no_openid');
  const user = await ensureUser(ctx.OPENID);
  return ok(user.favorites || []);
}

// Full event docs for the current user's favorites, read by id so already-ended
// favorites (含遗留 completed)仍出现在「我的活动 · 过往」。草稿除外:ADR 0003 把
// unpublish 定位为「从用户端撤下」,被撤下的活动不应再经收藏路径回到用户列表。
async function favoriteEvents(event, ctx) {
  if (!ctx.OPENID) return fail(401, 'no_openid');
  const user = await ensureUser(ctx.OPENID);
  const ids = user.favorites || [];
  if (!ids.length) return ok([]);
  const res = await events().where({ _id: _.in(ids), status: _.neq('draft') }).get();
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
  // ADR 0003:已结束由日期派生,派生与计数都在客户端做(TEST_NOW 纪律),
  // 这里只按存储状态区分草稿与非草稿,整表下发。
  const all = await listAllEvents();
  const drafts = all.filter((e) => e.status === 'draft');
  const today = await serverToday();
  // 「接近满员」提醒只对未过期活动有意义:已结束活动的容量状态不再变化,
  // 不过滤会永久占据消息位、挤掉近期报名动态。
  const published = all.filter((e) => e.status !== 'draft' && (!e.date || e.date >= today));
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
    totalReg: all.reduce((s, e) => s + (e.going || 0), 0),
    // 兼容:旧客户端(api 先于客户端发布的窗口期)仍读这三个按存储状态的计数;
    // 新客户端改从 events 整表按日期派生,不消费它们。
    publishedCount: all.filter((e) => e.status === 'published').length,
    draftCount: drafts.length,
    completedCount: all.filter((e) => e.status === 'completed').length,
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
    // ADR 0003:不再有手动"标记结束"(complete)。已结束由日期派生,存量
    // status='completed' 文档按遗留数据处理。
  },
};
