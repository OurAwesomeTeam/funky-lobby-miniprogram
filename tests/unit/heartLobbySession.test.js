const assert = require('assert');
const { createHeartLobbySession } = require('../../utils/heart-lobby-session.js');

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
  await flush();
}

function card(id) {
  return {
    id,
    _id: id,
    displayName: id,
    gender: 'female',
    seekingGenders: ['male'],
    photo: '/x.jpg',
  };
}

function createHarness(overrides) {
  overrides = overrides || {};
  const view = Object.assign({
    current: null,
    seekLabel: '',
    hasMatch: false,
    loading: true,
    empty: false,
    needsProfile: false,
    loadError: false,
    matchCelebrating: false,
    matchActionPending: false,
  }, overrides.view || {});
  const calls = [];
  const timers = [];
  const intervals = [];
  const adapter = {
    api: overrides.api || {},
    auth: overrides.auth || { isLoggedIn: () => true, ensureLogin: () => Promise.resolve(true) },
    realtime: overrides.realtime || {},
    heartProfileEvents: overrides.heartProfileEvents || { currentVersion: () => 1 },
    heartMatchEvents: overrides.heartMatchEvents || { consumePendingMatch: () => null },
    getViewState: () => view,
    setViewState(patch) {
      calls.push(['setViewState', patch]);
      Object.assign(view, patch);
    },
    resetCardDrag() { calls.push(['resetCardDrag']); },
    openMineSheet() { calls.push(['openMineSheet']); },
    openEditor() { calls.push(['openEditor']); },
    showToast(opts) { calls.push(['toast', opts]); },
    setTimeout(cb) {
      timers.push(cb);
      return { type: 'timeout', index: timers.length - 1 };
    },
    clearTimeout() {},
    setInterval(cb) {
      intervals.push(cb);
      return { type: 'interval', index: intervals.length - 1 };
    },
    clearInterval() {},
  };
  const session = createHeartLobbySession(adapter);
  return { session, view, calls, timers, intervals };
}

function setDeck(session, view, deck, idx) {
  const state = session.getDebugState();
  state.deck = deck;
  state.idx = idx || 0;
  view.current = deck[state.idx] || null;
  view.empty = !view.current;
  view.loading = false;
}

async function testAnonymousLoadShowsDeck() {
  const calls = [];
  const { session, view } = createHarness({
    api: {
      browseHeartProfiles(limit) {
        calls.push(['browse', limit]);
        return Promise.resolve([card('a'), card('b')]);
      },
    },
    auth: { isLoggedIn: () => false, ensureLogin: () => Promise.resolve(false) },
  });

  await session.load();
  assert.deepStrictEqual(calls, [['browse', 30]]);
  assert.strictEqual(view.current.id, 'a');
  assert.strictEqual(view.needsProfile, false);
  assert.strictEqual(view.empty, false);
}

