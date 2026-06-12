const auth = require('../../utils/auth.js');
const overlayRouter = require('../../utils/overlay-router.js');
const myEvents = require('../../utils/myEvents.js');
const eventsStore = require('../../utils/events-store.js').getSharedEventsStore();

const COPY = {
  upcoming: {
    caption: 'Incoming',
    title: '即将到来',
    eyebrow: '即将到来 · 已收藏 + 已报名',
    display: 'INCOMING',
    countSuffix: '个活动即将到来',
    emptyTitle: '这里还空着',
    emptyText: '去发现页收藏或报名感兴趣的活动。',
  },
  past: {
    caption: 'Past Events',
    title: '过往活动',
    eyebrow: '过往活动 · 已收藏 + 已报名',
    display: 'PAST EVENTS',
    countSuffix: '个过往活动',
    emptyTitle: '还没有过往活动',
    emptyText: '参加过的活动结束后会出现在这里。',
  },
};

// 数据一律来自活动域共享 store(utils/events-store.js):onShow 先用缓存同步渲染
// (再次打开本页不再闪 loading),store 在后台静默重拉并经 subscribe 推回最新快照。
module.exports = {
  data: {
    events: [],
    venue: null,
    loading: true,
    view: 'upcoming',
    isPastView: false,
    copy: COPY.upcoming,
  },

  onLoad(options) {
    const view = options && options.view === 'past' ? 'past' : 'upcoming';
    this.setData({ view, isPastView: view === 'past', copy: COPY[view] });
    // overlay 宿主在 query 变化时会对同一实例重跑 onLoad,先退掉旧订阅再订。
    if (this._unsubscribe) this._unsubscribe();
    this._unsubscribe = eventsStore.subscribe((snap) => this.applySnapshot(snap));
  },

  onShow() {
    if (!auth.isLoggedIn()) {
      this.deactivateStore();
      this.setData({ events: [], loading: false });
      return;
    }
    if (!this._storeActive) {
      this._storeActive = true;
      eventsStore.activate();
    } else {
      eventsStore.load();
    }
    this.applySnapshot(eventsStore.snapshot());
  },
  onHide() { this.deactivateStore(); },
  onUnload() {
    this.deactivateStore();
    if (this._unsubscribe) {
      this._unsubscribe();
      this._unsubscribe = null;
    }
  },

  deactivateStore() {
    if (!this._storeActive) return;
    this._storeActive = false;
    eventsStore.deactivate();
  },

  applySnapshot(snap) {
    if (!auth.isLoggedIn()) return;
    if (!snap.loaded) {
      if (!this.data.loading) this.setData({ loading: true });
      return;
    }
    const split = myEvents.split(myEvents.merge(snap.mine, snap.favEvents));
    this.setData({
      events: this.data.view === 'past' ? split.past : split.upcoming,
      venue: snap.venue,
      loading: false,
    });
  },

  goDiscover() { overlayRouter.toHomeView('discover'); },

  // 取消收藏就地写进共享缓存:未同时报名的行立即从列表消失,其他消费方
  // (发现页、个人主页统计)同步更新。
  onFavoriteChange(e) {
    const detail = e.detail || {};
    eventsStore.markFavorite(detail.id, !!detail.isFav);
  },
};
