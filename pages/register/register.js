const api = require('../../utils/api.js');
const data = require('../../utils/data.js');

Page({
  data: { ev: null, user: data.USER, submitting: false },

  onLoad(q) {
    this.eventId = q.id;
    const g = getApp().globalData.user;
    if (g && g.nickName) this.setData({ user: Object.assign({}, data.USER, { nickName: g.nickName, avatar: g.avatar }) });
    api.getEvent(q.id).then((ev) => { if (ev) this.setData({ ev }); });
  },

  confirm() {
    if (this.data.submitting || !this.data.ev) return;
    this.setData({ submitting: true });
    wx.showLoading({ title: '报名中', mask: true });
    const u = this.data.user || {};
    api.registerEvent(this.data.ev.id, { nickName: u.nickName || '', avatar: u.avatar || null })
      .then(() => {
        wx.hideLoading();
        wx.redirectTo({ url: '/pages/success/success?id=' + this.data.ev.id });
      })
      .catch((e) => {
        wx.hideLoading();
        this.setData({ submitting: false });
        const msg = e && e.msg;
        const text = msg === 'full' ? '名额已满'
          : msg === 'already_registered' ? '你已报名该活动'
            : msg === 'not_open' ? '活动未开放报名'
              : '报名失败，请重试';
        wx.showToast({ title: text, icon: 'none' });
      });
  },
});
