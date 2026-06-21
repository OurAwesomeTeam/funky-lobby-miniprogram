// 个人中心头部身份优先级:心动资料(funky lobby)优先级最高,其用户名(displayName)
// 与主图(photos[0])覆盖 users 记录的昵称/头像;心动资料缺某项才回退到 users 记录,
// 没有心动资料才用 users 记录,都没有显示占位首字母。
const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PROFILE_VIEW = path.join(ROOT, 'components/home-views/profile/profile.js');

let passed = 0;

async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

async function flushAll() {
  await flush();
  await flush();
  await flush();
}

function resetGlobals() {
  delete global.Component;
  delete global.getApp;
}

function stubModule(absPath, exportsValue) {
  require.cache[absPath] = { id: absPath, filename: absPath, loaded: true, exports: exportsValue };
}

function clearModule(absPath) {
  delete require.cache[absPath];
}

// setData that resolves dot-paths ('user.nickName') the way the WeChat runtime does.
function setByPath(obj, dotPath, value) {
  const parts = dotPath.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (cur[parts[i]] == null) cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

// Build a fresh profile-view instance with the network/identity deps stubbed.
//   globalData : the app's globalData object (read live, so tests can mutate it)
//   heartProfile : value (or deferred-returning fn) the stubbed api.myHeartProfile resolves to
function loadProfileView(opts) {
  opts = opts || {};
  const globalData = opts.globalData || {};
  const calls = { myHeartProfile: 0 };

  const apiPath = path.join(ROOT, 'utils/api.js');
  const overlayPath = path.join(ROOT, 'utils/overlay-router.js');
  const eventsStorePath = path.join(ROOT, 'utils/events-store.js');
  const dataPath = path.join(ROOT, 'utils/data.js');
  const myEventsPath = path.join(ROOT, 'utils/myEvents.js');
  const heartEventsPath = path.join(ROOT, 'utils/heart-profile-events.js');

  [PROFILE_VIEW, apiPath, overlayPath, eventsStorePath, dataPath, myEventsPath, heartEventsPath].forEach(clearModule);

  // data.js / myEvents.js / heart-profile-events.js are pure (the last reads
  // getApp().globalData) — load the real ones so version bumps go through the real path.
  stubModule(apiPath, {
    myHeartProfile() {
      calls.myHeartProfile += 1;
      const v = typeof opts.heartProfile === 'function' ? opts.heartProfile() : opts.heartProfile;
      return Promise.resolve(v !== undefined ? v : null);
    },
  });
  stubModule(overlayPath, { open() {}, replace() {} });
  const fakeStore = {
    activate() {}, deactivate() {}, load() {},
    snapshot() { return { loaded: false, mine: [], favEvents: [] }; },
    subscribe() { return () => {}; },
  };
  stubModule(eventsStorePath, { getSharedEventsStore: () => fakeStore });

  global.getApp = () => ({ globalData, ready: Promise.resolve(null) });

  let definition = null;
  global.Component = (def) => { definition = def; };
  require(PROFILE_VIEW);
  assert(definition, 'profile view component should register');

  const instance = {
    data: JSON.parse(JSON.stringify(definition.data)),
    setData(patch) { Object.keys(patch || {}).forEach((k) => setByPath(this.data, k, patch[k])); },
  };
  Object.keys(definition.methods).forEach((key) => {
    instance[key] = definition.methods[key].bind(instance);
  });
  return { instance, calls, globalData };
}

async function testHeartOverridesUsersRecord() {
  resetGlobals();
  const { instance } = loadProfileView({
    globalData: { user: { nickName: '阿哲', avatar: 'cloud://users-avatar' } },
    heartProfile: { displayName: 'Kai 凯', photos: ['cloud://heart-photo', 'cloud://b'] },
  });
  instance.refresh();
  await flushAll();
  assert.strictEqual(instance.data.user.nickName, 'Kai 凯', 'heart displayName overrides users nickName');
  assert.strictEqual(instance.data.user.avatar, 'cloud://heart-photo', 'heart photos[0] overrides users avatar');
  assert.strictEqual(instance.data.user.initial, 'K', 'initial derived from the displayed (heart) name');
}

async function testHeartUsedWhenUsersEmpty() {
  resetGlobals();
  const { instance } = loadProfileView({
    globalData: { user: { nickName: '', avatar: null } },
    heartProfile: { displayName: 'Kai 凯', photos: ['cloud://heart-photo'] },
  });
  instance.refresh();
  await flushAll();
  assert.strictEqual(instance.data.user.nickName, 'Kai 凯');
  assert.strictEqual(instance.data.user.avatar, 'cloud://heart-photo');
}

async function testHeartNickButNoPhotoFallsBackToUsersAvatar() {
  resetGlobals();
  const { instance } = loadProfileView({
    globalData: { user: { nickName: '阿哲', avatar: 'cloud://users-avatar' } },
    heartProfile: { displayName: 'Kai 凯', photos: [] },
  });
  instance.refresh();
  await flushAll();
  assert.strictEqual(instance.data.user.nickName, 'Kai 凯', 'heart name still wins');
  assert.strictEqual(instance.data.user.avatar, 'cloud://users-avatar', 'missing heart photo falls back to users avatar');
}

async function testNoHeartProfileUsesUsersRecord() {
  resetGlobals();
  const { instance } = loadProfileView({
    globalData: { user: { nickName: '阿哲', avatar: 'cloud://users-avatar' } },
    heartProfile: null,
  });
  instance.refresh();
  await flushAll();
  assert.strictEqual(instance.data.user.nickName, '阿哲', 'no heart profile → users record');
  assert.strictEqual(instance.data.user.avatar, 'cloud://users-avatar');
}

async function testNoHeartNoUsersStaysPlaceholder() {
  resetGlobals();
  const { instance } = loadProfileView({
    globalData: { user: { nickName: '', avatar: null } },
    heartProfile: null,
  });
  instance.refresh();
  await flushAll();
  assert.strictEqual(instance.data.user.nickName, '');
  assert.strictEqual(instance.data.user.avatar, null);
  assert.strictEqual(instance.data.user.initial, '·', 'placeholder initial retained');
}

async function testHeartFetchCachedAndVersionInvalidated() {
  resetGlobals();
  const globalData = { user: { nickName: '阿哲', avatar: 'cloud://users-avatar' } };
  let displayName = 'Kai 凯';
  const { instance, calls } = loadProfileView({
    globalData,
    heartProfile: () => ({ displayName, photos: ['cloud://heart-photo'] }),
  });
  instance.refresh();
  await flushAll();
  instance.refresh();
  await flushAll();
  assert.strictEqual(calls.myHeartProfile, 1, 'heart profile fetched once and cached across refreshes');

  // 心动资料编辑(改名)bump 版本号 → 后台重取并覆盖。
  displayName = 'Kai 改名';
  globalData.heartProfileChangedVersion = (globalData.heartProfileChangedVersion || 0) + 1;
  instance.refresh();
  await flushAll();
  assert.strictEqual(calls.myHeartProfile, 2, 'version bump triggers a refetch');
  assert.strictEqual(instance.data.user.nickName, 'Kai 改名', 'refetched heart profile overrides the header');
}

async function testNullHeartResultCachedNoRefetch() {
  resetGlobals();
  const { instance, calls } = loadProfileView({
    globalData: { user: { nickName: '阿哲', avatar: 'cloud://users-avatar' } },
    heartProfile: null,
  });
  instance.refresh();
  await flushAll();
  instance.refresh();
  await flushAll();
  assert.strictEqual(calls.myHeartProfile, 1, 'absence of a heart profile is cached, not re-fetched each refresh');
}

async function testHeartWinsEvenIfUsersFilledDuringFetch() {
  resetGlobals();
  const globalData = { user: { nickName: '', avatar: null } };
  let resolveHeart;
  const deferred = new Promise((r) => { resolveHeart = r; });
  const { instance } = loadProfileView({ globalData, heartProfile: () => deferred });
  instance.refresh(); // first paint uses the (empty) users record while the fetch is in flight
  await flush();
  assert.strictEqual(instance.data.user.nickName, '', 'before the fetch resolves the header uses the users record');
  // 报名流程在取数在途时填上了 users 资料;心动资料优先级更高,落地后仍以心动为准。
  globalData.user = { nickName: '阿哲', avatar: 'cloud://users-avatar' };
  resolveHeart({ displayName: 'Kai 凯', photos: ['cloud://heart-photo'] });
  await flushAll();
  assert.strictEqual(instance.data.user.nickName, 'Kai 凯', 'heart profile is the highest priority');
  assert.strictEqual(instance.data.user.avatar, 'cloud://heart-photo');
}

async function run() {
  console.log('profile identity priority (heart profile wins)');
  await test('heart displayName + photos[0] override a complete users record', testHeartOverridesUsersRecord);
  await test('heart profile used when users record is empty', testHeartUsedWhenUsersEmpty);
  await test('heart name wins, missing heart photo falls back to users avatar', testHeartNickButNoPhotoFallsBackToUsersAvatar);
  await test('no heart profile falls back to the users record', testNoHeartProfileUsesUsersRecord);
  await test('no heart profile and empty users record stays placeholder', testNoHeartNoUsersStaysPlaceholder);
  await test('caches the heart fetch and refetches + overrides on version bump', testHeartFetchCachedAndVersionInvalidated);
  await test('caches a null result without refetching each refresh', testNullHeartResultCachedNoRefetch);
  await test('heart profile wins even if users record is filled mid-fetch', testHeartWinsEvenIfUsersFilledDuringFetch);
  console.log('  ' + passed + ' passed');
}

run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
