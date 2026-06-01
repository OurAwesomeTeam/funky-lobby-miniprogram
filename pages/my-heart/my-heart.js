const api = require('../../utils/api.js');
const store = require('../../utils/store.js');

const GENDER = { male: '男', female: '女', non_binary_or_other: '非二元/其他', private: '暂不公开' };
const SEEK = { male: '男', female: '女', non_binary_or_other: '非二元/其他', any: '不限' };
function mark(g) { return g === 'male' ? '♂' : (g === 'female' ? '♀' : '⚥'); }

Page({
  data: {
    tab: 'profile', loading: true, hasProfile: false, me: null,
    stats: { receivedLikeCount: 0, matchCount: 0 }, matches: [],
    genderLabel: '—', genderMark: '',
    anonFresh: 0, anonFirst: true, anonShow: false,
  },

  onLoad(q) { if (q.tab === 'results') this.setData({ tab: 'results' }); },
  onShow() { this.load(); },

  load() {
    api.myHeartProfile().then((doc) => {
      if (!doc) { this.setData({ hasProfile: false, me: null, loading: false }); return; }
      const me = Object.assign({}, doc, {
        seekingLabel: (doc.seekingGenders || []).map((v) => SEEK[v] || v).join(' · '),
      });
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
  goEdit() { wx.navigateTo({ url: '/pages/heart-edit/heart-edit' }); },
  openMatch(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '/pages/candidate/candidate?id=' + encodeURIComponent(id) + '&matched=1' });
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
});
