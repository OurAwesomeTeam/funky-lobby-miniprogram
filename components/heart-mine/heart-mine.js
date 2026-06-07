// "我的心动" panel — shows EITHER the profile view (个人资料) OR the results
// view (点赞) depending on `initTab`. Shared by the standalone my-heart page and
// the swipe-up sheet on the heart Lobby, so the markup and data-loading logic
// live in one place. The results view has three flat categories (收到点赞 /
// 我的 Match / 赞过谁) switched locally via `cat`.
const api = require('../../utils/api.js');
const auth = require('../../utils/auth.js');
const overlayRouter = require('../../utils/overlay-router.js');
const heartDetail = require('../../utils/heart-detail.js');
const heartProfileEvents = require('../../utils/heart-profile-events.js');
const realtime = require('../../utils/realtime.js');

const LOCK_GRID_MAX = 12;

function normalizeTab(tab) { return tab === 'results' ? 'results' : 'profile'; }

function lockSlots(count) {
  const n = Math.max(0, Math.min(Number(count) || 0, LOCK_GRID_MAX));
  const slots = [];
  for (let i = 0; i < n; i += 1) slots.push(i);
  return slots;
}

function signedOutState() {
  return {
    loading: false,
    hasProfile: false,
    me: null,
    stats: { receivedLikeCount: 0, matchCount: 0 },
    matches: [],
    liked: [],
    lockSlots: [],
    genderLabel: '—',
    genderMark: '',
  };
}

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    // Initial tab to open on first render: 'profile' (个人资料) | 'results' (点赞).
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
    tab: 'profile', cat: 'match', loading: true, hasProfile: false, me: null,
    stats: { receivedLikeCount: 0, matchCount: 0 }, matches: [],
    liked: [], lockSlots: [],
    genderLabel: '—', genderMark: '',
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
        api.myLikes().catch(() => []),
      ]).then(([s, list, liked]) => {
        if (this._loadSeq !== seq || !auth.isLoggedIn()) return;
        const matches = list || [];
        const stats = Object.assign({}, s || { receivedLikeCount: 0 }, { matchCount: matches.length });
        this.setData({
          stats,
          matches,
          liked: liked || [],
          lockSlots: lockSlots(stats.receivedLikeCount),
        });
      });
    },

    switchCat(e) {
      const cat = e.currentTarget.dataset.cat;
      if (!cat || cat === this.data.cat) return;
      this.setData({ cat });
    },
    goEdit() { overlayRouter.open('/pages/heart-edit/heart-edit'); },
    openMatch(e) {
      const id = e.currentTarget.dataset.id;
      if (!id) return;
      overlayRouter.open('/pages/candidate/candidate?id=' + encodeURIComponent(id) + '&matched=1');
    },
    openLiked(e) {
      const id = e.currentTarget.dataset.id;
      if (!id) return;
      overlayRouter.open('/pages/candidate/candidate?id=' + encodeURIComponent(id) + '&relation=liked');
    },
    cancelLike(e) {
      const id = e.currentTarget.dataset.id;
      if (!id) return;
      wx.showModal({
        title: '取消点赞', content: '取消后将撤回你对 TA 的点赞，TA 不会知道你曾点赞过。',
        confirmText: '取消点赞', confirmColor: '#d9534f',
        success: (r) => {
          if (!r.confirm) return;
          wx.showLoading({ title: '处理中', mask: true });
          api.cancelHeartUserLike(id)
            .then(() => { wx.hideLoading(); this.load(); })
            .catch((err) => { wx.hideLoading(); wx.showToast({ title: (err && err.msg) || '操作失败', icon: 'none' }); });
        },
      });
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
