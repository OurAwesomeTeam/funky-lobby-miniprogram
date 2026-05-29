// Funky Lobby Event App — WeChat mini program
// Recreates the "Funky Lobby Event App" design (black + yellow, Monoton display).
const store = require('./utils/store.js');

App({
  globalData: {
    statusBarHeight: 20,
    isAdmin: false,
    onboarded: false,
  },

  onLaunch() {
    // System metrics for the custom navigation / status bar spacer.
    try {
      const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      this.globalData.statusBarHeight = win.statusBarHeight || 20;
    } catch (e) {}

    // Restore persisted session flags.
    this.globalData.isAdmin = store.getAdmin();
    this.globalData.onboarded = store.getOnboarded();
    store.hydrate();

    // Display + body webfonts (Monoton is core to the look; falls back gracefully).
    this.loadFonts();
  },

  loadFonts() {
    const fonts = [
      { family: 'Monoton', source: 'url("https://fonts.gstatic.com/s/monoton/v22/5h1aiZUrOngCibe4fkY.ttf")' },
      { family: 'Manrope', source: 'url("https://fonts.gstatic.com/s/manrope/v20/xn7_YHE41ni1AdIRqAuZuw1Bx9mbZk79FO_F.ttf")', desc: { weight: 700 } },
      { family: 'Manrope', source: 'url("https://fonts.gstatic.com/s/manrope/v20/xn7_YHE41ni1AdIRqAuZuw1Bx9mbZk4jE-_F.ttf")', desc: { weight: 400 } },
    ];
    fonts.forEach((f) => {
      try {
        wx.loadFontFace({
          global: true,
          family: f.family,
          source: f.source,
          desc: f.desc,
          scopes: ['webview', 'native'],
          success: () => {},
          fail: () => {},
        });
      } catch (e) {}
    });
  },
});
