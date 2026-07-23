// like domain — 谁喜欢谁 / 互相心动. The persisted relation is a user attitude:
// one profile can currently hold a `like` or `block` attitude toward another profile.
//
// 写入侧(writeAttitude / cancel)在本文件;互赞关系的读取,连同「互为 match
// ⟺ 双向最新 attitude 均为 like」这条必须始终成立的规则,统一在
// lib-relations.js,本文件不重复实现双向查询。
//
// 关系以资料(heartProfiles 文档 _id)为主体:写入 fromProfileId / toProfileId,
// 互赞判定全部据此。行里仍写 _openid / toOpenid,只供数据库读规则与客户端 watch
// (它们只能比对 auth.openid),不参与互赞判定。
const { db } = require('./lib-db');
const { ok, fail } = require('./lib-respond');
const { requireAdmin } = require('./lib-auth');
const { myProfile, profilesByIds, canActOnProfile, publicProfile, withPhotoUrls } = require('./lib-heart');
const { COLLECTIONS, ATTITUDE } = require('./lib-schema');
const {
  relationsFor, currentlyLikes, allLikesAmongHeartUsers, mutualPairsFromAttitudes,
} = require('./lib-relations');

const attitudes = () => db.collection(COLLECTIONS.ATTITUDES);
const heartProfiles = () => db.collection(COLLECTIONS.HEART_PROFILES);

function snap(p) {
  const profile = publicProfile(p);
  return {
    profileId: profile._id, openid: profile._openid, displayName: profile.displayName, gender: profile.gender,
    photo: (profile.photos && profile.photos[0]) || '', ageRange: profile.ageRange || '',
    city: profile.city || '', incomeRange: profile.incomeRange || '', bio: profile.bio || '',
    occupation: profile.occupation || '',
  };
}
function relTime(d) {
  if (!d) return '';
  const t = (d instanceof Date) ? d.getTime() : new Date(d).getTime();
  const diff = Date.now() - t;
  const MIN = 60000, H = 3600000, DAY = 86400000;
  if (diff < H) return Math.max(1, Math.floor(diff / MIN)) + ' 分钟前';
  if (diff < DAY) return Math.floor(diff / H) + ' 小时前';
  return Math.floor(diff / DAY) + ' 天前';
}
async function writeAttitude(targetProfileId, attitude, ctx) {
  if (!targetProfileId) return fail(400, 'missing_targetProfileId');
  const me = await myProfile(ctx.OPENID);
  if (!me) return fail(409, 'no_profile');
  const toDoc = await heartProfiles().doc(targetProfileId).get().catch(() => null);
  if (!toDoc || !toDoc.data) return fail(404, 'target_not_found');
  const to = toDoc.data;
  if (!canActOnProfile(me, to, { requireVisible: true })) return fail(403, 'forbidden');

  // 按 (我的资料, 对方资料) 去重/写入。openid 一并写入,只供读规则与 watch。
  const existing = await attitudes().where({ fromProfileId: me._id, toProfileId: to._id }).limit(1).get();
  if (existing.data.length) {
    await attitudes().doc(existing.data[0]._id).update({ data: {
      attitude, updatedAt: db.serverDate(),
    } });
  } else {
    await attitudes().add({ data: {
      _openid: ctx.OPENID, toOpenid: to._openid,
      fromProfileId: me._id, toProfileId: to._id,
      attitude, createdAt: db.serverDate(),
    } });
  }
  return { to, me };
}

async function like(event, ctx) {
  const result = await writeAttitude(event.targetProfileId, ATTITUDE.LIKE, ctx);
  if (result && result.code) return result;
  const { to, me } = result;

  if (!(await currentlyLikes(to._id, me._id))) return ok({ matched: false });
  return ok({ matched: true, profile: snap(await withPhotoUrls(to)) });
}

async function block(event, ctx) {
  const result = await writeAttitude(event.targetProfileId, ATTITUDE.BLOCK, ctx);
  if (result && result.code) return result;
  return ok({ matched: false });
}

async function cancel(event, ctx) {
  const targetProfileId = event.targetProfileId;
  if (!targetProfileId) return fail(400, 'missing_targetProfileId');
  const me = await myProfile(ctx.OPENID);
  if (!me) return fail(409, 'no_profile');
  const toDoc = await heartProfiles().doc(targetProfileId).get().catch(() => null);
  if (!toDoc || !toDoc.data) return fail(404, 'target_not_found');
  const ex = await attitudes().where({
    fromProfileId: me._id, toProfileId: toDoc.data._id, attitude: ATTITUDE.LIKE,
  }).get();
  for (const row of ex.data || []) {
    await attitudes().doc(row._id).remove();
  }
  return ok({});
}

// 「收到点赞」只数赞过我但尚未互赞的人;已 match 的对方计入 matchCount,不重复
// 计进收到点赞(否则匿名加锁的收到点赞数会把已配对的人也算进去)。
async function receivedCount(event, ctx) {
  const me = await myProfile(ctx.OPENID);
  if (!me) return ok({ receivedLikeCount: 0, matchCount: 0 });
  const { unmatchedIncomingByProfileId, mutuals } = await relationsFor(me._id);
  return ok({
    receivedLikeCount: Object.keys(unmatchedIncomingByProfileId).length,
    matchCount: mutuals.length,
  });
}

