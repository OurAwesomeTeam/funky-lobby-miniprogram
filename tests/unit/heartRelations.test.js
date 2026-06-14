// 互赞关系读取(lib-relations)与 like 域动作的单元测试。
// 经 lib-db 的数据访问 seam 注入内存假数据库(tests/unit/helpers/fake-db.js),
// 测试打的是模块 interface:lib-relations 的导出与 domain-like 的 actions。
const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const libDb = require(path.join(ROOT, 'cloudfunctions/api/lib-db.js'));
const relations = require(path.join(ROOT, 'cloudfunctions/api/lib-relations.js'));
const likeDomain = require(path.join(ROOT, 'cloudfunctions/api/domain-like.js'));
const { createFakeDb, createFakeCloud } = require('./helpers/fake-db.js');

let passed = 0;

async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

function profile(id, openid, name, gender, seeking) {
  return {
    _id: id, _openid: openid, displayName: name, gender,
    seekingGenders: seeking, visible: true, status: 'published', photos: [],
  };
}

// 标准场景:A↔B 互赞(A→B 有新旧两行历史)、A→C 待回应、D→A 单向赞我。
function seedDb() {
  return createFakeDb({
    users: [{ _id: 'adm', role: 'admin' }],
    heartProfiles: [
      profile('pa', 'a', 'A', 'female', ['male']),
      profile('pb', 'b', 'B', 'male', ['female']),
      profile('pc', 'c', 'C', 'male', ['female']),
      profile('pd', 'd', 'D', 'male', ['female']),
    ],
    attitudes: [
      { _openid: 'a', toOpenid: 'b', attitude: 'like', createdAt: '2026-05-01T00:00:00Z' }, // 历史旧行
      { _openid: 'a', toOpenid: 'b', attitude: 'like', createdAt: '2026-06-01T00:00:00Z' },
      { _openid: 'b', toOpenid: 'a', attitude: 'like', createdAt: '2026-06-02T00:00:00Z' },
      { _openid: 'a', toOpenid: 'c', attitude: 'like', createdAt: '2026-06-03T00:00:00Z' },
      { _openid: 'd', toOpenid: 'a', attitude: 'like', createdAt: '2026-06-04T00:00:00Z' },
    ],
  });
}

function useDb(db) {
  libDb.setDatabase(db);
  libDb.setCloud(createFakeCloud());
  return db;
}

async function testMutualSymmetry() {
  useDb(seedDb());
  const a = await relations.relationsFor('a');
  const b = await relations.relationsFor('b');

  assert.deepStrictEqual(a.mutuals.map((m) => m.otherOpenid), ['b']);
  assert.deepStrictEqual(b.mutuals.map((m) => m.otherOpenid), ['a']);
  // matchedAt 两侧一致,且取双向最新行的较晚者(b→a 的 2026-06-02),
  // 不被 A→B 的历史旧行干扰。
  assert.strictEqual(a.mutuals[0].matchedAt.getTime(), b.mutuals[0].matchedAt.getTime());
  assert.strictEqual(a.mutuals[0].matchedAt.toISOString(), '2026-06-02T00:00:00.000Z');
}

async function testPendingExcludesMutuals() {
  useDb(seedDb());
  const a = await relations.relationsFor('a');
  // 我赞过 b(互赞)与 c(未回应):pending 只剩 c。
  assert.deepStrictEqual(Object.keys(a.pendingByOpenid), ['c']);
  // d 赞了我但我没赞回:既不在 mutuals 也不在 pending。
  assert.strictEqual(a.pendingByOpenid.d, undefined);
  // 镜像:赞过我但未互赞的只剩 d;互赞的 b 不计入「收到点赞」。
  assert.deepStrictEqual(Object.keys(a.unmatchedIncomingByOpenid), ['d']);
  assert.strictEqual(a.unmatchedIncomingByOpenid.b, undefined);
}

