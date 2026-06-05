const store = require('../../utils/store.js');
const api = require('../../utils/api.js');
const session = require('../../utils/session.js');

Page({
  data: {
    venue: null,
    error: '',
    bookSheet: false,
    bookQr: '',
    bookCaption: '',
    canAdmin: false,
  },

  onLoad() {
    api.getVenueSettings()
      .then((venue) => this.setData({ venue, error: '' }))
      .catch((e) => this.setData({ error: (e && e.msg) || '加载失败' }));
    const app = getApp();
    Promise.resolve(app && app.ready).then(() => {
      this.setData({ canAdmin: session.isAdmin() });
    });
  },

  // Booking/menu entry. Preferred: show the venue's Meituan mini-program QR for
  // long-press recognition (reliable, no path guessing). Fallback: navigate to
  // the mini program by AppID when no QR image is configured.
  bookTable() {
    const t = (this.data.venue && this.data.venue.booking) || {};
    if (t.qrImage) {
      this.setData({ bookSheet: true, bookQr: t.qrImage, bookCaption: t.qrCaption || '长按识别打开' });
      return;
    }
    if (!t.appId) {
      wx.showToast({ title: '未配置订座入口', icon: 'none' });
      return;
    }
    wx.navigateToMiniProgram({
      appId: t.appId,
      path: t.path || '',
      envVersion: t.envVersion || 'release',
      fail: () => wx.showToast({ title: '跳转失败', icon: 'none' }),
    });
  },

  closeBookSheet() { this.setData({ bookSheet: false }); },
  noop() {},

  // Enlarge the QR so the user can long-press it in the full-screen preview.
  // Inline long-press only recognizes mini-program codes; the preview view
  // (新版微信) also recognizes regular URL QR codes.
  previewQr() {
    const qr = this.data.bookQr;
    if (qr) wx.previewImage({ current: qr, urls: [qr] });
  },

  // Anonymous browsing: enter the app directly. Login is requested later, only
  // when the user performs an identity-bound action (register, heart, etc.).
  goSignin() {
    store.setAppMode(store.APP_MODE_USER);
    wx.reLaunch({ url: '/pages/home/home?view=discover&mode=user' });
  },

  goStaff() {
    if (!session.isAdmin()) {
      wx.showToast({ title: '无管理员权限', icon: 'none' });
      return;
    }
    store.setAppMode(store.APP_MODE_ADMIN);
    wx.reLaunch({ url: '/pages/home/home?view=admin&mode=admin' });
  },
});
