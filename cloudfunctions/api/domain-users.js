// users domain — the users-collection writes left over from the legacy
// product-login model (kept until 报名/我的活动/个人中心 migrate per ADR 0001):
//   onboard   write the supplied WeChat profile and mark the user onboarded
//   offboard  clear the onboarded flag (the current UI's 「退出登录」)
// Identity resolution itself lives in the whoami domain. openid comes from the
// WX context (set by the gateway) and is never trusted from the client.
const { ok, fail } = require('./lib-respond');
const { db } = require('./lib-db');
const { ensureUser } = require('./lib-users');
const { COLLECTIONS } = require('./lib-schema');
const { displayFileUrl } = require('./lib-heart');

async function onboard(event, ctx) {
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

async function offboard(event, ctx) {
  const { OPENID } = ctx;
  if (!OPENID) return fail(401, 'no_openid');
  const before = await db.collection(COLLECTIONS.USERS).doc(OPENID).get().catch(() => null);
  const role = (before && before.data && before.data.role) || 'user';
  await db.collection(COLLECTIONS.USERS).doc(OPENID).update({
    data: { onboarded: false, updatedAt: db.serverDate() },
  }).catch(() => null);
  return ok({ openid: OPENID, role, onboarded: false });
}

module.exports = { actions: { onboard, offboard } };
