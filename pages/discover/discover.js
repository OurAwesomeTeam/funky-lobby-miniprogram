const api = require('../../utils/api.js');
const data = require('../../utils/data.js');
const store = require('../../utils/store.js');
const auth = require('../../utils/auth.js');

Page({
  data: { filters: data.FILTERS, filter: '全部', visible: [], loading: true },

  onShow() { this.load(); },

  load() {
    const eventsReq = api.listEvents({ status: 'published' });
    const regsReq = auth.isLoggedIn() ? api.listMyEvents().catch(() => []) : Promise.resolve([]);
    Promise.all([eventsReq, regsReq])
      .then(([events, regs]) => {
        const regIds = (regs || []).map((e) => e.id);
        this.events = (events || []).map((e) => Object.assign({}, e, {
          registered: regIds.indexOf(e.id) !== -1,
        }));
        this.refresh();
        this.setData({ loading: false });
      })
      .catch(() => this.setData({ loading: false }));
  },

  refresh() {
    const favs = store.getFavorites();
    const events = this.events || [];
    const bucket = (e) => (e.registered ? 0 : (favs.indexOf(e.id) !== -1 ? 1 : 2));
    const sorted = events.slice().sort((a, b) => {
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
