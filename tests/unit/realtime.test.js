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

(async () => {
  await test('collection watch ignores init and debounces refreshes', testDebouncedRefresh);
  await test('collection watch becomes ready even when init snapshot is missing', testReadyWithoutInitSnapshot);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
