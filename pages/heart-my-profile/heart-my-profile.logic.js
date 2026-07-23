// 我的资料页 — a thin host around the shared <heart-mine> panel fixed to the
// profile view (个人资料). Split from the former my-heart page; the results
// view lives on /pages/heart-likes/heart-likes.
module.exports = {
  data: {},
  onShow() {
    wx.nextTick(() => {
      const mine = this.selectComponent && this.selectComponent('#heartMine');
      if (mine && mine.reload) mine.reload();
    });
  },
};
