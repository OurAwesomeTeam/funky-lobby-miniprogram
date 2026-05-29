const data = require('../../utils/data.js');
const store = require('../../utils/store.js');

Page({
  data: { filters: data.FILTERS, filter: '全部', visible: [] },

  onShow() { this.refresh(); },

  refresh() {
    const favs = store.getFavorites();
    const bucket = (e) => (e.registered ? 0 : (favs.indexOf(e.id) !== -1 ? 1 : 2));
    const sorted = data.EVENTS
      .filter((e) => !e.draft)
      .slice()
      .sort((a, b) => {
        const ab = bucket(a), bb = bucket(b);
        if (ab !== bb) return ab - bb;
        return (a.date || '').localeCompare(b.date || '');
      });
    const f = this.data.filter;
    const visible = f === '全部'
      ? sorted
      : sorted.filter((e) => (e.tags || []).indexOf(f) !== -1 || e.category === f);
    this.setData({ visible });
  },

  setFilter(e) {
    this.setData({ filter: e.currentTarget.dataset.f }, () => this.refresh());
  },
});
