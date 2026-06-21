// Persisted state for lightweight local UI flags only.

const APP_MODE_KEY = 'fl:app-mode';
const ROLE_HINT_KEY = 'fl:role-hint';
const HEART_PROFILE_HINT_KEY = 'fl:heart-profile-hint';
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

// Role is mirrored to storage as an optimistic hint (ADR 0001), so admin UI can
// render before the whoami round trip. The hint is written only from
// authoritative whoami responses and corrected by the next one; every admin API
// validates role server-side. Identity itself is never persisted.
function getRoleHint() {
  try {
    const v = wx.getStorageSync(ROLE_HINT_KEY);
    return typeof v === 'string' ? v : '';
  } catch (e) { return ''; }
}
function setRoleHint(role) {
  try {
    if (role) wx.setStorageSync(ROLE_HINT_KEY, role);
    else wx.removeStorageSync(ROLE_HINT_KEY);
  } catch (e) {}
}

// 心动资料存在性的乐观提示:与 roleHint 同样的契约 —— 不持久化身份,只记「本机
// 上次用户是否有心动资料」,让心动视图在 browse 云端往返返回前就能决定加载期是否
// 钉住底部子导航(无资料则不渲染,避免先闪后消)。真实资料状态(browse /
// myHeartProfile / 删除)学到后即纠正;清除即代表无资料或未知。
function getHeartProfileHint() {
  try { return wx.getStorageSync(HEART_PROFILE_HINT_KEY) === true; } catch (e) { return false; }
}
function setHeartProfileHint(has) {
  try {
    if (has) wx.setStorageSync(HEART_PROFILE_HINT_KEY, true);
    else wx.removeStorageSync(HEART_PROFILE_HINT_KEY);
  } catch (e) {}
}

// ── Anonymous likes "seen" counter (results tab) ──
function getAnonSeen() { try { return Number(wx.getStorageSync(ANON_KEY)) || 0; } catch (e) { return 0; } }
function setAnonSeen(n) { try { wx.setStorageSync(ANON_KEY, n); } catch (e) {} }

function hydrate() {
  // Drop storage keys from the removed product-login model (ADR 0001).
  try { wx.removeStorageSync(LEGACY_ADMIN_KEY); } catch (e) {}
  try { wx.removeStorageSync(LEGACY_ONBOARD_KEY); } catch (e) {}
}

module.exports = {
  getRoleHint, setRoleHint,
  getHeartProfileHint, setHeartProfileHint,
  getAppMode, setAppMode,
  APP_MODE_USER, APP_MODE_ADMIN,
  getAnonSeen, setAnonSeen,
  hydrate,
};
