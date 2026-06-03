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

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    active: { type: String, value: 'discover' },
    admin: { type: Boolean, value: false },
  },
  data: { items: USER_TABS },
  observers: {
    admin(v) { this.setData({ items: v ? ADMIN_TABS : USER_TABS }); },
  },
  lifetimes: {
    attached() { this.setData({ items: this.data.admin ? ADMIN_TABS : USER_TABS }); },
  },
  methods: {
    onTap(e) {
      const path = e.currentTarget.dataset.path;
      const id = e.currentTarget.dataset.id;
      if (id === this.data.active) return;
      wx.switchTab({ url: path });
    },
  },
});
