const store = require('../../utils/store.js');

Page({
  goSignin() { wx.navigateTo({ url: '/pages/signin/signin' }); },
  goStaff() {
    store.setAdmin(true);
    store.setOnboarded(true);
    wx.reLaunch({ url: '/pages/admin/admin' });
  },
});
