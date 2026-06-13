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
    liveQuery: overrides.liveQuery || {},
    browseCache: overrides.browseCache,
    heartProfileEvents: overrides.heartProfileEvents || { currentVersion: () => 1 },
    heartMatchEvents: overrides.heartMatchEvents || { consumePendingMatch: () => null },
    getOpenid: overrides.getOpenid || (() => 'openid-me'),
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
async function testMatchedKeepsCurrentCard() {
  let liked = false;
  const { session, view } = createHarness({
    api: {
      myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
      browseHeartProfiles: () => Promise.resolve([card('like-target'), card('next-target')]),
      likeHeartUser() {
        liked = true;
        return Promise.resolve({
          matched: true,
          profile: { profileId: 'like-target', displayName: 'Match', gender: 'female', photo: '/m.jpg' },
        });
      },
      myMatches() {
        return Promise.resolve(liked
          ? [{ profileId: 'like-target', displayName: 'Match', gender: 'female', photo: '/m.jpg' }]
          : []);
      },
    },
  });
  session.activate(); // 基线:点赞前互相列表为空
  await flushAll();
  setDeck(session, view, [card('like-target'), card('next-target')], 0);

  session.likeCurrent();
  await flushAll();
  assert.strictEqual(view.matchCelebrating, true);
  assert.strictEqual(view.current.id, 'like-target');
  assert.deepStrictEqual(session.getDebugState().deck.map((item) => item.id), ['like-target', 'next-target']);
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

async function testLikeMatchedResolvesTrueAfterCelebration() {
  let liked = false;
  const { session, view } = createHarness({
    api: {
      myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
      browseHeartProfiles: () => Promise.resolve([card('like-target'), card('next-target')]),
      likeHeartUser() {
        liked = true;
        return Promise.resolve({ matched: true });
      },
      myMatches() {
        return Promise.resolve(liked
          ? [{ profileId: 'like-target', displayName: 'Match', gender: 'female', photo: '/m.jpg' }]
          : []);
      },
    },
  });
  session.activate();
  await flushAll();
  setDeck(session, view, [card('like-target'), card('next-target')], 0);

  const result = await session.likeCurrent();
  assert.strictEqual(result, true, '互相心动也属点赞成行');
  assert.strictEqual(view.matchCelebrating, true, '结果落定时庆祝态应已就绪');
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

// 先点赞的一方:对方回赞后,attitudes watch 感知互相列表出现新成员 → 被动弹出庆祝层。
async function testIncomingMatchCelebratesForFirstLiker() {
  let attitudesHandlers = null;
  const matchesByCall = [[], [{ profileId: 'p-daisy', displayName: 'Daisy 戴茜', photo: 'x.jpg' }]];
  let matchCalls = 0;
  const { session, view } = createHarness({
    api: {
      browseHeartProfiles() { return Promise.resolve([card('someone-else')]); },
      myMatches() { return Promise.resolve(matchesByCall[Math.min(matchCalls++, matchesByCall.length - 1)]); },
    },
    liveQuery: {
      subscribe(options) {
        if (options.collection === 'attitudes') {
          // 自定义安全规则要求查询条件可被读规则覆盖:必须自限定到"指向我的来赞"
          assert.deepStrictEqual(options.where, { toOpenid: 'openid-me', attitude: 'like' });
          attitudesHandlers = options;
          return () => {};
        }
        return () => {};
      },
    },
  });

  session.activate(); // 基线:互相列表为空
  await flushAll();
  assert(attitudesHandlers, 'attitudes watch should start');
  assert.strictEqual(view.matchCelebrating, false);

  attitudesHandlers.onData(); // 对方回赞 → 互相列表出现 Daisy
  await flushAll();
  assert.strictEqual(view.matchCelebrating, true, '先点赞方应被动收到庆祝层');
  assert.strictEqual(view.matchOrigin, '', '被动弹层属于划卡语境(次按钮=继续划动)');
  assert.strictEqual((view.current && view.current.id), 'p-daisy');
}

// 组合回归(merge):加载失败态下收到 match 推送 → 庆祝层取代加载失败态。
async function testIncomingMatchClearsLoadError() {
  let attitudesHandlers = null;
  const matchesByCall = [[], [{ profileId: 'p-daisy', displayName: 'Daisy 戴茜', photo: 'x.jpg' }]];
  let matchCalls = 0;
  const { session, view } = createHarness({
    api: {
      browseHeartProfiles() { return Promise.reject({ code: 500, msg: 'internal_error' }); },
      myMatches() { return Promise.resolve(matchesByCall[Math.min(matchCalls++, matchesByCall.length - 1)]); },
    },
    liveQuery: {
      subscribe(options) {
        if (options.collection === 'attitudes') {
          attitudesHandlers = options;
          return () => {};
        }
        return () => {};
      },
    },
  });

  session.activate();
  await flushAll();
  assert.strictEqual(view.loadError, true, '浏览失败应先进入加载失败态');
  assert.strictEqual(view.matchCelebrating, false);

  attitudesHandlers.onData(); // 对方回赞 → 互相列表出现 Daisy
  await flushAll();
  assert.strictEqual(view.matchCelebrating, true, '失败态不应挡住被动庆祝层');
  assert.strictEqual(view.loadError, false, 'match 推送应清除加载失败态');
  assert.strictEqual((view.current && view.current.id), 'p-daisy');
}

// 组合回归(merge):庆祝层活跃期间后台加载失败不得把弹层顶掉(同 render 的约定)。
async function testLoadFailureUnderCelebrationKeepsScrim() {
  let fail = false;
  let attitudesHandlers = null;
  const matchesByCall = [[], [{ profileId: 'p-daisy', displayName: 'Daisy 戴茜', photo: 'x.jpg' }]];
  let matchCalls = 0;
  const { session, view } = createHarness({
    api: {
      browseHeartProfiles() {
        if (fail) return Promise.reject({ code: 500, msg: 'internal_error' });
        return Promise.resolve([card('someone-else')]);
      },
      myMatches() { return Promise.resolve(matchesByCall[Math.min(matchCalls++, matchesByCall.length - 1)]); },
    },
    liveQuery: {
      subscribe(options) {
        if (options.collection === 'attitudes') {
          attitudesHandlers = options;
          return () => {};
        }
        return () => {};
      },
    },
  });

  session.activate();
  await flushAll();
  attitudesHandlers.onData(); // 对方回赞 → 庆祝层
  await flushAll();
  assert.strictEqual(view.matchCelebrating, true);

  fail = true;
  await session.load({ refresh: true, silent: true }); // 弹层下的后台刷新失败
  assert.strictEqual(view.loadError, false, '庆祝层活跃期间失败不得切到失败态');
  assert.strictEqual(view.matchCelebrating, true, '庆祝层应保持显示');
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

// 候选卡带对方 _openid(服务端 publicProfile 保留),本地抢先判定的基石。
function deckCard(id, openid) {
  return Object.assign(card(id), { _openid: openid });
}

// 捕获 attitudes watch 回调的 harness:用 onChange 喂 likedMeOpenids、onData 促发核对。
function matchHarness(api) {
  const handlers = {};
  const h = createHarness({
    api,
    liveQuery: {
      subscribe(options) {
        if (options.collection === 'attitudes') { Object.assign(handlers, options); return () => {}; }
        return () => {};
      },
    },
  });
  return Object.assign(h, { attitudes: handlers });
}

// 问题一:本地命中"谁喜欢了我"名单 → 点击那一刻就弹,不等任何网络回复。
async function testOptimisticMatchShowsBeforeNetwork() {
  const { session, view, attitudes } = matchHarness({
    myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
    browseHeartProfiles: () => Promise.resolve([]),
    myMatches: () => Promise.resolve([]),
    likeHeartUser: () => new Promise(() => {}), // 永不 resolve:证明弹层不靠网络回复
  });
  session.activate();
  await flushAll();
  attitudes.onChange({ data: [{ _openid: 'oa' }] }); // 本地名单:A 喜欢了我
  setDeck(session, view, [deckCard('a', 'oa'), card('b')], 0);

  session.likeCurrent(); // 不 await:乐观弹层是同步的,先于资料门禁与 like 写入
  assert.strictEqual(view.matchCelebrating, true, '命中本地名单应在点击那一刻弹层');
  assert.strictEqual(view.current.id, 'a');
}

// 名单没命中但服务端确认 Match → 退化为用 like 响应弹(不靠二次 myMatches 查询)。
async function testServerConfirmedMatchShowsFromResponse() {
  const { session, view } = matchHarness({
    myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
    browseHeartProfiles: () => Promise.resolve([]),
    myMatches: () => Promise.resolve([]), // 故意为空:证明不靠 myMatches
    likeHeartUser: () => Promise.resolve({ matched: true, profile: { profileId: 'a', displayName: 'A', photo: 'x' } }),
  });
  session.activate();
  await flushAll();
  setDeck(session, view, [deckCard('a', 'oa'), card('b')], 0); // likedMeOpenids 为空 → 非乐观

  await session.likeCurrent();
  assert.strictEqual(view.matchCelebrating, true);
  assert.strictEqual(view.current.id, 'a');
}

// 乐观误判(对方在点击前一瞬撤回喜欢):先弹后撤,牌堆照常推进,名单剔除该 openid。
async function testOptimisticMatchRetractsOnServerMismatch() {
  const { session, view, attitudes } = matchHarness({
    myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
    browseHeartProfiles: () => Promise.resolve([]),
    myMatches: () => Promise.resolve([]),
    likeHeartUser: () => Promise.resolve({ matched: false }), // 对方已撤回 → 不是 Match
  });
  session.activate();
  await flushAll();
  attitudes.onChange({ data: [{ _openid: 'oa' }] });
  setDeck(session, view, [deckCard('a', 'oa'), card('b')], 0);

  await session.likeCurrent();
  assert.strictEqual(view.matchCelebrating, false, '误判应撤回乐观弹层');
  assert.strictEqual(view.current.id, 'b', '撤回后牌堆照常推进一张');
  assert.strictEqual(session.getDebugState().likedMeOpenids.has('oa'), false, '误判的 openid 应从名单剔除');
}

// 问题二:并发两个 Match 依次弹 —— 第一弹后第二入队,继续划动逐个弹出,队空才回牌堆。
async function testConcurrentMatchesQueueAndDrain() {
  const matchesByCall = [[], [{ profileId: 'pa', displayName: 'A', photo: 'x' }],
    [{ profileId: 'pa', displayName: 'A', photo: 'x' }, { profileId: 'pb', displayName: 'B', photo: 'x' }]];
  let calls = 0;
  const { session, view, attitudes } = matchHarness({
    browseHeartProfiles: () => Promise.resolve([card('d1'), card('d2')]),
    myMatches: () => Promise.resolve(matchesByCall[Math.min(calls++, matchesByCall.length - 1)]),
  });
  session.activate();
  await flushAll();

  attitudes.onData(); // 第一个 Match A
  await flushAll();
  assert.strictEqual(view.matchCelebrating, true);
  assert.strictEqual(view.current.id, 'pa');

  attitudes.onData(); // 第二个 Match B —— 已有层在显示,入队
  await flushAll();
  assert.strictEqual(view.current.id, 'pa', 'B 到达时仍显示 A');
  assert.deepStrictEqual(session.getDebugState().matchQueue.map((p) => p.profileId), ['pb']);

  session.continueOrShowNextMatch(); // 出队 → 弹 B
  assert.strictEqual(view.current.id, 'pb');
  assert.strictEqual(session.getDebugState().matchQueue.length, 0);

  session.continueOrShowNextMatch(); // 队空 → 回牌堆
  assert.strictEqual(view.matchCelebrating, false);
}

// 单次核对返回多个新 Match:显示第一个,其余入队。
async function testMultipleFreshInOneCheckQueueRest() {
  const matchesByCall = [[], [{ profileId: 'pa', displayName: 'A', photo: 'x' }, { profileId: 'pb', displayName: 'B', photo: 'x' }]];
  let calls = 0;
  const { session, view, attitudes } = matchHarness({
    browseHeartProfiles: () => Promise.resolve([card('d1')]),
    myMatches: () => Promise.resolve(matchesByCall[Math.min(calls++, matchesByCall.length - 1)]),
  });
  session.activate();
  await flushAll();

  attitudes.onData(); // 一次返回 A、B 两个新 Match
  await flushAll();
  assert.strictEqual(view.matchCelebrating, true);
  assert.strictEqual(view.current.id, 'pa');
  assert.deepStrictEqual(session.getDebugState().matchQueue.map((p) => p.profileId), ['pb']);
}

// continueAfterMatch(撤销/离开语义,candidate 页与"返回上一页"共用)不消费队列。
async function testContinueAfterMatchDoesNotDrainQueue() {
  const matchesByCall = [[], [{ profileId: 'pa', displayName: 'A', photo: 'x' }, { profileId: 'pb', displayName: 'B', photo: 'x' }]];
  let calls = 0;
  const { session, view, attitudes } = matchHarness({
    browseHeartProfiles: () => Promise.resolve([card('d1'), card('d2')]),
    myMatches: () => Promise.resolve(matchesByCall[Math.min(calls++, matchesByCall.length - 1)]),
  });
  session.activate();
  await flushAll();
  attitudes.onData();
  await flushAll();
  assert.deepStrictEqual(session.getDebugState().matchQueue.map((p) => p.profileId), ['pb']);

  session.continueAfterMatch(); // 撤销/离开:关闭当前层但不消费队列
  assert.strictEqual(view.matchCelebrating, false);
  assert.deepStrictEqual(session.getDebugState().matchQueue.map((p) => p.profileId), ['pb'], '队列应原样保留');
}

// 单层锁:被动 Match 在本人点赞往返期间抢先弹出,本人这次 Match 入队而非顶掉对方。
async function testLockQueuesOwnMatchWhenPassivePreempts() {
  let resolveLike;
  let matchesNow = [];
  const { session, view, attitudes } = matchHarness({
    myHeartProfile: () => Promise.resolve({ _id: 'mine' }),
    browseHeartProfiles: () => Promise.resolve([]),
    myMatches: () => Promise.resolve(matchesNow.slice()),
    likeHeartUser: () => new Promise((r) => { resolveLike = r; }),
  });
  session.activate();
  await flushAll();
  setDeck(session, view, [deckCard('a', 'oa'), card('next')], 0); // 非乐观:名单里没有 oa

  session.likeCurrent(); // 进入往返等待(matchCelebrating 此刻为 false)
  await flushAll();
  matchesNow = [{ profileId: 'pc', displayName: 'C', photo: 'x' }];
  attitudes.onData(); // 往返期间对方 C 回赞抢先弹出
  await flushAll();
  assert.strictEqual(view.matchCelebrating, true);
  assert.strictEqual(view.current.id, 'pc', '被动 Match C 抢先占台');

  matchesNow = [{ profileId: 'pc', displayName: 'C', photo: 'x' }, { profileId: 'a', displayName: 'A', photo: 'x' }];
  resolveLike({ matched: true }); // 本人 like 现在才返回 matched
  await flushAll();
  assert.strictEqual(view.current.id, 'pc', '本人 Match 不得顶掉正在显示的 C');
  assert.deepStrictEqual(session.getDebugState().matchQueue.map((p) => p.profileId), ['a'], '本人 Match 入队');

  session.continueOrShowNextMatch();
  assert.strictEqual(view.current.id, 'a');
}

(async () => {
  await test('本地命中名单时本人点赞在点击那一刻弹层(零网络等待)', testOptimisticMatchShowsBeforeNetwork);
  await test('名单没命中但服务端确认 Match 时用 like 响应弹(不靠 myMatches)', testServerConfirmedMatchShowsFromResponse);
  await test('乐观误判(对方已撤回)时撤回弹层并照常推进牌堆', testOptimisticMatchRetractsOnServerMismatch);
  await test('并发两个 Match 依次弹:第二入队,继续划动逐个弹,队空回牌堆', testConcurrentMatchesQueueAndDrain);
  await test('单次核对返回多个新 Match 时显示第一个其余入队', testMultipleFreshInOneCheckQueueRest);
  await test('continueAfterMatch 不消费队列(撤销/离开语义)', testContinueAfterMatchDoesNotDrainQueue);
  await test('单层锁:被动层抢先时本人点赞入队而非顶层', testLockQueuesOwnMatchWhenPassivePreempts);
  await test('未登录进入 Heart Lobby 也会加载划卡资料', testAnonymousLoadShowsDeck);
  await test('未登录点喜欢，登录后已有资料会继续喜欢', testLikeContinuesAfterLoginWhenProfileExists);
  await test('未登录点喜欢，登录后无资料会提示创建资料', testLikePromptsProfileWhenMissing);
  await test('点跳过会切到下一张且不写入 like', testSkipAdvancesWithoutWritingLike);
  await test('点跳过最后一张会回到 deck 开头', testSkipLastCardWraps);
  await test('只剩一个候选人时点跳过会提示已是最后一个', testSkipOnlyRemainingCardShowsToast);
  await test('详情页跳过只会推进匹配的当前卡', testDetailSkipOnlyCurrent);
  await test('最后一张喜欢后会移除当前卡并补拉候选', testLikeLastCardRefillsDeck);
  await test('互相心动时保留当前卡并进入庆祝态', testMatchedKeepsCurrentCard);
  await test('点赞成功时 likeCurrent resolve true', testLikeResolvesTrueOnSuccess);
  await test('点赞失败时 resolve false 且弹出可见提示', testLikeFailureResolvesFalseWithToast);
  await test('互相心动时 likeCurrent 在庆祝态就绪后 resolve true', testLikeMatchedResolvesTrueAfterCelebration);
  await test('资料版本变化后 activate 会整组刷新牌组', testActivateRefreshesOnVersionBump);
  await test('划完候选后重新进入 Heart Lobby 会刷新候选', testActivateRefreshesExhaustedDeck);
  await test('browse 服务端失败会进入加载失败态，重试成功后恢复', testBrowseServerErrorShowsLoadError);
  await test('browse 返回 no_profile 走创建门禁而不是加载失败态', testNoProfileErrorShowsGateNotLoadError);
  await test('静默刷新失败保持加载失败态，成功后清除', testSilentRefreshKeepsLoadErrorUntilSuccess);
  await test('屏幕上还有卡时加载失败不会切到失败态', testLoadFailureWithVisibleCardSkipsLoadError);
  await test('公开心动资料变化会通过 watch 刷新当前 deck', testWatchRefreshesDeckOnChange);
  await test('先点赞的一方在对方回赞后会被动收到庆祝层', testIncomingMatchCelebratesForFirstLiker);
  await test('加载失败态下收到 match 推送会清除失败态并庆祝', testIncomingMatchClearsLoadError);
  await test('庆祝层活跃期间后台加载失败不会顶掉弹层', testLoadFailureUnderCelebrationKeepsScrim);
  await test('冷启动 deck 先用与发现页共享的候选缓存渲染', testDeckPrefillsFromSharedBrowseCache);
  await test('心动资料 watch 订阅不重复、退订彻底', testWatchSubscribesOnceAndUnsubscribes);
  console.log('\nheartLobbySession: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
