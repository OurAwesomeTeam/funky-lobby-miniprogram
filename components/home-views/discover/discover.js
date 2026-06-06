const api = require('../../../utils/api.js');
const auth = require('../../../utils/auth.js');
const realtime = require('../../../utils/realtime.js');

function errorText(e) {
  return (e && (e.msg || e.errMsg || e.message)) || '加载失败';
}

function preloadImage(src) {
  if (!src || !wx.getImageInfo) return Promise.resolve();
  return new Promise((resolve) => {
    wx.getImageInfo({ src, complete: resolve });
  });
}

function preloadEventCovers(events) {
  const seen = {};
  const covers = [];
  (events || []).forEach((event) => {
    const cover = event && event.cover;
    if (!cover || seen[cover]) return;
    seen[cover] = true;
    covers.push(cover);
  });
  return Promise.all(covers.slice(0, 3).map(preloadImage));
}

// Converted from a Page to a Component: it is now one of the views hosted by
// pages/home/home and toggled with `hidden`. styleIsolation:apply-shared keeps
// the global .screen/.fl-* styles applying inside the component.
Component({
  options: { styleIsolation: 'apply-shared' },
  data: { filters: ['全部'], filter: '全部', visible: [], venue: null, error: '' },

  methods: {
    // Called by the host when this view becomes visible. Fetch only the first
    // time this view opens; switching back later does NOT re-fetch — a tab
    // return does no work, so it can't flash.
    activate() {
      this._active = true;
      if (!this._loaded) {
        this._loaded = true;
        this.load();
      }
      this.startEventsWatch();
    },

    deactivate() {
      this._active = false;
      this.stopEventsWatch();
    },

    load() {
      // Stale-while-revalidate: keep the currently-rendered cards on screen while
      // we refetch. Clearing `visible` here would unmount every card (and reload
      // their cover images), which flashes when switching back to this tab.
      this.setData({ error: '' });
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
          return preloadEventCovers(this.events).then(() => {
            this.setData({ venue, filters: this.buildFilters(this.events) });
            this.refresh();
          });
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

    startEventsWatch() {
      if (this._eventsWatcher) return;
      this._eventsWatcher = realtime.startCollectionWatch({
        collection: 'events',
        where: { status: 'published' },
        debounceMs: 350,
        onRefresh: () => {
          if (this._active) this.load();
        },
        onError: () => {
          this.stopEventsWatch();
        },
      });
    },

    stopEventsWatch() {
      if (this._eventsWatcher && this._eventsWatcher.close) {
        this._eventsWatcher.close();
      }
      this._eventsWatcher = null;
    },
  },

  lifetimes: {
    detached() {
      this.stopEventsWatch();
    },
  },
});
