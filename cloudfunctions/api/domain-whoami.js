// whoami domain — resolve the caller's identity, after the kubectl/npm
// `whoami` convention: read OPENID from the WX context (never trusted from the
// client), ensure the users record exists (first-contact create, idempotent,
// no write for existing users), and return the identity claims the client
// session mirrors. No credential exchange, no session state — per ADR 0001
// identity IS the OpenID, so this is not a login.
const { ok, fail } = require('./lib-respond');
const { ensureUser } = require('./lib-users');
const { displayFileUrl } = require('./lib-heart');

async function whoami(event, ctx) {
  const { OPENID } = ctx;
  if (!OPENID) return fail(401, 'no_openid');
  const user = await ensureUser(OPENID, {});
  const onboarded = !!user.onboarded;
  return ok({
    openid: OPENID,
    role: user.role || 'user',
    onboarded,
    nickName: onboarded ? (user.nickName || '') : '',
    avatar: onboarded ? (await displayFileUrl(user.avatar || null) || null) : null,
  });
}

module.exports = { actions: { whoami } };
