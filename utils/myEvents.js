// "My activities" data layer. The profile page and the my-events page both show
// the union of the user's registered and favorited events, split into upcoming
// (尚未发生) and past (已结束). This module centralizes that merge + split so the
// two pages stay in sync.
const api = require('./api.js');

function pad(n) { return (n < 10 ? '0' : '') + n; }

// Local calendar day as 'YYYY-MM-DD' so it lines up with the event `date` field
// and string comparison gives chronological order. In tests config.TEST_NOW pins
// "今天" so the upcoming/past split is deterministic regardless of the real date;
// production has no TEST_NOW and falls back to the real clock. Mirrors the same
// convention in utils/heart-profile.js (referenceNow).
function todayStr() {
  try {
    const config = require('../config.js');
    if (config && config.TEST_NOW) return String(config.TEST_NOW);
  } catch (e) {}
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

// An event has "already happened" if the admin marked it completed (已结束) or its
// date is before today. Events happening today count as upcoming.
function isPast(ev, today) {
  if (!ev) return false;
  if (ev.status === 'completed') return true;
  return !!ev.date && ev.date < (today || todayStr());
}

// Union of registered + favorited, deduped by id. Each row carries both flags so
// the card can render the right affordances (报名 stamp vs. 收藏 bookmark).
function merge(regs, favs) {
  const byId = {};
  (regs || []).forEach((e) => {
    if (!e || e.id === undefined || e.id === null) return;
    byId[e.id] = Object.assign({}, e, { registered: true, isFav: !!e.isFav });
  });
  (favs || []).forEach((e) => {
    if (!e || e.id === undefined || e.id === null) return;
    if (byId[e.id]) byId[e.id].isFav = true;
    else byId[e.id] = Object.assign({}, e, { registered: false, isFav: true });
  });
  return Object.keys(byId).map((k) => byId[k]);
}

// Upcoming ascending (soonest first), past descending (most recent first).
function split(events, today) {
  const t = today || todayStr();
  const upcoming = [];
  const past = [];
  (events || []).forEach((e) => { (isPast(e, t) ? past : upcoming).push(e); });
  upcoming.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  past.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return { upcoming, past };
}

// Fetch + merge the current user's registered and favorited events.
function loadMine() {
  return Promise.all([
    api.listMyEvents().catch(() => []),
    api.listFavoriteEvents().catch(() => []),
  ]).then(([regs, favs]) => merge(regs, favs));
}

module.exports = { todayStr, isPast, merge, split, loadMine };
