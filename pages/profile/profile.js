const data = require('../../utils/data.js');
const store = require('../../utils/store.js');
const auth = require('../../utils/auth.js');
const api = require('../../utils/api.js');

Page({
  data: { user: data.USER, matchCount: 0, loggedIn: false },

  onShow() { this.refresh(); },

  refresh() {
    const loggedIn = auth.isLoggedIn();
    const g = getApp().globalData.user;
    const user = (loggedIn && g && g.nickName)
      ? Object.assign({}, data.USER, { nickName: g.nickName, avatar: g.avatar, initial: g.initial || (g.nickName || 'U').slice(0, 1).toUpperCase() })
      : data.USER;
    this.setData({ loggedIn, user, matchCount: 0 });
    if (loggedIn) {
      api.heartReceivedCount()
        .then((s) => this.setData({ matchCount: (s && s.matchCount) || 0 }))
        .catch(() => {});
    }
  },

  login() {
    auth.ensureLogin(this).then((ok) => { if (ok) this.refresh(); });
  },

  goHeart() { wx.navigateTo({ url: '/pages/my-heart/my-heart?tab=results' }); },
  goMyEvents() { wx.navigateTo({ url: '/pages/my-events/my-events' }); },
  signOut() {
    store.setAdmin(false);
    store.setOnboarded(false);
    getApp().globalData.user = null;
    this.refresh();
  },
});
