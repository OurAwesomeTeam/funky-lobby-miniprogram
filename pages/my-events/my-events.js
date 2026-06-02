const api = require('../../utils/api.js');
const auth = require('../../utils/auth.js');

Page({
  data: { events: [], venue: null, loading: true },

  onShow() { this.load(); },

  load() {
    if (!auth.isLoggedIn()) {
      this.setData({ events: [], loading: false });
      return;
    }
    Promise.all([api.listMyEvents(), api.getVenueSettings()])
      .then(([events, venue]) => this.setData({ events: events || [], venue, loading: false }))
      .catch(() => this.setData({ loading: false }));
  },

  goDiscover() { wx.reLaunch({ url: '/pages/discover/discover' }); },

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
