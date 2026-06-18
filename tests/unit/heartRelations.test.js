// 互赞关系读取(lib-relations)与 like 域动作的单元测试。
// 经 lib-db 的数据访问 seam 注入内存假数据库(tests/unit/helpers/fake-db.js),
// 测试打的是模块 interface:lib-relations 的导出与 domain-like 的 actions。
const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const libDb = require(path.join(ROOT, 'cloudfunctions/api/lib-db.js'));
const relations = require(path.join(ROOT, 'cloudfunctions/api/lib-relations.js'));
const likeDomain = require(path.join(ROOT, 'cloudfunctions/api/domain-like.js'));
const heartDomain = require(path.join(ROOT, 'cloudfunctions/api/domain-heart.js'));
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
    // attitudes 双键:openid 供读规则/watch,fromProfileId/toProfileId 供互赞判定。
    attitudes: [
      { _openid: 'a', toOpenid: 'b', fromProfileId: 'pa', toProfileId: 'pb', attitude: 'like', createdAt: '2026-05-01T00:00:00Z' }, // 历史旧行
      { _openid: 'a', toOpenid: 'b', fromProfileId: 'pa', toProfileId: 'pb', attitude: 'like', createdAt: '2026-06-01T00:00:00Z' },
      { _openid: 'b', toOpenid: 'a', fromProfileId: 'pb', toProfileId: 'pa', attitude: 'like', createdAt: '2026-06-02T00:00:00Z' },
      { _openid: 'a', toOpenid: 'c', fromProfileId: 'pa', toProfileId: 'pc', attitude: 'like', createdAt: '2026-06-03T00:00:00Z' },
      { _openid: 'd', toOpenid: 'a', fromProfileId: 'pd', toProfileId: 'pa', attitude: 'like', createdAt: '2026-06-04T00:00:00Z' },
    ],
  });
}

function useDb(db) {
  libDb.setDatabase(db);
  libDb.setCloud(createFakeCloud());
  return db;
}

// 计数 heartProfiles 上的 get() 次数(含 where().get() 与 doc().get())。
// 用来证明列表动作对资料的读取是常数次(批量),而非随对象数线性增长(N+1)。
// 经 Proxy 拦截:链式方法(where/limit/orderBy/doc)的返回继续包裹,get 计一次。
function countHeartProfileGets(db) {
  const counter = { gets: 0 };
  const origCollection = db.collection.bind(db);
  function wrap(obj) {
    return new Proxy(obj, {
      get(target, prop) {
        const value = target[prop];
        if (typeof value !== 'function') return value;
        return (...args) => {
          const result = value.apply(target, args);
          if (prop === 'get') { counter.gets += 1; return result; }
          if (result && typeof result === 'object' && typeof result.then !== 'function') return wrap(result);
          return result;
        };
      },
    });
  }
  db.collection = (name) => (name === 'heartProfiles' ? wrap(origCollection(name)) : origCollection(name));
  return counter;
}

// a 与 n 个人两两互赞(用于 myMatches 批量读取的断言)。
function seedManyMutuals(n) {
  const profiles = [profile('pa', 'a', 'A', 'female', ['male'])];
  const attitudes = [];
  for (let i = 0; i < n; i += 1) {
    const pid = 'pm' + i;
    const oid = 'm' + i;
    profiles.push(profile(pid, oid, 'M' + i, 'male', ['female']));
    attitudes.push({ _openid: 'a', toOpenid: oid, fromProfileId: 'pa', toProfileId: pid, attitude: 'like', createdAt: '2026-06-01T00:00:00Z' });
    attitudes.push({ _openid: oid, toOpenid: 'a', fromProfileId: pid, toProfileId: 'pa', attitude: 'like', createdAt: '2026-06-02T00:00:00Z' });
  }
  return createFakeDb({ users: [{ _id: 'adm', role: 'admin' }], heartProfiles: profiles, attitudes });
}

