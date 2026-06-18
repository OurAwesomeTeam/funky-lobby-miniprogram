// 互赞关系(attitudes 集合)读取侧的唯一实现。
//
// 本模块维护一条必须始终成立的规则:资料 A、B 互为 match ⟺ 查询窗口内 A→B 与
// B→A 都存在 attitude='like' 的行(同向多行时按 createdAt 取最新)。关系以「资料」
// 为主体:行里用 fromProfileId / toProfileId(heartProfiles 文档的 _id)表示谁赞了谁。
// 删除资料后重建会得到新的 _id,旧行挂的是旧 _id,自然不再算进新资料,杜绝了
// 「重建资料后旧 match 复活」。
// 行里仍带 _openid / toOpenid,但只供数据库读规则与客户端实时 watch 使用(二者只能
// 比对 auth.openid、无法比对资料 _id),不参与本模块的互赞判定。
// 由此,A 能查到与 B 配对,B 就必然能查到与 A 配对,不存在单边可见的 match。它只实现在
// mutualsFromAttitudes / mutualPairsFromAttitudes 两个函数里;所有读取动作
// (receivedCount / myMatches / myLikes / adminProfileStats / adminRecent)
// 都经由本模块,不得在各动作里重复实现双向查询。
//
// 写入侧(writeAttitude / cancel)在 domain-like.js:每对(from 资料,to 资料)至多一行,
// 行的 attitude 字段即当前态度;历史数据可能有同向多行,读取侧按最新行处理。
const { db, _ } = require('./lib-db');
const { COLLECTIONS, ATTITUDE } = require('./lib-schema');

// 单次读取窗口:超过 500 行 like 的资料,统计只反映窗口内数据(沿用既有行为)。
const ATTITUDE_SCAN_LIMIT = 500;
const HEART_USER_SCAN_LIMIT = 500;
const ATTITUDE_QUERY_CHUNK = 100;

const attitudes = () => db.collection(COLLECTIONS.ATTITUDES);

function timeOf(d) {
  if (!d) return 0;
  return (d instanceof Date) ? d.getTime() : new Date(d).getTime();
}

function laterDate(a, b) {
  const t = Math.max(timeOf(a), timeOf(b));
  return t ? new Date(t) : null;
}

function latestByProfileId(rows, field) {
  const byProfileId = {};
  rows.forEach((row) => {
    const profileId = row[field];
    if (!profileId) return;
    if (!byProfileId[profileId] || timeOf(row.createdAt) > timeOf(byProfileId[profileId].createdAt)) {
      byProfileId[profileId] = row;
    }
  });
  return byProfileId;
}

function mutualsFromAttitudes(incoming, outgoing) {
  const outgoingByProfileId = latestByProfileId(outgoing, 'toProfileId');
  const seen = {};
  const mutuals = [];
  incoming.forEach((inLike) => {
    const other = inLike.fromProfileId;
    const outLike = other ? outgoingByProfileId[other] : null;
    if (!outLike || seen[other]) return;
    seen[other] = true;
    mutuals.push({
      otherProfileId: other,
      matchedAt: laterDate(inLike.createdAt, outLike.createdAt),
    });
  });
  mutuals.sort((a, b) => timeOf(b.matchedAt) - timeOf(a.matchedAt));
  return mutuals;
}

// 全量 like 行里的互赞对(管理端总览用),与 mutualsFromAttitudes 是同一条
// 对称性规则的成对视角:A>B 与 B>A 同时存在即一对。
function mutualPairsFromAttitudes(rows) {
  const byDirection = {};
  rows.forEach((row) => {
    if (!row.fromProfileId || !row.toProfileId) return;
    byDirection[row.fromProfileId + '>' + row.toProfileId] = row;
  });
  const seen = {};
  const pairs = [];
  rows.forEach((row) => {
    if (!row.fromProfileId || !row.toProfileId) return;
    const reverse = byDirection[row.toProfileId + '>' + row.fromProfileId];
    if (!reverse) return;
    const pairKey = [row.fromProfileId, row.toProfileId].sort().join('_');
    if (seen[pairKey]) return;
    seen[pairKey] = true;
    pairs.push({
      pairKey,
      aProfileId: row.fromProfileId,
      bProfileId: row.toProfileId,
      matchedAt: laterDate(row.createdAt, reverse.createdAt),
    });
  });
  pairs.sort((a, b) => timeOf(b.matchedAt) - timeOf(a.matchedAt));
  return pairs;
}

