const api = require('../../utils/api.js');

Page({
  data: { ev: null, venue: null, error: '', cancelled: false },
  onLoad(q) {
    this.setData({ cancelled: q.mode === 'cancel' });
    Promise.all([api.getEvent(q.id), api.getVenueSettings()])
      .then(([ev, venue]) => { if (ev) this.setData({ ev, venue, error: '' }); })
      .catch((e) => this.setData({ error: (e && e.msg) || '加载失败' }));
  },
  goMy() { wx.reLaunch({ url: '/pages/my-events/my-events' }); },
  goDiscover() { wx.reLaunch({ url: '/pages/home/home?view=discover' }); },
});
