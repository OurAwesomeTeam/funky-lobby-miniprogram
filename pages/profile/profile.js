const data = require('../../utils/data.js');
const store = require('../../utils/store.js');
const auth = require('../../utils/auth.js');
const api = require('../../utils/api.js');
const myEvents = require('../../utils/myEvents.js');
const tabbar = require('../../utils/tabbar.js');

Page({
  data: {
    user: data.USER,
    matchCount: 0,
    loggedIn: false,
    statsLoading: false,
    hasHeartProfile: false,
    heartProfileChecked: false,
  },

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
    const refreshSeq = (this._refreshSeq || 0) + 1;
    this._refreshSeq = refreshSeq;
    this.setData({
      loggedIn,
      user,
      matchCount: 0,
      statsLoading: loggedIn,
      hasHeartProfile: false,
      heartProfileChecked: !loggedIn,
    });
    this.refreshEventStats(loggedIn);
    if (loggedIn) {
      api.myHeartProfile()
        .then((profile) => {
          if (this._refreshSeq !== refreshSeq) return null;
          if (!profile) {
            this.setData({ hasHeartProfile: false, heartProfileChecked: true, matchCount: 0 });
            return null;
          }
          this.setData({ hasHeartProfile: true, heartProfileChecked: true });
          return api.heartReceivedCount().catch(() => null);
        })
        .then((s) => {
          if (!s || this._refreshSeq !== refreshSeq || !this.data.hasHeartProfile) return;
          this.setData({ matchCount: s.matchCount || 0 });
        })
        .catch(() => {
          if (this._refreshSeq === refreshSeq) {
            this.setData({ hasHeartProfile: false, heartProfileChecked: true, matchCount: 0 });
          }
        });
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
