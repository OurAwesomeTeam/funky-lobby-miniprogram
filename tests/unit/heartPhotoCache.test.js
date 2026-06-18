// 头像 fileID → 临时 URL 的容器级缓存(lib-heart 的 tempUrlMap/withPhotoUrls)。
// 经 lib-db 的 cloud seam 注入记录型 getTempFileURL,断言:命中缓存不再远端取号、
// 新 fileID 只取新的、失败不写缓存(下次重试)。缓存是模块级、跨用例存活,每个
// 用例先 __resetTempUrlCache 清空。
const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const libDb = require(path.join(ROOT, 'cloudfunctions/api/lib-db.js'));
const libHeart = require(path.join(ROOT, 'cloudfunctions/api/lib-heart.js'));
const { createFakeDb, createFakeCloud } = require('./helpers/fake-db.js');

let passed = 0;

async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

// 记录每次 getTempFileURL 调用与请求到的 fileID;默认每个 fileID 都成功取到 URL。
function recordingCloud(options) {
  options = options || {};
  const fail = options.fail || (() => false);
  const calls = { count: 0, fileIDs: [] };
  const cloud = createFakeCloud({
    getTempFileURL: async ({ fileList }) => {
      calls.count += 1;
      const out = [];
      (fileList || []).forEach((f) => {
        calls.fileIDs.push(f.fileID);
        if (fail(f.fileID)) return; // 失败的 fileID 不返回 URL
        out.push({ fileID: f.fileID, tempFileURL: 'https://cdn/' + f.fileID, status: 0 });
      });
      return { fileList: out };
    },
  });
  return { cloud, calls };
}

function start(cloud) {
  libDb.setDatabase(createFakeDb({}));
  libDb.setCloud(cloud);
  libHeart.__resetTempUrlCache();
}

async function testCachesAcrossCalls() {
  const { cloud, calls } = recordingCloud();
  start(cloud);

  const first = await libHeart.withPhotoUrls({ photos: ['cloud://x', 'cloud://y'] });
  assert.deepStrictEqual(first.photos, ['https://cdn/cloud://x', 'https://cdn/cloud://y']);
  assert.strictEqual(calls.count, 1);

  // 第二次相同 fileID:全部命中缓存,getTempFileURL 不应再被调用。
  const second = await libHeart.withPhotoUrls({ photos: ['cloud://x', 'cloud://y'] });
  assert.deepStrictEqual(second.photos, ['https://cdn/cloud://x', 'https://cdn/cloud://y']);
  assert.strictEqual(calls.count, 1);
}

async function testFetchesOnlyNewFileIds() {
  const { cloud, calls } = recordingCloud();
  start(cloud);

  await libHeart.withPhotoUrls({ photos: ['cloud://x'] });
  assert.strictEqual(calls.count, 1);
  assert.deepStrictEqual(calls.fileIDs, ['cloud://x']);

  // 第二次:x 命中缓存,只为新的 z 取号。
  const r = await libHeart.withPhotoUrls({ photos: ['cloud://x', 'cloud://z'] });
  assert.deepStrictEqual(r.photos, ['https://cdn/cloud://x', 'https://cdn/cloud://z']);
  assert.strictEqual(calls.count, 2);
  assert.deepStrictEqual(calls.fileIDs.slice(1), ['cloud://z']);
}

async function testDoesNotCacheFailures() {
  let shouldFail = true;
  const { cloud, calls } = recordingCloud({ fail: () => shouldFail });
  start(cloud);

  // 第一次取号失败:回退原 fileID,且不写缓存。
  const first = await libHeart.withPhotoUrls({ photos: ['cloud://f'] });
  assert.deepStrictEqual(first.photos, ['cloud://f']);
  assert.strictEqual(calls.count, 1);

  // 第二次:因上次未缓存,重新取号;这次成功。
  shouldFail = false;
  const second = await libHeart.withPhotoUrls({ photos: ['cloud://f'] });
  assert.deepStrictEqual(second.photos, ['https://cdn/cloud://f']);
  assert.strictEqual(calls.count, 2);
}

async function testNonCloudValuesUntouched() {
  const { cloud, calls } = recordingCloud();
  start(cloud);

  // https 与本地打包路径原样透传,不触发取号。
  const r = await libHeart.withPhotoUrls({ photos: ['https://a.example/p.jpg', '/images/x.png'] });
  assert.deepStrictEqual(r.photos, ['https://a.example/p.jpg', '/images/x.png']);
  assert.strictEqual(calls.count, 0);
}

(async () => {
  await test('同一 fileID 重复请求命中容器缓存,不再远端取号', testCachesAcrossCalls);
  await test('只为未缓存的新 fileID 取号', testFetchesOnlyNewFileIds);
  await test('取号失败不写缓存,下次重试', testDoesNotCacheFailures);
  await test('非 cloud:// 值原样透传,不触发取号', testNonCloudValuesUntouched);
  console.log('\nheartPhotoCache: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
