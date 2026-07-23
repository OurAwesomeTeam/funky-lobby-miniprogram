// Single-page host for the 5 bottom-tab views.
//
// Why this exists: switching the bottom tab used to flash when returning to an
// already-visited tab, because wx.switchTab re-shows that tab page's webview
// (black background flashes, custom-tabbar icons re-decode) before the cached
// content re-composites. Here all five tab views live as child components in
// ONE page and are toggled with `hidden` (never unmounted), so switching — even
// back to a visited tab — is a pure setData with no webview re-show and no flash.
//
const USER_VIEWS = ['discover', 'heart', 'profile'];
const ADMIN_VIEWS = ['admin', 'admin-heart', 'profile'];
const ADMIN_ONLY_VIEWS = ['admin', 'admin-heart'];
const ALL_VIEWS = ['discover', 'heart', 'profile', 'admin', 'admin-heart'];
const store = require('../../utils/store.js');
const session = require('../../utils/session.js');
const overlayRouter = require('../../utils/overlay-router.js');
// App 级庆祝层 store:home 全程挂载,激活它让"对方回赞"的检测在任何界面都常驻。
const matchStore = require('../../utils/heart-match-store.js').getSharedHeartMatchStore();
// App 级约会邀约 store:home 挂载后执行每次启动一次的邀约检查(决议 10,拉取式)。
const inviteStore = require('../../utils/date-invite-store.js').getSharedDateInviteStore();
const OVERLAY_DURATION = 260;
// 左缘右滑返回:松手时向右拖动达到该距离(px)才提交返回,否则回弹。
const OVERLAY_EDGE_COMMIT_PX = 70;

