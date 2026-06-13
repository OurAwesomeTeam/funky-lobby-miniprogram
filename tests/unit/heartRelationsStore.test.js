// Unit tests for utils/heart-relations-store.js — the heart-relations client
// data seam (收到点赞 / 我的 Match / 赞过谁). Runs under plain node;
// api/liveQuery/getOpenid are injected fakes, the shared singleton
// (getSharedHeartRelationsStore) is not touched here. 订阅的重试/退避属于
// live-query 层,由 liveQuery.test.js 覆盖。
const assert = require('assert');
const { createHeartRelationsStore } = require('../../utils/heart-relations-store.js');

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

function person(profileId) {
  return { profileId, displayName: profileId, photo: '/x.jpg' };
}

function createHarness(overrides) {
  overrides = overrides || {};
  const calls = [];
  const watches = [];
  const identity = { openid: 'openid-me' };
  const api = Object.assign({
    heartReceivedCount() {
      calls.push(['receivedCount']);
      return Promise.resolve({ receivedLikeCount: 3, matchCount: 99 });
    },
    myMatches() {
      calls.push(['myMatches']);
      return Promise.resolve([person('m1'), person('m2')]);
    },
    myLikes() {
      calls.push(['myLikes']);
      return Promise.resolve([person('l1')]);
    },
  }, overrides.api || {});
  const liveQuery = overrides.liveQuery || {
    subscribe(opts) {
      const watch = { opts, closed: false };
      watches.push(watch);
      return () => { watch.closed = true; };
    },
  };
  const store = createHeartRelationsStore({
    api,
    liveQuery,
    getOpenid: () => identity.openid,
  });
  return { store, calls, watches, identity };
}

async function testLoadFillsSnapshotAndDerivesMatchCount() {
  const { store } = createHarness();
  const result = await store.load();
  assert.strictEqual(result, true);
  const snap = store.snapshot();
  assert.strictEqual(snap.loaded, true);
  assert.deepStrictEqual(snap.matches.map((m) => m.profileId), ['m1', 'm2']);
  assert.deepStrictEqual(snap.liked.map((m) => m.profileId), ['l1']);
  assert.strictEqual(snap.stats.receivedLikeCount, 3);
  assert.strictEqual(snap.stats.matchCount, 2, 'matchCount 由 matches 长度派生,不采用服务端字段');
}

async function testPerCallFailureFallsBackToDefaults() {
  const { store } = createHarness({
    api: {
      heartReceivedCount: () => Promise.reject(new Error('boom')),
      myMatches: () => Promise.reject(new Error('boom')),
      myLikes: () => Promise.resolve([person('l1')]),
    },
  });
  const result = await store.load();
  assert.strictEqual(result, true, '单接口失败不阻塞整体(与抽取前 heart-mine 行为一致)');
  const snap = store.snapshot();
  assert.strictEqual(snap.loaded, true);
  assert.deepStrictEqual(snap.matches, []);
  assert.strictEqual(snap.stats.receivedLikeCount, 0);
  assert.strictEqual(snap.stats.matchCount, 0);
  assert.deepStrictEqual(snap.liked.map((m) => m.profileId), ['l1']);
}

async function testActivateStartsScopedWatchAndPushReloads() {
  const { store, calls, watches } = createHarness();
  store.activate();
  await flushAll();
  assert.strictEqual(watches.length, 1);
  assert.strictEqual(watches[0].opts.collection, 'attitudes');
  assert.deepStrictEqual(
    watches[0].opts.where,
    { toOpenid: 'openid-me', attitude: 'like' },
    'where 必须自限定到本人,自定义读规则才能证明覆盖'
  );
  const callsBefore = calls.length;
  watches[0].opts.onData();
  await flushAll();
  assert.strictEqual(calls.length, callsBefore + 3, '推送即重拉(三个接口各一次)');
  store.deactivate();
  assert.strictEqual(watches[0].closed, true, '最后一个消费方离开时退订');
}

async function testWatchRefcountSurvivesNestedConsumers() {
  const { store, watches } = createHarness();
  store.activate();
  store.activate();
  await flushAll();
  assert.strictEqual(watches.length, 1, 'channel 在 store 内共享,不重复订阅');
  store.deactivate();
  assert.strictEqual(watches[0].closed, false, '仍有消费方,watch 保持');
  store.deactivate();
  assert.strictEqual(watches[0].closed, true);
}

async function testWatchPushIgnoredWhenInactive() {
  const { store, calls, watches } = createHarness();
  store.activate();
  await flushAll();
  store.deactivate();
  const callsBefore = calls.length;
  watches[0].opts.onData(); // 退订后的迟到推送
  await flushAll();
  assert.strictEqual(calls.length, callsBefore, '无活跃消费方时推送不触发重拉');
}

