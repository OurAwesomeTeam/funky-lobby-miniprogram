Component({
  options: { styleIsolation: 'apply-shared', multipleSlots: true },
  properties: {
    caption: { type: String, value: 'Funky Lobby' },
    title: { type: String, value: '' },
    zh: { type: String, value: '' },
    back: { type: Boolean, value: false },
    logo: { type: Boolean, value: false },
  },
  data: { statusBarHeight: 20 },
  lifetimes: {
    attached() {
      const app = getApp();
      this.setData({ statusBarHeight: (app && app.globalData.statusBarHeight) || 20 });
    },
  },
  methods: {
    onBack() {
      wx.navigateBack({ delta: 1, fail: () => {} });
    },
  },
});
