// Session + persisted state: favorites, registration, admin/onboarded flags,
// and heart-profile visibility. Mutates the shared data singletons so every
// page sees the same source of truth.
const data = require('./data.js');

const FAV_KEY = 'fl:favorited-events';
const REG_KEY = 'fl:registered-events';
const ADMIN_KEY = 'fl:is-admin';
const ONBOARD_KEY = 'fl:onboarded';
const VIS_KEY = 'fl:heart-visibility';
const ANON_KEY = 'fl:anon-likes-seen';

function readArr(key) {
  try { return wx.getStorageSync(key) || []; } catch (e) { return []; }
}
function writeArr(key, arr) {
  try { wx.setStorageSync(key, arr); } catch (e) {}
}

// ── Favorites ──
function getFavorites() { return readArr(FAV_KEY); }
function isFav(id) { return getFavorites().indexOf(id) !== -1; }
function toggleFav(id) {
  const list = getFavorites();
  const i = list.indexOf(id);
  if (i === -1) list.push(id); else list.splice(i, 1);
  writeArr(FAV_KEY, list);
  return list.indexOf(id) !== -1;
}

// ── Registration ──
function markRegistered(id) {
  const list = readArr(REG_KEY);
  if (list.indexOf(id) === -1) list.push(id);
  writeArr(REG_KEY, list);
  const ev = data.EVENTS.find((e) => e.id === id);
  if (ev) ev.registered = true;
}
function isRegistered(id) {
  const ev = data.EVENTS.find((e) => e.id === id);
  return !!(ev && ev.registered) || readArr(REG_KEY).indexOf(id) !== -1;
}

// ── Session flags ──
function getAdmin() { try { return !!wx.getStorageSync(ADMIN_KEY); } catch (e) { return false; } }
function setAdmin(v) { try { wx.setStorageSync(ADMIN_KEY, !!v); } catch (e) {} getApp().globalData.isAdmin = !!v; }
function getOnboarded() { try { return !!wx.getStorageSync(ONBOARD_KEY); } catch (e) { return false; } }
function setOnboarded(v) { try { wx.setStorageSync(ONBOARD_KEY, !!v); } catch (e) {} getApp().globalData.onboarded = !!v; }

// ── Heart profile visibility ──
function toggleVisibility(id) {
  const p = data.HEART_PROFILES.find((x) => x.id === id);
  if (!p) return;
  p.visible = !p.visible;
  if (p.visible) p.flag = null;
  const map = {};
  data.HEART_PROFILES.forEach((x) => { map[x.id] = x.visible; });
  try { wx.setStorageSync(VIS_KEY, map); } catch (e) {}
}

// ── Anonymous likes "seen" counter (results tab) ──
function getAnonSeen() { try { return Number(wx.getStorageSync(ANON_KEY)) || 0; } catch (e) { return 0; } }
function setAnonSeen(n) { try { wx.setStorageSync(ANON_KEY, n); } catch (e) {} }

// Apply persisted state onto in-memory singletons at launch.
function hydrate() {
  readArr(REG_KEY).forEach((id) => {
    const ev = data.EVENTS.find((e) => e.id === id);
    if (ev) ev.registered = true;
  });
  let vis = null;
  try { vis = wx.getStorageSync(VIS_KEY); } catch (e) {}
  if (vis) {
    data.HEART_PROFILES.forEach((p) => {
      if (typeof vis[p.id] === 'boolean') {
        p.visible = vis[p.id];
        if (p.visible) p.flag = null;
      }
    });
  }
}

module.exports = {
  getFavorites, isFav, toggleFav,
  markRegistered, isRegistered,
  getAdmin, setAdmin, getOnboarded, setOnboarded,
  toggleVisibility, getAnonSeen, setAnonSeen,
  hydrate,
};
