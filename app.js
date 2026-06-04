// Funky Lobby Event App — WeChat mini program
// Recreates the "Funky Lobby Event App" design (black + yellow, Enzia display).
const store = require('./utils/store.js');
const cloud = require('./utils/cloud.js');

App({
  globalData: {
    statusBarHeight: 20,
    menuButtonRect: null,
    menuRightInset: 22,
    safeAreaBottomInset: 0,
    isAdmin: false,
    appMode: 'user',
    onboarded: false,
    cloudReady: false, // true once cloud is configured AND login succeeded
    openid: null,
    user: null,
  },

  onLaunch() {
    // System metrics for the custom navigation / status bar spacer.
    try {
      Object.assign(this.globalData, this.getDisplayMetrics());
    } catch (e) {}

    // Restore persisted session flags for fast first paint.
    this.globalData.isAdmin = store.getAdmin();
    this.globalData.appMode = store.getAppMode();
    this.globalData.onboarded = store.getOnboarded();
    store.hydrate();

    // Establish the cloud session. User-visible data requires cloud.
    this.bootstrap();

    // Display + body font. The packaged file is converted to a data URL so it
    // works in places where direct local font URLs do not.
    this.loadFonts();
  },

  getDisplayMetrics() {
    const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    const width = win.windowWidth || win.screenWidth || 0;
    let menuButtonRect = null;
    try {
      if (wx.getMenuButtonBoundingClientRect) {
        const rect = wx.getMenuButtonBoundingClientRect();
        if (rect && rect.left != null && rect.right != null) menuButtonRect = rect;
      }
    } catch (e) {}

    const menuRightInset = menuButtonRect && width
      ? Math.max(22, width - menuButtonRect.left + 8)
      : 22;
    const safeAreaBottomInset = win.safeArea && win.screenHeight
      ? Math.max(0, win.screenHeight - win.safeArea.bottom)
      : 0;

    return {
      statusBarHeight: win.statusBarHeight || 20,
      menuButtonRect,
      menuRightInset,
      safeAreaBottomInset,
    };
  },

  // Resolve openid + role from the cloud `login` function. Stores a promise on
  // globalData so pages can `await getApp().ready` before reading cloud data.
  bootstrap() {
    if (!cloud.available()) {
      this.globalData.cloudReady = false;
      this.ready = Promise.resolve(null);
      return this.ready;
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
        // Cloud configured but login failed — pages that need cloud data will
        // show their own error states.
        this.globalData.cloudReady = false;
        return null;
      });
    return this.ready;
  },

  loadFonts() {
    const source = this.getPackagedFontSource(['fonts/enzia-light.otf', '/fonts/enzia-light.otf']);
    if (!source) return;
    ['300', '400', '500', '600', '700', '800'].forEach((weight) => {
      try {
        wx.loadFontFace({
          global: true,
          family: 'Enzia',
          source,
          desc: { style: 'normal', weight },
          scopes: ['webview', 'native'],
          success: () => {},
          fail: () => {},
        });
      } catch (e) {}
    });
  },

  getPackagedFontSource(paths) {
    if (!wx.getFileSystemManager) return '';
    const fs = wx.getFileSystemManager();
    for (let i = 0; i < paths.length; i += 1) {
      try {
        const data = fs.readFileSync(paths[i], 'base64');
        if (data) return `url("data:font/otf;charset=utf-8;base64,${data}")`;
      } catch (e) {}
    }
    return '';
  },
});
