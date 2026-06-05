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
    matchCount: 0,
    loggedIn: false,
    statsLoading: false,
    hasHeartProfile: false,
    heartProfileChecked: false,
    heartProfileSummary: '',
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
      const refreshSeq = (this._refreshSeq || 0) + 1;
      this._refreshSeq = refreshSeq;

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
          matchCount: loggedIn ? this.data.matchCount : 0,
          hasHeartProfile: loggedIn ? this.data.hasHeartProfile : false,
          heartProfileChecked: !loggedIn,
          heartProfileSummary: loggedIn ? this.data.heartProfileSummary : '',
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
      if (loggedIn) {
        api.myHeartProfile()
          .then((profile) => {
            if (this._refreshSeq !== refreshSeq) return null;
            if (!profile) {
              this.setData({
                hasHeartProfile: false,
                heartProfileChecked: true,
                matchCount: 0,
                heartProfileSummary: '',
              });
              return null;
            }
            const summary = [
              profile.displayName,
              profile.displayAge || profile.ageRange,
              profile.displayCity || profile.city,
            ].filter(Boolean).join(' · ');
            this.setData({ hasHeartProfile: true, heartProfileChecked: true, heartProfileSummary: summary });
            return api.heartReceivedCount().catch(() => null);
          })
          .then((s) => {
            if (!s || this._refreshSeq !== refreshSeq || !this.data.hasHeartProfile) return;
            this.setData({ matchCount: s.matchCount || 0 });
          })
          .catch(() => {
            if (this._refreshSeq === refreshSeq) {
              this.setData({
                hasHeartProfile: false,
                heartProfileChecked: true,
                matchCount: 0,
                heartProfileSummary: '',
              });
            }
          });
      }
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

    goHeart() { overlayRouter.open('/pages/my-heart/my-heart?tab=results'); },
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
      api.logout().catch(() => null).then(finish);
    },

    startRealtimeWatches() {
      if (!auth.isLoggedIn()) {
        this.stopRealtimeWatches();
        return;
      }
      this.startEventsWatch();
      this.startMyHeartProfileWatch();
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

    startMyHeartProfileWatch() {
      const g = getApp().globalData || {};
      const openid = g.openid;
      if (!openid) {
        this.stopMyHeartProfileWatch();
        return;
      }
      if (this._heartProfileWatcher && this._heartProfileWatchOpenid === openid) return;
      this.stopMyHeartProfileWatch();
      this._heartProfileWatchOpenid = openid;
      this._heartProfileWatcher = realtime.startCollectionWatch({
        collection: 'heartProfiles',
        where: { _openid: openid },
        debounceMs: 350,
        onRefresh: () => {
          if (this._active) this.refresh();
        },
        onError: () => {
          this.stopMyHeartProfileWatch();
        },
      });
    },

    stopMyHeartProfileWatch() {
      if (this._heartProfileWatcher && this._heartProfileWatcher.close) this._heartProfileWatcher.close();
      this._heartProfileWatcher = null;
      this._heartProfileWatchOpenid = null;
    },

    stopRealtimeWatches() {
      this.stopEventsWatch();
      this.stopMyHeartProfileWatch();
    },
  },

  lifetimes: {
    detached() {
      this.stopRealtimeWatches();
    },
  },
});
