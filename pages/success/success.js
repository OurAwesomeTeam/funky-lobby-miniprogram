const api = require('../../utils/api.js');

Page({
  data: { ev: null },
  onLoad(q) {
    api.getEvent(q.id).then((ev) => { if (ev) this.setData({ ev }); });
  },
  goMy() { wx.reLaunch({ url: '/pages/my-events/my-events' }); },
  goDiscover() { wx.reLaunch({ url: '/pages/discover/discover' }); },
});
