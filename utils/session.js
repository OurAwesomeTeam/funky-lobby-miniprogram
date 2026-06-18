// Client mirror of the cloud whoami result (identity resolution, ADR 0001).
// Identity is the OpenID; there is no product login state. globalData carries
// openid/role/user for this app run only — nothing is persisted locally except
// the role hint (see store.getRoleHint), so role-gated UI can render before the
// whoami round trip.
const store = require('./store.js');

function globalData() {
  try {
    const app = getApp();
    return app && app.globalData ? app.globalData : null;
  } catch (e) {
    return null;
  }
}

function bumpVersion(g) {
  if (!g) return 0;
  g.sessionVersion = (Number(g.sessionVersion) || 0) + 1;
  return g.sessionVersion;
}

function applyServerUser(res) {
  const g = globalData();
  const role = (res && res.role) || 'user';

  if (g) {
    g.cloudReady = !!res;
    g.openid = (res && res.openid) || null;
    g.role = role;
    g.user = res || null;
    g.isAdmin = role === 'admin';
    bumpVersion(g);
  }
  // Persist the authoritative role as next launch's optimistic hint (ADR 0001).
  store.setRoleHint(res ? role : '');

  return !!res;
}

// Optimistically prefill role from the persisted hint of the last whoami
// response, so role-gated UI (e.g. the staff entrance on welcome) can render
// before the cloud round trip. The hint is corrected by applyServerUser /
// clearIdentity once whoami settles; servers validate role on every call.
function hydrateRoleHint() {
  const g = globalData();
  if (!g) return;
  const hint = store.getRoleHint();
  if (!hint) return;
  g.role = hint;
  g.isAdmin = hint === 'admin';
  bumpVersion(g);
}

// Patch the cached display profile (nickName/avatar) on globalData.user after
// the user supplies or edits it — e.g. on the registration card, whose
// registration.create persists the same profile to the users record server-side
// (ADR 0001). Keeping the in-session mirror in sync means the profile header and
// the next registration's prefill reflect it immediately, without waiting for
// the next whoami; the next whoami reconciles it authoritatively.
function setDisplayProfile(profile) {
  const g = globalData();
  if (!g) return;
  g.user = Object.assign({}, g.user, {
    nickName: (profile && profile.nickName) || '',
    avatar: (profile && profile.avatar) || null,
  });
  bumpVersion(g);
}

function clearIdentity() {
  const g = globalData();
  if (g) {
    g.cloudReady = false;
    g.openid = null;
    g.role = 'user';
    g.user = null;
    g.isAdmin = false;
    bumpVersion(g);
  }
  store.setAppMode(store.APP_MODE_USER);
}

function openid() {
  const g = globalData();
  return (g && g.openid) || null;
}

function isAdmin() {
  const g = globalData();
  return !!(g && g.isAdmin);
}

function version() {
  const g = globalData();
  return Number(g && g.sessionVersion) || 0;
}

module.exports = {
  applyServerUser,
  hydrateRoleHint,
  setDisplayProfile,
  clearIdentity,
  isAdmin,
  openid,
  version,
};
