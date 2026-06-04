const api = require('../../utils/api.js');

const GENDER = { male: '男', female: '女', non_binary_or_other: '非二元/其他' };
function mark(g) { return g === 'male' ? '♂' : (g === 'female' ? '♀' : '⚥'); }

module.exports = {
  data: { p: null, genderLabel: '—', genderMark: '' },
  onLoad(q) { this.id = q.id; this.refresh(); },

  refresh() {
    Promise.all([
      api.getHeartProfile(this.id),
      api.adminHeartRecent().catch(() => ({ matchPairs: [] })),
    ]).then(([doc, recent]) => {
      if (!doc) return;
      const matchCount = (recent.matchPairs || []).filter((m) => {
        return (m.a && m.a.profileId === doc.id) || (m.b && m.b.profileId === doc.id);
      }).length;
      const p = Object.assign({}, doc, {
        photo: (doc.photos && doc.photos[0]) || '',
        receivedLikes: doc.receivedLikes || 0,
        matches: matchCount,
        metaLine: [
          doc.displayAge || doc.ageRange,
          doc.displayCity || doc.city,
          doc.displayOccupation || doc.occupation,
        ].filter(Boolean).join(' · '),
      });
      this.setData({ p, genderLabel: GENDER[doc.gender] || '—', genderMark: mark(doc.gender) });
    });
  },

  toggle() {
    const p = this.data.p;
    if (!p) return;
    wx.showLoading({ title: '处理中', mask: true });
    api.adminUpdateHeartProfile(this.id, { visible: !p.visible })
      .then(() => { wx.hideLoading(); this.refresh(); })
      .catch((e) => { wx.hideLoading(); wx.showToast({ title: (e && e.msg) || '操作失败', icon: 'none' }); });
  },
};
