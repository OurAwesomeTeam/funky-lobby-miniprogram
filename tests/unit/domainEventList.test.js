// event 域 list 动作的单元测试:用户列表 = 未过期的非草稿(ADR 0003 +
// 2026-07-15 审查修正),且不因角色而异——发现页是用户侧读出口,管理员在发现页
// 也不应看到草稿(工作台数据另走 adminDashboard 整表)。
const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const libDb = require(path.join(ROOT, 'cloudfunctions/api/lib-db.js'));
const libNow = require(path.join(ROOT, 'cloudfunctions/api/lib-now.js'));
const eventDomain = require(path.join(ROOT, 'cloudfunctions/api/domain-event.js'));
const { createFakeDb, createFakeCloud } = require('./helpers/fake-db.js');

let passed = 0;

async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

function seedDb() {
  return createFakeDb({
    users: [{ _id: 'adm', role: 'admin' }],
    settings: [{ _id: 'testTime', now: '2026-06-01' }],
    events: [
      { _id: 'ev-up-a', title: 'A', date: '2026-06-03', status: 'published' },
      { _id: 'ev-up-b', title: 'B', date: '2026-07-03', status: 'published' },
      { _id: 'ev-past', title: 'P', date: '2026-05-22', status: 'completed' },
      { _id: 'ev-draft', title: 'D', date: '2026-07-24', status: 'draft' },
    ],
  });
}

function useDb(db) {
  libDb.setDatabase(db);
  libDb.setCloud(createFakeCloud());
  libNow._resetCache();
  return db;
}

async function listedIds(ctx) {
  const r = await eventDomain.actions.list({}, ctx);
  assert.strictEqual(r.code, 0, JSON.stringify(r));
  return r.data.map((e) => e._id).sort();
}

async function testUserListExcludesDraftAndPast() {
  useDb(seedDb());
  assert.deepStrictEqual(await listedIds({ OPENID: 'user-x' }), ['ev-up-a', 'ev-up-b']);
}

async function testAdminListSameAsUser() {
  useDb(seedDb());
  // 管理员在用户侧读出口(发现页)拿到的列表与普通用户一致:不含草稿与过期。
  assert.deepStrictEqual(await listedIds({ OPENID: 'adm' }), ['ev-up-a', 'ev-up-b']);
}

(async () => {
  await test('用户列表 = 未过期的非草稿', testUserListExcludesDraftAndPast);
  await test('管理员经 list 拿到的列表与普通用户一致(草稿不漏出)', testAdminListSameAsUser);
  console.log('\ndomainEventList: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
