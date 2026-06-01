const api = require('../../utils/api.js');
const store = require('../../utils/store.js');
const auth = require('../../utils/auth.js');

Page({
  data: { ev: null, dateChip: '', isFav: false, priceSub: '' },

  onLoad(q) {
    this.eventId = q.id;
  },
  onShow() { this.refresh(); },

  refresh() {
    api.getEvent(this.eventId).then((ev) => {
      if (!ev) return;
      ev = Object.assign({}, ev, { registered: false });
      const dateChip = (ev.shortDate || '').replace('月', '.').replace('日', '');
      const priceSub = ev.price === 'FREE' ? '免费入场' : (ev.price === 'PWYC' ? 'Pay What You Can' : '门票');
      this.setData({ ev, dateChip, priceSub, isFav: store.isFav(ev.id) });
      if (auth.isLoggedIn()) {
        api.isRegistered(ev.id).then((reg) => this.setData({ 'ev.registered': reg })).catch(() => {});
      }
    });
  },

  toggleFav() {
    const on = store.toggleFav(this.data.ev.id);
    this.setData({ isFav: on });
  },
  goRegister() {
    wx.navigateTo({ url: '/pages/register/register?id=' + this.data.ev.id });
  },
});
