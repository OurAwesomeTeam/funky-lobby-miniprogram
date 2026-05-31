const api = require('../../utils/api.js');

const GENDER = { male: '男', female: '女', non_binary_or_other: '非二元/其他', private: '暂不公开' };
function mark(g) { return g === 'male' ? '♂' : (g === 'female' ? '♀' : '⚥'); }

Page({
  data: { p: null, genderLabel: '—', genderMark: '' },
  onLoad(q) { this.id = q.id; this.refresh(); },

  refresh() {
    api.getHeartProfile(this.id).then((doc) => {
      if (!doc) return;
      const p = Object.assign({}, doc, {
        photo: (doc.photos && doc.photos[0]) || '',
        receivedLikes: doc.receivedLikes || 0,
        matches: doc.matches || 0,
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
});
