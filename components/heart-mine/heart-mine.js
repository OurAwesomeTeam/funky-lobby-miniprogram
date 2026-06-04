// "我的心动" two-tab panel (我的资料 / 互相心动). Shared by the standalone
// my-heart page and the swipe-up sheet on the heart Lobby, so the markup and
// data-loading logic live in one place.
const api = require('../../utils/api.js');
const store = require('../../utils/store.js');
const overlayRouter = require('../../utils/overlay-router.js');

const GENDER = { male: '男', female: '女', non_binary_or_other: '非二元/其他' };
const SEEK = { male: '男', female: '女', non_binary_or_other: '非二元/其他' };
function mark(g) { return g === 'male' ? '♂' : (g === 'female' ? '♀' : '⚥'); }
function normalizeTab(tab) { return tab === 'results' ? 'results' : 'profile'; }
function compact(values) {
  return (values || []).filter((v) => v !== undefined && v !== null && String(v).trim() !== '');
}
function join(values) {
  return compact(values).join(' · ');
}
function decorateProfile(doc) {
  const me = Object.assign({}, doc, {
    seekingLabel: (doc.seekingGenders || []).map((v) => SEEK[v] || v).join(' · '),
  });
  me.basicLine = join([me.displayAge || me.ageRange, me.displayCity || me.city]);
  me.workLine = join([me.displayEducation || me.education, me.displayOccupation || me.occupation, me.mbti]);
  me.incomeLine = join([me.displayIncomeRange || me.incomeRange, me.companyName, me.displaySchoolName || me.schoolName]);
  me.extraLine = join([me.heightCm ? me.heightCm + 'cm' : '', me.hometown, me.livingStyle, me.relationshipStatus, me.childrenStatus]);
  me.storeLine = join([me.storeVisitFrequency].concat(me.storeTimeSlots || []));
  me.habitLine = join([me.smoking, me.drinking, me.fitness]);
  me.petLine = join(me.pets || []);
  me.languageLine = join(me.languages || []);
  me.planLine = join([me.marriagePlan].concat(me.partnerQualities || []));
  me.openersText = compact(me.openers || []);
  me.hasExtra = !!(me.extraLine || me.incomeLine || me.storeLine);
  me.hasHabits = !!(me.habitLine || me.petLine || me.languageLine || me.planLine);
  me.hasInterests = !!(me.interestText || me.favoriteSinger);
  me.hasPrivacy = !!(me.privacy && (me.privacy.hideAge || me.privacy.hideIncomeEducation || me.privacy.hideDistrict));
  return me;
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
  },

  pageLifetimes: {
    // Fires on the host page's first show and every return. Auto hosts (the
    // standalone page) always refresh; the Lobby sheet only refreshes once it
    // has been opened at least once.
    show() { if (this.data.auto || this._everLoaded) this.reload(); },
  },

  methods: {
    // Public: (re)load profile, stats and matches. Called by the host sheet when
    // it opens, and automatically by the standalone page.
    reload() {
      this._everLoaded = true;
      this.load();
    },

    load() {
      api.myHeartProfile().then((doc) => {
        if (!doc) { this.setData({ hasProfile: false, me: null, loading: false }); return; }
        const me = decorateProfile(doc);
        this.setData({
          hasProfile: true, me,
          genderLabel: GENDER[doc.gender] || '—', genderMark: mark(doc.gender),
          loading: false,
        });
      }).catch(() => this.setData({ loading: false }));

      Promise.all([
        api.heartReceivedCount().catch(() => ({ receivedLikeCount: 0, matchCount: 0 })),
        api.myMatches().catch(() => []),
      ]).then(([s, list]) => {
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
            .then(() => { wx.hideLoading(); this.load(); })
            .catch((e) => { wx.hideLoading(); wx.showToast({ title: (e && e.msg) || '删除失败', icon: 'none' }); });
        },
      });
    },

    dismissAnon() {
      store.setAnonSeen(this.data.stats.receivedLikeCount);
      this.setData({ anonShow: false });
    },
  },
});