Page({
  data: {
    view: 'discover',
    admin: false,
    overlayStack: [],
    // 左缘右滑返回的拖动状态,只作用于栈顶 overlay(见 onOverlayEdgeTouch*)。
    overlayEdgeX: 0,
    overlayEdgeDragging: false,
  },

  onLoad(query) {
    const requestedMode = query && query.mode;
    let view = query && query.view;
    if (requestedMode === store.APP_MODE_ADMIN || requestedMode === store.APP_MODE_USER) {
      store.setAppMode(requestedMode);
    } else if (ADMIN_ONLY_VIEWS.indexOf(view) !== -1) {
      store.setAppMode(store.APP_MODE_ADMIN);
    }
    this._requestedView = view;
    this.syncAccessView();
  },

  syncAccessView() {
    let view = this._requestedView || this.data.view;
    const admin = store.getAppMode() === store.APP_MODE_ADMIN && session.isAdmin();
    const set = admin ? ALL_VIEWS : USER_VIEWS;
    if (!view || set.indexOf(view) === -1) view = set[0];
    // One setData so the very first render already has the correct `hidden`
    // flags — there is never a frame where every view is visible.
    this.setData({ admin, view });
  },

  // Activate the initial view in onReady (not the first onShow): onShow fires
  // before child components are attached, so selectComponent would miss them.
  onReady() {
    this._ready = true;
    const app = getApp();
    Promise.resolve(app && app.ready).then(() => {
      this.syncAccessView();
      this.activateCurrent();
      // openid 就绪后激活 app 级庆祝层检测(attitudes watch 全程常驻)。
      this.activateMatchStore();
      // 启动检查(每次启动一次,app.bootstrap 重置):待回应邀约弹 respond、
      // 已确认未看过弹约成页,多条改开邀请列表(决议 10)。
      inviteStore.launchCheck();
    });
  },

  onShow() {
    // Re-show after returning from a pushed sub-page. onReady handled the very
    // first activation, so only re-activate on subsequent shows.
    if (this._ready) {
      this.syncAccessView();
      this.activateCurrent();
      this.activateMatchStore();
      inviteStore.launchCheck();
    }
  },

  onHide() {
    this.deactivateCurrent();
    this.deactivateMatchStore();
  },

  onUnload() {
    this.deactivateMatchStore();
  },

  // 庆祝层 store 引用计数:与 view 激活去重一样,onShow 可能多次触发,自记一位
  // 防重复增计数。
  activateMatchStore() {
    if (this._matchActive) return;
    this._matchActive = true;
    matchStore.activate();
  },
  deactivateMatchStore() {
    if (!this._matchActive) return;
    this._matchActive = false;
    matchStore.deactivate();
  },

  // The core fix: target view is already mounted + composited (just `hidden`),
  // so this is a pure setData — no navigation, no webview re-show, no flash.
  switchView(e) {
    const id = (e && e.detail && e.detail.id) || e;
    if (!id || id === this.data.view) return;
    this.deactivateCurrent();
    this._requestedView = id;
    this.syncAccessView();
    this.activateCurrent();
  },

  activateCurrent() {
    const el = this.selectComponent('#view-' + this.data.view);
    if (el && el.activate) el.activate();
  },

  deactivateCurrent() {
    const el = this.selectComponent('#view-' + this.data.view);
    if (el && el.deactivate) el.deactivate();
  },

  buildOverlay(url) {
    const parsed = overlayRouter.parseUrl(url);
    if (!overlayRouter.isOverlayRoute(parsed.route)) return null;
    return {
      key: parsed.route + '?' + Date.now() + ':' + Math.random(),
      route: parsed.route,
      query: parsed.query,
      entering: true,
      closing: false,
      active: false,
      zIndex: 500 + this.data.overlayStack.length,
    };
  },

  openOverlayUrl(url) {
    const item = this.buildOverlay(url);
    if (!item) return false;
    this.setData({ overlayStack: this.reindexOverlays(this.data.overlayStack.concat(item)) }, () => {
      setTimeout(() => this.setOverlayEntering(item.key, false), 20);
    });
    return true;
  },

  replaceOverlayUrl(url) {
    const item = this.buildOverlay(url);
    if (!item) return false;
    const stack = this.data.overlayStack.slice();
    if (stack.length) stack[stack.length - 1] = Object.assign(item, { entering: false });
    else stack.push(Object.assign(item, { entering: false }));
    this.setData({ overlayStack: this.reindexOverlays(stack) });
    return true;
  },

  replaceAllOverlayUrl(url) {
    const item = this.buildOverlay(url);
    if (!item) return false;
    this.setData({ overlayStack: this.reindexOverlays([Object.assign(item, { entering: false })]) });
    return true;
  },

  closeTopOverlay(options) {
    const stack = this.data.overlayStack.slice();
    if (!stack.length) return false;
    const top = stack[stack.length - 1];
    if (options && options.immediate) {
      stack.pop();
      this.setData({ overlayStack: this.reindexOverlays(stack) }, () => this.activateCurrent());
      return true;
    }
    top.closing = true;
    this.setData({ overlayStack: this.reindexOverlays(stack) });
    setTimeout(() => {
      const current = this.data.overlayStack.filter((item) => item.key !== top.key);
      this.setData({ overlayStack: this.reindexOverlays(current) }, () => this.activateCurrent());
    }, OVERLAY_DURATION);
    return true;
  },

  closeAllOverlays(options) {
    const next = options && options.view;
    if (next) this.switchView(next);
    this.setData({ overlayStack: [] }, () => this.activateCurrent());
  },

  // ── 左缘右滑返回(对所有 overlay 路由通用) ──
  // 触摸条只挂在栈顶 overlay 上(见 wxml),拖动时容器跟随手指;松手达到
  // OVERLAY_EDGE_COMMIT_PX 即提交返回:页面组件可定义 onOverlaySwipeBack
  // 覆盖提交动作(如 candidate 已 Match 时回点赞页),默认弹栈回上一层。
  topOverlayComponent() {
    const comps = this.selectAllComponents('.fl-overlay-host') || [];
    return comps.length ? comps[comps.length - 1] : null;
  },

  onOverlayEdgeTouchStart(e) {
    const t = e.touches && e.touches[0];
    if (!t) return;
    this._overlayEdgeStartX = t.clientX;
    this.setData({ overlayEdgeDragging: true, overlayEdgeX: 0 });
  },

  onOverlayEdgeTouchMove(e) {
    if (this._overlayEdgeStartX == null) return;
    const t = e.touches && e.touches[0];
    if (!t) return;
    this.setData({ overlayEdgeX: Math.max(0, t.clientX - this._overlayEdgeStartX) });
  },

  onOverlayEdgeTouchEnd(e) {
    if (this._overlayEdgeStartX == null) return;
    const t = e.changedTouches && e.changedTouches[0];
    const dx = t ? t.clientX - this._overlayEdgeStartX : 0;
    this._overlayEdgeStartX = null;
    // 撤掉内联 transform:回弹靠 260ms 过渡;提交后 --closing 的
    // translateX(100%) 才能接管滑出动画(内联值会盖过 class)。
    this.setData({ overlayEdgeDragging: false, overlayEdgeX: 0 });
    if (dx < OVERLAY_EDGE_COMMIT_PX) return;
    const comp = this.topOverlayComponent();
    if (comp && comp.onOverlaySwipeBack) comp.onOverlaySwipeBack();
    else this.closeTopOverlay({});
  },

  setOverlayEntering(key, entering) {
    const stack = this.data.overlayStack.map((item) => (
      item.key === key ? Object.assign({}, item, { entering }) : item
    ));
    this.setData({ overlayStack: stack });
  },

  reindexOverlays(stack) {
    const len = (stack || []).length;
    return (stack || []).map((item, index) => Object.assign({}, item, {
      active: index === len - 1 && !item.closing,
      zIndex: 500 + index,
    }));
  },
});
