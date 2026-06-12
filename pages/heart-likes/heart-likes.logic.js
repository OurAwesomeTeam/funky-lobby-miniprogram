// 点赞页 — a thin host around the shared <heart-mine> panel fixed to the
// results view (收到点赞 / 我的 Match / 赞过谁). Split from the former my-heart
// page; the profile view lives on /pages/heart-my-profile/heart-my-profile.
module.exports = {
  data: {},
  onShow() {
    wx.nextTick(() => {
      const mine = this.selectComponent && this.selectComponent('#heartMine');
      if (mine && mine.reload) mine.reload();
    });
  },
};
