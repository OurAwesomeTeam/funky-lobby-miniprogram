// Unit tests for utils/heart-match-store.js —— app 级 "It's a Match!" 庆祝层
// store(检测 + 队列 + 单层锁 + attitudes watch)。裸 node;api/liveQuery 注入假实现,
// 共享单例 getSharedHeartMatchStore 不在此触碰。
const assert = require('assert');
const { createHeartMatchStore } = require('../../utils/heart-match-store.js');

let passed = 0;

async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

function flush() { return new Promise((resolve) => setImmediate(resolve)); }
async function flushAll() { await flush(); await flush(); await flush(); await flush(); }

function person(profileId, extra) {
  return Object.assign({ profileId, displayName: profileId, photo: profileId + '.jpg' }, extra || {});
}

function createStore(overrides) {
  overrides = overrides || {};
  const attitudes = {}; // 捕获 attitudes watch 回调
  const watches = [];
  const liveQuery = overrides.liveQuery || {
    subscribe(opts) {
      if (opts.collection === 'attitudes') { Object.assign(attitudes, opts); }
      const w = { opts, closed: false };
      watches.push(w);
      return () => { w.closed = true; };
    },
  };
  const timers = [];
  const store = createHeartMatchStore({
    api: overrides.api || {},
    liveQuery,
    getOpenid: overrides.getOpenid || (() => 'openid-me'),
    heartProfileEvents: overrides.heartProfileEvents || { currentVersion: () => 1 },
    setTimeout: (cb) => { timers.push(cb); return { index: timers.length - 1 }; },
    clearTimeout: () => {},
  });
  return { store, attitudes, watches, timers };
}

// ── 唯一入口 + 单层锁 ──
async function testEnqueueShowsWhenIdleQueuesWhenBusy() {
  const { store } = createStore();
  store.activate();
  await flushAll();

  assert.strictEqual(store.enqueueOrShowMatch(person('a')), true, '空闲 → 显示');
  let snap = store.snapshot();
  assert.strictEqual(snap.celebrating, true);
  assert.strictEqual(snap.matchedProfileId, 'a');

  store.enqueueOrShowMatch(person('b')); // 已有层 → 入队
  assert.strictEqual(store.snapshot().matchedProfileId, 'a', 'B 入队,A 仍显示');
  assert.deepStrictEqual(store.getDebugState().matchQueue.map((p) => p.profileId), ['b']);
}

async function testContinueDrainsQueueThenDismisses() {
  const { store } = createStore();
  store.activate();
  await flushAll();
  store.enqueueOrShowMatch(person('a'));
  store.enqueueOrShowMatch(person('b'));

  store.continueOrShowNext(); // 出队 → 弹 B
  assert.strictEqual(store.snapshot().matchedProfileId, 'b');
  assert.strictEqual(store.getDebugState().matchQueue.length, 0);

  store.continueOrShowNext(); // 队空 → 关闭
  assert.strictEqual(store.snapshot().celebrating, false);
}

async function testSubscriberNotifiedWithSnapshot() {
  const { store } = createStore();
  store.activate();
  await flushAll();
  const seen = [];
  store.subscribe((snap) => seen.push(snap));
  store.enqueueOrShowMatch(person('a', { displayName: 'Alice Wang' }));
  assert.strictEqual(seen.length, 1);
  assert.strictEqual(seen[0].celebrating, true);
  assert.strictEqual(seen[0].matchedName, 'Alice', 'matchedName 取 short name');
  assert.strictEqual(seen[0].matchedPhoto, 'a.jpg');
}

// ── 被动检测:attitudes watch → checkIncomingMatch ──
async function testWatchBaselineThenFreshPops() {
  const matchesByCall = [[], [person('pa')]];
  let calls = 0;
  const { store, attitudes } = createStore({
    api: { myMatches: () => Promise.resolve(matchesByCall[Math.min(calls++, matchesByCall.length - 1)]) },
  });
  store.activate(); // 基线:互相列表为空
  await flushAll();
  assert.strictEqual(store.snapshot().celebrating, false, '首跑只取基线,不补弹');

  attitudes.onData(); // 对方回赞 → 出现 pa
  await flushAll();
  assert.strictEqual(store.snapshot().celebrating, true, '被动 Match 弹出');
  assert.strictEqual(store.snapshot().matchedProfileId, 'pa');
}

