const data = require('../../utils/data.js');
const store = require('../../utils/store.js');
const auth = require('../../utils/auth.js');
const api = require('../../utils/api.js');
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
    user.registered = loggedIn ? (prevUser.registered || 0) : 0;
    user.favorites = loggedIn ? (prevUser.favorites || 0) : 0;
    this.setData({ loggedIn, user, matchCount: 0, statsLoading: loggedIn });
    this.refreshEventStats(loggedIn);
    if (loggedIn) {
      api.heartReceivedCount()
        .then((s) => this.setData({ matchCount: (s && s.matchCount) || 0 }))
        .catch(() => {});
    }
  },

  refreshEventStats(loggedIn) {
    const eventsReq = api.listEvents({ status: 'published' }).catch(() => []);
    const regsReq = loggedIn ? api.listMyEvents().catch(() => []) : Promise.resolve([]);
    const favsReq = api.listFavorites().catch(() => []);
    Promise.all([eventsReq, regsReq, favsReq]).then(([events, regs, favs]) => {
      const visibleIds = (events || []).map((e) => e.id);
      const favoriteCount = (favs || []).filter((id) => visibleIds.indexOf(id) !== -1).length;
      this.setData({
        'user.registered': (regs || []).length,
        'user.favorites': favoriteCount,
        statsLoading: false,
      });
    }).catch(() => this.setData({ statsLoading: false }));
  },

  login() {
    auth.ensureLogin(this).then((ok) => { if (ok) this.refresh(); });
  },

  goHeart() { wx.navigateTo({ url: '/pages/my-heart/my-heart?tab=results' }); },
  goMyEvents() { wx.navigateTo({ url: '/pages/my-events/my-events' }); },
  goFavoriteEvents() { wx.navigateTo({ url: '/pages/my-events/my-events?type=favorites' }); },
  signOut() {
    store.setAdmin(false);
    store.setOnboarded(false);
    getApp().globalData.user = null;
    this.refresh();
  },
});
