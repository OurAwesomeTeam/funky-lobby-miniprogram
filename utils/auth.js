// Login gate helpers. "Logged in" (product sense) = the user has provided their
// WeChat profile (nickName/avatar); we track that with the `onboarded` flag.
// app.js bootstrap() establishes the silent openid separately and restores
// `onboarded` from the cloud user record, so returning users stay logged in.
const store = require('./store.js');

function isLoggedIn() {
  return !!store.getOnboarded();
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
