// Front-end data-access layer. User-visible data is read from cloud functions.
// Cloud docs use `_id`; we mirror it to `id` so existing WXML that binds
// `item.id` / `ev.id` keeps working unchanged.
const cloud = require('./cloud.js');
const heartProfile = require('./heart-profile.js');

function normalize(e) {
  if (e && e._id && e.id === undefined) e.id = e._id;
  if (e && e.registered === undefined) e.registered = false;
  return e;
}

function normalizeHeartProfile(p) {
  normalize(p);
  if (p && Array.isArray(p.photos)) p.photo = p.photos[0] || '';
  return heartProfile.withDerivedProfile(p);
}

// ── Events ──
// 服务端决定可见范围:用户侧返回全部非草稿(含遗留 completed,ADR 0003),
// 过去/未来的分桶由消费方按日期推导(utils/myEvents.js)。
function listEvents() {
  return cloud.callFn('event', { action: 'list' })
    .then((list) => (list || []).map((e) => {
      const ev = normalize(Object.assign({}, e));
      ev.registered = false;
      return ev;
    }));
}

function getEvent(id) {
  return cloud.callFn('event', { action: 'get', id }).then((e) => {
    const ev = normalize(Object.assign({}, e));
    ev.registered = false;
    return ev;
  });
}

function createEvent(d) { return cloud.callFn('event', { action: 'create', data: d }); }
function updateEvent(id, d) { return cloud.callFn('event', { action: 'update', id, data: d }); }
function deleteEvent(id) { return cloud.callFn('event', { action: 'delete', id }); }
// statusAction: 'publish' | 'unpublish'(ADR 0003:不再有手动 complete)
function setEventStatus(id, statusAction) { return cloud.callFn('event', { action: statusAction, id }); }
function listFavorites() { return cloud.callFn('event', { action: 'favoriteList' }); }
function listFavoriteEvents() {
  return cloud.callFn('event', { action: 'favoriteEvents' }).then((l) => (l || []).map((e) => {
    const ev = normalize(Object.assign({}, e));
    ev.isFav = true;
    return ev;
  }));
}
function toggleFavorite(eventId) { return cloud.callFn('event', { action: 'favoriteToggle', eventId }); }
function getVenueSettings() { return cloud.callFn('event', { action: 'settingsGet' }); }
function adminDashboard() { return cloud.callFn('event', { action: 'adminDashboard' }); }

// ── Registrations ──
function registerEvent(eventId, userSnapshot) {
  return cloud.callFn('registration', { action: 'create', eventId, userSnapshot: userSnapshot || {} });
}
function cancelRegistration(eventId) {
  return cloud.callFn('registration', { action: 'cancel', eventId });
}
function listMyEvents() {
  return cloud.callFn('registration', { action: 'listMine' }).then((l) => (l || []).map((e) => {
    const ev = normalize(Object.assign({}, e));
    ev.registered = true;
    return ev;
  }));
}
function isRegistered(eventId) {
  return cloud.callFn('registration', { action: 'isRegistered', eventId }).then((d) => !!(d && d.registered));
}
// 完整状态(是否已报名 + 该报名是否关联已支付订单),供取消弹层判定退款提示用;
// isRegistered 的布尔简化版保留给不关心付款状态的调用方。
function registrationStatus(eventId) {
  return cloud.callFn('registration', { action: 'isRegistered', eventId })
    .then((d) => d || { registered: false, paidOrder: false });
}
function listRegistrations(eventId) {
  return cloud.callFn('registration', { action: 'listByEvent', eventId });
}

// ── Orders(付费报名)──
function createOrder(eventId, userSnapshot) {
  return cloud.callFn('order', { action: 'create', eventId, userSnapshot: userSnapshot || {} });
}
function confirmOrderPaid(orderId) { return cloud.callFn('order', { action: 'confirmPaid', orderId }); }
function mockPayOrder(orderId) { return cloud.callFn('order', { action: 'mockPay', orderId }); }
function cancelOrder(orderId) { return cloud.callFn('order', { action: 'cancel', orderId }); }

// ── Heart profiles ──

