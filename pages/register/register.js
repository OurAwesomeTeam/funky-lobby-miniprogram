const data = require('../../utils/data.js');

Page({
  data: { ev: null, user: data.USER },
  onLoad(q) {
    const ev = data.EVENTS.find((e) => e.id === q.id) || data.EVENTS[3];
    this.setData({ ev });
  },
  confirm() {
    wx.redirectTo({ url: '/pages/success/success?id=' + this.data.ev.id });
  },
});
