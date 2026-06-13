const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const HEART_VIEW = path.join(ROOT, 'components/home-views/heart/heart.js');
const DOMAIN_HEART = path.join(ROOT, 'cloudfunctions/api/domain-heart.js');
const { createFakeDb, createFakeCloud } = require('./helpers/fake-db.js');

let passed = 0;

async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function resetGlobals() {
  delete global.Component;
  delete global.wx;
  delete global.getApp;
}

function stubModule(absPath, exportsValue) {
  require.cache[absPath] = {
    id: absPath,
    filename: absPath,
    loaded: true,
    exports: exportsValue,
  };
}

function clearModule(absPath) {
  delete require.cache[absPath];
}

function loadHeartView(stubs) {
  const apiPath = path.join(ROOT, 'utils/api.js');
  const authPath = path.join(ROOT, 'utils/auth.js');
  const cloudPath = path.join(ROOT, 'utils/cloud.js');
  const realtimePath = path.join(ROOT, 'utils/realtime.js');
  const liveQueryPath = path.join(ROOT, 'utils/live-query.js');
  const browseCachePath = path.join(ROOT, 'utils/heart-browse-cache.js');
  const overlayPath = path.join(ROOT, 'utils/overlay-router.js');
  const profileEventsPath = path.join(ROOT, 'utils/heart-profile-events.js');
  const matchStorePath = path.join(ROOT, 'utils/heart-match-store.js');
  const sessionPath = path.join(ROOT, 'utils/heart-lobby-session.js');

  [HEART_VIEW, apiPath, authPath, cloudPath, realtimePath, liveQueryPath, browseCachePath, overlayPath, profileEventsPath, matchStorePath, sessionPath].forEach(clearModule);
  stubModule(apiPath, stubs.api);
  stubModule(authPath, stubs.auth);
  stubModule(cloudPath, stubs.cloud || { available: () => false });
  if (stubs.realtime) stubModule(realtimePath, stubs.realtime);
  stubModule(overlayPath, stubs.overlayRouter || { open() {} });
  stubModule(profileEventsPath, stubs.heartProfileEvents || { currentVersion: () => 1 });
  // 庆祝层已 app 级:heart 视图与会话经 heart-match-store 喂 Match。注入惰性假 store。
  const fakeMatchStore = stubs.matchStore || {
    hasLikedMe: () => false,
    enqueueOrShowMatch: () => true,
    checkIncomingMatch: () => Promise.resolve(false),
    retract: () => {},
    dismiss: () => {},
  };
  stubModule(matchStorePath, { getSharedHeartMatchStore: () => fakeMatchStore });

  const toasts = stubs.toasts || [];
  global.wx = {
    nextTick(cb) { if (cb) cb(); },
    showToast(opts) { toasts.push(opts); },
    getWindowInfo() { return { windowHeight: 640, screenHeight: 640, safeArea: { bottom: 640 }, statusBarHeight: 0 }; },
    getSystemInfoSync() { return { windowHeight: 640, screenHeight: 640, safeArea: { bottom: 640 }, statusBarHeight: 0 }; },
    getMenuButtonBoundingClientRect() { return { bottom: 0 }; },
  };
  global.getApp = () => ({ globalData: stubs.globalData || {} });

  let definition = null;
  global.Component = (def) => { definition = def; };
  require(HEART_VIEW);
  assert(definition, 'heart view component should register');

  const instance = {
    data: JSON.parse(JSON.stringify(definition.data)),
    deck: null,
    idx: 0,
    setData(patch, cb) {
      Object.keys(patch || {}).forEach((key) => {
        this.data[key] = patch[key];
      });
      if (cb) cb();
    },
    selectComponent(selector) {
      if (selector === '#heartMine') return stubs.heartMine || null;
      if (selector === '#login') return stubs.loginSheet || null;
      return null;
    },
  };
  Object.keys(definition.methods).forEach((key) => {
    instance[key] = definition.methods[key].bind(instance);
  });
  return instance;
}

function sessionState(view) {
  return view.ensureSession().getDebugState();
}

function setDeck(view, deck, idx) {
  const state = sessionState(view);
  state.deck = deck || [];
  state.idx = idx || 0;
  view.setData({
    current: state.deck[state.idx] || null,
    empty: !(state.deck[state.idx]),
  });
}

async function flushAll() {
  await flush();
  await flush();
  await flush();
  await flush();
}

function card(id) {
  return {
    id,
    displayName: id,
    gender: 'female',
    seekingGenders: ['male'],
    photo: '/x.jpg',
  };
}

