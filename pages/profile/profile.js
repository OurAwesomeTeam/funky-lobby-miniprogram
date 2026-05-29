const data = require('../../utils/data.js');
const store = require('../../utils/store.js');

Page({
  data: { user: data.USER, matchCount: data.HEART_STATS.matchCount },
  goHeart() { wx.navigateTo({ url: '/pages/my-heart/my-heart?tab=profile' }); },
  goMyEvents() { wx.navigateTo({ url: '/pages/my-events/my-events' }); },
  signOut() {
    store.setAdmin(false);
    store.setOnboarded(false);
    wx.reLaunch({ url: '/pages/welcome/welcome' });
  },
});
