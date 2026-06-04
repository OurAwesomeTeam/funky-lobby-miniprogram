const api = require('../../utils/api.js');
const auth = require('../../utils/auth.js');
const overlayRouter = require('../../utils/overlay-router.js');

module.exports = {
  data: { ev: null, venue: null, dateChip: '', isFav: false, priceSub: '', error: '' },

  onLoad(q) {
    this.eventId = q.id;
  },
  onShow() { this.refresh(); },

  refresh() {
    const eventReq = api.getEvent(this.eventId);
    const favsReq = api.listFavorites();
    const venueReq = api.getVenueSettings();
    const registeredReq = auth.isLoggedIn()
      ? api.isRegistered(this.eventId).catch(() => false)
      : Promise.resolve(false);
    Promise.all([eventReq, favsReq, venueReq, registeredReq]).then(([ev, favs, venue, registered]) => {
      if (!ev) return;
      ev = Object.assign({}, ev, { registered: !!registered });
      const dateChip = (ev.shortDate || '').replace('月', '.').replace('日', '');
      const priceSub = ev.price === 'FREE' ? '免费入场' : (ev.price === 'PWYC' ? 'Pay What You Can' : '门票');
      this.setData({ ev, venue, dateChip, priceSub, isFav: (favs || []).indexOf(ev.id) !== -1, error: '' });
    }).catch((e) => this.setData({ error: (e && e.msg) || '加载失败' }));
  },

  toggleFavorite() {
    api.toggleFavorite(this.data.ev.id)
      .then((r) => this.setData({ isFav: !!(r && r.isFav) }))
      .catch(() => wx.showToast({ title: '收藏失败', icon: 'none' }));
  },
  goRegister() {
    overlayRouter.open('/pages/register/register?id=' + this.data.ev.id);
  },
  cancelRegister() {
    const ev = this.data.ev;
    if (!ev) return;
    wx.showModal({
      title: '取消报名',
      content: '确定要取消「' + ev.title + '」的报名吗？',
      confirmText: '取消报名', confirmColor: '#d9534f', cancelText: '再想想',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '处理中', mask: true });
        api.cancelRegistration(ev.id)
          .then(() => {
            wx.hideLoading();
            overlayRouter.replace('/pages/success/success?id=' + ev.id + '&mode=cancel');
          })
          .catch((e) => { wx.hideLoading(); wx.showToast({ title: (e && e.msg) || '取消失败', icon: 'none' }); });
      },
    });
  },
};
