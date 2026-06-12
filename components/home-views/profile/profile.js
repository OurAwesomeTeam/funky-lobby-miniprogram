const data = require('../../../utils/data.js');
const auth = require('../../../utils/auth.js');
const api = require('../../../utils/api.js');
const myEvents = require('../../../utils/myEvents.js');
const overlayRouter = require('../../../utils/overlay-router.js');
const session = require('../../../utils/session.js');
const eventsStore = require('../../../utils/events-store.js').getSharedEventsStore();

// Converted from a Page to a Component: one of the views hosted by
// pages/home/home, toggled with `hidden`. profile is shared by both the user
// and admin tab sets, so it is always mounted.
Component({
  options: { styleIsolation: 'apply-shared' },
  data: {
    user: data.USER,
    loggedIn: false,
    statsLoading: false,
  },

  methods: {
    // Called by the host when this view becomes visible. Identity refreshes only
    // the first time (login() / signOut() refresh directly); event stats render
    // from the shared store's cache and revalidate silently in the background.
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
        this.refresh();
        return;
      }
      this.applyEventStats(eventsStore.snapshot());
    },

    deactivate() {
      this._active = false;
      if (this._storeActive) {
        this._storeActive = false;
        eventsStore.deactivate();
      }
    },

    refresh() {
      const loggedIn = auth.isLoggedIn();
      const g = getApp().globalData.user;

      if (this.data.loggedIn !== loggedIn) {
        // Login state actually changed (login / logout) — rebuild the identity in
        // one shot. This is rare, so the re-render here is fine.
        const user = (loggedIn && g && g.nickName)
          ? Object.assign({}, data.USER, { nickName: g.nickName, avatar: g.avatar, initial: g.initial || (g.nickName || 'U').slice(0, 1).toUpperCase() })
          : Object.assign({}, data.USER);
        user.upcoming = loggedIn ? (this.data.user.upcoming || 0) : 0;
        user.past = loggedIn ? (this.data.user.past || 0) : 0;
        this.setData({
          loggedIn,
          user,
          statsLoading: loggedIn,
        });
      } else if (loggedIn && g && g.nickName) {
        // Same login state — only patch the identity fields that actually changed,
        // via dot-paths, so the avatar <image> / header don't re-render on a plain
        // tab return (which flashes). Event numbers are updated via paths below.
        const initial = g.initial || (g.nickName || 'U').slice(0, 1).toUpperCase();
        const patch = {};
        if (this.data.user.nickName !== g.nickName) patch['user.nickName'] = g.nickName;
        if (this.data.user.avatar !== g.avatar) patch['user.avatar'] = g.avatar;
        if (this.data.user.initial !== initial) patch['user.initial'] = initial;
        if (Object.keys(patch).length) this.setData(patch);
      }

      this.applyEventStats(eventsStore.snapshot());
      // 登录态刚变化(刚登录)时缓存里还没有本人的报名/收藏,促发一次静默重拉。
      if (loggedIn) eventsStore.load();
    },

    // 活动数(即将到来/过往)从共享 store 的快照派生;store 每次变更经 subscribe
    // 推回,这里只做纯计算 + diff 后的 setData。
    applyEventStats(snap) {
      if (!auth.isLoggedIn()) {
        if (this.data.user.upcoming || this.data.user.past || this.data.statsLoading) {
          this.setData({ 'user.upcoming': 0, 'user.past': 0, statsLoading: false });
        }
        return;
      }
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

    login() {
      auth.ensureLogin(this).then((ok) => { if (ok) this.refresh(); });
    },

    goMyEvents() { overlayRouter.open('/pages/my-events/my-events?view=upcoming'); },
    goPastEvents() { overlayRouter.open('/pages/my-events/my-events?view=past'); },
    signOut() {
      const finish = (res) => {
        if (res && res.openid) session.applyServerUser(res);
        session.clearLocalSession();
        // Role (admin) is baked into the host's tab set when the host loads, so a
        // plain refresh() would leave the admin tab bar showing. reLaunch the host
        // back to the welcome page, before anonymous browsing starts.
        wx.reLaunch({ url: '/pages/welcome/welcome' });
      };
      // 清掉共享缓存,下个身份不会看到上一个身份的报名/收藏。
      api.offboard().catch(() => null).then((res) => {
        eventsStore.reset();
        finish(res);
      });
    },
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
