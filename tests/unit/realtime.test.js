const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const REALTIME = path.join(ROOT, 'utils/realtime.js');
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

async function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function test(name, fn) {
  await fn();
  console.log('  ✓ ' + name);
}

function loadRealtime(cloudStub) {
  clearModule(REALTIME);
  clearModule(CLOUD);
  stubModule(CLOUD, cloudStub);
  return require(REALTIME);
}

async function testDebouncedRefresh() {
  let handlers = null;
  let closeCount = 0;
  const whereQueries = [];
  const realtime = loadRealtime({
    available: () => true,
    db: () => ({
      collection(name) {
        assert.strictEqual(name, 'events');
        return {
          where(query) {
            whereQueries.push(query);
            return {
              watch(nextHandlers) {
                handlers = nextHandlers;
                return { close() { closeCount += 1; } };
              },
            };
          },
        };
      },
    }),
  });

  let refreshCount = 0;
  const watcher = realtime.startCollectionWatch({
    collection: 'events',
    where: { status: 'published' },
    debounceMs: 20,
    onRefresh: () => { refreshCount += 1; },
  });

  assert(watcher, 'watcher should be created');
  assert.deepStrictEqual(whereQueries, [{ status: 'published' }]);
  handlers.onChange({ type: 'init' });
  await wait(30);
  assert.strictEqual(refreshCount, 0);

  handlers.onChange({ type: 'update' });
  handlers.onChange({ type: 'update' });
  await wait(35);
  assert.strictEqual(refreshCount, 1);

  watcher.close();
  assert.strictEqual(closeCount, 1);
}

async function testReadyWithoutInitSnapshot() {
  let handlers = null;
  const realtime = loadRealtime({
    available: () => true,
    db: () => ({
      collection() {
        return {
          where() {
            return {
              watch(nextHandlers) {
                handlers = nextHandlers;
                return { close() {} };
              },
            };
          },
        };
      },
    }),
  });

  let readyCount = 0;
  let refreshCount = 0;
  realtime.startCollectionWatch({
    collection: 'heartProfiles',
    where: { visible: true },
    debounceMs: 5,
    readyTimeoutMs: 5,
    onReady: () => { readyCount += 1; },
    onRefresh: () => { refreshCount += 1; },
  });

  await wait(15);
  assert.strictEqual(readyCount, 1);
  handlers.onChange({ type: 'update' });
  await wait(15);
  assert.strictEqual(refreshCount, 1);
}

async function testPollingFallbackWhenWatchMissing() {
  let docs = [{ _id: 'a', updatedAt: 1 }];
  let getCount = 0;
  const realtime = loadRealtime({
    available: () => true,
    db: () => ({
      collection() {
        return {
          where() {
            return {
              get() {
                getCount += 1;
                return Promise.resolve({ data: docs });
              },
            };
          },
        };
      },
    }),
  });

  let readyCount = 0;
  let changeCount = 0;
  let refreshCount = 0;
  const watcher = realtime.startCollectionWatch({
    collection: 'heartProfiles',
    where: { visible: true },
    debounceMs: 5,
    pollMs: 5,
    onReady: () => { readyCount += 1; },
    onChange: () => { changeCount += 1; },
    onRefresh: () => { refreshCount += 1; },
  });

  assert(watcher, 'polling watcher should be created');
  await wait(20);
  assert(getCount > 0, 'polling watcher should read the query');
  assert.strictEqual(readyCount, 1);
  assert.strictEqual(changeCount, 1);
  assert.strictEqual(refreshCount, 0);

  docs = [{ _id: 'a', updatedAt: 2 }];
  await wait(80);
  assert(changeCount >= 2, 'polling watcher should detect changed query results');
  assert(refreshCount >= 1, 'polling watcher should refresh after changed query results');

  watcher.close();
}

async function testPollingFallbackAfterWatchError() {
  let handlers = null;
  let closeCount = 0;
  let docs = [{ _id: 'a', updatedAt: 1 }];
  const realtime = loadRealtime({
    available: () => true,
    db: () => ({
      collection() {
        return {
          where() {
            return {
              watch(nextHandlers) {
                handlers = nextHandlers;
                return { close() { closeCount += 1; } };
              },
              get() {
                return Promise.resolve({ data: docs });
              },
            };
          },
        };
      },
    }),
  });

  let readyCount = 0;
  let changeCount = 0;
  let refreshCount = 0;
  let errorCount = 0;
  const watcher = realtime.startCollectionWatch({
    collection: 'heartProfiles',
    where: { visible: true },
    debounceMs: 5,
    pollMs: 5,
    onReady: () => { readyCount += 1; },
    onChange: () => { changeCount += 1; },
    onRefresh: () => { refreshCount += 1; },
    onError: () => { errorCount += 1; },
  });

  handlers.onChange({ data: docs });
  assert.strictEqual(readyCount, 1);
  handlers.onError(new Error('watch failed'));
  await wait(20);

  assert.strictEqual(errorCount, 0);
  assert.strictEqual(closeCount, 1);
  assert(changeCount >= 2, 'watch error should switch to polling changes');
  assert.strictEqual(refreshCount, 0, 'first polling snapshot after watch error should not refresh unchanged data');
  assert.strictEqual(watcher.isReady(), true);

  docs = [{ _id: 'a', updatedAt: 2 }];
  await wait(80);
  assert(changeCount >= 3, 'polling fallback should keep detecting changes');
  assert(refreshCount >= 1, 'polling fallback should refresh after changed query results');

  watcher.close();
}

