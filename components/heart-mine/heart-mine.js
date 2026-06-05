// "我的心动" two-tab panel (我的资料 / 互相心动). Shared by the standalone
// my-heart page and the swipe-up sheet on the heart Lobby, so the markup and
// data-loading logic live in one place.
const api = require('../../utils/api.js');
const store = require('../../utils/store.js');
const auth = require('../../utils/auth.js');
const overlayRouter = require('../../utils/overlay-router.js');
const heartDetail = require('../../utils/heart-detail.js');
const heartProfileEvents = require('../../utils/heart-profile-events.js');
const realtime = require('../../utils/realtime.js');

function normalizeTab(tab) { return tab === 'results' ? 'results' : 'profile'; }
function signedOutState() {
  return {
    loading: false,
    hasProfile: false,
    me: null,
    stats: { receivedLikeCount: 0, matchCount: 0 },
    matches: [],
    genderLabel: '—',
    genderMark: '',
    anonFresh: 0,
    anonFirst: true,
    anonShow: false,
  };
}

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    // Initial tab to open on first render.
    initTab: {
      type: String,
      value: 'profile',
      observer(value) {
        this.setData({ tab: normalizeTab(value) });
      },
    },
    // When true (the standalone page) the panel loads on attach and on every
    // page show. When false (the Lobby sheet) the host triggers reload() lazily.
    auto: { type: Boolean, value: true },
  },
  data: {
    tab: 'profile', loading: true, hasProfile: false, me: null,
    stats: { receivedLikeCount: 0, matchCount: 0 }, matches: [],
    genderLabel: '—', genderMark: '',
    anonFresh: 0, anonFirst: true, anonShow: false,
  },

  lifetimes: {
    attached() {
      this.setData({ tab: normalizeTab(this.data.initTab) });
    },

    detached() {
      this.stopMyHeartProfileWatch();
    },
  },

  pageLifetimes: {
    // Fires on the host page's first show and every return. Auto hosts (the
    // standalone page) always refresh; the Lobby sheet only refreshes once it
    // has been opened at least once.
    show() { if (this.data.auto || this._everLoaded) this.reload(); },
    hide() { this.stopMyHeartProfileWatch(); },
  },

  methods: {
    // Public: (re)load profile, stats and matches. Called by the host sheet when
    // it opens, and automatically by the standalone page.
    reload() {
      this._everLoaded = true;
      this.load();
    },

    load() {
      const seq = (this._loadSeq || 0) + 1;
      this._loadSeq = seq;
      if (!auth.isLoggedIn()) {
        this.stopMyHeartProfileWatch();
        this.setData(signedOutState());
        return;
      }
      this.startMyHeartProfileWatch();
      this.setData({ loading: true });
      api.myHeartProfile().then((doc) => {
        if (this._loadSeq !== seq || !auth.isLoggedIn()) return;
        if (!doc) { this.setData({ hasProfile: false, me: null, loading: false }); return; }
        const me = heartDetail.decorateProfile(doc);
        this.setData({
          hasProfile: true, me,
          genderLabel: me.genderLabel || '—', genderMark: me.genderMark || '',
          loading: false,
        });
      }).catch(() => {
        if (this._loadSeq === seq) this.setData({ loading: false });
      });

      Promise.all([
        api.heartReceivedCount().catch(() => ({ receivedLikeCount: 0, matchCount: 0 })),
        api.myMatches().catch(() => []),
      ]).then(([s, list]) => {
        if (this._loadSeq !== seq || !auth.isLoggedIn()) return;
        const matches = list || [];
        this.setData({
          stats: Object.assign({}, s || { receivedLikeCount: 0 }, { matchCount: matches.length }),
          matches,
        });
        this.computeAnon();
      });
    },

    computeAnon() {
      const total = this.data.stats.receivedLikeCount;
      const seen = store.getAnonSeen();
      const fresh = Math.max(0, total - seen);
      this.setData({ anonShow: total > 0 && fresh > 0, anonFresh: fresh, anonFirst: seen === 0 });
    },

    switchTab(e) { this.setData({ tab: e.currentTarget.dataset.tab }); },
    goEdit() { overlayRouter.open('/pages/heart-edit/heart-edit'); },
    openMatch(e) {
      const id = e.currentTarget.dataset.id;
      if (!id) return;
      overlayRouter.open('/pages/candidate/candidate?id=' + encodeURIComponent(id) + '&matched=1');
    },

    removeProfile() {
      wx.showModal({
        title: '删除资料', content: '确定删除心动资料？会清空你的心动结果。',
        confirmText: '删除', confirmColor: '#d9534f',
        success: (r) => {
          if (!r.confirm) return;
          wx.showLoading({ title: '删除中', mask: true });
          api.deleteHeartProfile()
            .then(() => { heartProfileEvents.markChanged(); wx.hideLoading(); this.load(); })
            .catch((e) => { wx.hideLoading(); wx.showToast({ title: (e && e.msg) || '删除失败', icon: 'none' }); });
        },
      });
    },

    dismissAnon() {
      store.setAnonSeen(this.data.stats.receivedLikeCount);
      this.setData({ anonShow: false });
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
        onRefresh: () => this.load(),
        onError: () => this.stopMyHeartProfileWatch(),
      });
    },

    stopMyHeartProfileWatch() {
      if (this._heartProfileWatcher && this._heartProfileWatcher.close) this._heartProfileWatcher.close();
      this._heartProfileWatcher = null;
      this._heartProfileWatchOpenid = null;
    },
  },
});
