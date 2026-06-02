// login domain — resolve the caller's openid, upsert their users record, return
// role. openid comes from the WX context (set by the gateway) and is never
// trusted from the client.
const { ok, fail } = require('./lib-respond');
const { ensureUser } = require('./lib-users');

async function login(event, ctx) {
  const { OPENID } = ctx;
  if (!OPENID) return fail(401, 'no_openid');
  const user = await ensureUser(OPENID, { profile: event.profile || {} });
  return ok({
    openid: OPENID,
    role: user.role || 'user',
    onboarded: !!user.onboarded,
    nickName: user.nickName || '',
    avatar: user.avatar || null,
  });
}

module.exports = { actions: { login } };
