// like domain — 谁喜欢谁 / 互相心动. The persisted relation is a user attitude:
// one user can currently hold a `like` or `block` attitude toward another user.
const { db, _ } = require('./lib-db');
const { ok, fail } = require('./lib-respond');
const { requireAdmin, requireOnboarded } = require('./lib-auth');
const { myProfile, canActOnProfile, publicProfile } = require('./lib-heart');

const attitudes = db.collection('attitudes');
const HEART_USER_SCAN_LIMIT = 500;
const ATTITUDE_QUERY_CHUNK = 100;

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
async function profileByOpenid(openid) {
  if (!openid) return null;
  const r = await db.collection('heartProfiles').where({ _openid: openid }).limit(1).get().catch(() => null);
  return r && r.data ? r.data[0] : null;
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
async function currentLikeAttitudesForHeartUsers() {
  const profiles = await db.collection('heartProfiles').limit(HEART_USER_SCAN_LIMIT).get();
  const openids = uniqueOpenids(profiles.data || []);
  const rows = [];
  for (let i = 0; i < openids.length; i += ATTITUDE_QUERY_CHUNK) {
    const chunk = openids.slice(i, i + ATTITUDE_QUERY_CHUNK);
    if (!chunk.length) continue;
    const r = await attitudes.where({ _openid: _.in(chunk), attitude: 'like' }).limit(500).get();
    rows.push(...(r.data || []));
  }
  return rows;
}

async function writeAttitude(targetProfileId, attitude, ctx) {
  const loggedOut = await requireOnboarded(ctx.OPENID);
  if (loggedOut) return loggedOut;
  if (!targetProfileId) return fail(400, 'missing_targetProfileId');
  const me = await myProfile(ctx.OPENID);
  if (!me) return fail(409, 'no_profile');
  const toDoc = await db.collection('heartProfiles').doc(targetProfileId).get().catch(() => null);
  if (!toDoc || !toDoc.data) return fail(404, 'target_not_found');
  const to = toDoc.data;
  if (!canActOnProfile(me, to, { requireVisible: true })) return fail(403, 'forbidden');

  const existing = await attitudes.where({ _openid: ctx.OPENID, toOpenid: to._openid }).limit(1).get();
  if (existing.data.length) {
    await attitudes.doc(existing.data[0]._id).update({ data: {
      attitude, updatedAt: db.serverDate(),
    } });
  } else {
    await attitudes.add({ data: {
      _openid: ctx.OPENID, toOpenid: to._openid,
      attitude, createdAt: db.serverDate(),
    } });
  }
  return { to };
}

async function like(event, ctx) {
  const result = await writeAttitude(event.targetProfileId, 'like', ctx);
  if (result && result.code) return result;
  const to = result.to;

  const recip = await attitudes.where({
    _openid: to._openid, toOpenid: ctx.OPENID, attitude: 'like',
  }).limit(1).get();
  if (!recip.data.length) return ok({ matched: false });
  return ok({ matched: true, profile: snap(to) });
}

async function block(event, ctx) {
  const result = await writeAttitude(event.targetProfileId, 'block', ctx);
  if (result && result.code) return result;
  return ok({ matched: false });
}

async function cancel(event, ctx) {
  const loggedOut = await requireOnboarded(ctx.OPENID);
  if (loggedOut) return loggedOut;
  const targetProfileId = event.targetProfileId;
  if (!targetProfileId) return fail(400, 'missing_targetProfileId');
  const toDoc = await db.collection('heartProfiles').doc(targetProfileId).get().catch(() => null);
  if (!toDoc || !toDoc.data) return fail(404, 'target_not_found');
  const ex = await attitudes.where({
    _openid: ctx.OPENID, toOpenid: toDoc.data._openid, attitude: 'like',
  }).get();
  for (const row of ex.data || []) {
    await attitudes.doc(row._id).remove();
  }
  return ok({});
}

async function receivedCount(event, ctx) {
  const loggedOut = await requireOnboarded(ctx.OPENID);
  if (loggedOut) return loggedOut;
  const incoming = await attitudes.where({ toOpenid: ctx.OPENID, attitude: 'like' }).limit(500).get();
  const outgoing = await attitudes.where({ _openid: ctx.OPENID, attitude: 'like' }).limit(500).get();
  return ok({
    receivedLikeCount: incoming.data.length,
    matchCount: mutualsFromAttitudes(incoming.data, outgoing.data).length,
  });
}

async function myMatches(event, ctx) {
  const loggedOut = await requireOnboarded(ctx.OPENID);
  if (loggedOut) return loggedOut;
  const incoming = await attitudes.where({ toOpenid: ctx.OPENID, attitude: 'like' }).limit(500).get();
  const outgoing = await attitudes.where({ _openid: ctx.OPENID, attitude: 'like' }).limit(500).get();
  const mutuals = mutualsFromAttitudes(incoming.data, outgoing.data);
  const list = [];
  for (const mutual of mutuals) {
    const other = await profileByOpenid(mutual.otherOpenid);
    if (!other) continue;
    const s = snap(other);
    list.push({
      profileId: s.profileId, displayName: s.displayName, gender: s.gender,
      photo: s.photo, ageRange: s.ageRange, city: s.city,
      incomeRange: s.incomeRange, bio: s.bio, matchedAt: relTime(mutual.matchedAt),
    });
  }
  return ok(list);
}

// 赞过谁 — profiles the current user has liked who have NOT (yet) liked back.
// Mutual likes live under myMatches, so they are excluded here.
async function myLikes(event, ctx) {
  const loggedOut = await requireOnboarded(ctx.OPENID);
  if (loggedOut) return loggedOut;
  const outgoing = await attitudes.where({ _openid: ctx.OPENID, attitude: 'like' }).limit(500).get();
  const incoming = await attitudes.where({ toOpenid: ctx.OPENID, attitude: 'like' }).limit(500).get();
  const reciprocated = {};
  (incoming.data || []).forEach((row) => { if (row._openid) reciprocated[row._openid] = true; });
  const pending = latestByOpenid(outgoing.data || [], 'toOpenid');
  const list = [];
  for (const openid of Object.keys(pending)) {
    if (reciprocated[openid]) continue; // mutual → shown in 我的 Match
    const other = await profileByOpenid(openid);
    if (!other) continue;
    const s = snap(other);
    list.push({
      profileId: s.profileId, displayName: s.displayName, gender: s.gender,
      photo: s.photo, ageRange: s.ageRange, city: s.city,
      occupation: s.occupation, bio: s.bio,
    });
  }
  return ok(list);
}

// Admin moderation: like/match counts for a single profile's owner.
async function adminProfileStats(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  const profileId = event.profileId || event.id;
  if (!profileId) return fail(400, 'missing_profileId');
  const doc = await db.collection('heartProfiles').doc(profileId).get().catch(() => null);
  const openid = doc && doc.data ? doc.data._openid : null;
  if (!openid) return fail(404, 'target_not_found');
  const incoming = await attitudes.where({ toOpenid: openid, attitude: 'like' }).limit(500).get();
  const outgoing = await attitudes.where({ _openid: openid, attitude: 'like' }).limit(500).get();
  return ok({
    receivedLikes: (incoming.data || []).length,
    matches: mutualsFromAttitudes(incoming.data || [], outgoing.data || []).length,
  });
}

async function adminRecent(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  const allLikes = await currentLikeAttitudesForHeartUsers();
  const pairs = mutualPairsFromAttitudes(allLikes);
  const matchPairs = [];
  for (const pair of pairs.slice(0, 20)) {
    const a = await profileByOpenid(pair.aOpenid);
    const b = await profileByOpenid(pair.bOpenid);
    if (!a || !b) continue;
    const sa = snap(a);
    const sb = snap(b);
    matchPairs.push({
      id: pair.pairKey, when: relTime(pair.matchedAt),
      a: { profileId: sa.profileId, name: sa.displayName, gender: sa.gender, photo: sa.photo },
      b: { profileId: sb.profileId, name: sb.displayName, gender: sb.gender, photo: sb.photo },
    });
  }
  return ok({ totalLikes: allLikes.length, totalMatches: pairs.length, matchPairs });
}

async function adminSeedLike(event, ctx) {
  // Admin/demo helper: record a like FROM an arbitrary user TO the user who owns
  // a target profile, so mutual matches can be demonstrated/tested.
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  const { fromOpenid, targetProfileId } = event;
  if (!fromOpenid || !targetProfileId) return fail(400, 'missing_args');
  const toDoc = await db.collection('heartProfiles').doc(targetProfileId).get().catch(() => null);
  const toOpenid = toDoc && toDoc.data ? toDoc.data._openid : null;
  if (!toOpenid) return fail(404, 'target_not_found');
  const ex = await attitudes.where({ _openid: fromOpenid, toOpenid }).limit(1).get();
  if (ex.data.length) {
    await attitudes.doc(ex.data[0]._id).update({ data: { attitude: 'like', updatedAt: db.serverDate() } });
  } else {
    await attitudes.add({ data: {
      _openid: fromOpenid, toOpenid,
      attitude: 'like', createdAt: db.serverDate(),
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
