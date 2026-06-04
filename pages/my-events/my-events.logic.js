const api = require('../../utils/api.js');
const auth = require('../../utils/auth.js');
const overlayRouter = require('../../utils/overlay-router.js');
const myEvents = require('../../utils/myEvents.js');

const COPY = {
  upcoming: {
    caption: 'Incoming',
    title: '即将到来',
    eyebrow: 'Incoming · 即将到来',
    display: 'INCOMING',
    countSuffix: '个活动等你',
    emptyTitle: '还没有活动',
    emptyText: '去发现页报名或收藏一个即将到来的活动。',
  },
  past: {
    caption: 'Past Events',
    title: '过往活动',
    eyebrow: 'Past Events · 已结束',
    display: 'PAST EVENTS',
    countSuffix: '个过往活动',
    emptyTitle: '还没有过往活动',
    emptyText: '报名或收藏过的活动结束后会出现在这里。',
  },
};

module.exports = {
  data: {
    events: [],
    venue: null,
    loading: true,
    view: 'upcoming',
    isPastView: false,
    copy: COPY.upcoming,
  },

  onLoad(options) {
    const view = options && options.view === 'past' ? 'past' : 'upcoming';
    this.setData({ view, isPastView: view === 'past', copy: COPY[view] });
  },

  onShow() { this.load(); },

  load() {
    this.setData({ loading: true });
    if (!auth.isLoggedIn()) {
      this.setData({ events: [], loading: false });
      return Promise.resolve();
    }
    return Promise.all([myEvents.loadMine(), api.getVenueSettings().catch(() => null)])
      .then(([all, venue]) => {
        const split = myEvents.split(all);
        const events = this.data.view === 'past' ? split.past : split.upcoming;
        this.setData({ events, venue, loading: false });
      })
      .catch(() => this.setData({ loading: false }));
  },

  goDiscover() { overlayRouter.toHomeView('discover'); },

  // A row drops out of the list when it is un-favorited and not also registered.
  onFavoriteChange(e) {
    const detail = e.detail || {};
    if (detail.isFav) return;
    this.setData({
      events: this.data.events.filter((ev) => ev.id !== detail.id || ev.registered),
    });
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
};
