const api = require('../../utils/api.js');

const GENDER = { male: '男', female: '女', non_binary_or_other: '非二元/其他' };
const SEEK = { male: '男', female: '女', non_binary_or_other: '非二元' };
function mark(g) { return g === 'male' ? '♂' : (g === 'female' ? '♀' : '⚥'); }

module.exports = {
  data: { c: null, matched: false, genderLabel: '—', seekLabel: '', genderMark: '' },
  onLoad(q) { this.id = q.id; this.refresh(); },

  refresh() {
    api.getHeartProfile(this.id).then((doc) => {
      if (!doc) return;
      const c = Object.assign({}, doc, {
        photo: (doc.photos && doc.photos[0]) || '',
        ageRange: doc.displayAge || doc.ageRange || '',
        city: doc.displayCity || doc.city || '',
        occupation: doc.displayOccupation || doc.occupation || '',
        incomeRange: doc.displayIncomeRange || doc.incomeRange || '',
      });
      this.setData({
        c,
        genderLabel: GENDER[doc.gender] || '—',
        seekLabel: (doc.seekingGenders || []).map((v) => SEEK[v] || v).join(' · '),
        genderMark: mark(doc.gender),
      });
    });
  },

  toggle() {
    const c = this.data.c;
    if (!c) return;
    wx.showLoading({ title: '处理中', mask: true });
    api.adminUpdateHeartProfile(this.id, { visible: !c.visible })
      .then(() => { wx.hideLoading(); this.refresh(); })
      .catch((e) => { wx.hideLoading(); wx.showToast({ title: (e && e.msg) || '操作失败', icon: 'none' }); });
  },
};
