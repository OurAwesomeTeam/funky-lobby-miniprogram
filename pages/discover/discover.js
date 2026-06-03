const api = require('../../utils/api.js');
const auth = require('../../utils/auth.js');
const tabbar = require('../../utils/tabbar.js');

function errorText(e) {
  return (e && (e.msg || e.errMsg || e.message)) || '加载失败';
}

Page({
  data: { filters: ['全部'], filter: '全部', visible: [], venue: null, error: '' },

  onShow() { tabbar.sync(this); this.load(); },

  load() {
    this.setData({ error: '', visible: [] });
    const eventsReq = api.listEvents({ status: 'published' });
    const regsReq = auth.isLoggedIn() ? api.listMyEvents().catch(() => []) : Promise.resolve([]);
    const favsReq = api.listFavorites().catch((e) => {
      console.warn('[discover] favoriteList failed', e);
      return [];
    });
    const venueReq = api.getVenueSettings();
    Promise.all([eventsReq, regsReq, favsReq, venueReq])
      .then(([events, regs, favs, venue]) => {
        const regIds = (regs || []).map((e) => e.id);
        favs = favs || [];
        this.events = (events || []).map((e) => Object.assign({}, e, {
          registered: regIds.indexOf(e.id) !== -1,
          isFav: favs.indexOf(e.id) !== -1,
        }));
        this.setData({ venue, filters: this.buildFilters(this.events) });
        this.refresh();
      })
      .catch((e) => {
        console.warn('[discover] load failed', e);
        this.setData({ error: errorText(e) });
      });
  },

  buildFilters(events) {
    const seen = {};
    const filters = ['全部'];
    (events || []).forEach((e) => {
      const vals = [e.category].concat(e.tags || []);
      vals.forEach((v) => {
        if (!v || seen[v]) return;
        seen[v] = true;
        filters.push(v);
      });
    });
    return filters;
  },

  refresh() {
    const events = this.events || [];
    const bucket = (e) => (e.registered ? 0 : (e.isFav ? 1 : 2));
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

  onFavoriteChange(e) {
    const id = e.detail.id;
    const isFav = !!e.detail.isFav;
    this.events = (this.events || []).map((ev) => (
      ev.id === id ? Object.assign({}, ev, { isFav }) : ev
    ));
    this.refresh();
  },
});
