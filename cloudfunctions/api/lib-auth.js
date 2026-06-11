// Role lookup + admin gate, shared by every domain. openid is taken from the WX
// context by the caller and is never trusted from the client payload.
const { db } = require('./lib-db');
const { fail } = require('./lib-respond');
const { COLLECTIONS } = require('./lib-schema');

async function getRole(openid) {
  const r = await db.collection(COLLECTIONS.USERS).doc(openid).get().catch(() => null);
  return (r && r.data && r.data.role) || 'user';
}

async function isOnboarded(openid) {
  const r = await db.collection(COLLECTIONS.USERS).doc(openid).get().catch(() => null);
  return !!(r && r.data && r.data.onboarded);
}

// Admin guard. Returns null when the caller is admin (proceed), or a 403
// envelope when not — call as: `const denied = await requireAdmin(OPENID); if (denied) return denied;`
async function requireAdmin(openid) {
  if ((await getRole(openid)) !== 'admin') return fail(403, 'forbidden');
  return null;
}

async function requireOnboarded(openid) {
  if (!(await isOnboarded(openid))) return fail(401, 'logged_out');
  return null;
}

module.exports = { getRole, requireAdmin, requireOnboarded };