async function testConcurrentMatchesQueueAndDrain() {
  const matchesByCall = [[], [person('pa')], [person('pa'), person('pb')]];
  let calls = 0;
  const { store, attitudes } = createStore({
    api: { myMatches: () => Promise.resolve(matchesByCall[Math.min(calls++, matchesByCall.length - 1)]) },
  });
  store.activate();
  await flushAll();

  attitudes.onData();
  await flushAll();
  assert.strictEqual(store.snapshot().matchedProfileId, 'pa');

  attitudes.onData(); // 第二个 Match B —— 入队
  await flushAll();
  assert.strictEqual(store.snapshot().matchedProfileId, 'pa', 'B 到达时仍显示 A');
  assert.deepStrictEqual(store.getDebugState().matchQueue.map((p) => p.profileId), ['pb']);

  store.continueOrShowNext();
  assert.strictEqual(store.snapshot().matchedProfileId, 'pb');
  store.continueOrShowNext();
  assert.strictEqual(store.snapshot().celebrating, false);
}

async function testSingleCheckMultipleFreshQueuesRest() {
  const matchesByCall = [[], [person('pa'), person('pb')]];
  let calls = 0;
  const { store, attitudes } = createStore({
    api: { myMatches: () => Promise.resolve(matchesByCall[Math.min(calls++, matchesByCall.length - 1)]) },
  });
  store.activate();
  await flushAll();
  attitudes.onData(); // 一次返回两个新 Match
  await flushAll();
  assert.strictEqual(store.snapshot().matchedProfileId, 'pa', '显示第一个');
  assert.deepStrictEqual(store.getDebugState().matchQueue.map((p) => p.profileId), ['pb'], '其余入队');
}

async function testKnownMatchNotRePopped() {
  let matches = [];
  const { store, attitudes } = createStore({ api: { myMatches: () => Promise.resolve(matches.slice()) } });
  store.activate();
  await flushAll();
  matches = [person('pa')];
  attitudes.onData();
  await flushAll();
  store.continueOrShowNext(); // 关闭 A
  assert.strictEqual(store.snapshot().celebrating, false);
  attitudes.onData(); // 同一个 pa 再来一次推送 —— 已知,不补弹
  await flushAll();
  assert.strictEqual(store.snapshot().celebrating, false, '已知 Match 不重复弹');
}

async function testWatchFirstFrameWithIncomingLikePops() {
  // 缝隙修复:对方回赞落在 watch 刚建立的首帧(watch 慢),首帧就绪(onReady)也应检出
  // 弹层 —— 否则首帧之后再无增量变更,只靠 onData 会漏。基线已先于 watch 落定,故
  // 首帧这次核对一定在空基线之后、回赞算 fresh。
  const matchesByCall = [[], [person('pa')]]; // 基线时为空,首帧就绪时已互相
  let calls = 0;
  const { store, attitudes } = createStore({
    api: { myMatches: () => Promise.resolve(matchesByCall[Math.min(calls++, matchesByCall.length - 1)]) },
  });
  store.activate(); // 先建空基线(call0 → []),落定后才订阅 watch
  await flushAll();
  assert.strictEqual(store.snapshot().celebrating, false, '基线空,首跑不弹');

  attitudes.onReady(); // 回赞落首帧:首帧就绪核对(call1 → [pa])
  await flushAll();
  assert.strictEqual(store.snapshot().celebrating, true, 'watch 首帧带回赞也应弹出');
  assert.strictEqual(store.snapshot().matchedProfileId, 'pa');
}

// ── 乐观判定 + 撤回 ──
async function testHasLikedMeFromSnapshot() {
  const { store, attitudes } = createStore();
  store.activate();
  await flushAll();
  assert.strictEqual(store.hasLikedMe('pa'), false);
  attitudes.onChange({ data: [{ fromProfileId: 'pa' }, { fromProfileId: 'pb' }] });
  assert.strictEqual(store.hasLikedMe('pa'), true);
  assert.strictEqual(store.hasLikedMe('pz'), false);
  attitudes.onChange({ data: [{ fromProfileId: 'pb' }] }); // pa 撤回
  assert.strictEqual(store.hasLikedMe('pa'), false, '名单随快照整体重建,跟随撤回');
}

async function testRetractShowingDismisses() {
  const { store, attitudes } = createStore();
  store.activate();
  await flushAll();
  attitudes.onChange({ data: [{ fromProfileId: 'a' }] });
  store.enqueueOrShowMatch(person('a')); // 乐观弹 A
  assert.strictEqual(store.snapshot().celebrating, true);

  store.retract('a'); // 服务端说没配上
  assert.strictEqual(store.snapshot().celebrating, false, '撤回正显示的乐观层');
  assert.strictEqual(store.hasLikedMe('a'), false, '该资料从名单剔除');
}

