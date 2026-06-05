const api = require('../../utils/api.js');
const heartDetail = require('../../utils/heart-detail.js');

module.exports = {
  data: { c: null, matched: false, genderLabel: '—', seekLabel: '', genderMark: '' },
  onLoad(q) { this.id = q.id; this.refresh(); },

  refresh() {
    api.getHeartProfile(this.id).then((doc) => {
      if (!doc) return;
      const c = heartDetail.decorateProfile(doc);
      this.setData({
        c,
        genderLabel: c.genderLabel || '—',
        seekLabel: c.seekingLabel || '',
        genderMark: c.genderMark || '',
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
