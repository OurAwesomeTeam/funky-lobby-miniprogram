// overlay 清单(utils/overlay-router.js OVERLAY_ROUTES)与生成产物的一致性检查。
// 失败即说明有人改了清单/页面 json/页面 wxss 但没重跑生成器,或手改了生成产物:
//   npm run gen:overlays
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const gen = require(path.join(ROOT, 'tools/gen-overlays.js'));

async function test(name, fn) {
  await fn();
  console.log('  ✓ ' + name);
}

async function testArtifactsMatchManifest() {
  const drift = gen.check();
  assert.deepStrictEqual(
    drift,
    [],
    'overlay 产物与 OVERLAY_ROUTES 清单不一致,请运行 npm run gen:overlays:\n  ' + drift.join('\n  ')
  );
}

async function testRoutesRegisteredInAppJson() {
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  const pages = new Set(appJson.pages || []);
  gen.pageNames().forEach((name) => {
    const route = `pages/${name}/${name}`;
    assert.ok(pages.has(route), `OVERLAY_ROUTES 路由未注册到 app.json pages: ${route}`);
  });
}

async function testPageSourcesExist() {
  gen.pageNames().forEach((name) => {
    ['logic.js', 'wxml', 'json'].forEach((ext) => {
      const rel = `pages/${name}/${name}.${ext}`;
      assert.ok(fs.existsSync(path.join(ROOT, rel)), `overlay 页面缺少源文件: ${rel}`);
    });
  });
}

(async () => {
  await test('overlay artifacts match the OVERLAY_ROUTES manifest', testArtifactsMatchManifest);
  await test('every overlay route is registered in app.json pages', testRoutesRegisteredInAppJson);
  await test('every overlay route has logic.js / wxml / json sources', testPageSourcesExist);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
