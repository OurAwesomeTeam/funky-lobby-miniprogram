const data = require('../../utils/data.js');
const store = require('../../utils/store.js');

Page({
  data: {
    tab: 'profile',
    me: data.HEART_ME,
    stats: data.HEART_STATS,
    matches: data.HEART_MATCHES,
    genderLabel: '女',
    genderMark: '♀',
    anonFresh: 0,
    anonFirst: true,
    anonShow: false,
  },

  onLoad(q) {
    if (q.tab === 'results') this.setData({ tab: 'results' });
    const g = data.HEART_GENDERS.find((x) => x.value === this.data.me.gender);
    this.setData({ genderLabel: g ? g.label : '—' });
    this.computeAnon();
  },

  computeAnon() {
    const total = this.data.stats.receivedLikeCount;
    const seen = store.getAnonSeen();
    const fresh = Math.max(0, total - seen);
    this.setData({ anonShow: total > 0 && fresh > 0, anonFresh: fresh, anonFirst: seen === 0 });
  },

  switchTab(e) { this.setData({ tab: e.currentTarget.dataset.tab }); },
  dismissAnon() {
    store.setAnonSeen(this.data.stats.receivedLikeCount);
    this.setData({ anonShow: false });
  },
});
