// login domain — resolve the caller's openid, upsert their users record, return
// role. openid comes from the WX context (set by the gateway) and is never
// trusted from the client.
const { ok, fail } = require('./lib-respond');
const { db } = require('./lib-db');
const { ensureUser } = require('./lib-users');
const { COLLECTIONS } = require('./lib-schema');
const { displayFileUrl } = require('./lib-heart');

async function login(event, ctx) {
  const { OPENID } = ctx;
  if (!OPENID) return fail(401, 'no_openid');
  const user = await ensureUser(OPENID, { profile: event.profile || {} });
  const onboarded = !!user.onboarded;
  return ok({
    openid: OPENID,
    role: user.role || 'user',
    onboarded,
    nickName: onboarded ? (user.nickName || '') : '',
    avatar: onboarded ? (await displayFileUrl(user.avatar || null) || null) : null,
  });
}

async function logout(event, ctx) {
  const { OPENID } = ctx;
  if (!OPENID) return fail(401, 'no_openid');
  const before = await db.collection(COLLECTIONS.USERS).doc(OPENID).get().catch(() => null);
  const role = (before && before.data && before.data.role) || 'user';
  await db.collection(COLLECTIONS.USERS).doc(OPENID).update({
    data: { onboarded: false, updatedAt: db.serverDate() },
  }).catch(() => null);
  return ok({ openid: OPENID, role, onboarded: false });
}

module.exports = { actions: { login, logout } };
