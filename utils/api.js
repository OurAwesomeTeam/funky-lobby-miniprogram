// Front-end data-access layer. Calls cloud functions when cloud is configured,
// otherwise falls back to the local seed data in data.js so the prototype still
// runs offline. Cloud docs use `_id`; we mirror it to `id` so existing WXML that
// binds `item.id` / `ev.id` keeps working unchanged.
const cloud = require('./cloud.js');
const data = require('./data.js');
const store = require('./store.js');

function statusOf(e) { return e.status || (e.draft ? 'draft' : 'published'); }

function normalize(e) {
  if (e && e._id && e.id === undefined) e.id = e._id;
  if (e && e.registered === undefined) e.registered = false;
  return e;
}

function normalizeHeartProfile(p) {
  normalize(p);
  if (p && Array.isArray(p.photos)) p.photo = p.photos[0] || '';
  return p;
}

// ── Events ──
function listEvents(opts) {
  opts = opts || {};
  if (cloud.available()) {
    return cloud.callFn('event', { action: 'list', status: opts.status })
      .then((list) => (list || []).map((e) => {
        const ev = normalize(Object.assign({}, e));
        ev.registered = false;
        return ev;
      }));
  }
  let arr = data.EVENTS.slice();
  arr = opts.status
    ? arr.filter((e) => statusOf(e) === opts.status)
    : arr.filter((e) => statusOf(e) === 'published');
  arr.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  return Promise.resolve(arr.map((e) => {
    const ev = normalize(Object.assign({}, e));
    ev.registered = store.isRegistered(ev.id);
    return ev;
  }));
}

function getEvent(id) {
  if (cloud.available()) {
    return cloud.callFn('event', { action: 'get', id }).then((e) => {
      const ev = normalize(Object.assign({}, e));
      ev.registered = false;
      return ev;
    });
  }
  const e = data.EVENTS.find((x) => (x._id || x.id) === id) || data.EVENTS[0];
  const ev = normalize(Object.assign({}, e));
  ev.registered = store.isRegistered(ev.id);
  return Promise.resolve(ev);
}

function createEvent(d) { return cloud.callFn('event', { action: 'create', data: d }); }
function updateEvent(id, d) { return cloud.callFn('event', { action: 'update', id, data: d }); }
function deleteEvent(id) { return cloud.callFn('event', { action: 'delete', id }); }
// statusAction: 'publish' | 'unpublish' | 'complete'
function setEventStatus(id, statusAction) { return cloud.callFn('event', { action: statusAction, id }); }

// ── Registrations ──
function registerEvent(eventId, userSnapshot) {
  return cloud.callFn('registration', { action: 'create', eventId, userSnapshot: userSnapshot || {} });
}
function cancelRegistration(eventId) {
  return cloud.callFn('registration', { action: 'cancel', eventId });
}
function listMyEvents() {
  if (cloud.available()) {
    return cloud.callFn('registration', { action: 'listMine' }).then((l) => (l || []).map((e) => {
      const ev = normalize(Object.assign({}, e));
      ev.registered = true;
      return ev;
    }));
  }
  return Promise.resolve(data.EVENTS
    .filter((e) => store.isRegistered(e.id))
    .map((e) => {
      const ev = normalize(Object.assign({}, e));
      ev.registered = true;
      return ev;
    }));
}
function isRegistered(eventId) {
  if (cloud.available()) {
    return cloud.callFn('registration', { action: 'isRegistered', eventId }).then((d) => !!(d && d.registered));
  }
  return Promise.resolve(store.isRegistered(eventId));
}
function listRegistrations(eventId) {
  return cloud.callFn('registration', { action: 'listByEvent', eventId });
}

// ── Heart profiles ──
function myHeartProfile() {
  if (cloud.available()) return cloud.callFn('heartProfile', { action: 'mine' }).then((p) => (p ? normalize(p) : null));
  return Promise.resolve(null);
}
function upsertHeartProfile(d) { return cloud.callFn('heartProfile', { action: 'upsert', data: d }); }
function deleteHeartProfile() { return cloud.callFn('heartProfile', { action: 'delete' }); }
function setHeartVisibility(visible) { return cloud.callFn('heartProfile', { action: 'setVisibility', visible }); }
function browseHeartProfiles(limit) {
  if (cloud.available()) return cloud.callFn('heartProfile', { action: 'browse', limit }).then((l) => (l || []).map(normalizeHeartProfile));
  return Promise.resolve([]);
}
function getHeartProfile(id) { return cloud.callFn('heartProfile', { action: 'get', id }).then(normalize); }
function adminListHeartProfiles() {
  return cloud.callFn('heartProfile', { action: 'adminList' }).then((l) => (l || []).map(normalize));
}
function adminUpdateHeartProfile(id, patch) {
  return cloud.callFn('heartProfile', Object.assign({ action: 'adminUpdate', id }, patch));
}

module.exports = {
  statusOf,
  listEvents, getEvent, createEvent, updateEvent, deleteEvent, setEventStatus,
  registerEvent, cancelRegistration, listMyEvents, isRegistered, listRegistrations,
  myHeartProfile, upsertHeartProfile, deleteHeartProfile, setHeartVisibility,
  browseHeartProfiles, getHeartProfile, adminListHeartProfiles, adminUpdateHeartProfile,
  likeProfile, passProfile, cancelLike, heartReceivedCount, myMatches, adminHeartRecent,
};

// ── Likes / mutuals ──
function likeProfile(toProfileId) { return cloud.callFn('like', { action: 'like', toProfileId }); }
function passProfile(toProfileId) { return cloud.callFn('like', { action: 'pass', toProfileId }); }
function cancelLike(toProfileId) { return cloud.callFn('like', { action: 'cancel', toProfileId }); }
function heartReceivedCount() {
  if (cloud.available()) return cloud.callFn('like', { action: 'receivedCount' });
  return Promise.resolve({ receivedLikeCount: 0, matchCount: 0 });
}
function myMatches() {
  if (cloud.available()) return cloud.callFn('like', { action: 'myMatches' });
  return Promise.resolve([]);
}
function adminHeartRecent() {
  if (cloud.available()) return cloud.callFn('like', { action: 'adminRecent' });
  return Promise.resolve({ todayLikes: 0, totalMatches: 0, matchPairs: [] });
}
