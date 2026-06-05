// Login gate helpers. Openid only identifies the WeChat user; product login is
// the cloud user record's `onboarded` flag, mirrored into utils/session.js.
const session = require('./session.js');

function isLoggedIn() {
  return session.isLoggedIn();
}

// Require login before running a gated action. `ctx` is the calling page's `this`;
// the page must include <login-sheet id="login" /> in its WXML.
// Resolves true once logged in, false if the user cancels.
function ensureLogin(ctx) {
  if (isLoggedIn()) return Promise.resolve(true);
  const sheet = ctx && ctx.selectComponent && ctx.selectComponent('#login');
  if (!sheet) return Promise.resolve(false);
  return sheet.open();
}

module.exports = { isLoggedIn, ensureLogin };
