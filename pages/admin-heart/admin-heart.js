const api = require('../../utils/api.js');
const tabbar = require('../../utils/tabbar.js');

function mark(g) { return g === 'male' ? '♂' : (g === 'female' ? '♀' : '⚥'); }

Page({
  data: {
    profiles: [], hiddenCount: 0, visibleCount: 0,
    todayLikes: 0, totalMatches: 0, matchPairs: [],
  },

  onShow() { tabbar.sync(this); this.load(); },

  load() {
    Promise.all([
      api.adminListHeartProfiles().catch(() => []),
      api.adminHeartRecent().catch(() => ({ todayLikes: 0, totalMatches: 0, matchPairs: [] })),
    ]).then(([list, r]) => {
      const matchByProfileId = {};
      const pairs = (r.matchPairs || []).map((m) => ({
        id: m.id, when: m.when,
        a: Object.assign({}, m.a, { mark: mark(m.a.gender) }),
        b: Object.assign({}, m.b, { mark: mark(m.b.gender) }),
      }));
      pairs.forEach((m) => {
        matchByProfileId[m.a.profileId] = (matchByProfileId[m.a.profileId] || 0) + 1;
        matchByProfileId[m.b.profileId] = (matchByProfileId[m.b.profileId] || 0) + 1;
      });
      const profiles = (list || []).map((p) => ({
        id: p.id, photo: (p.photos && p.photos[0]) || '',
        displayName: p.displayName, mark: mark(p.gender), city: p.city,
        receivedLikes: p.receivedLikes || 0, matches: matchByProfileId[p.id] || 0,
        visible: p.visible, flag: p.flag,
      }));
      const hiddenCount = profiles.filter((p) => !p.visible).length;
      this.setData({ profiles, hiddenCount, visibleCount: profiles.length - hiddenCount });
      this.setData({ todayLikes: r.todayLikes || 0, totalMatches: r.totalMatches || 0, matchPairs: pairs });
    });
  },

  openProfile(e) { wx.navigateTo({ url: '/pages/admin-heart-profile/admin-heart-profile?id=' + e.currentTarget.dataset.id }); },
});