async function testAnonymousLoadShowsDeck() {
  resetGlobals();
  const calls = [];
  const view = loadHeartView({
    api: {
      browseHeartProfiles(limit) {
        calls.push(['browse', limit]);
        return Promise.resolve([card('a'), card('b')]);
      },
    },
    auth: {
      isLoggedIn: () => false,
      ensureLogin: () => Promise.resolve(false),
    },
  });

  view.load();
  await flushAll();
  assert.deepStrictEqual(calls, [['browse', 30]]);
  assert.strictEqual(view.data.needsProfile, false);
  assert.strictEqual(view.data.empty, false);
  assert.strictEqual(view.data.current.id, 'a');
}

async function testLikeContinuesAfterLoginWhenProfileExists() {
  resetGlobals();
  let loggedIn = false;
  const liked = [];
  const view = loadHeartView({
    api: {
      myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
      likeHeartUser(id) {
        liked.push(id);
        return Promise.resolve({ matched: false });
      },
    },
    auth: {
      isLoggedIn: () => loggedIn,
      ensureLogin: () => {
        loggedIn = true;
        return Promise.resolve(true);
      },
    },
  });
  setDeck(view, [card('like-target'), card('next-target')], 0);
  view.setData({ matchCelebrating: false, matchActionPending: false });

  view.onLike();
  await flushAll();
  assert.deepStrictEqual(liked, ['like-target']);
  assert.strictEqual(view.data.matchActionPending, false);
  assert.strictEqual(view.data.needsProfile, false);
  assert.deepStrictEqual(sessionState(view).deck.map((item) => item.id), ['next-target']);
  assert.strictEqual(sessionState(view).idx, 0);
  assert.strictEqual(view.data.current.id, 'next-target');
}

async function testSkipAdvancesWithoutWritingBlock() {
  resetGlobals();
  const blockedIds = [];
  const view = loadHeartView({
    api: {
      myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
      blockProfile(id) {
        blockedIds.push(id);
        return Promise.resolve({});
      },
    },
    auth: {
      isLoggedIn: () => true,
      ensureLogin: () => Promise.resolve(true),
    },
  });
  setDeck(view, [card('skip-target'), card('next-target'), card('third-target')], 0);
  view.setData({ matchCelebrating: false, matchActionPending: false });

  view.onSkip();
  await flushAll();
  assert.deepStrictEqual(blockedIds, []);
  assert.strictEqual(view.data.current.id, 'next-target');
  assert.deepStrictEqual(sessionState(view).deck.map((item) => item.id), ['skip-target', 'next-target', 'third-target']);
  assert.strictEqual(sessionState(view).idx, 1);
}

async function testSkipLastCardWrapsToDeckStart() {
  resetGlobals();
  const view = loadHeartView({
    api: {
      myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
    },
    auth: {
      isLoggedIn: () => true,
      ensureLogin: () => Promise.resolve(true),
    },
  });
  setDeck(view, [card('first-target'), card('last-target')], 1);
  view.setData({ matchCelebrating: false, matchActionPending: false });

  view.onSkip();
  await flushAll();
  assert.deepStrictEqual(sessionState(view).deck.map((item) => item.id), ['first-target', 'last-target']);
  assert.strictEqual(sessionState(view).idx, 0);
  assert.strictEqual(view.data.current.id, 'first-target');
}

async function testSkipOnlyRemainingCardShowsToast() {
  resetGlobals();
  const toasts = [];
  const view = loadHeartView({
    api: {
      myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
    },
    auth: {
      isLoggedIn: () => true,
      ensureLogin: () => Promise.resolve(true),
    },
    toasts,
  });
  setDeck(view, [card('only-target')], 0);
  view.setData({ matchCelebrating: false, matchActionPending: false });

  view.onSkip();
  await flushAll();
  assert.deepStrictEqual(sessionState(view).deck.map((item) => item.id), ['only-target']);
  assert.strictEqual(sessionState(view).idx, 0);
  assert.strictEqual(view.data.current.id, 'only-target');
  assert.deepStrictEqual(toasts, [
    { title: '当前已是最后一个候选人', icon: 'none', duration: 1600 },
  ]);
}

async function testDetailSkipAdvancesMatchingCurrentCardOnly() {
  resetGlobals();
  const view = loadHeartView({
    api: {
      myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
    },
    auth: {
      isLoggedIn: () => true,
      ensureLogin: () => Promise.resolve(true),
    },
  });
  setDeck(view, [card('detail-target'), card('next-target')], 0);
  view.setData({ matchCelebrating: false, matchActionPending: false });

  assert.strictEqual(view.skipProfileFromDetail('other-target'), false);
  assert.strictEqual(sessionState(view).idx, 0);
  assert.strictEqual(view.data.current.id, 'detail-target');

  assert.strictEqual(view.skipProfileFromDetail('detail-target'), true);
  assert.strictEqual(sessionState(view).idx, 1);
  assert.strictEqual(view.data.current.id, 'next-target');
  assert.deepStrictEqual(sessionState(view).deck.map((item) => item.id), ['detail-target', 'next-target']);
}

