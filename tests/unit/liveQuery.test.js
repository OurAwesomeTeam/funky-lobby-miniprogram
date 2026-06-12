const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const LIVE_QUERY = path.join(ROOT, 'utils/live-query.js');
const CLOUD = path.join(ROOT, 'utils/cloud.js');

function clearModule(absPath) {
  delete require.cache[absPath];
}

function stubModule(absPath, exportsValue) {
  require.cache[absPath] = {
    id: absPath,
    filename: absPath,
    loaded: true,
    exports: exportsValue,
  };
}

async function microtask() {
  return Promise.resolve();
}

async function test(name, fn) {
  await fn();
  console.log('  ✓ ' + name);
}

function loadLiveQuery(cloudStub) {
  clearModule(LIVE_QUERY);
  clearModule(CLOUD);
  stubModule(CLOUD, cloudStub || { available: () => true });
  return require(LIVE_QUERY);
}

// 引擎假实现:记录每次启动,暴露 handlers 供测试触发回调。
function makeFakeEngine() {
  const starts = [];
  const fn = (options) => {
    const entry = { options, closed: 0 };
    entry.engine = {
      close() { entry.closed += 1; },
      isReady() { return false; },
    };
    starts.push(entry);
    return entry.engine;
  };
  return { fn, starts };
}

// 手动推进的假定时器。
function makeFakeTimers() {
  let seq = 0;
  const pending = new Map();
  return {
    setTimeout(cb, ms) {
      seq += 1;
      pending.set(seq, { cb, ms });
      return seq;
    },
    clearTimeout(id) { pending.delete(id); },
    fire() {
      const entries = Array.from(pending.entries());
      pending.clear();
      entries.forEach(([, e]) => e.cb());
    },
    size() { return pending.size; },
    delays() { return Array.from(pending.values()).map((e) => e.ms); },
  };
}

async function testRefcountAndDedup() {
  const lq = loadLiveQuery();
  const { fn, starts } = makeFakeEngine();
  lq._setEngine(fn);

  const dataA = [];
  const dataB = [];
  const unsubA = lq.subscribe({
    collection: 'events',
    where: { status: 'published', a: 1 },
    onData: (s) => dataA.push(s),
  });
  const unsubB = lq.subscribe({
    collection: 'events',
    where: { a: 1, status: 'published' },
    onData: (s) => dataB.push(s),
  });

  assert.strictEqual(starts.length, 1, 'same canonical query shares one engine watch');
  starts[0].options.onRefresh({ data: [1] });
  assert.strictEqual(dataA.length, 1);
  assert.strictEqual(dataB.length, 1, 'snapshot fans out to all subscribers');

  unsubA();
  assert.strictEqual(starts[0].closed, 0, 'engine stays open while subscribers remain');
  unsubB();
  unsubB();
  assert.strictEqual(starts[0].closed, 1, 'last unsubscribe closes engine; unsubscribe is idempotent');

  lq.subscribe({ collection: 'events', where: { a: 1, status: 'published' }, onData: () => {} });
  assert.strictEqual(starts.length, 2, 'resubscribe after teardown reopens engine');
  lq._resetAll();
}

async function testDistinctKeys() {
  const lq = loadLiveQuery();
  const { fn, starts } = makeFakeEngine();
  lq._setEngine(fn);

  lq.subscribe({ collection: 'events', where: { a: 1 }, onData: () => {} });
  lq.subscribe({ collection: 'heartProfiles', where: { a: 1 }, onData: () => {} });
  lq.subscribe({ collection: 'events', where: {}, onData: () => {} });
  lq.subscribe({ collection: 'events', onData: () => {} });
  assert.strictEqual(starts.length, 4, 'collection / where:{} / no-where are distinct channels');
  assert.strictEqual(
    Object.prototype.hasOwnProperty.call(starts[3].options, 'where'),
    false,
    'no-where subscription must not pass a where to the engine'
  );

  // 不可序列化的 where(db command 等)退化为唯一键:不去重但仍受管。
  const cmd = { gt: () => {} };
  lq.subscribe({ collection: 'events', where: { x: cmd }, onData: () => {} });
  lq.subscribe({ collection: 'events', where: { x: cmd }, onData: () => {} });
  assert.strictEqual(starts.length, 6, 'non-serializable where falls back to unique keys');
  lq._resetAll();
}

async function testReadyFanOutAndLateJoin() {
  const lq = loadLiveQuery();
  const { fn, starts } = makeFakeEngine();
  lq._setEngine(fn);

  let readyA = 0;
  let lateSnapshot = null;
  let lateData = null;
  lq.subscribe({
    collection: 'events',
    where: { status: 'published' },
    onReady: () => { readyA += 1; },
    onData: () => {},
  });
  const snap = { data: [{ _id: 'e1' }] };
  starts[0].options.onChange(snap);
  starts[0].options.onReady(snap);
  assert.strictEqual(readyA, 1);

  lq.subscribe({
    collection: 'events',
    where: { status: 'published' },
    immediate: true,
    onReady: (s) => { lateSnapshot = s; },
    onData: (s) => { lateData = s; },
  });
  assert.strictEqual(starts.length, 1, 'late joiner shares the live channel');
  await microtask();
  assert.strictEqual(lateSnapshot, snap, 'late joiner gets onReady with lastSnapshot');
  assert.strictEqual(lateData, snap, 'immediate replays lastSnapshot to onData');

  const state = lq.getChannelState({ collection: 'events', where: { status: 'published' } });
  assert.strictEqual(state.status, 'live');
  assert.strictEqual(state.subscriberCount, 2);
  assert.strictEqual(state.changeCount, 1);
  lq._resetAll();
}

