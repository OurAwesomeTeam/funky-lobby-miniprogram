// users domain — the users-collection writes left over from the legacy
// product-login model (kept until 报名/我的活动/个人中心 migrate per ADR 0001):
//   onboard   write the supplied WeChat profile and mark the user onboarded
//   offboard  clear the onboarded flag (the current UI's 「退出登录」)
// Identity resolution itself lives in the whoami domain. openid comes from the
// WX context (set by the gateway) and is never trusted from the client.
const { ok, fail } = require('./lib-respond');
const { db, cloud } = require('./lib-db');
const { ensureUser, setPhone } = require('./lib-users');
const { COLLECTIONS } = require('./lib-schema');
const { displayFileUrl } = require('./lib-heart');

// 13800138000 → 138****8000. The client only ever needs a masked number for
// reassurance; the full number stays server-side (admin-only).
function maskPhone(phone) {
  const s = String(phone || '');
  if (s.length < 7) return s;
  return s.slice(0, 3) + '****' + s.slice(-4);
}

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

// bindPhone — exchange the one-time code from a `getPhoneNumber` button for the
// caller's real phone number and store it on their users record. The code is
// single-use and short-lived, so the exchange must happen the moment the user
// authorizes (heart-wizard step 0); the number can never be retrieved later.
async function bindPhone(event, ctx) {
  const { OPENID } = ctx;
  if (!OPENID) return fail(401, 'no_openid');
  const code = event && event.code;
  if (!code) return fail(400, 'missing_code');

  let res;
  try {
    res = await cloud.openapi.phonenumber.getPhoneNumber({ code });
  } catch (e) {
    return fail(502, 'phone_exchange_failed');
  }
  // errCode 0 / absent = success; any non-zero code means the exchange failed
  // (e.g. expired or reused code) even though the call didn't throw.
  if (!res || res.errCode) return fail(502, 'phone_exchange_failed');
  const info = res && res.phoneInfo;
  const phone = info && (info.purePhoneNumber || info.phoneNumber);
  if (!phone) return fail(502, 'phone_unavailable');

  await setPhone(OPENID, phone);
  return ok({ phone: maskPhone(phone) });
}

module.exports = { actions: { onboard, offboard, bindPhone } };
