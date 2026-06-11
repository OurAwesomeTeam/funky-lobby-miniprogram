const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PROFILE_DETAIL = path.join(ROOT, 'components/profile-detail/profile-detail.js');

let passed = 0;

async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

function loadProfileDetail(data) {
  delete require.cache[PROFILE_DETAIL];
  delete global.Component;

  let definition = null;
  global.Component = (def) => { definition = def; };
  require(PROFILE_DETAIL);
  assert(definition, 'profile-detail component should register');

  const defaults = Object.assign({}, definition.data);
  Object.keys(definition.properties || {}).forEach((key) => {
    defaults[key] = definition.properties[key].value;
  });

  const events = [];
  const instance = {
    data: Object.assign(defaults, data || {}),
    events,
    setData(patch) {
      Object.keys(patch || {}).forEach((key) => {
        this.data[key] = patch[key];
      });
    },
    triggerEvent(name, detail) {
      events.push({ name, detail });
    },
  };
  Object.keys(definition.methods || {}).forEach((key) => {
    instance[key] = definition.methods[key].bind(instance);
  });
  return instance;
}

function profile(photoCount) {
  const photoItems = Array.from({ length: photoCount }, (_, i) => `/p${i + 1}.jpg`);
  return { photoItems, hasMultiplePhotos: photoItems.length > 1 };
}

async function testTapRightMovesToNextPhoto() {
  const detail = loadProfileDetail({ profile: profile(3), photoIndex: 0 });
  detail.onPhotoZoneTap({ currentTarget: { dataset: { direction: 'next' } } });
  assert.deepStrictEqual(detail.events, [{ name: 'photochange', detail: { index: 1 } }]);
}

async function testTapLeftWrapsToPreviousPhoto() {
  const detail = loadProfileDetail({ profile: profile(3), photoIndex: 0 });
  detail.onPhotoZoneTap({ currentTarget: { dataset: { direction: 'prev' } } });
  assert.deepStrictEqual(detail.events, [{ name: 'photochange', detail: { index: 2 } }]);
}

async function testSinglePhotoDoesNotEmitChange() {
  const detail = loadProfileDetail({ profile: profile(1), photoIndex: 0 });
  detail.onPhotoZoneTap({ currentTarget: { dataset: { direction: 'next' } } });
  assert.deepStrictEqual(detail.events, []);
}

async function testSwiperStillEmitsChange() {
  const detail = loadProfileDetail({ profile: profile(3), photoIndex: 0 });
  detail.onPhotoSwiperChange({ detail: { current: 2 } });
  assert.deepStrictEqual(detail.events, [{ name: 'photochange', detail: { index: 2 } }]);
}

(async () => {
  await test('profile-detail 右半区点击切到下一张照片', testTapRightMovesToNextPhoto);
  await test('profile-detail 左半区点击循环到上一张照片', testTapLeftWrapsToPreviousPhoto);
  await test('profile-detail 单张照片点击不触发切换', testSinglePhotoDoesNotEmitChange);
  await test('profile-detail swiper change 仍同步照片索引', testSwiperStillEmitsChange);
  console.log(`profileDetail tests: ${passed} passed`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
