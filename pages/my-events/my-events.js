const data = require('../../utils/data.js');

Page({
  data: { events: [] },
  onShow() {
    this.setData({ events: data.EVENTS.filter((e) => e.registered) });
  },
  goDiscover() { wx.reLaunch({ url: '/pages/discover/discover' }); },
});