async function testPollingFallbackBacksOffWhenUnchanged() {
  let getCount = 0;
  const realtime = loadRealtime({
    available: () => true,
    db: () => ({
      collection() {
        return {
          where() {
            return {
              get() {
                getCount += 1;
                return Promise.resolve({ data: [{ _id: 'a', updatedAt: 1 }] });
              },
            };
          },
        };
      },
    }),
  });

  const watcher = realtime.startCollectionWatch({
    collection: 'heartProfiles',
    where: { visible: true },
    debounceMs: 5,
    pollMs: 5,
    maxPollMs: 40,
    pollBackoffFactor: 2,
    onRefresh: () => {},
  });

  await wait(90);
  assert(getCount >= 3, 'polling watcher should keep polling unchanged data');
  assert(getCount <= 7, 'polling watcher should back off instead of polling at a fixed interval');
  watcher.close();
}

async function testWatchReconnectAfterError() {
  let watchCount = 0;
  let closeCount = 0;
  let currentHandlers = null;
  let getCount = 0;
  let docs = [{ _id: 'a', updatedAt: 1 }];
  const realtime = loadRealtime({
    available: () => true,
    db: () => ({
      collection() {
        return {
          where() {
            return {
              watch(nextHandlers) {
                watchCount += 1;
                currentHandlers = nextHandlers;
                return { close() { closeCount += 1; } };
              },
              get() {
                getCount += 1;
                return Promise.resolve({ data: docs });
              },
            };
          },
        };
      },
    }),
  });

  let changeCount = 0;
  let refreshCount = 0;
  const watcher = realtime.startCollectionWatch({
    collection: 'attitudes',
    where: { toOpenid: 'me' },
    debounceMs: 5,
    pollMs: 5,
    reconnectMs: 10, // 重建退避调小,便于测试
    onChange: () => { changeCount += 1; },
    onRefresh: () => { refreshCount += 1; },
  });

  // 实时 watch 正常工作时不应轮询。
  assert.strictEqual(watchCount, 1);
  currentHandlers.onChange({ data: docs });
  assert.strictEqual(changeCount, 1);
  assert.strictEqual(getCount, 0, '实时 watch 正常时不应轮询');

  // 断连:watch 报错 → 起轮询桥保鲜,并安排重建。
  currentHandlers.onError(new Error('disconnected'));
  assert.strictEqual(closeCount, 1, '断连应关掉坏掉的 watcher');
  await wait(8);
  assert(getCount >= 1, '断连期间应有轮询桥保鲜');
  assert(changeCount >= 2, '轮询桥首帧应回灌一次 onChange');

  // 过了重建退避 → 自动重建 watch。
  await wait(20);
  assert.strictEqual(watchCount, 2, '断连后应自动重建 watch');

  // 重建出来的 watch 再次失败 → 持续重试,不止一次。
  currentHandlers.onError(new Error('still down'));
  assert.strictEqual(closeCount, 2);
  await wait(20);
  assert(watchCount >= 3, 'watch 反复失败时应持续重建,而非只试一次');

  // 这次新 watch 成功交付首帧 → 撤掉轮询桥、回到实时推送。
  const getBeforeResume = getCount;
  currentHandlers.onChange({ data: docs });
  await wait(30);
  assert.strictEqual(getCount, getBeforeResume, '实时恢复后应停止轮询桥');

  // 重建后的 watch 推送变更仍然生效。
  docs = [{ _id: 'a', updatedAt: 2 }];
  currentHandlers.onChange({ data: docs });
  await wait(15);
  assert(refreshCount >= 1, '重建后的 watch 推送变更应触发刷新');

  watcher.close();
}

(async () => {
  await test('collection watch ignores init and debounces refreshes', testDebouncedRefresh);
  await test('collection watch becomes ready even when init snapshot is missing', testReadyWithoutInitSnapshot);
  await test('collection watch falls back to polling when watch is unavailable', testPollingFallbackWhenWatchMissing);
  await test('collection watch falls back to polling after watch errors', testPollingFallbackAfterWatchError);
  await test('collection watch polling backs off when unchanged', testPollingFallbackBacksOffWhenUnchanged);
  await test('collection watch re-establishes the live watch after a disconnect', testWatchReconnectAfterError);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
