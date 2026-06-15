// 手机号授权(getPhoneNumber)换号入库 + 管理端取号的单元测试。
// 经 lib-db 的数据访问 seam 注入内存假数据库与假 cloud(含 openapi.phonenumber),
// 打的是模块 interface:domain-users.bindPhone 与 domain-heart.get 的 actions。
const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const libDb = require(path.join(ROOT, 'cloudfunctions/api/lib-db.js'));
const usersDomain = require(path.join(ROOT, 'cloudfunctions/api/domain-users.js'));
const heartDomain = require(path.join(ROOT, 'cloudfunctions/api/domain-heart.js'));
const { createFakeDb, createFakeCloud } = require('./helpers/fake-db.js');

let passed = 0;

async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

// 假 cloud,带可记录调用的 openapi.phonenumber.getPhoneNumber。
function cloudWithPhone(phoneInfo, options) {
  const opts = options || {};
  const calls = [];
  const cloud = createFakeCloud({
    openapi: {
      phonenumber: {
        getPhoneNumber: async ({ code }) => {
          calls.push(code);
          if (opts.throw) throw new Error('exchange boom');
          if (opts.errCode) return { errCode: opts.errCode, errMsg: 'err' };
          return { errCode: 0, errMsg: 'openapi.phonenumber.getPhoneNumber:ok', phoneInfo };
        },
      },
    },
  });
  cloud.__calls = calls;
  return cloud;
}

function use(db, cloud) {
  libDb.setDatabase(db);
  libDb.setCloud(cloud || createFakeCloud());
  return db;
}

async function testBindPhoneExchangesAndStores() {
  const db = createFakeDb({ users: [], heartProfiles: [] });
  const cloud = cloudWithPhone({ purePhoneNumber: '13800138000', phoneNumber: '+8613800138000', countryCode: '86' });
  use(db, cloud);

  const res = await usersDomain.actions.bindPhone({ code: 'one-time-code' }, { OPENID: 'u1' });

  assert.strictEqual(res.code, 0, '换号成功应返回 code 0');
  assert.strictEqual(res.data.phone, '138****8000', '只回传掩码号给客户端');
  assert.deepStrictEqual(cloud.__calls, ['one-time-code'], '应把 code 传给 getPhoneNumber');

  const stored = db.__store.users.find((u) => u._id === 'u1');
  assert(stored, 'users 应已建档');
  assert.strictEqual(stored.phone, '13800138000', '服务端落库的是完整号(纯号优先)');
}

async function testBindPhonePreservesExistingUserFields() {
  // 已有 users 记录(带 role)时换号只应补 phone,不能清掉 role。
  const db = createFakeDb({ users: [{ _id: 'u1', role: 'admin', onboarded: true, nickName: 'A' }], heartProfiles: [] });
  use(db, cloudWithPhone({ purePhoneNumber: '13912345678' }));

  const res = await usersDomain.actions.bindPhone({ code: 'c' }, { OPENID: 'u1' });
  assert.strictEqual(res.code, 0);

  const stored = db.__store.users.find((u) => u._id === 'u1');
  assert.strictEqual(stored.phone, '13912345678');
  assert.strictEqual(stored.role, 'admin', 'role 不应被换号清掉');
  assert.strictEqual(stored.nickName, 'A', '昵称不应被换号清掉');
}

async function testBindPhoneRejectsMissingCode() {
  use(createFakeDb({ users: [], heartProfiles: [] }), cloudWithPhone({ purePhoneNumber: '1' }));
  const res = await usersDomain.actions.bindPhone({}, { OPENID: 'u1' });
  assert.strictEqual(res.code, 400);
  assert.strictEqual(res.msg, 'missing_code');
}

async function testBindPhoneRejectsNoOpenid() {
  use(createFakeDb({ users: [], heartProfiles: [] }), cloudWithPhone({ purePhoneNumber: '1' }));
  const res = await usersDomain.actions.bindPhone({ code: 'c' }, {});
  assert.strictEqual(res.code, 401);
  assert.strictEqual(res.msg, 'no_openid');
}

