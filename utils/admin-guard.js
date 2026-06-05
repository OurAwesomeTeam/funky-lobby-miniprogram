const session = require('./session.js');
const store = require('./store.js');

function ensurePage(ctx) {
  const app = getApp();
  return Promise.resolve(app && app.ready).then(() => {
    const allowed = session.isAdmin();
    if (ctx && ctx.setData) ctx.setData({ canAdmin: allowed });
    if (!allowed) {
      store.setAppMode(store.APP_MODE_USER);
      wx.reLaunch({ url: '/pages/welcome/welcome' });
    }
    return allowed;
  });
}

module.exports = { ensurePage };
