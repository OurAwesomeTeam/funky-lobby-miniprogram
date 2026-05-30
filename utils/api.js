// Front-end data-access layer. Calls cloud functions when cloud is configured,
// otherwise falls back to the local seed data in data.js so the prototype still
// runs offline. Cloud docs use `_id`; we mirror it to `id` so existing WXML that
// binds `item.id` / `ev.id` keeps working unchanged.
const cloud = require('./cloud.js');
const data = require('./data.js');

function statusOf(e) { return e.status || (e.draft ? 'draft' : 'published'); }

function normalize(e) {
  if (e && e._id && e.id === undefined) e.id = e._id;
  if (e && e.registered === undefined) e.registered = false;
  return e;
}

// ── Events ──
function listEvents(opts) {
  opts = opts || {};
  if (cloud.available()) {
    return cloud.callFn('event', { action: 'list', status: opts.status })
      .then((list) => (list || []).map(normalize));
  }
  let arr = data.EVENTS.slice();
  arr = opts.status
    ? arr.filter((e) => statusOf(e) === opts.status)
    : arr.filter((e) => statusOf(e) === 'published');
  arr.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  return Promise.resolve(arr.map(normalize));
}

function getEvent(id) {
  if (cloud.available()) {
    return cloud.callFn('event', { action: 'get', id }).then(normalize);
  }
  const e = data.EVENTS.find((x) => (x._id || x.id) === id) || data.EVENTS[0];
  return Promise.resolve(normalize(Object.assign({}, e)));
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
    return cloud.callFn('registration', { action: 'listMine' }).then((l) => (l || []).map(normalize));
  }
  return Promise.resolve(data.EVENTS.filter((e) => e.registered).map((e) => normalize(Object.assign({}, e))));
}
function isRegistered(eventId) {
  if (cloud.available()) {
    return cloud.callFn('registration', { action: 'isRegistered', eventId }).then((d) => !!(d && d.registered));
  }
  return Promise.resolve(false);
}
function listRegistrations(eventId) {
  return cloud.callFn('registration', { action: 'listByEvent', eventId });
}

module.exports = {
  statusOf,
  listEvents, getEvent, createEvent, updateEvent, deleteEvent, setEventStatus,
  registerEvent, cancelRegistration, listMyEvents, isRegistered, listRegistrations,
};