// a 赞过 n 个人、对方都没回赞(用于 myLikes 批量读取的断言)。
function seedManyPending(n) {
  const profiles = [profile('pa', 'a', 'A', 'female', ['male'])];
  const attitudes = [];
  for (let i = 0; i < n; i += 1) {
    const pid = 'pp' + i;
    const oid = 'p' + i;
    profiles.push(profile(pid, oid, 'P' + i, 'male', ['female']));
    attitudes.push({ _openid: 'a', toOpenid: oid, fromProfileId: 'pa', toProfileId: pid, attitude: 'like', createdAt: '2026-06-03T00:00:00Z' });
  }
  return createFakeDb({ heartProfiles: profiles, attitudes });
}

async function testMutualSymmetry() {
  useDb(seedDb());
  const a = await relations.relationsFor('pa');
  const b = await relations.relationsFor('pb');

  assert.deepStrictEqual(a.mutuals.map((m) => m.otherProfileId), ['pb']);
  assert.deepStrictEqual(b.mutuals.map((m) => m.otherProfileId), ['pa']);
  // matchedAt 两侧一致,且取双向最新行的较晚者(b→a 的 2026-06-02),
  // 不被 A→B 的历史旧行干扰。
  assert.strictEqual(a.mutuals[0].matchedAt.getTime(), b.mutuals[0].matchedAt.getTime());
  assert.strictEqual(a.mutuals[0].matchedAt.toISOString(), '2026-06-02T00:00:00.000Z');
}

