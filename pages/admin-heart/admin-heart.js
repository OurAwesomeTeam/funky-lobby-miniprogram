const api = require('../../utils/api.js');

function mark(g) { return g === 'male' ? '♂' : (g === 'female' ? '♀' : '⚥'); }

Page({
  data: {
    profiles: [], hiddenCount: 0, visibleCount: 0,
    todayLikes: 0, totalMatches: 0, matchPairs: [],
  },

  onShow() { this.load(); },

  load() {
    api.adminListHeartProfiles().then((list) => {
      const profiles = (list || []).map((p) => ({
        id: p.id, photo: (p.photos && p.photos[0]) || '',
        displayName: p.displayName, mark: mark(p.gender), city: p.city,
        receivedLikes: p.receivedLikes || 0, matches: p.matches || 0,
        visible: p.visible, flag: p.flag,
      }));
      const hiddenCount = profiles.filter((p) => !p.visible).length;
      this.setData({
        profiles, hiddenCount, visibleCount: profiles.length - hiddenCount,
        totalMatches: 0, matchPairs: [],
      });
    }).catch(() => {});
  },

  openProfile(e) { wx.navigateTo({ url: '/pages/admin-heart-profile/admin-heart-profile?id=' + e.currentTarget.dataset.id }); },
});