async function testCountActionsAgree() {
  useDb(seedDb());
  // 三个读取动作对同一数据必须给出一致的数字(过去各自手写查询时容易漂移)。
  const counts = await likeDomain.actions.receivedCount({}, { OPENID: 'a' });
  assert.strictEqual(counts.code, 0);
  // 只数尚未互赞的来赞:b 已互赞(计入 match),收到点赞只剩 d。
  assert.strictEqual(counts.data.receivedLikeCount, 1);
  assert.strictEqual(counts.data.matchCount, 1);

  const matches = await likeDomain.actions.myMatches({}, { OPENID: 'a' });
  assert.strictEqual(matches.code, 0);
  assert.strictEqual(matches.data.length, counts.data.matchCount);
  assert.strictEqual(matches.data[0].profileId, 'pb');
  assert.strictEqual(matches.data[0].displayName, 'B');

  const stats = await likeDomain.actions.adminProfileStats({ profileId: 'pa' }, { OPENID: 'adm' });
  assert.strictEqual(stats.code, 0);
  assert.strictEqual(stats.data.receivedLikes, counts.data.receivedLikeCount);
  assert.strictEqual(stats.data.matches, counts.data.matchCount);

  const denied = await likeDomain.actions.adminProfileStats({ profileId: 'pa' }, { OPENID: 'a' });
  assert.strictEqual(denied.code, 403);
}

async function testMyLikesListsPendingOnly() {
  useDb(seedDb());
  const res = await likeDomain.actions.myLikes({}, { OPENID: 'a' });
  assert.strictEqual(res.code, 0);
  assert.deepStrictEqual(res.data.map((row) => row.profileId), ['pc']);
}

async function testLikeActionDecidesMatch() {
  useDb(seedDb());
  // a 再赞 c:c 没有赞过 a → 不构成 match。
  const noMatch = await likeDomain.actions.like({ targetProfileId: 'pc' }, { OPENID: 'a' });
  assert.strictEqual(noMatch.code, 0);
  assert.strictEqual(noMatch.data.matched, false);

  // c 赞 a:a 已赞过 c → match,带对方资料快照。
  const match = await likeDomain.actions.like({ targetProfileId: 'pa' }, { OPENID: 'c' });
  assert.strictEqual(match.code, 0);
  assert.strictEqual(match.data.matched, true);
  assert.strictEqual(match.data.profile.profileId, 'pa');
}

async function testCancelDissolvesMutual() {
  const db = useDb(seedDb());
  const res = await likeDomain.actions.cancel({ targetProfileId: 'pb' }, { OPENID: 'a' });
  assert.strictEqual(res.code, 0);
  // a→b 的全部 like 行(含历史旧行)都被删掉。
  const left = db.__store.attitudes.filter((r) => r._openid === 'a' && r.toOpenid === 'b');
  assert.strictEqual(left.length, 0);

  // 互赞解除:a 不再有 match;b 的「赞过谁」重新出现 a(b→a 的赞仍在)。
  const counts = await likeDomain.actions.receivedCount({}, { OPENID: 'a' });
  assert.strictEqual(counts.data.matchCount, 0);
  const bLikes = await likeDomain.actions.myLikes({}, { OPENID: 'b' });
  assert.deepStrictEqual(bLikes.data.map((row) => row.profileId), ['pa']);
}

(async () => {
  await test('A 能查到与 B 配对则 B 必能查到与 A 配对,matchedAt 一致,历史旧行不干扰', testMutualSymmetry);
  await test('pending(赞过谁)与 mutuals 互斥', testPendingExcludesMutuals);
  await test('receivedCount / myMatches / adminProfileStats 数字一致', testCountActionsAgree);
  await test('myLikes 只列未回应的赞', testMyLikesListsPendingOnly);
  await test('like 动作按对方是否已赞我判定 match', testLikeActionDecidesMatch);
  await test('取消点赞解除互赞,对方列表回到待回应', testCancelDissolvesMutual);
  console.log('\nheartRelations: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
