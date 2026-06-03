const USER_TABS = [
  { id: 'discover', icon: 'compass', size: 24, path: '/pages/discover/discover' },
  { id: 'heart', icon: 'heart-filled', size: 22, path: '/pages/heart/heart' },
  { id: 'profile', icon: 'user', size: 24, path: '/pages/profile/profile' },
];

const ADMIN_TABS = [
  { id: 'admin', icon: 'tool', size: 24, path: '/pages/admin/admin' },
  { id: 'admin-heart', icon: 'heart-filled', size: 22, path: '/pages/admin-heart/admin-heart' },
  { id: 'profile', icon: 'user', size: 24, path: '/pages/profile/profile' },
];

const ROUTE_META = {
  'pages/discover/discover': { active: 'discover', admin: false },
  'pages/heart/heart': { active: 'heart', admin: false },
  'pages/profile/profile': { active: 'profile', admin: false },
  'pages/admin/admin': { active: 'admin', admin: true },
  'pages/admin-heart/admin-heart': { active: 'admin-heart', admin: true },
};

function currentRoute() {
  const pages = getCurrentPages();
  const page = pages[pages.length - 1];
  return page && page.route;
}

Component({
  data: {
    active: 'discover',
    items: USER_TABS,
  },
  lifetimes: {
    attached() { this.syncToRoute(); },
  },
  pageLifetimes: {
    show() { this.syncToRoute(); },
  },
  methods: {
    syncToRoute(route) {
      const meta = ROUTE_META[route || currentRoute()] || ROUTE_META['pages/discover/discover'];
      this.setData({
        active: meta.active,
        items: meta.admin ? ADMIN_TABS : USER_TABS,
      });
    },

    onTap(e) {
      const path = e.currentTarget.dataset.path;
      const id = e.currentTarget.dataset.id;
      if (!path || id === this.data.active) return;
      wx.switchTab({ url: path });
    },
  },
});