async function testRetractQueuedRemovesFromQueue() {
  const { store } = createStore();
  store.activate();
  await flushAll();
  store.enqueueOrShowMatch(person('a')); // 显示 A
  store.enqueueOrShowMatch(person('b')); // 入队 B
  store.retract('b'); // 撤回还在队列里的 B
  assert.strictEqual(store.snapshot().matchedProfileId, 'a', 'A 仍显示');
  assert.strictEqual(store.getDebugState().matchQueue.length, 0, 'B 从队列剔除');
}

// ── mePhoto 异步取回 ──
async function testMePhotoFetchedAndFilled() {
  const { store } = createStore({
    api: { myHeartProfile: () => Promise.resolve({ _id: 'pme', photo: 'me.jpg' }) },
  });
  store.activate();             // activate 即预取本人资料(照片 + id),异步落地
  store.enqueueOrShowMatch(person('a'));
  assert.strictEqual(store.snapshot().mePhoto, '', '取回前左框留空');
  await flushAll();
  assert.strictEqual(store.snapshot().mePhoto, 'me.jpg', '取回后填上自己的照片');
}

// ── watch 生命周期 + reset ──
async function testActivateRefcountAndWatchLifecycle() {
  const { store, watches } = createStore();
  store.activate();
  store.activate();
  await flushAll();
  assert.strictEqual(watches.length, 1, 'channel 共享,不重复订阅');
  assert.deepStrictEqual(watches[0].opts.where, { toOpenid: 'openid-me', attitude: 'like' }, 'where 自限定到本人');
  store.deactivate();
  assert.strictEqual(watches[0].closed, false, '仍有消费方,watch 保持');
  store.deactivate();
  assert.strictEqual(watches[0].closed, true, '最后一个消费方离开 → 退订');
}

async function testMissingOpenidRetriesWatch() {
  const identity = { openid: null };
  const { store, watches, timers } = createStore({ getOpenid: () => identity.openid });
  store.activate();
  await flushAll();
  assert.strictEqual(watches.length, 0, 'openid 未就绪时跳过订阅');
  identity.openid = 'openid-me';
  timers.forEach((cb) => cb()); // 触发重试
  await flushAll();
  assert.strictEqual(watches.length, 1, 'openid 就绪后补订');
}

async function testResetClearsAndNotifies() {
  const { store } = createStore();
  store.activate();
  await flushAll();
  store.enqueueOrShowMatch(person('a'));
  store.enqueueOrShowMatch(person('b'));
  const seen = [];
  store.subscribe((snap) => seen.push(snap));
  store.reset();
  assert.strictEqual(seen.length, 1);
  assert.strictEqual(seen[0].celebrating, false);
  assert.strictEqual(store.getDebugState().matchQueue.length, 0);
  assert.strictEqual(store.getDebugState().matchBaselineBuilt, false);
}

async function testCheckIgnoredWhenInactive() {
  let called = 0;
  const { store } = createStore({ api: { myMatches: () => { called += 1; return Promise.resolve([person('pa')]); } } });
  // 未 activate
  await store.checkIncomingMatch();
  assert.strictEqual(called, 0, '无活跃消费方时不查 myMatches、不弹');
  assert.strictEqual(store.snapshot().celebrating, false);
}

(async () => {
  await test('唯一入口:空闲显示、已有层入队', testEnqueueShowsWhenIdleQueuesWhenBusy);
  await test('继续:出队续弹,队空关闭', testContinueDrainsQueueThenDismisses);
  await test('订阅方收到 snapshot(matchedName 取 short name)', testSubscriberNotifiedWithSnapshot);
  await test('attitudes watch:首跑取基线,fresh 才弹', testWatchBaselineThenFreshPops);
  await test('并发两个 Match 依次弹', testConcurrentMatchesQueueAndDrain);
  await test('单次核对多个 fresh 显示第一其余入队', testSingleCheckMultipleFreshQueuesRest);
  await test('已知 Match 不重复弹', testKnownMatchNotRePopped);
  await test('watch 首帧带回赞也弹(缝隙修复)', testWatchFirstFrameWithIncomingLikePops);
  await test('hasLikedMe 随快照整体重建', testHasLikedMeFromSnapshot);
  await test('retract 正显示的乐观层 → 关闭并剔除该资料', testRetractShowingDismisses);
  await test('retract 队列中的 Match → 仅从队列剔除', testRetractQueuedRemovesFromQueue);
  await test('mePhoto 异步取回后填上', testMePhotoFetchedAndFilled);
  await test('activate 引用计数维持 watch 生命周期', testActivateRefcountAndWatchLifecycle);
  await test('openid 未就绪时重试订阅', testMissingOpenidRetriesWatch);
  await test('reset 清空并通知', testResetClearsAndNotifies);
  await test('无活跃消费方时 checkIncomingMatch 空操作', testCheckIgnoredWhenInactive);
  console.log('\nheartMatchStore: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
