const data = require('../../utils/data.js');
const store = require('../../utils/store.js');
const auth = require('../../utils/auth.js');

Page({
  data: { user: data.USER, matchCount: data.HEART_STATS.matchCount, loggedIn: false },

  onShow() { this.refresh(); },

  refresh() {
    const loggedIn = auth.isLoggedIn();
    const g = getApp().globalData.user;
    const user = (loggedIn && g && g.nickName)
      ? Object.assign({}, data.USER, { nickName: g.nickName, avatar: g.avatar, initial: g.initial || (g.nickName || 'U').slice(0, 1).toUpperCase() })
      : data.USER;
    this.setData({ loggedIn, user });
  },

  login() {
    auth.ensureLogin(this).then((ok) => { if (ok) this.refresh(); });
  },

  goHeart() { wx.navigateTo({ url: '/pages/my-heart/my-heart?tab=profile' }); },
  goMyEvents() { wx.navigateTo({ url: '/pages/my-events/my-events' }); },
  signOut() {
    store.setAdmin(false);
    store.setOnboarded(false);
    getApp().globalData.user = null;
    this.refresh();
  },
});
