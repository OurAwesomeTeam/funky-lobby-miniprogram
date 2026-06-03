const data = require('../../utils/data.js');
const store = require('../../utils/store.js');
const auth = require('../../utils/auth.js');
const api = require('../../utils/api.js');
const myEvents = require('../../utils/myEvents.js');
const tabbar = require('../../utils/tabbar.js');

Page({
  data: { user: data.USER, matchCount: 0, loggedIn: false, statsLoading: false },

  onShow() { tabbar.sync(this); this.refresh(); },

  refresh() {
    const loggedIn = auth.isLoggedIn();
    const g = getApp().globalData.user;
    const user = (loggedIn && g && g.nickName)
      ? Object.assign({}, data.USER, { nickName: g.nickName, avatar: g.avatar, initial: g.initial || (g.nickName || 'U').slice(0, 1).toUpperCase() })
      : Object.assign({}, data.USER);
    const prevUser = this.data.user || data.USER;
    user.upcoming = loggedIn ? (prevUser.upcoming || 0) : 0;
    user.past = loggedIn ? (prevUser.past || 0) : 0;
    this.setData({ loggedIn, user, matchCount: 0, statsLoading: loggedIn });
    this.refreshEventStats(loggedIn);
    if (loggedIn) {
      api.heartReceivedCount()
        .then((s) => this.setData({ matchCount: (s && s.matchCount) || 0 }))
        .catch(() => {});
    }
  },

  refreshEventStats(loggedIn) {
    if (!loggedIn) {
      this.setData({ 'user.upcoming': 0, 'user.past': 0, statsLoading: false });
      return;
    }
    myEvents.loadMine().then((all) => {
      const split = myEvents.split(all);
      this.setData({
        'user.upcoming': split.upcoming.length,
        'user.past': split.past.length,
        statsLoading: false,
      });
    }).catch(() => this.setData({ statsLoading: false }));
  },

  login() {
    auth.ensureLogin(this).then((ok) => { if (ok) this.refresh(); });
  },

  goHeart() { wx.navigateTo({ url: '/pages/my-heart/my-heart?tab=results' }); },
  goMyEvents() { wx.navigateTo({ url: '/pages/my-events/my-events?view=upcoming' }); },
  goPastEvents() { wx.navigateTo({ url: '/pages/my-events/my-events?view=past' }); },
  signOut() {
    store.setAdmin(false);
    store.setOnboarded(false);
    getApp().globalData.user = null;
    this.refresh();
  },
});
