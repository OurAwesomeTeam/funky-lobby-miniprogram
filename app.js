// Funky Lobby Event App — WeChat mini program
// Recreates the "Funky Lobby Event App" design (black + yellow, Enzia display).
const store = require('./utils/store.js');
const cloud = require('./utils/cloud.js');
const session = require('./utils/session.js');
const heartPrefetch = require('./utils/heart-prefetch.js');

App({
  globalData: {
    statusBarHeight: 20,
    menuButtonRect: null,
    menuRightInset: 22,
    safeAreaBottomInset: 0,
    isAdmin: false,
    appMode: 'user',
    cloudReady: false, // true once cloud is configured and openid was resolved
    openid: null,
    role: 'user',
    user: null,
    sessionVersion: 0,
  },

  onLaunch() {
    // System metrics for the custom navigation / status bar spacer.
    try {
      Object.assign(this.globalData, this.getDisplayMetrics());
    } catch (e) {}

    // Restore persisted session flags for fast first paint.
    this.globalData.appMode = store.getAppMode();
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

  // Resolve openid + role from the cloud `whoami` action (identity resolution,
  // not a login — see ADR 0001). Stores a promise on the app instance so pages
  // can `await getApp().ready` before reading cloud data.
  bootstrap() {
    // 每次启动重置约会邀约的启动检查(决议 10 的"下次打开小程序再弹"语义;
    // e2e 的"重新打开小程序"步骤也经 bootstrap 触发下一轮检查)。
    // 「打开小程序」按冷启动(onLaunch → bootstrap)口径实现:热启动(切后台返回、
    // 最近使用列表重开)不重置、不重弹——否则每次切回前台都弹一次待回应邀约,
    // 打扰远大于触达收益。审查曾标记此取舍,如产品要求热启动也重弹,在 App.onShow
    // 里补一次 resetLaunchCheck 即可。
    require('./utils/date-invite-store.js').getSharedDateInviteStore().resetLaunchCheck();
    if (!cloud.available()) {
      session.clearIdentity();
      this.ready = Promise.resolve(null);
      return this.ready;
    }
    // Optimistic prefill from the last whoami's persisted role, so role-gated
    // UI shows without waiting on the (possibly cold) api function round trip.
    session.hydrateRoleHint();
    this.ready = cloud
      .callFn('whoami', {})
      .then((res) => {
        session.applyServerUser(res);
        return res;
      })
      .catch(() => {
        // Cloud configured but login failed — pages that need cloud data will
        // show their own error states.
        session.clearIdentity();
        return null;
      });
    // openid 就绪后,后台预取心动模块首屏数据(划卡候选 + 点赞关系),让用户切到
    // 心动模块时直接命中缓存、同步渲染。独立挂在 ready 之后、不接回 this.ready,
    // 不让首页等待预取;预取失败由其内部静默处理,不影响启动。
    this.ready.then((res) => {
      if (res && res.openid) heartPrefetch.prefetchHeartData();
    });
    return this.ready;
  },

  loadFonts() {
    const weights = ['300', '400', '500', '600', '700', '800'];
    const enzia = this.getPackagedFontSource(['fonts/enzia-light.otf', '/fonts/enzia-light.otf']);
    if (enzia) this.registerFontFace('Enzia', enzia, weights);
    // 中文:本地子集思源黑体(Noto Sans SC subset),与设计稿用同一份 woff
    // 中文:思源黑体(Noto Sans SC)子集,经 jsDelivr CDN 加载。
    // base64 对中文字体不生效(实测),只能用网络 URL;源仓库 github.com/chengdagong/funky-lobby-fonts(OFL)。
    const han = 'url("https://cdn.jsdelivr.net/gh/chengdagong/funky-lobby-fonts@main/NotoSCSubset.ttf")';
    if (han) this.registerFontFace('NotoSCSubset', han, weights);
  },

  registerFontFace(family, source, weights) {
    weights.forEach((weight) => {
      try {
        wx.loadFontFace({
          global: true,
          family,
          source,
          desc: { style: 'normal', weight },
          scopes: ['webview', 'native'],
          success: () => {},
          fail: () => {},
        });
      } catch (e) {}
    });
  },

  getPackagedFontSource(paths, format) {
    if (!wx.getFileSystemManager) return '';
    const fs = wx.getFileSystemManager();
    const mime = format === 'woff' ? 'font/woff' : (format === 'ttf' ? 'font/ttf' : 'font/otf');
    for (let i = 0; i < paths.length; i += 1) {
      try {
        const data = fs.readFileSync(paths[i], 'base64');
        if (data) return `url("data:${mime};charset=utf-8;base64,${data}")`;
      } catch (e) {}
    }
    return '';
  },
});
