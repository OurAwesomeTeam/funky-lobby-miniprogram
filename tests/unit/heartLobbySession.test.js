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
    matchActionPending: false,
  }, overrides.view || {});
  const calls = [];
  const hintCalls = [];
  const timers = [];
  const intervals = [];
  // 庆祝层已移到 app 级 heart-match-store;会话只把 Match 喂给它。注入假 store
  // 记录调用,likedMe 控制乐观判定。
  const matchCalls = [];
  const liked = new Set(overrides.likedMe || []);
  const matchStore = overrides.matchStore || {
    hasLikedMe(openid) { return liked.has(openid); },
    enqueueOrShowMatch(p) { matchCalls.push(['enqueueOrShowMatch', p]); return true; },
    checkIncomingMatch() { matchCalls.push(['checkIncomingMatch']); return Promise.resolve(false); },
    retract(id, openid) { matchCalls.push(['retract', id, openid]); },
    dismiss() { matchCalls.push(['dismiss']); },
  };
  const adapter = {
    api: overrides.api || {},
    auth: overrides.auth || { isLoggedIn: () => true, ensureLogin: () => Promise.resolve(true) },
    liveQuery: overrides.liveQuery || {},
    browseCache: overrides.browseCache,
    heartProfileEvents: overrides.heartProfileEvents || { currentVersion: () => 1 },
    matchStore,
    getOpenid: overrides.getOpenid || (() => 'openid-me'),
    setHeartProfileHint(has) { hintCalls.push(has); },
    getViewState: () => view,
    setViewState(patch) {
      calls.push(['setViewState', patch]);
      Object.assign(view, patch);
    },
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
  return { session, view, calls, hintCalls, timers, intervals, matchCalls, liked };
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
  const { session, view, hintCalls } = createHarness({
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
  // browse 成功即记下「有资料」提示,供下次进入心动 tab 加载期钉住子导航。
  assert.strictEqual(hintCalls.includes(true), true);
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

async function testSkipOnlyRemainingCardShowsToast() {
  const { session, view, calls } = createHarness();
  setDeck(session, view, [card('only-target')], 0);

  assert.strictEqual(session.skipCurrent(), false);
  assert.strictEqual(view.current.id, 'only-target');
  assert.strictEqual(session.getDebugState().idx, 0);
  assert.deepStrictEqual(calls.filter((entry) => entry[0] === 'toast'), [
    ['toast', { title: '当前已是最后一个候选人', icon: 'none', duration: 1600 }],
  ]);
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

// 统一机制:点赞响应 matched 不再直弹,而是促发 checkIncomingMatch(与先点赞方
// 同一条通知路径),互相列表出现新成员 → 弹层接管(保留当前卡语义不变)。
// 庆祝层已 app 级:会话只把 Match 喂给 store(enqueueOrShowMatch)+ 背景核对,
// 并推进牌堆(matched 也推进,庆祝层不再依赖保留当前卡)。
async function testMatchedKeepsCurrentCard() {
  const { session, view, matchCalls } = createHarness({
    api: {
      myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
      browseHeartProfiles: () => Promise.resolve([card('like-target'), card('next-target')]),
      likeHeartUser() {
        return Promise.resolve({
          matched: true,
          profile: { profileId: 'like-target', displayName: 'Match', gender: 'female', photo: '/m.jpg' },
        });
      },
    },
  });
  setDeck(session, view, [card('like-target'), card('next-target')], 0);

  await session.likeCurrent();
  assert.deepStrictEqual(
    matchCalls.filter((c) => c[0] === 'enqueueOrShowMatch').map((c) => c[1].profileId),
    ['like-target'],
    '命中互赞应把对方资料喂给 store',
  );
  assert(matchCalls.some((c) => c[0] === 'checkIncomingMatch'), '背景再核对一次并发 Match');
  assert.strictEqual(view.current.id, 'next-target', 'matched 也推进牌堆');
  assert.deepStrictEqual(session.getDebugState().deck.map((item) => item.id), ['next-target']);
}

// 点赞结果贯通返回:成功 resolve true(详情页滑出动画据此前进),
// 失败 resolve false 且必须有可见提示(此前是静默吞掉 → "什么都没发生")。
async function testLikeResolvesTrueOnSuccess() {
  const { session, view } = createHarness({
    api: {
      myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
      likeHeartUser: () => Promise.resolve({ matched: false }),
    },
  });
  setDeck(session, view, [card('like-target'), card('next-target')], 0);

  const result = await session.likeCurrent();
  assert.strictEqual(result, true);
  assert.strictEqual(view.current.id, 'next-target');
}

async function testLikeFailureResolvesFalseWithToast() {
  const { session, view, calls } = createHarness({
    api: {
      myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
      likeHeartUser: () => Promise.reject(new Error('network down')),
    },
  });
  setDeck(session, view, [card('like-target'), card('next-target')], 0);

  const result = await session.likeCurrent();
  assert.strictEqual(result, false);
  assert.strictEqual(view.current.id, 'like-target', '失败时不应推进牌组');
  assert.strictEqual(view.matchActionPending, false);
  assert.strictEqual(
    calls.some((entry) => entry[0] === 'toast' && entry[1].title === '点赞失败，请重试'),
    true,
    '点赞失败必须有可见提示',
  );
}

// 取消点赞/点赞/屏蔽/资料保存都会 markChanged():存活中的会话(非重建)必须在
// 下次 activate 时整组刷新,否则取消点赞的对象不会回到牌组。
async function testActivateRefreshesOnVersionBump() {
  let version = 1;
  const browses = [];
  const { session, view } = createHarness({
    api: {
      browseHeartProfiles(limit) {
        browses.push(limit);
        return Promise.resolve([card('a'), card('b')]);
      },
    },
    heartProfileEvents: { currentVersion: () => version },
  });

  session.activate();
  await flushAll();
  assert.strictEqual(browses.length, 1);
  assert.strictEqual(view.current.id, 'a');
  session.deactivate();

  // 版本未变:重新 activate 不重新拉取
  session.activate();
  await flushAll();
  assert.strictEqual(browses.length, 1, '版本未变时 activate 不应重新拉取');
  session.deactivate();

  // markChanged(版本变化)后 activate:整组刷新
  version = 2;
  session.activate();
  await flushAll();
  assert.strictEqual(browses.length, 2, '版本变化后 activate 应重新拉取牌组');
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
  const { session, view, hintCalls } = createHarness({
    api: {
      browseHeartProfiles: () => Promise.reject({ code: 404, msg: 'no_profile' }),
    },
  });

  await session.load();
  assert.strictEqual(view.needsProfile, true);
  assert.strictEqual(view.loadError, false);
  assert.strictEqual(view.empty, true);
  // no_profile 即清除「有资料」提示,下次进入心动 tab 加载期不渲染子导航(不闪)。
  assert.strictEqual(hintCalls.includes(false), true);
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
    liveQuery: {
      subscribe(options) {
        if (options.collection === 'attitudes') {
          // 被动 Match 推送的订阅:本用例不关心,给个空退订
          return () => {};
        }
        assert.deepStrictEqual(options.where, { visible: true, status: 'published' });
        handlers = options;
        return () => { closeCount += 1; };
      },
    },
  });

  session.activate();
  await flushAll();
  assert(handlers, 'watch should start');
  assert.strictEqual(view.current.id, 'initial-target');

  handlers.onData();
  await flushAll();
  assert.strictEqual(view.current.id, 'fresh-target');
  session.deactivate();
  assert.strictEqual(closeCount, 1);
}

// 与"发现"页共享候选缓存:冷启动先用缓存渲染(不进 loading 骨架),
// 后台刷新落地后覆盖并把新 deck 写回缓存。
async function testDeckPrefillsFromSharedBrowseCache() {
  let resolveBrowse;
  const writes = [];
  const { session, view } = createHarness({
    api: {
      browseHeartProfiles: () => new Promise((resolve) => { resolveBrowse = resolve; }),
    },
    browseCache: {
      read: (openid) => (openid === 'openid-me' ? [card('cached-target')] : null),
      write: (openid, list) => writes.push([openid, list]),
      clear: () => {},
    },
  });

  const pending = session.load();
  assert.strictEqual(view.current.id, 'cached-target', '缓存应在 browse 返回前先渲染');
  assert.strictEqual(view.loading, false, '有缓存时不进 loading 骨架');

  resolveBrowse([card('fresh-target')]);
  await pending;
  assert.strictEqual(view.current.id, 'fresh-target', '后台刷新落地后覆盖缓存数据');
  assert.strictEqual(writes.length, 1);
  assert.strictEqual(writes[0][0], 'openid-me');
  assert.strictEqual(writes[0][1][0].id, 'fresh-target');
}

// 传输层重试已收进 live-query;session 只需保证订阅不重复、退订彻底。
async function testWatchSubscribesOnceAndUnsubscribes() {
  let starts = 0;
  let closes = 0;
  const { session } = createHarness({
    liveQuery: {
      subscribe(options) {
        if (options.collection !== 'heartProfiles') return () => {};
        starts += 1;
        return () => { closes += 1; };
      },
    },
  });
  session.getDebugState().active = true;

  session.startHeartProfileWatch();
  session.startHeartProfileWatch();
  assert.strictEqual(starts, 1, '重复 start 不应重复订阅');
  assert(session.getDebugState().heartProfileWatcher, '订阅期间 watcher 字段保持真值');
  session.stopHeartProfileWatch();
  assert.strictEqual(closes, 1);
  assert.strictEqual(session.getDebugState().heartProfileWatcher, null);
}


(async () => {
  await test('未登录进入 Heart Lobby 也会加载划卡资料', testAnonymousLoadShowsDeck);
  await test('未登录点喜欢，登录后已有资料会继续喜欢', testLikeContinuesAfterLoginWhenProfileExists);
  await test('未登录点喜欢，登录后无资料会提示创建资料', testLikePromptsProfileWhenMissing);
  await test('点跳过会切到下一张且不写入 like', testSkipAdvancesWithoutWritingLike);
  await test('点跳过最后一张会回到 deck 开头', testSkipLastCardWraps);
  await test('只剩一个候选人时点跳过会提示已是最后一个', testSkipOnlyRemainingCardShowsToast);
  await test('详情页跳过只会推进匹配的当前卡', testDetailSkipOnlyCurrent);
  await test('最后一张喜欢后会移除当前卡并补拉候选', testLikeLastCardRefillsDeck);
  await test('本人点赞命中互赞时把 Match 喂给 store 并推进牌堆', testMatchedKeepsCurrentCard);
  await test('点赞成功时 likeCurrent resolve true', testLikeResolvesTrueOnSuccess);
  await test('点赞失败时 resolve false 且弹出可见提示', testLikeFailureResolvesFalseWithToast);
  await test('资料版本变化后 activate 会整组刷新牌组', testActivateRefreshesOnVersionBump);
  await test('划完候选后重新进入 Heart Lobby 会刷新候选', testActivateRefreshesExhaustedDeck);
  await test('browse 服务端失败会进入加载失败态，重试成功后恢复', testBrowseServerErrorShowsLoadError);
  await test('browse 返回 no_profile 走创建门禁而不是加载失败态', testNoProfileErrorShowsGateNotLoadError);
  await test('静默刷新失败保持加载失败态，成功后清除', testSilentRefreshKeepsLoadErrorUntilSuccess);
  await test('屏幕上还有卡时加载失败不会切到失败态', testLoadFailureWithVisibleCardSkipsLoadError);
  await test('公开心动资料变化会通过 watch 刷新当前 deck', testWatchRefreshesDeckOnChange);
  await test('冷启动 deck 先用与发现页共享的候选缓存渲染', testDeckPrefillsFromSharedBrowseCache);
  await test('心动资料 watch 订阅不重复、退订彻底', testWatchSubscribesOnceAndUnsubscribes);
  console.log('\nheartLobbySession: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
