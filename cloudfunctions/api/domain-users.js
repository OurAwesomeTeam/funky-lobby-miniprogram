// users domain — the users-collection writes that remain after the product-login
// model was removed (ADR 0001). Identity is the OpenID; there is no onboarded /
// login state. The only action left here binds a phone number to the caller's
// users record. openid comes from the WX context (set by the gateway) and is
// never trusted from the client.
const { ok, fail } = require('./lib-respond');
const { cloud } = require('./lib-db');
const { setPhone } = require('./lib-users');

// 13800138000 → 138****8000. The client only ever needs a masked number for
// reassurance; the full number stays server-side (admin-only).
function maskPhone(phone) {
  const s = String(phone || '');
  if (s.length < 7) return s;
  return s.slice(0, 3) + '****' + s.slice(-4);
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

module.exports = { actions: { bindPhone } };
