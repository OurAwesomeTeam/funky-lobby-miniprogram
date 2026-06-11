const data = require('../../../utils/data.js');
const auth = require('../../../utils/auth.js');
const api = require('../../../utils/api.js');
const myEvents = require('../../../utils/myEvents.js');
const overlayRouter = require('../../../utils/overlay-router.js');
const session = require('../../../utils/session.js');
const realtime = require('../../../utils/realtime.js');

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
    // Called by the host when this view becomes visible. Fetch only the first
    // time; login() / signOut() refresh directly, so those still update; a plain
    // tab return does no work.
    activate() {
      this._active = true;
      if (!this._loaded) {
        this._loaded = true;
        this.refresh();
        return;
      }
      this.startRealtimeWatches();
    },

    deactivate() {
      this._active = false;
      this.stopRealtimeWatches();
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

      this.refreshEventStats(loggedIn);
      if (loggedIn) this.startRealtimeWatches();
      else this.stopRealtimeWatches();
    },

    refreshEventStats(loggedIn) {
      if (!loggedIn) {
        this.setData({ 'user.upcoming': 0, 'user.past': 0, statsLoading: false });
        return;
      }
      myEvents.loadMine().then((all) => {
        const split = myEvents.split(all);
        this.setData({
          'user.upcoming': split.upcoming.length,
          'user.past': split.past.length,
          statsLoading: false,
        });
      }).catch(() => this.setData({ statsLoading: false }));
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
      api.offboard().catch(() => null).then(finish);
    },

    startRealtimeWatches() {
      if (!auth.isLoggedIn()) {
        this.stopRealtimeWatches();
        return;
      }
      this.startEventsWatch();
    },

    startEventsWatch() {
      if (this._eventsWatcher) return;
      this._eventsWatcher = realtime.startCollectionWatch({
        collection: 'events',
        where: { status: 'published' },
        debounceMs: 350,
        onRefresh: () => {
          if (this._active) this.refreshEventStats(auth.isLoggedIn());
        },
        onError: () => {
          this.stopEventsWatch();
        },
      });
    },

    stopEventsWatch() {
      if (this._eventsWatcher && this._eventsWatcher.close) this._eventsWatcher.close();
      this._eventsWatcher = null;
    },

    stopRealtimeWatches() {
      this.stopEventsWatch();
    },
  },

  lifetimes: {
    detached() {
      this.stopRealtimeWatches();
    },
  },
});