async function testBindPhoneExchangeFailureIsReported() {
  const db = createFakeDb({ users: [], heartProfiles: [] });
  use(db, cloudWithPhone({ purePhoneNumber: '1' }, { throw: true }));
  const res = await usersDomain.actions.bindPhone({ code: 'c' }, { OPENID: 'u1' });
  assert.strictEqual(res.code, 502);
  assert.strictEqual(res.msg, 'phone_exchange_failed');
  assert(!db.__store.users.length, '换号失败不应落库');
}

async function testBindPhoneNonZeroErrCodeIsReported() {
  // 接口没抛异常、但返回非 0 errCode(如 code 过期/重用)也算失败,不能落库。
  const db = createFakeDb({ users: [], heartProfiles: [] });
  use(db, cloudWithPhone(null, { errCode: 40029 }));
  const res = await usersDomain.actions.bindPhone({ code: 'expired' }, { OPENID: 'u1' });
  assert.strictEqual(res.code, 502);
  assert.strictEqual(res.msg, 'phone_exchange_failed');
  assert(!db.__store.users.length, 'errCode 非 0 不应落库');
}

async function testAdminGetSurfacesPhoneFromUsers() {
  const db = createFakeDb({
    users: [
      { _id: 'adm', role: 'admin' },
      { _id: 'owner', phone: '13800138000' },
    ],
    heartProfiles: [
      { _id: 'p1', _openid: 'owner', displayName: 'Owner', gender: 'female', seekingGenders: ['male'], visible: true, status: 'published', photos: [] },
    ],
  });
  use(db);

  const res = await heartDomain.actions.get({ id: 'p1' }, { OPENID: 'adm' });
  assert.strictEqual(res.code, 0);
  assert.strictEqual(res.data.phone, '13800138000', '管理员应能看到真实手机号');
}

async function testPublicGetNeverLeaksPhone() {
  // 手机号只在 users 记录上,公开投影本来就拿不到;这里额外确认即便互相可见也不会带出。
  const db = createFakeDb({
    users: [{ _id: 'owner', phone: '13800138000' }],
    heartProfiles: [
      { _id: 'p1', _openid: 'owner', displayName: 'Owner', gender: 'female', seekingGenders: ['male'], visible: true, status: 'published', photos: [] },
      { _id: 'pv', _openid: 'viewer', displayName: 'Viewer', gender: 'male', seekingGenders: ['female'], visible: true, status: 'published', photos: [] },
    ],
  });
  use(db);

  const res = await heartDomain.actions.get({ id: 'p1' }, { OPENID: 'viewer' });
  assert.strictEqual(res.code, 0, '互相可见应能看到对方公开资料');
  assert.strictEqual(res.data.phone, undefined, '公开资料绝不能带手机号');
}

(async () => {
  await test('bindPhone 用 code 换号并把完整号存到 users,只回传掩码号', testBindPhoneExchangesAndStores);
  await test('bindPhone 对已有 users 记录只补 phone,不清掉 role/昵称', testBindPhonePreservesExistingUserFields);
  await test('bindPhone 缺 code 返回 400', testBindPhoneRejectsMissingCode);
  await test('bindPhone 无 openid 返回 401', testBindPhoneRejectsNoOpenid);
  await test('bindPhone 换号失败返回 502 且不落库', testBindPhoneExchangeFailureIsReported);
  await test('bindPhone 接口返回非 0 errCode 也返回 502 且不落库', testBindPhoneNonZeroErrCodeIsReported);
  await test('管理员 get 资料会带上来自 users 的手机号', testAdminGetSurfacesPhoneFromUsers);
  await test('公开 get 资料绝不泄露手机号', testPublicGetNeverLeaksPhone);
  console.log('\nheartPhoneBinding: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