async function testDetailBlockRemovesMatchingCurrentCardOnly() {
  resetGlobals();
  const view = loadHeartView({
    api: {
      myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
    },
    auth: {
      isLoggedIn: () => true,
      ensureLogin: () => Promise.resolve(true),
    },
  });
  setDeck(view, [card('block-target'), card('next-target')], 0);
  view.setData({ matchActionPending: false });

  assert.strictEqual(view.blockProfileFromDetail('other-target'), false);
  assert.deepStrictEqual(sessionState(view).deck.map((item) => item.id), ['block-target', 'next-target']);
  assert.strictEqual(view.data.current.id, 'block-target');

  assert.strictEqual(view.blockProfileFromDetail('block-target'), true);
  assert.deepStrictEqual(sessionState(view).deck.map((item) => item.id), ['next-target']);
  assert.strictEqual(sessionState(view).idx, 0);
  assert.strictEqual(view.data.current.id, 'next-target');
}

async function testLikeLastCardRefillsDeckAfterRemovingCurrent() {
  resetGlobals();
  const calls = [];
  const view = loadHeartView({
    api: {
      myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
      likeHeartUser(id) {
        calls.push(['like', id]);
        return Promise.resolve({ matched: false });
      },
      browseHeartProfiles(limit) {
        calls.push(['browse', limit]);
        return Promise.resolve([card('fresh-target')]);
      },
    },
    auth: {
      isLoggedIn: () => true,
      ensureLogin: () => Promise.resolve(true),
    },
  });
  setDeck(view, [card('like-target')], 0);
  view.setData({ loading: false, needsProfile: false, matchCelebrating: false, matchActionPending: false });

  view.onLike();
  await flushAll();
  assert.deepStrictEqual(calls, [['like', 'like-target'], ['browse', 30]]);
  assert.deepStrictEqual(sessionState(view).deck.map((item) => item.id), ['fresh-target']);
  assert.strictEqual(sessionState(view).idx, 0);
  assert.strictEqual(view.data.current.id, 'fresh-target');
}

// NOTE: the in-deck bottom sheet was removed in the redesign — the heart-mine
// panel now opens via the Heart sub-nav as the 点赞页/我的资料页 overlays,
// which own their own profile gating. The former openSheet() gating tests
// were retired with that flow.

async function testCreateProfileButtonStillOpensEditorWhenMissing() {
  resetGlobals();
  let loggedIn = false;
  const opened = [];
  const view = loadHeartView({
    api: {
      myHeartProfile: () => Promise.resolve(null),
    },
    auth: {
      isLoggedIn: () => loggedIn,
      ensureLogin: () => {
        loggedIn = true;
        return Promise.resolve(true);
      },
    },
    overlayRouter: {
      open(url) { opened.push(url); },
    },
  });

  view.goEdit();
  await flushAll();
  assert.deepStrictEqual(opened, ['/pages/heart-wizard/heart-wizard']);
}

async function testBrowseServerErrorShowsRetryState() {
  resetGlobals();
  let fail = true;
  const view = loadHeartView({
    api: {
      browseHeartProfiles() {
        if (fail) return Promise.reject({ code: 500, msg: 'internal_error' });
        return Promise.resolve([card('fresh-target')]);
      },
    },
    auth: {
      isLoggedIn: () => true,
      ensureLogin: () => Promise.resolve(true),
    },
  });

  view.load();
  await flushAll();
  assert.strictEqual(view.data.loadError, true);
  assert.strictEqual(view.data.loading, false);
  assert.strictEqual(view.data.needsProfile, false);
  assert.strictEqual(view.data.current, null);

  // The retry CTA in the error state reloads and clears the error.
  fail = false;
  view.retryLoad();
  await flushAll();
  assert.strictEqual(view.data.loadError, false);
  assert.strictEqual(view.data.current.id, 'fresh-target');
  assert.strictEqual(view.data.empty, false);
}

async function testBrowseNoProfileShowsGateNotRetryState() {
  resetGlobals();
  const view = loadHeartView({
    api: {
      browseHeartProfiles: () => Promise.reject({ code: 404, msg: 'no_profile' }),
    },
    auth: {
      isLoggedIn: () => true,
      ensureLogin: () => Promise.resolve(true),
    },
  });

  view.load();
  await flushAll();
  assert.strictEqual(view.data.needsProfile, true);
  assert.strictEqual(view.data.loadError, false);
}

