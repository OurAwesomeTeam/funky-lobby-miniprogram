// like — 谁喜欢谁 / 互相心动. Records likes/passes and creates a match when two
// people like each other.
//
// actions:
//   like   { toProfileId } → record like; returns { matched, profile? }
//   pass   { toProfileId } → record pass
//   cancel { toProfileId } → cancel my like (and unmatch if matched)
//   receivedCount {}       → { receivedLikeCount, matchCount } for me
//   myMatches {}           → my active matches (other party's snapshot)
//   adminRecent {}         → admin: { todayLikes, totalMatches, matchPairs }
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

async function getRole(openid) {
  const r = await db.collection('users').doc(openid).get().catch(() => null);
  return (r && r.data && r.data.role) || 'user';
}
async function myProfile(openid) {
  const r = await db.collection('heartProfiles').where({ _openid: openid }).limit(1).get();
  return r.data[0] || null;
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
function mineFilter(openid) {
  return _.and([{ status: 'active' }, _.or([{ openidA: openid }, { openidB: openid }])]);
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const action = event.action;
  const likes = db.collection('likes');
  const matches = db.collection('matches');

  try {
    if (action === 'like' || action === 'pass') {
      const toProfileId = event.toProfileId;
      if (!toProfileId) return { code: 400, msg: 'missing_toProfileId' };
      const me = await myProfile(OPENID);
      if (!me) return { code: 409, msg: 'no_profile' };
      const toDoc = await db.collection('heartProfiles').doc(toProfileId).get().catch(() => null);
      if (!toDoc || !toDoc.data) return { code: 404, msg: 'target_not_found' };
      const to = toDoc.data;

      const existing = await likes.where({ _openid: OPENID, toProfileId }).limit(1).get();
      if (existing.data.length) {
        await likes.doc(existing.data[0]._id).update({ data: { action, status: 'active', updatedAt: db.serverDate() } });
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

      const pairKey = [OPENID, to._openid].sort().join('_');
      const dup = await matches.where({ pairKey, status: 'active' }).count();
      if (dup.total === 0) {
        await matches.add({ data: {
          pairKey, openidA: OPENID, openidB: to._openid,
          profileA: snap(me), profileB: snap(to),
          status: 'active', createdAt: db.serverDate(),
        } });
      }
      return { code: 0, data: { matched: true, profile: snap(to) } };
    }

    if (action === 'cancel') {
      const toProfileId = event.toProfileId;
      const ex = await likes.where({ _openid: OPENID, toProfileId, status: 'active' }).limit(1).get();
      if (ex.data.length) await likes.doc(ex.data[0]._id).update({ data: { status: 'cancelled' } });
      const toDoc = await db.collection('heartProfiles').doc(toProfileId).get().catch(() => null);
      if (toDoc && toDoc.data) {
        const pairKey = [OPENID, toDoc.data._openid].sort().join('_');
        const m = await matches.where({ pairKey, status: 'active' }).get();
        for (const mm of m.data) await matches.doc(mm._id).update({ data: { status: 'unmatched' } });
      }
      return { code: 0, data: {} };
    }

    if (action === 'receivedCount') {
      const c = await likes.where({ toOpenid: OPENID, action: 'like', status: 'active' }).count();
      const mc = await matches.where(mineFilter(OPENID)).count();
      return { code: 0, data: { receivedLikeCount: c.total, matchCount: mc.total } };
    }

    if (action === 'myMatches') {
      const r = await matches.where(mineFilter(OPENID)).orderBy('createdAt', 'desc').limit(50).get();
      const list = r.data.map((m) => {
        const other = m.openidA === OPENID ? m.profileB : m.profileA;
        return {
          profileId: other.profileId, displayName: other.displayName, gender: other.gender,
          photo: other.photo, ageRange: other.ageRange, city: other.city,
          incomeRange: other.incomeRange, bio: other.bio, matchedAt: relTime(m.createdAt),
        };
      });
      return { code: 0, data: list };
    }

    if (action === 'adminRecent') {
      if ((await getRole(OPENID)) !== 'admin') return { code: 403, msg: 'forbidden' };
      const todayLikes = (await likes.where({ action: 'like', status: 'active' }).count()).total;
      const totalMatches = (await matches.where({ status: 'active' }).count()).total;
      const recent = await matches.where({ status: 'active' }).orderBy('createdAt', 'desc').limit(20).get();
      const matchPairs = recent.data.map((m) => ({
        id: m._id, when: relTime(m.createdAt),
        a: { name: m.profileA.displayName, gender: m.profileA.gender, photo: m.profileA.photo },
        b: { name: m.profileB.displayName, gender: m.profileB.gender, photo: m.profileB.photo },
      }));
      return { code: 0, data: { todayLikes, totalMatches, matchPairs } };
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
        await likes.doc(ex.data[0]._id).update({ data: { action: 'like', status: 'active' } });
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
