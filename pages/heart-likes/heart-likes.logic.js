// 点赞页 — a thin host around the shared <heart-mine> panel fixed to the
// results view (收到点赞 / 我的 Match / 赞过谁). Split from the former my-heart
// page; the profile view lives on /pages/heart-my-profile/heart-my-profile.
module.exports = {
  data: { showSubnav: true },
  onShow() {
    wx.nextTick(() => {
      const mine = this.selectComponent && this.selectComponent('#heartMine');
      if (mine && mine.reload) mine.reload();
    });
  },
  // heart-mine 上抛资料状态:无资料时(加载结束且 hasProfile 为假)隐藏子导航,
  // 与心动主视图介绍页保持一致。加载中先保持可见,避免有资料用户进页闪一下。
  onProfileState(e) {
    const d = (e && e.detail) || {};
    this.setData({ showSubnav: !!d.loading || !!d.hasProfile });
  },
};
