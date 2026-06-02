// like — 谁喜欢谁 / 互相心动. Records likes/passes. A mutual match is derived
// from active likes in both directions.
//
// actions:
//   like   { toProfileId } → record like; returns { matched, profile? }
//   pass   { toProfileId } → record pass
//   cancel { toProfileId } → cancel my like
//   receivedCount {}       → { receivedLikeCount, matchCount } for me
//   myMatches {}           → my mutual likes (other party's snapshot)
//   adminRecent {}         → admin: { todayLikes, totalMatches, matchPairs }
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

async function getRole(openid) {
  const r = await db.collection('users').doc(openid).get().catch(() => null);
  return (r && r.data && r.data.role) || 'user';
}
async function myProfile(openid) {
  const r = await db.collection('heartProfiles').where({ _openid: openid }).limit(1).get();
  return r.data[0] || null;
}
function hasGenderInterest(seekingGenders, gender) {
  return Array.isArray(seekingGenders) && seekingGenders.indexOf(gender) > -1;
}
function canActOnProfile(me, target) {
  return !!(
    me && target &&
    target.visible === true &&
    target.status === 'published' &&
    target._openid !== me._openid &&
    hasGenderInterest(me.seekingGenders, target.gender) &&
    hasGenderInterest(target.seekingGenders, me.gender)
  );
}
function snap(p) {
  return {
    profileId: p._id, openid: p._openid, displayName: p.displayName, gender: p.gender,
    photo: (p.photos && p.photos[0]) || '', ageRange: p.ageRange || '',
    city: p.city || '', incomeRange: p.incomeRange || '', bio: p.bio || '',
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
function mutualsFromLikes(incoming, outgoing) {
  const outgoingByOpenid = latestByOpenid(outgoing, 'toOpenid');
  const seen = {};
  const mutuals = [];
  incoming.forEach((inLike) => {
    const outLike = outgoingByOpenid[inLike._openid];
    if (!outLike || seen[inLike._openid]) return;
    seen[inLike._openid] = true;
    mutuals.push({
      otherOpenid: inLike._openid,
      otherProfileId: inLike.fromProfileId,
      matchedAt: laterDate(inLike.createdAt, outLike.createdAt),
    });
  });
  mutuals.sort((a, b) => timeOf(b.matchedAt) - timeOf(a.matchedAt));
  return mutuals;
}
function mutualPairsFromLikes(rows) {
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
      aProfileId: row.fromProfileId,
      bProfileId: row.toProfileId,
      matchedAt: laterDate(row.createdAt, reverse.createdAt),
    });
  });
  pairs.sort((a, b) => timeOf(b.matchedAt) - timeOf(a.matchedAt));
  return pairs;
}
async function profileById(id) {
  if (!id) return null;
  const r = await db.collection('heartProfiles').doc(id).get().catch(() => null);
  return r && r.data ? r.data : null;
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const action = event.action;
  const likes = db.collection('likes');

  try {
    if (action === 'like' || action === 'pass') {
      const toProfileId = event.toProfileId;
      if (!toProfileId) return { code: 400, msg: 'missing_toProfileId' };
      const me = await myProfile(OPENID);
      if (!me) return { code: 409, msg: 'no_profile' };
      const toDoc = await db.collection('heartProfiles').doc(toProfileId).get().catch(() => null);
      if (!toDoc || !toDoc.data) return { code: 404, msg: 'target_not_found' };
      const to = toDoc.data;
      if (!canActOnProfile(me, to)) return { code: 403, msg: 'forbidden' };

      const existing = await likes.where({ _openid: OPENID, toProfileId }).limit(1).get();
      if (existing.data.length) {
        await likes.doc(existing.data[0]._id).update({ data: {
          fromProfileId: me._id, toOpenid: to._openid, action, status: 'active', updatedAt: db.serverDate(),
        } });
      } else {
        await likes.add({ data: {
          _openid: OPENID, fromProfileId: me._id, toProfileId, toOpenid: to._openid,
          action, status: 'active', createdAt: db.serverDate(),
        } });
      }
      if (action === 'pass') return { code: 0, data: { matched: false } };

      const recip = await likes.where({
        _openid: to._openid, toProfileId: me._id, action: 'like', status: 'active',
      }).limit(1).get();
      if (!recip.data.length) return { code: 0, data: { matched: false } };
      return { code: 0, data: { matched: true, profile: snap(to) } };
    }

    if (action === 'cancel') {
      const toProfileId = event.toProfileId;
      const ex = await likes.where({ _openid: OPENID, toProfileId, status: 'active' }).limit(1).get();
      if (ex.data.length) await likes.doc(ex.data[0]._id).update({ data: { status: 'cancelled' } });
      return { code: 0, data: {} };
    }

    if (action === 'receivedCount') {
      const incoming = await likes.where({ toOpenid: OPENID, action: 'like', status: 'active' }).limit(500).get();
      const outgoing = await likes.where({ _openid: OPENID, action: 'like', status: 'active' }).limit(500).get();
      return {
        code: 0,
        data: {
          receivedLikeCount: incoming.data.length,
          matchCount: mutualsFromLikes(incoming.data, outgoing.data).length,
        },
      };
    }

    if (action === 'myMatches') {
      const incoming = await likes.where({ toOpenid: OPENID, action: 'like', status: 'active' }).limit(500).get();
      const outgoing = await likes.where({ _openid: OPENID, action: 'like', status: 'active' }).limit(500).get();
      const mutuals = mutualsFromLikes(incoming.data, outgoing.data);
      const list = [];
      for (const mutual of mutuals) {
        const other = await profileById(mutual.otherProfileId);
        if (!other) continue;
        const s = snap(other);
        list.push({
          profileId: s.profileId, displayName: s.displayName, gender: s.gender,
          photo: s.photo, ageRange: s.ageRange, city: s.city,
          incomeRange: s.incomeRange, bio: s.bio, matchedAt: relTime(mutual.matchedAt),
        });
      }
      return { code: 0, data: list };
    }

    if (action === 'adminRecent') {
      if ((await getRole(OPENID)) !== 'admin') return { code: 403, msg: 'forbidden' };
      const todayLikes = (await likes.where({ action: 'like', status: 'active' }).count()).total;
      const allLikes = await likes.where({ action: 'like', status: 'active' }).limit(500).get();
      const pairs = mutualPairsFromLikes(allLikes.data);
      const matchPairs = [];
      for (const pair of pairs.slice(0, 20)) {
        const a = await profileById(pair.aProfileId);
        const b = await profileById(pair.bProfileId);
        if (!a || !b) continue;
        const sa = snap(a);
        const sb = snap(b);
        matchPairs.push({
          id: pair.pairKey, when: relTime(pair.matchedAt),
          a: { profileId: sa.profileId, name: sa.displayName, gender: sa.gender, photo: sa.photo },
          b: { profileId: sb.profileId, name: sb.displayName, gender: sb.gender, photo: sb.photo },
        });
      }
      return { code: 0, data: { todayLikes, totalMatches: pairs.length, matchPairs } };
    }

    if (action === 'adminSeedLike') {
      // Admin/demo helper: record a like FROM an arbitrary (e.g. seed) profile
      // TO a target profile, so mutual matches can be demonstrated/tested.
      if ((await getRole(OPENID)) !== 'admin') return { code: 403, msg: 'forbidden' };
      const { fromOpenid, fromProfileId, toProfileId } = event;
      if (!fromOpenid || !fromProfileId || !toProfileId) return { code: 400, msg: 'missing_args' };
      const toDoc = await db.collection('heartProfiles').doc(toProfileId).get().catch(() => null);
      const toOpenid = toDoc && toDoc.data ? toDoc.data._openid : null;
      const ex = await likes.where({ _openid: fromOpenid, toProfileId }).limit(1).get();
      if (ex.data.length) {
        await likes.doc(ex.data[0]._id).update({ data: { fromProfileId, toOpenid, action: 'like', status: 'active' } });
      } else {
        await likes.add({ data: {
          _openid: fromOpenid, fromProfileId, toProfileId, toOpenid,
          action: 'like', status: 'active', createdAt: db.serverDate(),
        } });
      }
      return { code: 0, data: {} };
    }

    return { code: 400, msg: 'unknown_action' };
  } catch (e) {
    return { code: 500, msg: e.message || 'like_failed' };
  }
};
