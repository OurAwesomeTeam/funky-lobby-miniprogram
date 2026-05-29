const data = require('../../utils/data.js');

Page({
  data: {
    profiles: [], hiddenCount: 0, visibleCount: 0,
    todayLikes: 47, totalMatches: 0, matchPairs: [],
  },

  onShow() {
    const profiles = data.HEART_PROFILES;
    const hiddenCount = profiles.filter((p) => !p.visible).length;
    const matchPairs = data.HEART_MATCH_PAIRS.map((m) => ({
      id: m.id, when: m.when,
      a: Object.assign({}, m.a, { mark: this.mark(m.a.gender) }),
      b: Object.assign({}, m.b, { mark: this.mark(m.b.gender) }),
    }));
    this.setData({
      profiles: profiles.map((p) => Object.assign({}, p, { mark: this.mark(p.gender) })),
      hiddenCount, visibleCount: profiles.length - hiddenCount,
      matchPairs, totalMatches: data.HEART_MATCH_PAIRS.length + 2,
    });
  },

  mark(g) { return g === 'male' ? '♂' : (g === 'female' ? '♀' : '⚥'); },
  openProfile(e) { wx.navigateTo({ url: '/pages/admin-heart-profile/admin-heart-profile?id=' + e.currentTarget.dataset.id }); },
});
