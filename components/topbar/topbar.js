Component({
  options: { styleIsolation: 'apply-shared', multipleSlots: true },
  properties: {
    caption: { type: String, value: 'Funky Lobby' },
    title: { type: String, value: '' },
    zh: { type: String, value: '' },
    back: { type: Boolean, value: false },
    logo: { type: Boolean, value: false },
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
  },
});
