Component({
  options: { styleIsolation: 'apply-shared', multipleSlots: true },
  properties: {
    caption: { type: String, value: 'Funky Lobby' },
    title: { type: String, value: '' },
    zh: { type: String, value: '' },
    back: { type: Boolean, value: false },
    logo: { type: Boolean, value: false },
    // logo 模式下,左侧占位处显示一个回欢迎页的 home 按钮(否则留空占位)。
    home: { type: Boolean, value: false },
  },
  data: { statusBarHeight: 20, menuRightInset: 22 },
  lifetimes: {
    attached() {
      const app = getApp();
      const globalData = (app && app.globalData) || {};
      this.setData({
        statusBarHeight: globalData.statusBarHeight || 20,
        menuRightInset: globalData.menuRightInset || 22,
      });
    },
  },
  methods: {
    onBack() {
      require('../../utils/overlay-router.js').back();
    },
    // 一键回欢迎页。home 是用 reLaunch 进来的(欢迎页已被替换),没有返回栈可退,
    // 所以同样用 reLaunch 重置到欢迎页(与 admin-guard 一致)。
    onHome() {
      wx.reLaunch({ url: '/pages/welcome/welcome' });
    },
  },
});