async function testRemoveLikedAndRemoveMatchMutateInPlace() {
  const { store } = createHarness();
  await store.load();
  const seen = [];
  store.subscribe((snap) => seen.push(snap));
  store.removeLiked('l1');
  assert.deepStrictEqual(store.snapshot().liked, []);
  store.removeLiked('l1'); // 不在列表里:空操作,不再通知
  store.removeMatch('m1');
  const snap = store.snapshot();
  assert.deepStrictEqual(snap.matches.map((m) => m.profileId), ['m2']);
  assert.strictEqual(snap.stats.matchCount, 1, 'matchCount 随就地剔除同步');
  assert.strictEqual(seen.length, 2, '每次实际变更通知一次');
}

async function testIdentityChangeClearsCacheBeforeRefetch() {
  const { store, identity, watches } = createHarness();
  store.activate();
  await flushAll();
  assert.strictEqual(store.snapshot().loaded, true);
  const seen = [];
  store.subscribe((snap) => seen.push(snap));
  identity.openid = 'openid-other';
  const loadDone = store.load();
  assert.strictEqual(seen[0].loaded, false, '身份变化先清空缓存并通知,不让新身份看到旧列表');
  assert.deepStrictEqual(seen[0].matches, []);
  await loadDone;
  assert.strictEqual(store.snapshot().loaded, true, '随后按新身份重拉');
  assert.strictEqual(watches[0].closed, true, '旧身份的 watch 退订');
  assert.deepStrictEqual(watches[1].opts.where.toOpenid, 'openid-other', '新身份重新订阅');
}

async function testConcurrentLoadCoalesces() {
  let resolveFirst;
  let statCalls = 0;
  const { store } = createHarness({
    api: {
      heartReceivedCount() {
        statCalls += 1;
        if (statCalls === 1) return new Promise((resolve) => { resolveFirst = resolve; });
        return Promise.resolve({ receivedLikeCount: 0 });
      },
      myMatches: () => Promise.resolve([]),
      myLikes: () => Promise.resolve([]),
    },
  });
  store.activate(); // 触发第一轮 load(挂起)
  await flushAll();
  store.load(); // 在途期间的并发请求只置 reload 标记
  store.load();
  assert.strictEqual(statCalls, 1, '在途期间不重复发请求');
  resolveFirst({ receivedLikeCount: 0 });
  await flushAll();
  assert.strictEqual(statCalls, 2, '在途结束后补做一轮合并的重拉');
}

async function testResetClearsAndNotifies() {
  const { store } = createHarness();
  await store.load();
  const seen = [];
  store.subscribe((snap) => seen.push(snap));
  store.reset();
  assert.strictEqual(seen.length, 1);
  assert.strictEqual(seen[0].loaded, false);
  assert.deepStrictEqual(seen[0].matches, []);
  assert.deepStrictEqual(seen[0].liked, []);
  assert.strictEqual(seen[0].stats.matchCount, 0);
}

async function testMissingOpenidSkipsWatchUntilAvailable() {
  const { store, watches, identity } = createHarness();
  identity.openid = null;
  store.activate();
  await flushAll();
  assert.strictEqual(watches.length, 0, 'openid 未就绪时跳过订阅');
  identity.openid = 'openid-me';
  store.load(); // 下一次 load 发现身份变化(null → openid)即补订阅
  await flushAll();
  assert.strictEqual(watches.length, 1);
  assert.strictEqual(watches[0].opts.where.toOpenid, 'openid-me');
  store.deactivate();
}

(async () => {
  await test('load 填充 snapshot,matchCount 由列表长度派生', testLoadFillsSnapshotAndDerivesMatchCount);
  await test('单接口失败回退默认值,不阻塞整体', testPerCallFailureFallsBackToDefaults);
  await test('activate 订阅自限定的 attitudes watch,推送即重拉', testActivateStartsScopedWatchAndPushReloads);
  await test('watch 生命周期按消费方引用计数维持', testWatchRefcountSurvivesNestedConsumers);
  await test('无活跃消费方时迟到推送不触发重拉', testWatchPushIgnoredWhenInactive);
  await test('removeLiked/removeMatch 就地改缓存并通知', testRemoveLikedAndRemoveMatchMutateInPlace);
  await test('身份变化先清空缓存再按新身份重拉,watch 跟随', testIdentityChangeClearsCacheBeforeRefetch);
  await test('在途 load 合并,结束后补做一轮', testConcurrentLoadCoalesces);
  await test('reset 清空缓存并通知', testResetClearsAndNotifies);
  await test('openid 未就绪时跳过订阅,就绪后补订', testMissingOpenidSkipsWatchUntilAvailable);
  console.log('\nheartRelationsStore: ' + passed + ' passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
