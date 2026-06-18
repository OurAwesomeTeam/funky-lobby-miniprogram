const data = require('../../../utils/data.js');
const myEvents = require('../../../utils/myEvents.js');
const overlayRouter = require('../../../utils/overlay-router.js');
const eventsStore = require('../../../utils/events-store.js').getSharedEventsStore();

// Converted from a Page to a Component: one of the views hosted by
// pages/home/home, toggled with `hidden`. profile is shared by both the user
// and admin tab sets, so it is always mounted.
//
// 身份恒由 OpenID 确定(ADR 0001):头部资料是 users 记录上的展示资料(报名时
// 填写的昵称/头像),没有就显示占位,不存在登录/退出。
Component({
  options: { styleIsolation: 'apply-shared' },
  data: {
    user: data.USER,
    statsLoading: false,
  },

  methods: {
    // Called by the host when this view becomes visible. Identity is read once
    // whoami has settled (so the header does not flash a placeholder on a cold
    // start straight to this tab); event stats render from the shared store's
    // cache and revalidate silently in the background.
    // 宿主在 overlay 关闭后会不配对地再次 activate,所以引用计数只在状态翻转时增减。
    activate() {
      this._active = true;
      if (!this._storeActive) {
        this._storeActive = true;
        eventsStore.activate();
      } else {
        eventsStore.load();
      }
      if (!this._loaded) {
        this._loaded = true;
        const app = getApp();
        Promise.resolve(app && app.ready).then(() => this.refresh());
        return;
      }
      // Re-read identity on every (re)activation, not just the first: a profile
      // supplied/edited elsewhere this session (e.g. the registration card) must
      // show up here without an app restart. refresh() is diff-based, so an
      // unchanged identity does not re-render.
      this.refresh();
    },

    deactivate() {
      this._active = false;
      if (this._storeActive) {
        this._storeActive = false;
        eventsStore.deactivate();
      }
    },

    refresh() {
      const g = getApp().globalData.user;
      const nickName = (g && g.nickName) || '';
      const avatar = (g && g.avatar) || null;
      const initial = nickName
        ? ((g && g.initial) || nickName.slice(0, 1).toUpperCase())
        : data.USER.initial;

      // Patch identity fields via dot-paths so the avatar <image> / header don't
      // re-render on a plain tab return (which flashes).
      const patch = {};
      if (this.data.user.nickName !== nickName) patch['user.nickName'] = nickName;
      if (this.data.user.avatar !== avatar) patch['user.avatar'] = avatar;
      if (this.data.user.initial !== initial) patch['user.initial'] = initial;
      if (!this.data.user.upcoming && !this.data.user.past) patch.statsLoading = true;
      if (Object.keys(patch).length) this.setData(patch);

      // Loading is driven by activate()/the store subscription; refresh() only
      // mirrors identity + current stats, so it can run on every activation.
      this.applyEventStats(eventsStore.snapshot());
    },

    // 活动数(即将到来/过往)从共享 store 的快照派生;store 每次变更经 subscribe
    // 推回,这里只做纯计算 + diff 后的 setData。
    applyEventStats(snap) {
      if (!snap.loaded) {
        if (!this.data.statsLoading) this.setData({ statsLoading: true });
        return;
      }
      const split = myEvents.split(myEvents.merge(snap.mine, snap.favEvents));
      const patch = {};
      if (this.data.user.upcoming !== split.upcoming.length) patch['user.upcoming'] = split.upcoming.length;
      if (this.data.user.past !== split.past.length) patch['user.past'] = split.past.length;
      if (this.data.statsLoading) patch.statsLoading = false;
      if (Object.keys(patch).length) this.setData(patch);
    },

    goMyEvents() { overlayRouter.open('/pages/my-events/my-events?view=upcoming'); },
    goPastEvents() { overlayRouter.open('/pages/my-events/my-events?view=past'); },
  },

  lifetimes: {
    attached() {
      this._unsubscribe = eventsStore.subscribe((snap) => this.applyEventStats(snap));
    },
    detached() {
      this.deactivate();
      if (this._unsubscribe) {
        this._unsubscribe();
        this._unsubscribe = null;
      }
    },
  },
});
