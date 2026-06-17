const store = require('../../utils/store.js');
const api = require('../../utils/api.js');
const cloud = require('../../utils/cloud.js');
const session = require('../../utils/session.js');

Page({
  data: {
    venue: null,
    error: '',
    // 地址行展示文本。venue 返回前用不换行空格保住一行高度,加载完成后中部内容不发生位移
    subLine: '\u00A0',
    bookSheet: false,
    bookQr: '',
    bookCaption: '',
    canAdmin: false,
  },

  onLoad() {
    this.loadVenue();
    const app = getApp();
    // 乐观初值:bootstrap 已按上次 whoami 的 role 预填 globalData,入口先显示;
    // whoami 返回后再按权威结果纠正(降权时入口原地消失)。
    this.setData({ canAdmin: session.isAdmin() });
    Promise.resolve(app && app.ready).then(() => {
      this.setData({ canAdmin: session.isAdmin() });
    });
    // 小程序每次回到前台都重新拉取设置并预下载订座海报,保证图是当次最新的
    this._onAppShow = () => this.loadVenue();
    if (wx.onAppShow) wx.onAppShow(this._onAppShow);
  },

  onUnload() {
    if (wx.offAppShow && this._onAppShow) wx.offAppShow(this._onAppShow);
  },

  loadVenue() {
    api.getVenueSettings()
      .then((venue) => {
        this.setData({ venue, error: '', subLine: venue.addressShort || '\u00A0' });
        this.preloadBookQr();
      })
      .catch((e) => {
        const msg = (e && e.msg) || '加载失败';
        this.setData({ error: msg, subLine: msg });
      });
  },

  // Download the booking QR poster ahead of the user tapping "订座/菜单" so the
  // sheet opens with a local file instead of waiting on the network. Packaged
  // paths (e2e fixtures) need no download; cloud fileIDs and https URLs do.
  preloadBookQr() {
    const src = (this.data.venue && this.data.venue.booking && this.data.venue.booking.qrImage) || '';
    const seq = (this._bookQrSeq = (this._bookQrSeq || 0) + 1);
    const apply = (path) => {
      if (seq !== this._bookQrSeq) return; // superseded by a newer refresh
      this._bookQrLocal = { src, path };
      if (this.data.bookSheet && this.data.bookQr !== path) this.setData({ bookQr: path });
    };
    if (/^cloud:\/\//.test(src)) {
      cloud.downloadFile(src).then(apply).catch(() => {});
    } else if (/^https?:\/\//.test(src)) {
      wx.downloadFile({
        url: src,
        success: (res) => { if (res.statusCode === 200 && res.tempFilePath) apply(res.tempFilePath); },
      });
    }
  },

  // Booking/menu entry. Preferred: show the venue's Meituan mini-program QR for
  // long-press recognition (reliable, no path guessing). Fallback: navigate to
  // the mini program by AppID when no QR image is configured.
  bookTable() {
    const t = (this.data.venue && this.data.venue.booking) || {};
    if (t.qrImage) {
      const local = this._bookQrLocal;
      const qr = local && local.src === t.qrImage ? local.path : t.qrImage;
      this.setData({ bookSheet: true, bookQr: qr, bookCaption: t.qrCaption || '长按识别打开' });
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
