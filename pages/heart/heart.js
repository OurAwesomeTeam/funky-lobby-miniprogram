const data = require('../../utils/data.js');

const SEEK_MAP = { male: '男', female: '女', non_binary_or_other: '非二元', any: '不限' };
function labelSeeking(values) {
  return (values || []).map((v) => SEEK_MAP[v] || v).join(' · ');
}

Page({
  data: {
    idx: 0,
    current: null,
    next: null,
    seekLabel: '',
    hasMatch: true,
    matchDismissed: false,
  },

  onLoad() { this.sync(0); },

  sync(idx) {
    const c = data.HEART_CANDIDATES;
    const cur = c[idx] || c[0];
    const nxt = c[(idx + 1) % c.length];
    this.setData({
      idx,
      current: cur,
      next: nxt,
      seekLabel: labelSeeking(cur.seekingGenders),
      hasMatch: data.HEART_STATS.matchCount > 0 && !this.data.matchDismissed,
    });
  },

  cycle() {
    const c = data.HEART_CANDIDATES;
    this.sync((this.data.idx + 1) % c.length);
  },
  onPass() { this.cycle(); },
  onLike() { this.cycle(); },

  openCandidate() {
    wx.navigateTo({ url: '/pages/candidate/candidate?id=' + this.data.current.id });
  },
  openMatched() {
    wx.navigateTo({ url: '/pages/candidate/candidate?id=' + data.HEART_CANDIDATES[0].id + '&matched=1' });
  },
  dismissMatch() {
    this.setData({ matchDismissed: true, hasMatch: false });
  },
  goEdit() {
    wx.navigateTo({ url: '/pages/my-heart/my-heart?tab=profile' });
  },
});