async function testActivateRefreshesExhaustedDeck() {
  resetGlobals();
  const calls = [];
  const view = loadHeartView({
    api: {
      browseHeartProfiles(limit) {
        calls.push(['browse', limit]);
        return Promise.resolve([card('fresh-target')]);
      },
    },
    auth: {
      isLoggedIn: () => true,
      ensureLogin: () => Promise.resolve(true),
    },
  });
  sessionState(view).loaded = true;
  setDeck(view, [], 0);
  view.setData({ current: null, empty: true, loading: false, needsProfile: false });

  view.activate();
  await flushAll();
  view.deactivate();

  assert.deepStrictEqual(calls, [['browse', 30]]);
  assert.strictEqual(view.data.current.id, 'fresh-target');
  assert.strictEqual(view.data.empty, false);
}

async function testProfileWatchRefreshesDeckOnChange() {
  resetGlobals();
  let watchHandlers = null;
  let closeCount = 0;
  let browseCount = 0;
  const capturedWhere = [];
  const view = loadHeartView({
    globalData: { openid: 'current-openid' },
    api: {
      browseHeartProfiles(limit) {
        browseCount += 1;
        const id = browseCount === 1 ? 'initial-target' : 'fresh-target';
        return Promise.resolve([card(id)]);
      },
    },
    auth: {
      isLoggedIn: () => true,
      ensureLogin: () => Promise.resolve(true),
    },
    cloud: {
      available: () => true,
      command: () => ({ neq: (value) => ({ $neq: value }) }),
      db: () => ({
        collection(name) {
          assert.strictEqual(name, 'heartProfiles');
          return {
            where(query) {
              capturedWhere.push(query);
              return {
                watch(handlers) {
                  watchHandlers = handlers;
                  return {
                    close() { closeCount += 1; },
                  };
                },
              };
            },
          };
        },
      }),
    },
  });

  view.activate();
  await flushAll();
  assert(watchHandlers, 'heartProfiles watch should be started');
  assert.deepStrictEqual(capturedWhere[0], { visible: true, status: 'published' });
  assert.strictEqual(view.data.current.id, 'initial-target');

  watchHandlers.onChange({ type: 'init' });
  await flushAll();
  assert.strictEqual(browseCount, 1, 'watch init should not trigger an extra refresh');

  watchHandlers.onChange({ type: 'update' });
  await new Promise((resolve) => setTimeout(resolve, 380));
  await flushAll();
  assert.strictEqual(browseCount, 2);
  assert.strictEqual(view.data.current.id, 'fresh-target');

  view.deactivate();
  assert.strictEqual(closeCount, 1);
}

async function testProfileWatchRetriesWhenStartReturnsEmpty() {
  resetGlobals();
  const originalSetTimeout = global.setTimeout;
  const originalClearTimeout = global.clearTimeout;
  let retry = null;
  let starts = 0;
  let closeCount = 0;

  try {
    global.setTimeout = (cb) => {
      retry = cb;
      return 'heart-watch-retry';
    };
    global.clearTimeout = () => {};

    const view = loadHeartView({
      api: {},
      auth: {
        isLoggedIn: () => true,
        ensureLogin: () => Promise.resolve(true),
      },
      cloud: { available: () => true },
      realtime: {
        startCollectionWatch() {
          starts += 1;
          if (starts === 1) return null;
          return {
            close() { closeCount += 1; },
          };
        },
      },
    });
    sessionState(view).active = true;

    view.startHeartProfileWatch();
    assert.strictEqual(starts, 1);
    // live-query 语义:subscribe 立即返回退订句柄,引擎首启失败由 channel 内部退避重试
    assert(sessionState(view).heartProfileWatcher, 'subscribe should hand back an unsubscribe handle');
    assert(retry, 'failed engine start should schedule a retry inside live-query');

    retry();
    assert.strictEqual(starts, 2);

    view.stopHeartProfileWatch();
    assert.strictEqual(closeCount, 1);
  } finally {
    global.setTimeout = originalSetTimeout;
    global.clearTimeout = originalClearTimeout;
  }
}

// domain-heart 经 lib-db 的数据访问 seam 取数:测试侧用 setDatabase/setCloud
// 注入内存假实现(helpers/fake-db.js),不再用 require 缓存替换偷换模块。
function loadHeartDomain(db, cloud) {
  const libDb = require(path.join(ROOT, 'cloudfunctions/api/lib-db.js'));
  libDb.setDatabase(db);
  libDb.setCloud(cloud || createFakeCloud());
  return require(DOMAIN_HEART);
}

