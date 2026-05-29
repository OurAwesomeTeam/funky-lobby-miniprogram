const data = require('../../utils/data.js');
const store = require('../../utils/store.js');

Page({
  data: { user: data.USER },
  enter() {
    store.setOnboarded(true);
    wx.reLaunch({ url: '/pages/discover/discover' });
  },
});
