// Heart-lobby shared helpers: a user's own profile, and the gender/visibility
// gate used by both browse (heart) and like/pass (like).
const { db } = require('./lib-db');

async function myProfile(openid) {
  const r = await db.collection('heartProfiles').where({ _openid: openid }).limit(1).get();
  return r.data[0] || null;
}

function hasGenderInterest(seekingGenders, gender) {
  return Array.isArray(seekingGenders) && seekingGenders.indexOf(gender) > -1;
}

// Whether `me` may act on `target`. Unifies the two copies that had drifted:
//   - requireVisible:true  (default) — like/pass: target must be visible,
//     published, and not me, in addition to mutual gender interest.
//   - requireVisible:false           — browse: mutual gender interest only.
//     The browse query already filters visible/published/not-me via `where`,
//     so the extra checks are redundant there.
function canActOnProfile(me, target, options) {
  const requireVisible = !options || options.requireVisible !== false;
  if (!me || !target) return false;
  if (requireVisible) {
    if (target.visible !== true) return false;
    if (target.status !== 'published') return false;
    if (target._openid === me._openid) return false;
  }
  return (
    hasGenderInterest(me.seekingGenders, target.gender) &&
    hasGenderInterest(target.seekingGenders, me.gender)
  );
}

module.exports = { myProfile, hasGenderInterest, canActOnProfile };