async function testBrowseReturnsNoProfileWithoutOwnProfile() {
  // OpenID-only model: a deck requires the caller's own profile. With no profile,
  // browse returns the create gate (no_profile) — there is no anonymous public deck.
  const domain = loadHeartDomain(createFakeDb({ heartProfiles: [], attitudes: [] }));

  const res = await domain.actions.browse({ limit: 2 }, { OPENID: 'anon-openid' });
  assert.strictEqual(res.code, 404);
  assert.strictEqual(res.msg, 'no_profile');
}

async function testBrowseSwapsCloudPhotosForTempUrls() {
  // Release users' photos are cloud:// fileIDs, which WXSS background-image
  // cannot load — browse must hand the client https temp URLs instead. Local
  // bundle paths (e2e fixtures) must pass through untouched.
  const me = {
    _id: 'mine', _openid: 'me-openid', gender: 'female', seekingGenders: ['male'],
    visible: true, status: 'published',
  };
  const candidate = {
    _id: 'cand', _openid: 'cand-openid', gender: 'male', seekingGenders: ['female'],
    visible: true, status: 'published',
    photos: ['cloud://env.bucket-123/heart/a.jpg', '/images/local.png'],
  };
  const db = createFakeDb({ heartProfiles: [me, candidate], attitudes: [] });
  const requested = [];
  const cloud = createFakeCloud({
    getTempFileURL: async ({ fileList }) => {
      requested.push(...fileList);
      return {
        fileList: fileList.map((f) => ({
          fileID: f.fileID,
          tempFileURL: 'https://tmp.example.com/' + f.fileID.split('/').pop(),
          status: 0,
        })),
      };
    },
  });
  const domain = loadHeartDomain(db, cloud);

  const res = await domain.actions.browse({ limit: 5 }, { OPENID: 'me-openid' });
  assert.strictEqual(res.code, 0);
  assert.deepStrictEqual(res.data[0].photos, [
    'https://tmp.example.com/a.jpg',
    '/images/local.png',
  ]);
  assert.deepStrictEqual(requested.map((f) => f.fileID), ['cloud://env.bucket-123/heart/a.jpg'],
    'only cloud:// fileIDs should be sent to getTempFileURL');
}

(async () => {
  await test('未登录进入 Heart Lobby 也会加载划卡资料', testAnonymousLoadShowsDeck);
  await test('未登录点喜欢，登录后已有资料会继续喜欢', testLikeContinuesAfterLoginWhenProfileExists);
  await test('点跳过会切到下一张但不写入屏蔽', testSkipAdvancesWithoutWritingBlock);
  await test('点跳过最后一张会回到 deck 开头', testSkipLastCardWrapsToDeckStart);
  await test('只剩一个候选人时点跳过会提示已是最后一个', testSkipOnlyRemainingCardShowsToast);
  await test('详情页跳过只会推进匹配的当前卡', testDetailSkipAdvancesMatchingCurrentCardOnly);
  await test('详情页屏蔽只会移除匹配的当前卡', testDetailBlockRemovesMatchingCurrentCardOnly);
  await test('最后一张喜欢后会移除当前卡并补拉候选', testLikeLastCardRefillsDeckAfterRemovingCurrent);
  await test('创建资料按钮在登录后无资料时进入创建向导', testCreateProfileButtonStillOpensEditorWhenMissing);
  await test('browse 服务端失败显示加载失败并可重试', testBrowseServerErrorShowsRetryState);
  await test('browse 返回 no_profile 走创建门禁而不是加载失败态', testBrowseNoProfileShowsGateNotRetryState);
  await test('划完候选后重新进入 Heart Lobby 会刷新候选', testActivateRefreshesExhaustedDeck);
  await test('公开心动资料变化会通过 watch 刷新当前 deck', testProfileWatchRefreshesDeckOnChange);
  await test('心动资料 watch 首次未启动时会重试', testProfileWatchRetriesWhenStartReturnsEmpty);
  await test('heartProfile.browse 对无资料用户返回创建门禁(no_profile)', testBrowseReturnsNoProfileWithoutOwnProfile);
  await test('heartProfile.browse 把 cloud:// 照片换成临时 URL，本地路径透传', testBrowseSwapsCloudPhotosForTempUrls);
  resetGlobals();
  console.log('\nheartLobbyAuth: ' + passed + ' passed');
})().catch((err) => {
  resetGlobals();
  console.error(err);
  process.exit(1);
});
