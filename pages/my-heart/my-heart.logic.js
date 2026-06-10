// Standalone "我的心动" page — a thin host around the shared <heart-mine>
// panel. The panel owns all profile/result state and reloads itself on show.
// The sub-nav opens this page as ?tab=results (点赞) or ?tab=profile (个人资料).
module.exports = {
  data: { initTab: 'profile', tab: 'profile' },
  onLoad(q) {
    const tab = q && q.tab === 'results' ? 'results' : 'profile';
    this.setData({ initTab: tab, tab });
  },
  onShow() {
    wx.nextTick(() => {
      const mine = this.selectComponent && this.selectComponent('#heartMine');
      if (mine && mine.reload) mine.reload();
    });
  },
};
