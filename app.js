// Funky Lobby Event App — WeChat mini program
// Recreates the "Funky Lobby Event App" design (black + yellow, Monoton display).
const store = require('./utils/store.js');
const cloud = require('./utils/cloud.js');

App({
  globalData: {
    statusBarHeight: 20,
    isAdmin: false,
    onboarded: false,
    cloudReady: false, // true once cloud is configured AND login succeeded
    openid: null,
    user: null,
  },

  onLaunch() {
    // System metrics for the custom navigation / status bar spacer.
    try {
      const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      this.globalData.statusBarHeight = win.statusBarHeight || 20;
    } catch (e) {}

    // Restore persisted session flags (used as fallback / fast first paint).
    this.globalData.isAdmin = store.getAdmin();
    this.globalData.onboarded = store.getOnboarded();
    store.hydrate();

    // Establish the cloud session. In LOCAL mode (env not set) this is a no-op
    // and the app keeps using seed data + local flags.
    this.bootstrap();

    // Display + body webfonts (Monoton is core to the look; falls back gracefully).
    this.loadFonts();
  },

  // Resolve openid + role from the cloud `login` function. Stores a promise on
  // globalData so pages can `await getApp().ready` before reading cloud data.
  bootstrap() {
    if (!cloud.available()) {
      this.globalData.cloudReady = false;
      this.ready = Promise.resolve(null);
      return;
    }
    this.ready = cloud
      .callFn('login', {})
      .then((res) => {
        this.globalData.cloudReady = true;
        this.globalData.openid = res.openid;
        this.globalData.user = res;
        this.globalData.isAdmin = res.role === 'admin';
        this.globalData.onboarded = !!res.onboarded;
        store.setAdmin(res.role === 'admin');
        store.setOnboarded(!!res.onboarded);
        return res;
      })
      .catch(() => {
        // Cloud configured but login failed — degrade to local flags.
        this.globalData.cloudReady = false;
        return null;
      });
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