function myHeartProfile() {
  if (cloud.available()) return cloud.callFn('heartProfile', { action: 'mine' }).then((p) => (p ? normalizeHeartProfile(p) : null));
  return Promise.resolve(null);
}
function upsertHeartProfile(d) { return cloud.callFn('heartProfile', { action: 'upsert', data: d }); }
// Exchange a getPhoneNumber button's one-time code for the user's real phone
// (server-side via cloud.openapi); resolves with a masked number for display.
function bindHeartPhone(code) { return cloud.callFn('users', { action: 'bindPhone', code }); }
function deleteHeartProfile() { return cloud.callFn('heartProfile', { action: 'delete' }); }
function setHeartVisibility(visible) { return cloud.callFn('heartProfile', { action: 'setVisibility', visible }); }
function browseHeartProfiles(limit) {
  if (cloud.available()) return cloud.callFn('heartProfile', { action: 'browse', limit }).then((l) => (l || []).map(normalizeHeartProfile));
  return Promise.resolve([]);
}
function getHeartProfile(id) { return cloud.callFn('heartProfile', { action: 'get', id }).then(normalizeHeartProfile); }
function adminListHeartProfiles() {
  return cloud.callFn('heartProfile', { action: 'adminList' }).then((l) => (l || []).map(normalize));
}
function adminUpdateHeartProfile(id, patch) {
  return cloud.callFn('heartProfile', Object.assign({ action: 'adminUpdate', id }, patch));
}

// ── Attitudes / mutuals ──
function likeHeartUser(targetProfileId) { return cloud.callFn('like', { action: 'like', targetProfileId }); }
function blockHeartUser(targetProfileId) { return cloud.callFn('like', { action: 'block', targetProfileId }); }
function cancelHeartUserLike(targetProfileId) { return cloud.callFn('like', { action: 'cancel', targetProfileId }); }
function heartReceivedCount() {
  if (cloud.available()) return cloud.callFn('like', { action: 'receivedCount' });
  return Promise.resolve({ receivedLikeCount: 0, matchCount: 0 });
}
function myMatches() {
  if (cloud.available()) return cloud.callFn('like', { action: 'myMatches' });
  return Promise.resolve([]);
}
function myLikes() {
  if (cloud.available()) return cloud.callFn('like', { action: 'myLikes' });
  return Promise.resolve([]);
}
function adminHeartProfileStats(profileId) {
  if (cloud.available()) return cloud.callFn('like', { action: 'adminProfileStats', profileId });
  return Promise.resolve({ receivedLikes: 0, matches: 0 });
}
function adminHeartRecent() {
  if (cloud.available()) return cloud.callFn('like', { action: 'adminRecent' });
  return Promise.resolve({ todayLikes: 0, totalMatches: 0, matchPairs: [] });
}

// ── Date invites(约会邀约,ADR 0004)──
// 服务端返回的邀约视图已含对方 snap 与场次详情,客户端不再逐个回查。
function listDateInvites() {
  if (cloud.available()) return cloud.callFn('invite', { action: 'listMine' });
  return Promise.resolve({ sent: [], received: [], counts: { sentPending: 0, receivedPending: 0 } });
}
function createDateInvite(targetProfileId, eventIds, message) {
  return cloud.callFn('invite', { action: 'create', targetProfileId, eventIds, message });
}
function withdrawDateInvite(inviteId) { return cloud.callFn('invite', { action: 'withdraw', inviteId }); }
function declineDateInvite(inviteId) { return cloud.callFn('invite', { action: 'decline', inviteId }); }
function snoozeDateInvite(inviteId) { return cloud.callFn('invite', { action: 'snooze', inviteId }); }
function confirmDateInvite(inviteId, eventId) { return cloud.callFn('invite', { action: 'confirm', inviteId, eventId }); }
function counterDateInvite(inviteId, eventIds, message) {
  return cloud.callFn('invite', { action: 'counter', inviteId, eventIds, message });
}
function markDateInviteSeen(inviteId) { return cloud.callFn('invite', { action: 'markConfirmedSeen', inviteId }); }
function setDateInviteCamera(inviteId, onCamera) { return cloud.callFn('invite', { action: 'setCamera', inviteId, onCamera }); }

module.exports = {
  listEvents, getEvent, createEvent, updateEvent, deleteEvent, setEventStatus,
  listFavorites, listFavoriteEvents, toggleFavorite, getVenueSettings, adminDashboard,
  registerEvent, cancelRegistration, listMyEvents, isRegistered, registrationStatus, listRegistrations,
  createOrder, confirmOrderPaid, mockPayOrder, cancelOrder,
  myHeartProfile, upsertHeartProfile, bindHeartPhone, deleteHeartProfile, setHeartVisibility,
  browseHeartProfiles, getHeartProfile, adminListHeartProfiles, adminUpdateHeartProfile,
  likeHeartUser, blockHeartUser, cancelHeartUserLike, heartReceivedCount, myMatches, myLikes,
  adminHeartProfileStats, adminHeartRecent,
  listDateInvites, createDateInvite, withdrawDateInvite, declineDateInvite, snoozeDateInvite,
  confirmDateInvite, counterDateInvite, markDateInviteSeen, setDateInviteCamera,
};
