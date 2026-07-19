const api = require('../../utils/api.js');
const overlayRouter = require('../../utils/overlay-router.js');
const liveQuery = require('../../utils/live-query.js');
const myEvents = require('../../utils/myEvents.js');
const eventsStore = require('../../utils/events-store.js').getSharedEventsStore();

const FUNKY_LOBBY_LOCATION = {
  latitude: 31.207995,
  longitude: 121.440812,
};

function toFiniteNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function firstFinite(values) {
  for (let i = 0; i < values.length; i += 1) {
    const n = toFiniteNumber(values[i]);
    if (n !== null) return n;
  }
  return null;
}

function isFunkyLobbyVenue(venue) {
  const text = [
    venue && venue.name,
    venue && venue.cnName,
    venue && venue.addressFull,
    venue && venue.addressLine,
    venue && venue.addressShort,
  ].filter(Boolean).join(' ');
  return /Funky Lobby|饭趣酒堂|淮海中路\s*1680/.test(text);
}

function resolveVenueLocation(venue) {
  if (!venue) return null;
  const location = venue.location || {};
  const latitude = firstFinite([venue.latitude, venue.lat, location.latitude, location.lat]);
  const longitude = firstFinite([venue.longitude, venue.lng, location.longitude, location.lng]);
  if (latitude !== null && longitude !== null) return { latitude, longitude };
  if (isFunkyLobbyVenue(venue)) return FUNKY_LOBBY_LOCATION;
  return null;
}

module.exports = {
  data: { ev: null, venue: null, dateChip: '', isFav: false, priceSub: '', past: false, error: '' },

  onLoad(q) {
    this.eventId = q.id;
  },
  onShow() {
    this.refresh();
    this.scheduleEventWatch();
  },
  onHide() { this.stopEventWatch(); },
  onUnload() { this.stopEventWatch(); },

  refresh() {
    const eventReq = api.getEvent(this.eventId);
    const favsReq = api.listFavorites();
    const venueReq = api.getVenueSettings();
    const registeredReq = api.registrationStatus(this.eventId).catch(() => ({ registered: false }));
    Promise.all([eventReq, favsReq, venueReq, registeredReq]).then(([ev, favs, venue, status]) => {
      if (!ev) return;
      const s = status || {};
      ev = Object.assign({}, ev, { registered: !!s.registered });
      this._paidReg = !!s.paidOrder;
      const dateChip = (ev.shortDate || '').replace('月', '.').replace('日', '');
      const priceSub = ev.price === 'FREE' ? '免费入场' : (ev.price === 'PWYC' ? 'Pay What You Can' : '门票');
      // 已结束活动(状态 completed 或日期早于今天)不可报名:底部 CTA 切换为禁用的"已结束"。
      const past = myEvents.isPast(ev);
      this.setData({ ev, venue, dateChip, priceSub, past, isFav: (favs || []).indexOf(ev.id) !== -1, error: '' });
    }).catch((e) => this.setData({ error: (e && e.msg) || '加载失败' }));
  },

  toggleFavorite() {
    const id = this.data.ev.id;
    api.toggleFavorite(id)
      .then((r) => {
        const isFav = !!(r && r.isFav);
        this.setData({ isFav });
        // 写回活动域共享缓存,发现页/我的活动/个人主页统计立即同步。
        eventsStore.markFavorite(id, isFav);
      })
      .catch(() => wx.showToast({ title: '收藏失败', icon: 'none' }));
  },
  goRegister() {
    if (this.data.past) return; // 已结束活动不可发起报名
    this.stopEventWatch();
    overlayRouter.open('/pages/register/register?id=' + this.data.ev.id);
  },
  openVenueMap() {
    const venue = this.data.venue;
    const location = resolveVenueLocation(venue);
    if (!location) {
      wx.showToast({ title: '地址缺少定位', icon: 'none' });
      return;
    }
    wx.openLocation({
      latitude: location.latitude,
      longitude: location.longitude,
      name: (venue && (venue.name || venue.cnName)) || 'Funky Lobby',
      address: (venue && (venue.addressFull || venue.addressLine || venue.addressShort)) || '',
      scale: 18,
      fail: () => wx.showToast({ title: '地图打开失败', icon: 'none' }),
    });
  },
  cancelRegister() {
    const ev = this.data.ev;
    if (!ev) return;
    // 退款提示按这次报名是否关联已支付订单判定(而非活动当前是否 payable):
    // 活动上线后从免费/PWYC 切到付费,老报名没有 orderId,不该被误判为已支付。
    const paid = !!this._paidReg;
    wx.showModal({
      title: '取消报名',
      content: paid
        ? '取消后票款将原路退回，确定要取消「' + ev.title + '」的报名吗？'
        : '确定要取消「' + ev.title + '」的报名吗？',
      confirmText: '取消报名', confirmColor: '#d9534f', cancelText: '再想想',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '处理中', mask: true });
        this.stopEventWatch();
        api.cancelRegistration(ev.id)
          .then(() => {
            wx.hideLoading();
            overlayRouter.replace('/pages/success/success?id=' + ev.id + '&mode=cancel');
          })
          .catch((e) => {
            wx.hideLoading();
            const msg = e && e.msg;
            const text = msg === 'refund_failed' ? '退款失败，请稍后重试或联系主办方' : (msg || '取消失败');
            wx.showToast({ title: text, icon: 'none' });
          });
      },
    });
  },

  startEventWatch() {
    if (this._eventWatcher || !this.eventId) return;
    this._eventWatcher = liveQuery.subscribe({
      collection: 'events',
      where: { _id: this.eventId, status: 'published' },
      onData: () => this.refresh(),
    });
  },

  scheduleEventWatch() {
    if (this._eventWatchStartTimer || this._eventWatcher) return;
    this._eventWatchStartTimer = setTimeout(() => {
      this._eventWatchStartTimer = null;
      this.startEventWatch();
    }, 0);
  },

  stopEventWatch() {
    if (this._eventWatchStartTimer) {
      clearTimeout(this._eventWatchStartTimer);
      this._eventWatchStartTimer = null;
    }
    if (this._eventWatcher) this._eventWatcher();
    this._eventWatcher = null;
  },
};
