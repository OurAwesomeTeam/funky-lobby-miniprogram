const data = require('../../utils/data.js');
const store = require('../../utils/store.js');

Page({
  data: { ev: null },
  onLoad(q) {
    const ev = data.EVENTS.find((e) => e.id === q.id) || data.EVENTS[0];
    store.markRegistered(ev.id);
    this.setData({ ev });
  },
  goMy() { wx.reLaunch({ url: '/pages/my-events/my-events' }); },
  goDiscover() { wx.reLaunch({ url: '/pages/discover/discover' }); },
});