async function testPendingExcludesMutuals() {
  useDb(seedDb());
  const a = await relations.relationsFor('pa');
  // 我赞过 b(互赞)与 c(未回应):pending 只剩 c。
  assert.deepStrictEqual(Object.keys(a.pendingByProfileId), ['pc']);
  // d 赞了我但我没赞回:既不在 mutuals 也不在 pending。
  assert.strictEqual(a.pendingByProfileId.pd, undefined);
  // 镜像:赞过我但未互赞的只剩 d;互赞的 b 不计入「收到点赞」。
  assert.deepStrictEqual(Object.keys(a.unmatchedIncomingByProfileId), ['pd']);
  assert.strictEqual(a.unmatchedIncomingByProfileId.pb, undefined);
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
  const db = useDb(seedDb());
  // a 再赞 c:c 没有赞过 a → 不构成 match。
  const noMatch = await likeDomain.actions.like({ targetProfileId: 'pc' }, { OPENID: 'a' });
  assert.strictEqual(noMatch.code, 0);
  assert.strictEqual(noMatch.data.matched, false);

  // c 赞 a:a 已赞过 c → match,带对方资料快照。
  const match = await likeDomain.actions.like({ targetProfileId: 'pa' }, { OPENID: 'c' });
  assert.strictEqual(match.code, 0);
  assert.strictEqual(match.data.matched, true);
  assert.strictEqual(match.data.profile.profileId, 'pa');

  // 写入的 like 行以资料为主体(fromProfileId/toProfileId),openid 也一并保留。
  const cToA = db.__store.attitudes.find((r) => r.fromProfileId === 'pc' && r.toProfileId === 'pa');
  assert.ok(cToA, 'c→a 的 like 行应带 fromProfileId/toProfileId');
  assert.strictEqual(cToA._openid, 'c');
  assert.strictEqual(cToA.toOpenid, 'a');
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

// 删自己的资料必须连带清掉与本人相关的双向 attitudes,否则 Match/收到点赞 会从
// 残留行重新算出来(删档后「我的 Match」列表里还有人的成因)。
async function testDeleteProfilePurgesAttitudes() {
  const db = useDb(seedDb());

  // 删档前:a 与 b 互赞,a 的「我的 Match」有 1 人。
  const before = await likeDomain.actions.myMatches({}, { OPENID: 'a' });
  assert.strictEqual(before.data.length, 1);

  const res = await heartDomain.actions.delete({}, { OPENID: 'a' });
  assert.strictEqual(res.code, 0);
  assert.strictEqual(res.data.deleted, true);

  // a 的资料,以及任何一端涉及 a 的 attitudes(a 赞别人 + 别人赞 a),全部清掉。
  assert.strictEqual(db.__store.heartProfiles.filter((p) => p._openid === 'a').length, 0);
  assert.strictEqual(
    db.__store.attitudes.filter((r) => r._openid === 'a' || r.toOpenid === 'a').length,
    0
  );

  // a 自己:Match 与收到点赞都归零(本次修复点)。
  const after = await likeDomain.actions.myMatches({}, { OPENID: 'a' });
  assert.strictEqual(after.data.length, 0);
  const aCounts = await likeDomain.actions.receivedCount({}, { OPENID: 'a' });
  assert.strictEqual(aCounts.data.matchCount, 0);
  assert.strictEqual(aCounts.data.receivedLikeCount, 0);

  // 对称:b 那侧与 a 的互赞也解除(b→a 的反向行已被删),b 不再有 match。
  const bCounts = await likeDomain.actions.receivedCount({}, { OPENID: 'b' });
  assert.strictEqual(bCounts.data.matchCount, 0);
}

// myMatches / myLikes 对资料的读取次数必须是常数(批量),不随对象数增长。
// 用两个不同规模跑同一动作,断言 heartProfiles 读取次数相等且很小;N+1 写法
// 会让次数随人数线性上升(每人一次 doc().get()),这里就会失败。
async function testMyMatchesBatchesProfileReads() {
  const small = useDb(seedManyMutuals(3));
  const smallCounter = countHeartProfileGets(small);
  const r3 = await likeDomain.actions.myMatches({}, { OPENID: 'a' });
  assert.strictEqual(r3.code, 0);
  assert.strictEqual(r3.data.length, 3);

  const big = useDb(seedManyMutuals(12));
  const bigCounter = countHeartProfileGets(big);
  const r12 = await likeDomain.actions.myMatches({}, { OPENID: 'a' });
  assert.strictEqual(r12.code, 0);
  assert.strictEqual(r12.data.length, 12);

  // 读取次数不随互赞人数变化(myProfile 1 次 + profilesByIds 批量 1 次 = 2)。
  assert.strictEqual(smallCounter.gets, bigCounter.gets);
  assert.ok(bigCounter.gets <= 3, 'myMatches 的 heartProfiles 读取应为常数,实际 ' + bigCounter.gets);
}

async function testMyLikesBatchesProfileReads() {
  const small = useDb(seedManyPending(3));
  const smallCounter = countHeartProfileGets(small);
  const r3 = await likeDomain.actions.myLikes({}, { OPENID: 'a' });
  assert.strictEqual(r3.code, 0);
  assert.strictEqual(r3.data.length, 3);

  const big = useDb(seedManyPending(12));
  const bigCounter = countHeartProfileGets(big);
  const r12 = await likeDomain.actions.myLikes({}, { OPENID: 'a' });
  assert.strictEqual(r12.code, 0);
  assert.strictEqual(r12.data.length, 12);

  assert.strictEqual(smallCounter.gets, bigCounter.gets);
  assert.ok(bigCounter.gets <= 3, 'myLikes 的 heartProfiles 读取应为常数,实际 ' + bigCounter.gets);
}

(async () => {
  await test('A 能查到与 B 配对则 B 必能查到与 A 配对,matchedAt 一致,历史旧行不干扰', testMutualSymmetry);
  await test('pending(赞过谁)与 mutuals 互斥', testPendingExcludesMutuals);
  await test('receivedCount / myMatches / adminProfileStats 数字一致', testCountActionsAgree);
  await test('myLikes 只列未回应的赞', testMyLikesListsPendingOnly);
  await test('like 动作按对方是否已赞我判定 match', testLikeActionDecidesMatch);
  await test('取消点赞解除互赞,对方列表回到待回应', testCancelDissolvesMutual);
  await test('删资料连带清空双向 attitudes,本人与对方的 Match 一并解除', testDeleteProfilePurgesAttitudes);
  await test('myMatches 批量读取资料,次数不随互赞人数增长(非 N+1)', testMyMatchesBatchesProfileReads);
  await test('myLikes 批量读取资料,次数不随赞过人数增长(非 N+1)', testMyLikesBatchesProfileReads);
  console.log('\nheartRelations: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
