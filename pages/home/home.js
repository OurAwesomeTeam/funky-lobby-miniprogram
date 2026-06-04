// Single-page host for the 5 bottom-tab views.
//
// Why this exists: switching the bottom tab used to flash when returning to an
// already-visited tab, because wx.switchTab re-shows that tab page's webview
// (black background flashes, custom-tabbar icons re-decode) before the cached
// content re-composites. Here all five tab views live as child components in
// ONE page and are toggled with `hidden` (never unmounted), so switching — even
// back to a visited tab — is a pure setData with no webview re-show and no flash.
//
// Sub-pages (detail/register/edit/...) stay as wx.navigateTo push pages.

const USER_VIEWS = ['discover', 'heart', 'profile'];
const ADMIN_VIEWS = ['admin', 'admin-heart', 'profile'];
const ALL_VIEWS = ['discover', 'heart', 'profile', 'admin', 'admin-heart'];
const store = require('../../utils/store.js');

Page({
  data: {
    view: 'discover',
    admin: false,
  },

  onLoad(query) {
    const requestedMode = query && query.mode;
    let view = query && query.view;
    if (requestedMode === store.APP_MODE_ADMIN || requestedMode === store.APP_MODE_USER) {
      store.setAppMode(requestedMode);
    } else if (ADMIN_VIEWS.indexOf(view) !== -1) {
      store.setAppMode(store.APP_MODE_ADMIN);
    }
    const admin = store.getAppMode() === store.APP_MODE_ADMIN;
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
    this.activateCurrent();
  },

  onShow() {
    // Re-show after returning from a pushed sub-page. onReady handled the very
    // first activation, so only re-activate on subsequent shows.
    if (this._ready) this.activateCurrent();
  },

  // The core fix: target view is already mounted + composited (just `hidden`),
  // so this is a pure setData — no navigation, no webview re-show, no flash.
  switchView(e) {
    const id = (e && e.detail && e.detail.id) || e;
    if (!id || id === this.data.view) return;
    this.setData({ view: id }, () => this.activateCurrent());
  },

  activateCurrent() {
    const el = this.selectComponent('#view-' + this.data.view);
    if (el && el.activate) el.activate();
  },
});