async function myMatches(event, ctx) {
  const me = await myProfile(ctx.OPENID);
  if (!me) return ok([]);
  const { mutuals } = await relationsFor(me._id);
  const byId = await profilesByIds(mutuals.map((mutual) => mutual.otherProfileId));
  const rows = [];
  for (const mutual of mutuals) {
    const other = byId[mutual.otherProfileId];
    if (!other) continue;
    rows.push({ other, matchedAt: mutual.matchedAt });
  }
  await withPhotoUrls(rows.map((row) => row.other));
  const list = rows.map(({ other, matchedAt }) => {
    const s = snap(other);
    return {
      profileId: s.profileId, displayName: s.displayName, gender: s.gender,
      photo: s.photo, ageRange: s.ageRange, city: s.city,
      incomeRange: s.incomeRange, bio: s.bio, matchedAt: relTime(matchedAt),
    };
  });
  return ok(list);
}

// 赞过谁 — profiles the current user has liked who have NOT (yet) liked back.
// Mutual likes live under myMatches, so they are excluded here (relationsFor
// 的 pendingByProfileId 已按同一条对称性规则排除互赞对象).
async function myLikes(event, ctx) {
  const me = await myProfile(ctx.OPENID);
  if (!me) return ok([]);
  const { pendingByProfileId } = await relationsFor(me._id);
  const pendingIds = Object.keys(pendingByProfileId);
  const byId = await profilesByIds(pendingIds);
  const others = pendingIds.map((profileId) => byId[profileId]).filter(Boolean);
  await withPhotoUrls(others);
  const list = others.map((other) => {
    const s = snap(other);
    return {
      profileId: s.profileId, displayName: s.displayName, gender: s.gender,
      photo: s.photo, ageRange: s.ageRange, city: s.city,
      occupation: s.occupation, bio: s.bio,
    };
  });
  return ok(list);
}

// Admin moderation: like/match counts for a single profile.
async function adminProfileStats(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  const profileId = event.profileId || event.id;
  if (!profileId) return fail(400, 'missing_profileId');
  const doc = await heartProfiles().doc(profileId).get().catch(() => null);
  if (!doc || !doc.data) return fail(404, 'target_not_found');
  const { unmatchedIncomingByProfileId, mutuals } = await relationsFor(doc.data._id);
  return ok({
    receivedLikes: Object.keys(unmatchedIncomingByProfileId).length,
    matches: mutuals.length,
  });
}

// 「今日」按 Asia/Shanghai 历法日划界,用真实时钟:attitudes 的 updatedAt 是写入时的
// serverDate(真实时间),e2e 种子也在运行当天写入,两边的"今天"天然一致——这里不读
// config.TEST_NOW(那只钉住活动日期的推导,见 ADR 0003)。
function startOfTodayShanghai() {
  const shifted = new Date(Date.now() + 8 * 3600 * 1000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - 8 * 3600 * 1000);
}

async function adminRecent(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  const allLikes = await allLikesAmongHeartUsers();
  // 2026-07 设计更新:工作台 Likes 指标从「当前有效喜欢」改为「今日心动」(按天统计)。
  const dayStart = startOfTodayShanghai();
  // 首次点赞只写 createdAt(writeAttitude 的 add 分支),改写态度才有 updatedAt——
  // 计数取两者中较新的一个,否则当天的首赞永远数不进来。
  const todayLikes = allLikes.filter((a) => {
    const ts = a.updatedAt || a.createdAt;
    return ts && new Date(ts) >= dayStart;
  }).length;
  const pairs = mutualPairsFromAttitudes(allLikes);
  const top = pairs.slice(0, 20);
  const ids = [];
  top.forEach((pair) => { ids.push(pair.aProfileId, pair.bProfileId); });
  const byId = await profilesByIds(ids);
  const rows = [];
  for (const pair of top) {
    const a = byId[pair.aProfileId];
    const b = byId[pair.bProfileId];
    if (!a || !b) continue;
    rows.push({ pair, a, b });
  }
  await withPhotoUrls(rows.reduce((acc, row) => acc.concat([row.a, row.b]), []));
  const matchPairs = rows.map(({ pair, a, b }) => {
    const sa = snap(a);
    const sb = snap(b);
    return {
      id: pair.pairKey, when: relTime(pair.matchedAt),
      a: { profileId: sa.profileId, name: sa.displayName, gender: sa.gender, photo: sa.photo },
      b: { profileId: sb.profileId, name: sb.displayName, gender: sb.gender, photo: sb.photo },
    };
  });
  return ok({ totalLikes: allLikes.length, todayLikes, totalMatches: pairs.length, matchPairs });
}

async function adminSeedLike(event, ctx) {
  // Admin/demo helper: record a like FROM an arbitrary user's profile TO a target
  // profile, so mutual matches can be demonstrated/tested. The from-side user must
  // have a profile (we need its _id to build fromProfileId).
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  const { fromOpenid, targetProfileId } = event;
  if (!fromOpenid || !targetProfileId) return fail(400, 'missing_args');
  const toDoc = await heartProfiles().doc(targetProfileId).get().catch(() => null);
  if (!toDoc || !toDoc.data) return fail(404, 'target_not_found');
  const to = toDoc.data;
  const fromRes = await heartProfiles().where({ _openid: fromOpenid }).limit(1).get();
  const from = fromRes.data && fromRes.data[0];
  if (!from) return fail(404, 'from_profile_not_found');
  const ex = await attitudes().where({ fromProfileId: from._id, toProfileId: to._id }).limit(1).get();
  if (ex.data.length) {
    await attitudes().doc(ex.data[0]._id).update({ data: { attitude: ATTITUDE.LIKE, updatedAt: db.serverDate() } });
  } else {
    await attitudes().add({ data: {
      _openid: fromOpenid, toOpenid: to._openid,
      fromProfileId: from._id, toProfileId: to._id,
      attitude: ATTITUDE.LIKE, createdAt: db.serverDate(),
    } });
  }
  return ok({});
}

module.exports = {
  actions: {
    like,
    block,
    cancel,
    receivedCount,
    myMatches,
    myLikes,
    adminProfileStats,
    adminRecent,
    adminSeedLike,
  },
};
