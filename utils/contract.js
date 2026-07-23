// Gateway domain contract — client mirror.
// MIRROR of cloudfunctions/api/constants.js — keep the two byte-for-byte in sync.
//
// The miniprogram client and cloud functions are packaged separately and
// cannot require across that boundary, so the contract lives in two places:
//   - cloudfunctions/api/constants.js  (authoritative, used by the gateway)
//   - utils/contract.js                (this file, used by utils/cloud.js + e2e)

// Gateway domains (the registry keys inside the api function).
const DOMAINS = {
  WHOAMI: 'whoami',
  USERS: 'users',
  EVENT: 'event',
  HEART: 'heart',
  LIKE: 'like',
  REGISTRATION: 'registration',
  INVITE: 'invite',
  ORDER: 'order',
};

// Legacy cloud-function name → gateway domain. Callers keep using the old
// function names; utils/cloud.js (and the e2e harness) translate them to the
// `api` function + a `domain` field. Names NOT in this table (e2eTestHelper,
// seed, migrateImages) are still called directly by their own name.
const DOMAIN_OF = {
  whoami: DOMAINS.WHOAMI,
  users: DOMAINS.USERS,
  event: DOMAINS.EVENT,
  heartProfile: DOMAINS.HEART,
  like: DOMAINS.LIKE,
  registration: DOMAINS.REGISTRATION,
  invite: DOMAINS.INVITE,
  order: DOMAINS.ORDER,
};

module.exports = { DOMAINS, DOMAIN_OF };
