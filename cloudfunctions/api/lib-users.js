// Unified user upsert. Merges the previously divergent copies:
//   - event's ensureUser (create a plain 'user' record on first touch, with a
//     race-retry if a concurrent call created it first)
//   - users.onboard's upsert (write the supplied WeChat profile and derive
//     `onboarded`); whoami calls with no profile = ensure-exists only
//
// options:
//   role       'user' | 'admin'        initial role for a NEW record (default 'user')
//   onboarded  boolean                 initial onboarded for a NEW record when no profile
//   profile    { nickName?, avatar? }  when present, written on create AND update;
//                                       a nickName marks the user onboarded (product-level login)
const { db } = require('./lib-db');
const { COLLECTIONS } = require('./lib-schema');

async function ensureUser(openid, options) {
  options = options || {};
  const users = db.collection(COLLECTIONS.USERS);
  const profile = options.profile || null;
  const existing = await users.doc(openid).get().catch(() => null);

  if (existing && existing.data) {
    if (!profile) return existing.data;
    const patch = { updatedAt: db.serverDate() };
    if (profile.nickName) {
      patch.nickName = profile.nickName;
      patch.initial = profile.nickName.slice(0, 1).toUpperCase();
      patch.onboarded = true; // supplying a profile = product-level "logged in"
    }
    if (profile.avatar) patch.avatar = profile.avatar;
    await users.doc(openid).update({ data: patch });
    return Object.assign({}, existing.data, patch);
  }

  const nickName = (profile && profile.nickName) || '';
  const doc = {
    _id: openid,
    role: options.role || 'user',
    onboarded: profile ? !!profile.nickName : !!options.onboarded,
    nickName,
    avatar: (profile && profile.avatar) || null,
    initial: (nickName || 'U').slice(0, 1).toUpperCase(),
    favorites: [],
    createdAt: db.serverDate(),
    updatedAt: db.serverDate(),
  };
  try {
    await users.add({ data: doc });
  } catch (e) {
    // Lost a create race — return whatever landed.
    const retry = await users.doc(openid).get().catch(() => null);
    if (retry && retry.data) return retry.data;
    throw new Error('user_create_failed');
  }
  return doc;
}

module.exports = { ensureUser };
