const api = require('../../utils/api.js');
const auth = require('../../utils/auth.js');

const COPY = {
  registered: {
    caption: 'My Events',
    title: '我的活动',
    eyebrow: 'My Events · 已报名',
    display: 'MY EVENTS',
    countSuffix: '个活动等你',
    emptyTitle: '还没报名',
    emptyText: '去发现页挑一个感兴趣的活动。',
  },
  favorites: {
    caption: 'Favorites',
    title: '关注活动',
    eyebrow: 'Favorites · 已关注',
    display: 'FAVORITES',
    countSuffix: '个关注活动',
    emptyTitle: '还没关注活动',
    emptyText: '在发现页点亮书签后会出现在这里。',
  },
};

Page({
  data: {
    events: [],
    venue: null,
    loading: true,
    mode: 'registered',
    isRegisteredMode: true,
    copy: COPY.registered,
  },

  onLoad(options) {
    const mode = options && options.type === 'favorites' ? 'favorites' : 'registered';
    this.setData({ mode, isRegisteredMode: mode === 'registered', copy: COPY[mode] });
  },

  onShow() { this.load(); },

  load() {
    this.setData({ loading: true });
    if (!auth.isLoggedIn()) {
      this.setData({ events: [], loading: false });
      return Promise.resolve();
    }
    const req = this.data.mode === 'favorites'
      ? this.loadFavoriteEvents()
      : Promise.all([api.listMyEvents(), api.getVenueSettings()])
        .then(([events, venue]) => ({ events: events || [], venue }));

    return req
      .then(({ events, venue }) => this.setData({ events, venue, loading: false }))
      .catch(() => this.setData({ loading: false }));
  },

  loadFavoriteEvents() {
    return Promise.all([
      api.listEvents({ status: 'published' }),
      api.listFavorites(),
      api.listMyEvents().catch(() => []),
      api.getVenueSettings(),
    ]).then(([events, favs, regs, venue]) => {
      const favIds = favs || [];
      const regIds = (regs || []).map((e) => e.id);
      const favoriteEvents = (events || [])
        .filter((e) => favIds.indexOf(e.id) !== -1)
        .map((e) => Object.assign({}, e, {
          isFav: true,
          registered: regIds.indexOf(e.id) !== -1,
        }));
      return { events: favoriteEvents, venue };
    });
  },

  goDiscover() { wx.reLaunch({ url: '/pages/discover/discover' }); },

  onFavoriteChange(e) {
    if (this.data.mode !== 'favorites') return;
    const detail = e.detail || {};
    if (detail.isFav) return;
    this.setData({ events: this.data.events.filter((ev) => ev.id !== detail.id) });
  },

  cancel(e) {
    const id = e.currentTarget.dataset.id;
    const title = e.currentTarget.dataset.title || '该活动';
    wx.showModal({
      title: '取消报名',
      content: '确定取消「' + title + '」的报名？',
      confirmText: '取消报名', confirmColor: '#d9534f',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '处理中', mask: true });
        api.cancelRegistration(id)
          .then(() => { wx.hideLoading(); this.load(); })
          .catch((err) => { wx.hideLoading(); wx.showToast({ title: (err && err.msg) || '取消失败', icon: 'none' }); });
      },
    });
  },
});
