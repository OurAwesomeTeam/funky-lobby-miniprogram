// Role hint (ADR 0001 amendment 2026-06-12): the last whoami role is persisted
// to storage and optimistically prefilled into globalData on launch, so
// role-gated UI renders before the whoami round trip. These tests pin the
// write/correct/keep rules of that hint.
const assert = require('assert');

const storage = new Map();
global.wx = {
  getStorageSync: (k) => (storage.has(k) ? storage.get(k) : ''),
  setStorageSync: (k, v) => { storage.set(k, v); },
  removeStorageSync: (k) => { storage.delete(k); },
};

let app;
function resetApp() {
  app = {
    globalData: {
      isAdmin: false, appMode: 'user', onboarded: false, cloudReady: false,
      openid: null, role: 'user', user: null, sessionVersion: 0,
    },
  };
}
global.getApp = () => app;

const session = require('../../utils/session.js');
const store = require('../../utils/store.js');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

test('no hint stored → hydrateRoleHint leaves the default non-admin state', () => {
  storage.clear();
  resetApp();
  session.hydrateRoleHint();
  assert.strictEqual(session.isAdmin(), false);
  assert.strictEqual(app.globalData.role, 'user');
});

test('applyServerUser persists the authoritative role as the hint', () => {
  storage.clear();
  resetApp();
  session.applyServerUser({ openid: 'o1', role: 'admin', onboarded: true });
  assert.strictEqual(store.getRoleHint(), 'admin');
});

test('stored admin hint → hydrateRoleHint prefills isAdmin before whoami', () => {
  resetApp();
  session.hydrateRoleHint();
  assert.strictEqual(session.isAdmin(), true);
  assert.strictEqual(app.globalData.role, 'admin');
  // The hint never marks the cloud session as established.
  assert.strictEqual(app.globalData.cloudReady, false);
});

test('whoami failure (clearIdentity) hides admin now but keeps the hint', () => {
  resetApp();
  session.hydrateRoleHint();
  session.clearIdentity();
  assert.strictEqual(session.isAdmin(), false);
  assert.strictEqual(store.getRoleHint(), 'admin');
});

test('whoami returning a non-admin role downgrades the hint', () => {
  resetApp();
  session.hydrateRoleHint();
  session.applyServerUser({ openid: 'o1', role: 'user', onboarded: true });
  assert.strictEqual(session.isAdmin(), false);
  assert.strictEqual(store.getRoleHint(), 'user');
  resetApp();
  session.hydrateRoleHint();
  assert.strictEqual(session.isAdmin(), false);
});

// Heart-profile hint: same optimistic-prefill contract as the role hint, used by
// the heart Lobby view to decide (synchronously, before the browse round trip)
// whether to pin the bottom sub-nav during loading — so a no-profile user never
// sees the sub-nav flash in and out.
test('heart-profile hint defaults to false when nothing stored', () => {
  storage.clear();
  assert.strictEqual(store.getHeartProfileHint(), false);
});

test('setHeartProfileHint(true) persists, (false) clears it', () => {
  storage.clear();
  store.setHeartProfileHint(true);
  assert.strictEqual(store.getHeartProfileHint(), true);
  store.setHeartProfileHint(false);
  assert.strictEqual(store.getHeartProfileHint(), false);
});

console.log('sessionRoleHint: ' + passed + ' tests passed');