function uniqueOpenids(rows) {
  const seen = {};
  const openids = [];
  rows.forEach((row) => {
    if (!row._openid || seen[row._openid]) return;
    seen[row._openid] = true;
    openids.push(row._openid);
  });
  return openids;
}

// 某资料的双向 like 原始行(含历史同向多行)。
async function likeAttitudesFor(profileId) {
  // 双向扫描互不依赖,并发取回(原先串行,白白多一个往返)。
  const [incoming, outgoing] = await Promise.all([
    attitudes().where({ toProfileId: profileId, attitude: ATTITUDE.LIKE }).limit(ATTITUDE_SCAN_LIMIT).get(),
    attitudes().where({ fromProfileId: profileId, attitude: ATTITUDE.LIKE }).limit(ATTITUDE_SCAN_LIMIT).get(),
  ]);
  return { incoming: incoming.data || [], outgoing: outgoing.data || [] };
}

// 关系总览。mutuals、pendingByProfileId、unmatchedIncomingByProfileId 两两互斥:
//   mutuals                       互赞对象(对方资料 profileId + matchedAt,新→旧)
//   pendingByProfileId            我赞过、对方未回赞的资料 → 最新 like 行
//                                 (「赞过谁」,仍在等对方回应,故称 pending)
//   unmatchedIncomingByProfileId  对方赞过我、我未回赞的资料 → 最新 like 行
//                                 (「收到点赞」,对方已行动、是我还没回,故不叫 pending)
// 后两者结构对称:都以「不在 mutualSet 内」为界,分别筛出向与入向的单向 like。
// 「收到点赞」用 unmatchedIncomingByProfileId 计数,不含已 match 的人。
async function relationsFor(profileId) {
  const { incoming, outgoing } = await likeAttitudesFor(profileId);
  const mutuals = mutualsFromAttitudes(incoming, outgoing);
  const mutualSet = {};
  mutuals.forEach((m) => { mutualSet[m.otherProfileId] = true; });
  const pendingByProfileId = {};
  const latestOutgoing = latestByProfileId(outgoing, 'toProfileId');
  Object.keys(latestOutgoing).forEach((to) => {
    if (!mutualSet[to]) pendingByProfileId[to] = latestOutgoing[to];
  });
  const unmatchedIncomingByProfileId = {};
  const latestIncoming = latestByProfileId(incoming, 'fromProfileId');
  Object.keys(latestIncoming).forEach((from) => {
    if (!mutualSet[from]) unmatchedIncomingByProfileId[from] = latestIncoming[from];
  });
  return { incoming, outgoing, mutuals, pendingByProfileId, unmatchedIncomingByProfileId };
}

// from 资料当前是否对 to 资料持 like 态度。写入侧保证每对至多一行,存在即当前态度;
// like 动作用它做 match 判定(对方资料是否已赞我资料)。
async function currentlyLikes(fromProfileId, toProfileId) {
  const r = await attitudes()
    .where({ fromProfileId, toProfileId, attitude: ATTITUDE.LIKE }).limit(1).get();
  return !!(r.data && r.data.length);
}

// 全体心动用户发出的 like 行(管理端总览的数据底座)。按 _openid 取(行仍带 openid),
// 返回的整行含 fromProfileId/toProfileId,供 mutualPairsFromAttitudes 配对。
async function allLikesAmongHeartUsers() {
  const profiles = await db.collection(COLLECTIONS.HEART_PROFILES).limit(HEART_USER_SCAN_LIMIT).get();
  const openids = uniqueOpenids(profiles.data || []);
  const rows = [];
  for (let i = 0; i < openids.length; i += ATTITUDE_QUERY_CHUNK) {
    const chunk = openids.slice(i, i + ATTITUDE_QUERY_CHUNK);
    if (!chunk.length) continue;
    const r = await attitudes()
      .where({ _openid: _.in(chunk), attitude: ATTITUDE.LIKE }).limit(ATTITUDE_SCAN_LIMIT).get();
    rows.push(...(r.data || []));
  }
  return rows;
}

module.exports = {
  likeAttitudesFor,
  relationsFor,
  currentlyLikes,
  allLikesAmongHeartUsers,
  mutualPairsFromAttitudes,
  laterDate,
  timeOf,
};
