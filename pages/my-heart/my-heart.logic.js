// Standalone "我的心动" page — a thin host around the shared <heart-mine>
// panel. The panel owns all profile/match state and reloads itself on show.
module.exports = {
  data: { initTab: 'profile' },
  onLoad(q) { if (q && q.tab === 'results') this.setData({ initTab: 'results' }); },
  onShow() {
    wx.nextTick(() => {
      const mine = this.selectComponent && this.selectComponent('#heartMine');
      if (mine && mine.reload) mine.reload();
    });
  },
};
