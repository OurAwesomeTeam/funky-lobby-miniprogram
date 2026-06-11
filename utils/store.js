// Persisted state for lightweight local UI flags only.

const APP_MODE_KEY = 'fl:app-mode';
const ANON_KEY = 'fl:anon-likes-seen';
const LEGACY_ADMIN_KEY = 'fl:is-admin';
const LEGACY_ONBOARD_KEY = 'fl:onboarded';
const APP_MODE_USER = 'user';
const APP_MODE_ADMIN = 'admin';

function setGlobal(key, value) {
  try {
    const app = getApp();
    if (app && app.globalData) app.globalData[key] = value;
  } catch (e) {}
}

function normalizeAppMode(v) {
  return v === APP_MODE_ADMIN ? APP_MODE_ADMIN : APP_MODE_USER;
}

// ── Session mirrors ──
// Role and onboarded are not persisted. They are filled from the cloud whoami
// response during app bootstrap and only live in globalData for this app run.
function getAdmin() {
  try {
    const app = getApp();
    return !!(app && app.globalData && app.globalData.isAdmin);
  } catch (e) { return false; }
}
function setAdmin(v) { setGlobal('isAdmin', !!v); }
function getAppMode() {
  try {
    const stored = wx.getStorageSync(APP_MODE_KEY);
    if (stored === APP_MODE_ADMIN || stored === APP_MODE_USER) return stored;
  } catch (e) {}
  return APP_MODE_USER;
}
function setAppMode(v) {
  const mode = normalizeAppMode(v);
  try { wx.setStorageSync(APP_MODE_KEY, mode); } catch (e) {}
  setGlobal('appMode', mode);
  return mode;
}
function getOnboarded() {
  try {
    const app = getApp();
    return !!(app && app.globalData && app.globalData.onboarded);
  } catch (e) { return false; }
}
function setOnboarded(v) { setGlobal('onboarded', !!v); }

// ── Anonymous likes "seen" counter (results tab) ──
function getAnonSeen() { try { return Number(wx.getStorageSync(ANON_KEY)) || 0; } catch (e) { return 0; } }
function setAnonSeen(n) { try { wx.setStorageSync(ANON_KEY, n); } catch (e) {} }

function hydrate() {
  try { wx.removeStorageSync(LEGACY_ADMIN_KEY); } catch (e) {}
  try { wx.removeStorageSync(LEGACY_ONBOARD_KEY); } catch (e) {}
}

module.exports = {
  getAdmin, setAdmin, getOnboarded, setOnboarded,
  getAppMode, setAppMode,
  APP_MODE_USER, APP_MODE_ADMIN,
  getAnonSeen, setAnonSeen,
  hydrate,
};