async function testLikeContinuesAfterLoginWhenProfileExists() {
  let loggedIn = false;
  const liked = [];
  const { session, view } = createHarness({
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
  setDeck(session, view, [card('like-target'), card('next-target')], 0);

  session.likeCurrent();
  await flushAll();
  assert.deepStrictEqual(liked, ['like-target']);
  assert.strictEqual(view.current.id, 'next-target');
  assert.deepStrictEqual(session.getDebugState().deck.map((item) => item.id), ['next-target']);
}

async function testLikePromptsProfileWhenMissing() {
  let loggedIn = false;
  const { session, view, calls } = createHarness({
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
  });
  setDeck(session, view, [card('target')], 0);

  session.likeCurrent();
  await flushAll();
  assert.strictEqual(view.needsProfile, true);
  assert.strictEqual(view.current, null);
  assert.strictEqual(calls.some((entry) => entry[0] === 'toast' && entry[1].title === '请先创建资料'), true);
}

async function testSkipAdvancesWithoutWritingLike() {
  const liked = [];
  const { session, view } = createHarness({
    api: {
      likeHeartUser(id) {
        liked.push(id);
        return Promise.resolve({ matched: false });
      },
    },
  });
  setDeck(session, view, [card('skip-target'), card('next-target'), card('third-target')], 0);

  assert.strictEqual(session.skipCurrent(), true);
  assert.strictEqual(view.current.id, 'next-target');
  assert.deepStrictEqual(session.getDebugState().deck.map((item) => item.id), ['skip-target', 'next-target', 'third-target']);
  assert.deepStrictEqual(liked, []);
}

async function testSkipLastCardWraps() {
  const { session, view } = createHarness();
  setDeck(session, view, [card('first-target'), card('last-target')], 1);

  assert.strictEqual(session.skipCurrent(), true);
  assert.strictEqual(view.current.id, 'first-target');
  assert.strictEqual(session.getDebugState().idx, 0);
}

async function testDetailSkipOnlyCurrent() {
  const { session, view } = createHarness();
  setDeck(session, view, [card('detail-target'), card('next-target')], 0);

  assert.strictEqual(session.skipProfileFromDetail('other-target'), false);
  assert.strictEqual(view.current.id, 'detail-target');
  assert.strictEqual(session.skipProfileFromDetail('detail-target'), true);
  assert.strictEqual(view.current.id, 'next-target');
}

async function testLikeLastCardRefillsDeck() {
  const calls = [];
  const { session, view } = createHarness({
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
  });
  setDeck(session, view, [card('like-target')], 0);

  session.likeCurrent();
  await flushAll();
  assert.deepStrictEqual(calls, [['like', 'like-target'], ['browse', 30]]);
  assert.strictEqual(view.current.id, 'fresh-target');
}

async function testMatchedKeepsCurrentCard() {
  const { session, view } = createHarness({
    api: {
      myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
      likeHeartUser() {
        return Promise.resolve({
          matched: true,
          profile: { profileId: 'like-target', displayName: 'Match', gender: 'female', photo: '/m.jpg' },
        });
      },
    },
  });
  setDeck(session, view, [card('like-target'), card('next-target')], 0);

  session.likeCurrent();
  await flushAll();
  assert.strictEqual(view.matchCelebrating, true);
  assert.strictEqual(view.current.id, 'like-target');
  assert.deepStrictEqual(session.getDebugState().deck.map((item) => item.id), ['like-target', 'next-target']);
}

async function testActivateRefreshesExhaustedDeck() {
  const calls = [];
  const { session, view } = createHarness({
    api: {
      browseHeartProfiles(limit) {
        calls.push(['browse', limit]);
        return Promise.resolve([card('fresh-target')]);
      },
    },
  });
  session.getDebugState().loaded = true;
  view.current = null;
  view.empty = true;
  view.loading = false;
  view.needsProfile = false;

  session.activate();
  await flushAll();
  assert.deepStrictEqual(calls, [['browse', 30]]);
  assert.strictEqual(view.current.id, 'fresh-target');
}

async function testBrowseServerErrorShowsLoadError() {
  let fail = true;
  const { session, view } = createHarness({
    api: {
      browseHeartProfiles() {
        if (fail) return Promise.reject({ code: 500, msg: 'internal_error' });
        return Promise.resolve([card('fresh-target')]);
      },
    },
  });

  await session.load();
  assert.strictEqual(view.loadError, true);
  assert.strictEqual(view.current, null);
  assert.strictEqual(view.loading, false);
  assert.strictEqual(view.needsProfile, false);

  // The retry CTA reloads with refresh and clears the error on success.
  fail = false;
  await session.load({ refresh: true });
  assert.strictEqual(view.loadError, false);
  assert.strictEqual(view.current.id, 'fresh-target');
}

async function testNoProfileErrorShowsGateNotLoadError() {
  const { session, view } = createHarness({
    api: {
      browseHeartProfiles: () => Promise.reject({ code: 404, msg: 'no_profile' }),
    },
  });

  await session.load();
  assert.strictEqual(view.needsProfile, true);
  assert.strictEqual(view.loadError, false);
  assert.strictEqual(view.empty, true);
}

async function testSilentRefreshKeepsLoadErrorUntilSuccess() {
  let fail = true;
  const { session, view } = createHarness({
    api: {
      browseHeartProfiles() {
        if (fail) return Promise.reject({ code: 500, msg: 'internal_error' });
        return Promise.resolve([card('fresh-target')]);
      },
    },
  });

  await session.load();
  assert.strictEqual(view.loadError, true);

  // Background empty-deck refreshes are silent: a still-failing retry keeps
  // the error banner up instead of flickering back to the empty state.
  await session.load({ refresh: true, silent: true });
  assert.strictEqual(view.loadError, true);
  assert.strictEqual(view.loading, false);

  fail = false;
  await session.load({ refresh: true, silent: true });
  assert.strictEqual(view.loadError, false);
  assert.strictEqual(view.current.id, 'fresh-target');
}

async function testLoadFailureWithVisibleCardSkipsLoadError() {
  const { session, view } = createHarness({
    api: {
      browseHeartProfiles: () => Promise.reject({ code: 500, msg: 'internal_error' }),
    },
  });
  setDeck(session, view, [card('kept-target')], 0);

  // Non-refresh reload (e.g. activate after profile edit) failing while a card
  // is on screen should not replace the deck with the error state.
  await session.load();
  assert.strictEqual(view.loadError, false);
  assert.strictEqual(view.current.id, 'kept-target');
}

async function testWatchRefreshesDeckOnChange() {
  let handlers = null;
  let browseCount = 0;
  let closeCount = 0;
  const { session, view } = createHarness({
    api: {
      browseHeartProfiles() {
        browseCount += 1;
        return Promise.resolve([card(browseCount === 1 ? 'initial-target' : 'fresh-target')]);
      },
    },
    realtime: {
      startCollectionWatch(options) {
        assert.deepStrictEqual(options.where, { visible: true, status: 'published' });
        handlers = options;
        return { close() { closeCount += 1; } };
      },
    },
  });

  session.activate();
  await flushAll();
  assert(handlers, 'watch should start');
  assert.strictEqual(view.current.id, 'initial-target');

  handlers.onRefresh();
  await flushAll();
  assert.strictEqual(view.current.id, 'fresh-target');
  session.deactivate();
  assert.strictEqual(closeCount, 1);
}

async function testWatchRetriesWhenStartReturnsEmpty() {
  let starts = 0;
  const { session, timers } = createHarness({
    realtime: {
      startCollectionWatch() {
        starts += 1;
        if (starts === 1) return null;
        return { close() {} };
      },
    },
  });
  session.getDebugState().active = true;

  session.startHeartProfileWatch();
  assert.strictEqual(starts, 1);
  assert(timers[0], 'failed watch should schedule retry');
  timers[0]();
  assert.strictEqual(starts, 2);
  assert(session.getDebugState().heartProfileWatcher, 'retry should create watcher');
}

(async () => {
  await test('未登录进入 Heart Lobby 也会加载划卡资料', testAnonymousLoadShowsDeck);
  await test('未登录点喜欢，登录后已有资料会继续喜欢', testLikeContinuesAfterLoginWhenProfileExists);
  await test('未登录点喜欢，登录后无资料会提示创建资料', testLikePromptsProfileWhenMissing);
  await test('点跳过会切到下一张且不写入 like', testSkipAdvancesWithoutWritingLike);
  await test('点跳过最后一张会回到 deck 开头', testSkipLastCardWraps);
  await test('详情页跳过只会推进匹配的当前卡', testDetailSkipOnlyCurrent);
  await test('最后一张喜欢后会移除当前卡并补拉候选', testLikeLastCardRefillsDeck);
  await test('互相心动时保留当前卡并进入庆祝态', testMatchedKeepsCurrentCard);
  await test('划完候选后重新进入 Heart Lobby 会刷新候选', testActivateRefreshesExhaustedDeck);
  await test('browse 服务端失败会进入加载失败态，重试成功后恢复', testBrowseServerErrorShowsLoadError);
  await test('browse 返回 no_profile 走创建门禁而不是加载失败态', testNoProfileErrorShowsGateNotLoadError);
  await test('静默刷新失败保持加载失败态，成功后清除', testSilentRefreshKeepsLoadErrorUntilSuccess);
  await test('屏幕上还有卡时加载失败不会切到失败态', testLoadFailureWithVisibleCardSkipsLoadError);
  await test('公开心动资料变化会通过 watch 刷新当前 deck', testWatchRefreshesDeckOnChange);
  await test('心动资料 watch 首次未启动时会重试', testWatchRetriesWhenStartReturnsEmpty);
  console.log('\nheartLobbySession: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
