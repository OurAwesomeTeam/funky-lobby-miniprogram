const store = require('../../utils/store.js');
const config = require('../../config.js');

Page({
  data: {
    bookSheet: false,
    bookQr: '',
    bookCaption: '',
  },

  // Booking/menu entry. Preferred: show the venue's Meituan mini-program QR for
  // long-press recognition (reliable, no path guessing). Fallback: navigate to
  // the mini program by AppID when no QR image is configured.
  bookTable() {
    const t = (config && config.BOOK_MINIPROGRAM) || {};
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
  goSignin() { wx.reLaunch({ url: '/pages/discover/discover' }); },

  goStaff() {
    store.setAdmin(true);
    store.setOnboarded(true);
    wx.reLaunch({ url: '/pages/admin/admin' });
  },
});
