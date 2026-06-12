const eventsStore = require('../../../utils/events-store.js').getSharedEventsStore();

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
//
// 数据一律来自活动域共享 store(utils/events-store.js):activate 时先用缓存同步
// 渲染(stale-while-revalidate,切回本视图不闪),store 在后台静默重拉并经
// subscribe 推回最新快照;watch 出错的重试也由 store 统一处理。
Component({
  options: { styleIsolation: 'apply-shared' },
  data: { filters: ['全部'], filter: '全部', visible: [], venue: null, error: '' },

  lifetimes: {
    attached() {
      this._unsubscribe = eventsStore.subscribe((snap) => this.applySnapshot(snap));
    },
    detached() {
      this.deactivate();
      if (this._unsubscribe) {
        this._unsubscribe();
        this._unsubscribe = null;
      }
    },
  },

  methods: {
    // Called by the host when this view becomes visible. 宿主在 overlay 关闭后会
    // 不配对地再次 activate(无前置 deactivate),所以引用计数只在状态翻转时增减;
    // 重复 activate 退化为一次静默重拉(刚在 overlay 里报名/收藏过,要尽快校准)。
    activate() {
      if (!this._active) {
        this._active = true;
        eventsStore.activate();
      } else {
        eventsStore.load();
      }
      this.applySnapshot(eventsStore.snapshot());
    },

    deactivate() {
      if (!this._active) return;
      this._active = false;
      eventsStore.deactivate();
    },

    applySnapshot(snap) {
      const error = snap.loadError ? (snap.loadErrorMsg || '加载失败') : '';
      if (this.data.error !== error) this.setData({ error });
      if (!snap.loaded) return;
      const regIds = (snap.mine || []).map((e) => e.id);
      this.events = (snap.published || []).map((e) => Object.assign({}, e, {
        registered: regIds.indexOf(e.id) !== -1,
        isFav: snap.favIds.indexOf(String(e.id)) !== -1,
      }));
      // Stale-while-revalidate: keep the currently-rendered cards on screen while
      // the new list lands. Clearing `visible` first would unmount every card
      // (and reload their cover images), which flashes when switching back.
      preloadEventCovers(this.events).then(() => {
        this.setData({ venue: snap.venue, filters: this.buildFilters(this.events) });
        this.refresh();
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

    // 收藏切换就地写进共享缓存:本视图与"我的活动"/个人主页统计同步更新,
    // 不必等下一次网络重拉。
    onFavoriteChange(e) {
      eventsStore.markFavorite(e.detail.id, !!e.detail.isFav);
    },
  },
});