async function testRetryBackoffAndFailureIsolation() {
  const lq = loadLiveQuery();
  const { fn, starts } = makeFakeEngine();
  const timers = makeFakeTimers();
  lq._setEngine(fn);
  lq._setTimers(timers);

  let errors = 0;
  lq.subscribe({
    collection: 'attitudes',
    where: { toOpenid: 'me', attitude: 'like' },
    onError: () => { errors += 1; },
    onData: () => {},
  });
  lq.subscribe({ collection: 'events', where: { status: 'published' }, onData: () => {} });
  assert.strictEqual(starts.length, 2);

  // 连续失败走退避:5s → 15s → 60s 封顶;第 5 次且从未拿到快照 → failed。
  const expectedDelays = [5000, 15000, 60000, 60000];
  for (let i = 0; i < 4; i += 1) {
    const attitudeStart = starts.filter((s) => s.options.collection === 'attitudes').pop();
    attitudeStart.options.onError(new Error('rule rejected'));
    assert.strictEqual(attitudeStart.closed, 1, 'engine is closed before any retry');
    assert.deepStrictEqual(timers.delays(), [expectedDelays[i]], 'retry uses backoff delay');
    timers.fire();
  }
  const attitudeStart = starts.filter((s) => s.options.collection === 'attitudes').pop();
  attitudeStart.options.onError(new Error('rule rejected'));
  assert.strictEqual(errors, 1, 'after max failures the channel fails and notifies once');
  assert.strictEqual(timers.size(), 0, 'failed channel leaves no pending timers');
  assert.strictEqual(
    lq.getChannelState({ collection: 'attitudes', where: { toOpenid: 'me', attitude: 'like' } }).status,
    'failed'
  );

  const eventsState = lq.getChannelState({ collection: 'events', where: { status: 'published' } });
  assert.strictEqual(eventsState.status, 'starting', 'other channels are unaffected by the failure');
  const eventsStart = starts.find((s) => s.options.collection === 'events');
  assert.strictEqual(eventsStart.closed, 0);

  // failed channel 上的新订阅以全新退避重启。
  const before = starts.filter((s) => s.options.collection === 'attitudes').length;
  lq.subscribe({ collection: 'attitudes', where: { toOpenid: 'me', attitude: 'like' }, onData: () => {} });
  const after = starts.filter((s) => s.options.collection === 'attitudes').length;
  assert.strictEqual(after, before + 1, 'new subscribe on a failed channel restarts the engine');
  lq._resetAll();
}

async function testTransientErrorRecovers() {
  const lq = loadLiveQuery();
  const { fn, starts } = makeFakeEngine();
  const timers = makeFakeTimers();
  lq._setEngine(fn);
  lq._setTimers(timers);

  let errors = 0;
  lq.subscribe({
    collection: 'events',
    where: { status: 'published' },
    onError: () => { errors += 1; },
    onData: () => {},
  });
  starts[0].options.onChange({ data: [] }); // 成功过一次
  for (let i = 0; i < 10; i += 1) {
    const cur = starts[starts.length - 1];
    cur.options.onError(new Error('transient'));
    assert(timers.size() === 1, 'channel with past snapshots keeps retrying instead of failing');
    timers.fire();
  }
  assert.strictEqual(errors, 0, 'transient errors never surface to subscribers');
  starts[starts.length - 1].options.onChange({ data: [] });
  assert.strictEqual(
    lq.getChannelState({ collection: 'events', where: { status: 'published' } }).changeCount,
    2
  );
  lq._resetAll();
}

async function testCloudUnavailable() {
  const lq = loadLiveQuery({ available: () => false });
  const { fn, starts } = makeFakeEngine();
  lq._setEngine(fn);
  const unsub = lq.subscribe({ collection: 'events', where: {}, onData: () => {} });
  assert.strictEqual(typeof unsub, 'function');
  unsub();
  assert.strictEqual(starts.length, 0, 'cloud unavailable yields an inert unsubscribe');
}

(async () => {
  await test('refcount: shared engine, key-order-independent dedup, idempotent unsubscribe', testRefcountAndDedup);
  await test('distinct channels per collection/where; unique-key fallback for db commands', testDistinctKeys);
  await test('ready fan-out, late joiner replay, channel state introspection', testReadyFanOutAndLateJoin);
  await test('retry backoff, failed state, failure isolation between channels', testRetryBackoffAndFailureIsolation);
  await test('transient errors retry silently after a successful snapshot', testTransientErrorRecovers);
  await test('cloud unavailable returns inert unsubscribe', testCloudUnavailable);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
