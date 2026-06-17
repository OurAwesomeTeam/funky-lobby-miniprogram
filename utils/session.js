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
  const loggedIn = !!(res && res.onboarded);
  const role = (res && res.role) || 'user';
  const admin = role === 'admin';

  if (g) {
    g.cloudReady = !!res;
    g.openid = (res && res.openid) || null;
    g.role = role;
    g.onboarded = loggedIn;
    g.user = loggedIn ? res : null;
    g.isAdmin = admin;
    bumpVersion(g);
  }
  // Persist the authoritative role as next launch's optimistic hint (ADR 0001).
  store.setRoleHint(res ? role : '');

  return loggedIn;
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

function clearLocalSession() {
  const g = globalData();
  if (g) {
    g.onboarded = false;
    g.user = null;
    bumpVersion(g);
  }
  store.setAppMode(store.APP_MODE_USER);
}

function clearIdentity() {
  clearLocalSession();
  const g = globalData();
  if (g) {
    g.cloudReady = false;
    g.openid = null;
    g.role = 'user';
    g.isAdmin = false;
    bumpVersion(g);
  }
}

function isLoggedIn() {
  const g = globalData();
  return !!(g && g.onboarded);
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
  clearLocalSession,
  clearIdentity,
  isLoggedIn,
  isAdmin,
  openid,
  version,
};
