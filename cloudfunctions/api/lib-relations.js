// 互赞关系(attitudes 集合)读取侧的唯一实现。
//
// 本模块维护一条必须始终成立的规则: A、B 互为 match ⟺ 查询窗口内 A→B 与
// B→A 都存在 attitude='like' 的行(同向多行时按 createdAt 取最新)。由此,
// A 能查到与 B 配对,B 就必然能查到与 A 配对,不存在单边可见的 match。它只实现在
// mutualsFromAttitudes / mutualPairsFromAttitudes 两个函数里;所有读取动作
// (receivedCount / myMatches / myLikes / adminProfileStats / adminRecent)
// 都经由本模块,不得在各动作里重复实现双向查询。
//
// 写入侧(writeAttitude / cancel)在 domain-like.js:每对 (from,to) 至多一行,
// 行的 attitude 字段即当前态度;历史数据可能有同向多行,读取侧按最新行处理。
const { db, _ } = require('./lib-db');
const { COLLECTIONS, ATTITUDE } = require('./lib-schema');

// 单次读取窗口:超过 500 行 like 的用户,统计只反映窗口内数据(沿用既有行为)。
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

function latestByOpenid(rows, field) {
  const byOpenid = {};
  rows.forEach((row) => {
    const openid = row[field];
    if (!openid) return;
    if (!byOpenid[openid] || timeOf(row.createdAt) > timeOf(byOpenid[openid].createdAt)) {
      byOpenid[openid] = row;
    }
  });
  return byOpenid;
}

function mutualsFromAttitudes(incoming, outgoing) {
  const outgoingByOpenid = latestByOpenid(outgoing, 'toOpenid');
  const seen = {};
  const mutuals = [];
  incoming.forEach((inLike) => {
    const outLike = outgoingByOpenid[inLike._openid];
    if (!outLike || seen[inLike._openid]) return;
    seen[inLike._openid] = true;
    mutuals.push({
      otherOpenid: inLike._openid,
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
    if (!row._openid || !row.toOpenid) return;
    byDirection[row._openid + '>' + row.toOpenid] = row;
  });
  const seen = {};
  const pairs = [];
  rows.forEach((row) => {
    if (!row._openid || !row.toOpenid) return;
    const reverse = byDirection[row.toOpenid + '>' + row._openid];
    if (!reverse) return;
    const pairKey = [row._openid, row.toOpenid].sort().join('_');
    if (seen[pairKey]) return;
    seen[pairKey] = true;
    pairs.push({
      pairKey,
      aOpenid: row._openid,
      bOpenid: row.toOpenid,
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

// 某 openid 的双向 like 原始行(含历史同向多行)。
async function likeAttitudesFor(openid) {
  const incoming = await attitudes()
    .where({ toOpenid: openid, attitude: ATTITUDE.LIKE }).limit(ATTITUDE_SCAN_LIMIT).get();
  const outgoing = await attitudes()
    .where({ _openid: openid, attitude: ATTITUDE.LIKE }).limit(ATTITUDE_SCAN_LIMIT).get();
  return { incoming: incoming.data || [], outgoing: outgoing.data || [] };
}

// 关系总览。mutuals、pendingByOpenid、unmatchedIncomingByOpenid 两两互斥:
//   mutuals                    互赞对象(对方 openid + matchedAt,新→旧)
//   pendingByOpenid            我赞过、对方未回赞的 openid → 最新 like 行
//                              (「赞过谁」,仍在等对方回应,故称 pending)
//   unmatchedIncomingByOpenid  对方赞过我、我未回赞的 openid → 最新 like 行
//                              (「收到点赞」,对方已行动、是我还没回,故不叫 pending)
// 后两者结构对称:都以「不在 mutualSet 内」为界,分别筛出向与入向的单向 like。
// 「收到点赞」用 unmatchedIncomingByOpenid 计数,不含已 match 的人。
async function relationsFor(openid) {
  const { incoming, outgoing } = await likeAttitudesFor(openid);
  const mutuals = mutualsFromAttitudes(incoming, outgoing);
  const mutualSet = {};
  mutuals.forEach((m) => { mutualSet[m.otherOpenid] = true; });
  const pendingByOpenid = {};
  const latestOutgoing = latestByOpenid(outgoing, 'toOpenid');
  Object.keys(latestOutgoing).forEach((to) => {
    if (!mutualSet[to]) pendingByOpenid[to] = latestOutgoing[to];
  });
  const unmatchedIncomingByOpenid = {};
  const latestIncoming = latestByOpenid(incoming, '_openid');
  Object.keys(latestIncoming).forEach((from) => {
    if (!mutualSet[from]) unmatchedIncomingByOpenid[from] = latestIncoming[from];
  });
  return { incoming, outgoing, mutuals, pendingByOpenid, unmatchedIncomingByOpenid };
}

// from 当前是否对 to 持 like 态度。写入侧保证每对至多一行,存在即当前态度;
// like 动作用它做 match 判定(对方是否已赞我)。
async function currentlyLikes(fromOpenid, toOpenid) {
  const r = await attitudes()
    .where({ _openid: fromOpenid, toOpenid, attitude: ATTITUDE.LIKE }).limit(1).get();
  return !!(r.data && r.data.length);
}

// 全体心动用户发出的 like 行(管理端总览的数据底座)。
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
