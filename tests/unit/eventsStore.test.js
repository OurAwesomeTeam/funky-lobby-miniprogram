// Unit tests for utils/events-store.js — the activity-domain client data seam.
// Runs under plain node; api/auth/liveQuery are injected fakes, the shared
// singleton (getSharedEventsStore) is not touched here. 订阅的重试/退避属于
// live-query 层,由 liveQuery.test.js 覆盖。
const assert = require('assert');
const { createEventsStore } = require('../../utils/events-store.js');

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

function ev(id, extra) {
  return Object.assign({ id, _id: id, title: id, date: '2026-08-01' }, extra || {});
}

function createHarness(overrides) {
  overrides = overrides || {};
  const calls = [];
  const watches = [];
  const api = Object.assign({
    listEvents(opts) {
      calls.push(['listEvents', opts]);
      return Promise.resolve([ev('a'), ev('b')]);
    },
    listMyEvents() {
      calls.push(['listMyEvents']);
      return Promise.resolve([ev('a', { registered: true })]);
    },
    listFavoriteEvents() {
      calls.push(['listFavoriteEvents']);
      return Promise.resolve([ev('b', { isFav: true })]);
    },
    getVenueSettings() {
      calls.push(['getVenueSettings']);
      return Promise.resolve({ name: 'Funky Lobby' });
    },
  }, overrides.api || {});
  const liveQuery = overrides.liveQuery || {
    subscribe(opts) {
      const watch = { opts, closed: false };
      watches.push(watch);
      return () => { watch.closed = true; };
    },
  };
  const store = createEventsStore({
    api,
    auth: overrides.auth || { isLoggedIn: () => true },
    liveQuery,
  });
  return { store, calls, watches };
}

async function testLoadFillsSnapshotAndDerivesFavIds() {
  const { store, calls } = createHarness();
  const result = await store.load();
  assert.strictEqual(result, true);
  const snap = store.snapshot();
  assert.strictEqual(snap.loaded, true);
  assert.strictEqual(snap.loadError, false);
  assert.deepStrictEqual(snap.events.map((e) => e.id), ['a', 'b']);
  assert.deepStrictEqual(snap.mine.map((e) => e.id), ['a']);
  assert.deepStrictEqual(snap.favIds, ['b'], 'favIds derive from favoriteEvents docs');
  assert.strictEqual(snap.venue.name, 'Funky Lobby');
  // 服务端决定可见范围(全部非草稿),客户端不再传 status 参数(ADR 0003)。
  assert.deepStrictEqual(calls[0], ['listEvents', undefined]);
}

async function testAnonymousLoadSkipsMineAndFavorites() {
  const { store, calls } = createHarness({ auth: { isLoggedIn: () => false } });
  await store.load();
  const names = calls.map((c) => c[0]);
  assert.ok(names.indexOf('listMyEvents') === -1, 'mine not fetched when logged out');
  assert.ok(names.indexOf('listFavoriteEvents') === -1, 'favorites not fetched when logged out');
  const snap = store.snapshot();
  assert.strictEqual(snap.loaded, true);
  assert.deepStrictEqual(snap.mine, []);
  assert.deepStrictEqual(snap.favIds, []);
}

async function testLoadFailureSetsErrorAndSuccessClearsIt() {
  let fail = true;
  const { store } = createHarness({
    api: {
      listEvents() {
        return fail ? Promise.reject({ msg: 'boom' }) : Promise.resolve([ev('a')]);
      },
    },
  });
  const result = await store.load();
  assert.strictEqual(result, false);
  let snap = store.snapshot();
  assert.strictEqual(snap.loaded, false);
  assert.strictEqual(snap.loadError, true);
  assert.strictEqual(snap.loadErrorMsg, 'boom');

  fail = false;
  await store.load();
  snap = store.snapshot();
  assert.strictEqual(snap.loaded, true);
  assert.strictEqual(snap.loadError, false);
  assert.strictEqual(snap.loadErrorMsg, '');
}

async function testConcurrentLoadCoalescesThenReloads() {
  let listCalls = 0;
  const { store } = createHarness({
    api: {
      listEvents() {
        listCalls += 1;
        return Promise.resolve([ev('a')]);
      },
    },
  });
  store.activate(); // 引用计数>0,在途结束后的补一轮重拉才会执行
  const second = await store.load(); // 与 activate 触发的在途加载合并
  assert.strictEqual(second, false, 'coalesced call resolves false');
  await flushAll();
  assert.strictEqual(listCalls, 2, 'one in-flight load plus one queued reload');
}

