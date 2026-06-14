// like domain — 谁喜欢谁 / 互相心动. The persisted relation is a user attitude:
// one user can currently hold a `like` or `block` attitude toward another user.
//
// 写入侧(writeAttitude / cancel)在本文件;互赞关系的读取,连同「互为 match
// ⟺ 双向最新 attitude 均为 like」这条必须始终成立的规则,统一在
// lib-relations.js,本文件不重复实现双向查询。
const { db } = require('./lib-db');
const { ok, fail } = require('./lib-respond');
const { requireAdmin } = require('./lib-auth');
const { myProfile, canActOnProfile, publicProfile, withPhotoUrls } = require('./lib-heart');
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
async function profileByOpenid(openid) {
  if (!openid) return null;
  const r = await heartProfiles().where({ _openid: openid }).limit(1).get().catch(() => null);
  return r && r.data ? r.data[0] : null;
}

async function writeAttitude(targetProfileId, attitude, ctx) {
  if (!targetProfileId) return fail(400, 'missing_targetProfileId');
  const me = await myProfile(ctx.OPENID);
  if (!me) return fail(409, 'no_profile');
  const toDoc = await heartProfiles().doc(targetProfileId).get().catch(() => null);
  if (!toDoc || !toDoc.data) return fail(404, 'target_not_found');
  const to = toDoc.data;
  if (!canActOnProfile(me, to, { requireVisible: true })) return fail(403, 'forbidden');

  const existing = await attitudes().where({ _openid: ctx.OPENID, toOpenid: to._openid }).limit(1).get();
  if (existing.data.length) {
    await attitudes().doc(existing.data[0]._id).update({ data: {
      attitude, updatedAt: db.serverDate(),
    } });
  } else {
    await attitudes().add({ data: {
      _openid: ctx.OPENID, toOpenid: to._openid,
      attitude, createdAt: db.serverDate(),
    } });
  }
  return { to };
}

async function like(event, ctx) {
  const result = await writeAttitude(event.targetProfileId, ATTITUDE.LIKE, ctx);
  if (result && result.code) return result;
  const to = result.to;

  if (!(await currentlyLikes(to._openid, ctx.OPENID))) return ok({ matched: false });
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
  const toDoc = await heartProfiles().doc(targetProfileId).get().catch(() => null);
  if (!toDoc || !toDoc.data) return fail(404, 'target_not_found');
  const ex = await attitudes().where({
    _openid: ctx.OPENID, toOpenid: toDoc.data._openid, attitude: ATTITUDE.LIKE,
  }).get();
  for (const row of ex.data || []) {
    await attitudes().doc(row._id).remove();
  }
  return ok({});
}

// 「收到点赞」只数赞过我但尚未互赞的人;已 match 的对方计入 matchCount,不重复
// 计进收到点赞(否则匿名加锁的收到点赞数会把已配对的人也算进去)。
async function receivedCount(event, ctx) {
  const { unmatchedIncomingByOpenid, mutuals } = await relationsFor(ctx.OPENID);
  return ok({
    receivedLikeCount: Object.keys(unmatchedIncomingByOpenid).length,
    matchCount: mutuals.length,
  });
}

async function myMatches(event, ctx) {
  const { mutuals } = await relationsFor(ctx.OPENID);
  const rows = [];
  for (const mutual of mutuals) {
    const other = await profileByOpenid(mutual.otherOpenid);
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
// 的 pendingByOpenid 已按同一条对称性规则排除互赞对象).
async function myLikes(event, ctx) {
  const { pendingByOpenid } = await relationsFor(ctx.OPENID);
  const others = [];
  for (const openid of Object.keys(pendingByOpenid)) {
    const other = await profileByOpenid(openid);
    if (other) others.push(other);
  }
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

// Admin moderation: like/match counts for a single profile's owner.
async function adminProfileStats(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  const profileId = event.profileId || event.id;
  if (!profileId) return fail(400, 'missing_profileId');
  const doc = await heartProfiles().doc(profileId).get().catch(() => null);
  const openid = doc && doc.data ? doc.data._openid : null;
  if (!openid) return fail(404, 'target_not_found');
  const { unmatchedIncomingByOpenid, mutuals } = await relationsFor(openid);
  return ok({
    receivedLikes: Object.keys(unmatchedIncomingByOpenid).length,
    matches: mutuals.length,
  });
}

async function adminRecent(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  const allLikes = await allLikesAmongHeartUsers();
  const pairs = mutualPairsFromAttitudes(allLikes);
  const rows = [];
  for (const pair of pairs.slice(0, 20)) {
    const a = await profileByOpenid(pair.aOpenid);
    const b = await profileByOpenid(pair.bOpenid);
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
  return ok({ totalLikes: allLikes.length, totalMatches: pairs.length, matchPairs });
}

async function adminSeedLike(event, ctx) {
  // Admin/demo helper: record a like FROM an arbitrary user TO the user who owns
  // a target profile, so mutual matches can be demonstrated/tested.
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  const { fromOpenid, targetProfileId } = event;
  if (!fromOpenid || !targetProfileId) return fail(400, 'missing_args');
  const toDoc = await heartProfiles().doc(targetProfileId).get().catch(() => null);
  const toOpenid = toDoc && toDoc.data ? toDoc.data._openid : null;
  if (!toOpenid) return fail(404, 'target_not_found');
  const ex = await attitudes().where({ _openid: fromOpenid, toOpenid }).limit(1).get();
  if (ex.data.length) {
    await attitudes().doc(ex.data[0]._id).update({ data: { attitude: ATTITUDE.LIKE, updatedAt: db.serverDate() } });
  } else {
    await attitudes().add({ data: {
      _openid: fromOpenid, toOpenid,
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
