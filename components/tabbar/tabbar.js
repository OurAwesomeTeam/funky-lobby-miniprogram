// `id` doubles as the host view key (see pages/home/home). Tapping a tab routes
// by id through utils/router.js — there are no per-tab page paths anymore.
const USER_TABS = [
  { id: 'discover', icon: 'compass', size: 24 },
  { id: 'heart', icon: 'heart-filled', size: 22 },
  { id: 'profile', icon: 'user', size: 24 },
];
const ADMIN_TABS = [
  { id: 'admin', icon: 'tool', size: 24 },
  { id: 'admin-heart', icon: 'heart-filled', size: 22 },
  { id: 'profile', icon: 'user', size: 24 },
];
const store = require('../../utils/store.js');

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    active: { type: String, value: 'discover' },
    admin: { type: Boolean, value: false },
  },
  data: { items: USER_TABS },
  observers: {
    admin() { this.syncItems(); },
  },
  lifetimes: {
    attached() { this.syncItems(); },
  },
  methods: {
    syncItems() {
      const admin = this.data.admin || store.getAppMode() === store.APP_MODE_ADMIN;
      this.setData({ items: admin ? ADMIN_TABS : USER_TABS });
    },
    // Tab switching no longer navigates between pages — the 5 tab views live in
    // one host page (pages/home/home) and are toggled in place, which is what
    // removes the switch-back flash. router.goTab handles every case uniformly
    // (host on top → switch in place; host below → navigateBack to it; no host
    // → reLaunch), so this works the same whether the bar is on the host or on
    // a pushed sub-page, with no per-page wiring.
    onTap(e) {
      const id = e.currentTarget.dataset.id;
      if (!id) return;
      // Do NOT short-circuit on this bar's own `active` prop: if that prop ever
      // lags the host's real current view, comparing against it would swallow a
      // legitimate tab tap (e.g. tapping 管理 from 我的 doing nothing). Always
      // route by id and let the host's switchView (which holds the authoritative
      // view) decide whether it is actually a no-op.
      require('../../utils/router.js').goTab(id);
    },
  },
});