async function testSubscribersNotifiedOnLoad() {
  const { store } = createHarness();
  const seen = [];
  const unsubscribe = store.subscribe((snap) => seen.push(snap.loaded));
  await store.load();
  assert.deepStrictEqual(seen, [true]);
  unsubscribe();
  await store.load();
  assert.deepStrictEqual(seen, [true], 'unsubscribed listener stops receiving');
}

async function testActivateStartsWatchAndDeactivateStops() {
  const { store, watches } = createHarness();
  store.activate();
  await flushAll();
  assert.strictEqual(watches.length, 1);
  assert.strictEqual(watches[0].opts.collection, 'events');
  assert.deepStrictEqual(watches[0].opts.where, { status: 'published' });

  store.activate(); // 第二个消费方,不重复建 watch
  assert.strictEqual(watches.length, 1);

  store.deactivate();
  assert.strictEqual(watches[0].closed, false, 'watch survives while one consumer remains');
  store.deactivate();
  assert.strictEqual(watches[0].closed, true, 'last deactivate closes the watch');

  store.activate(); // 重新有消费方,重新订阅
  await flushAll();
  assert.strictEqual(watches.length, 2);
  store.deactivate();
}

async function testWatchRefreshTriggersReload() {
  let listCalls = 0;
  const { store, watches } = createHarness({
    api: {
      listEvents() {
        listCalls += 1;
        return Promise.resolve([ev('a')]);
      },
    },
  });
  store.activate();
  await flushAll();
  assert.strictEqual(listCalls, 1);
  watches[0].opts.onData();
  await flushAll();
  assert.strictEqual(listCalls, 2, 'watch push reloads the cache');
}

async function testWatchPushAfterDeactivateDoesNotReload() {
  let listCalls = 0;
  const { store, watches } = createHarness({
    api: {
      listEvents() {
        listCalls += 1;
        return Promise.resolve([ev('a')]);
      },
    },
  });
  store.activate();
  await flushAll();
  store.deactivate();
  watches[0].opts.onData();
  await flushAll();
  assert.strictEqual(listCalls, 1, 'no reload without active consumers');
}

async function testMarkFavoriteUpdatesCacheAndNotifies() {
  const { store } = createHarness();
  await store.load();
  let notified = 0;
  store.subscribe(() => { notified += 1; });

  store.markFavorite('a', true);
  let snap = store.snapshot();
  assert.deepStrictEqual(snap.favIds.slice().sort(), ['a', 'b']);
  assert.ok(snap.favEvents.find((e) => e.id === 'a' && e.isFav), 'doc copied from cache with isFav');
  assert.strictEqual(notified, 1);

  store.markFavorite('a', true); // 状态没变,不通知
  assert.strictEqual(notified, 1);

  store.markFavorite('b', false);
  snap = store.snapshot();
  assert.deepStrictEqual(snap.favIds, ['a']);
  assert.ok(!snap.favEvents.find((e) => e.id === 'b'));
  assert.strictEqual(notified, 2);
}

async function testResetClearsCacheAndDiscardsInFlightLoad() {
  let resolveList;
  const { store } = createHarness({
    api: {
      listEvents() {
        return new Promise((resolve) => { resolveList = resolve; });
      },
    },
  });
  const pending = store.load();
  store.reset();
  resolveList([ev('stale')]);
  const result = await pending;
  assert.strictEqual(result, false, 'in-flight result is discarded after reset');
  const snap = store.snapshot();
  assert.strictEqual(snap.loaded, false);
  assert.deepStrictEqual(snap.events, []);
}

(async () => {
  await test('load fills snapshot and derives favIds from favoriteEvents', testLoadFillsSnapshotAndDerivesFavIds);
  await test('anonymous load skips mine + favorites', testAnonymousLoadSkipsMineAndFavorites);
  await test('load failure sets loadError, next success clears it', testLoadFailureSetsErrorAndSuccessClearsIt);
  await test('concurrent load coalesces then reloads once', testConcurrentLoadCoalescesThenReloads);
  await test('subscribers are notified on load, unsubscribe works', testSubscribersNotifiedOnLoad);
  await test('activate starts the events watch, refcounted deactivate stops it', testActivateStartsWatchAndDeactivateStops);
  await test('watch push triggers a silent reload', testWatchRefreshTriggersReload);
  await test('watch push after deactivate does not reload', testWatchPushAfterDeactivateDoesNotReload);
  await test('markFavorite patches the cache in place and notifies', testMarkFavoriteUpdatesCacheAndNotifies);
  await test('reset clears the cache and discards in-flight loads', testResetClearsCacheAndDiscardsInFlightLoad);
  console.log('\neventsStore: ' + passed + ' passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
