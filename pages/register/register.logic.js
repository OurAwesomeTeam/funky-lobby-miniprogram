const api = require('../../utils/api.js');
const data = require('../../utils/data.js');
const auth = require('../../utils/auth.js');
const overlayRouter = require('../../utils/overlay-router.js');
const realtime = require('../../utils/realtime.js');

module.exports = {
  data: { ev: null, venue: null, user: data.USER, submitting: false, error: '' },

  onLoad(q) {
    this.eventId = q.id;
    this.loadEvent();
    this.scheduleEventWatch();
    if (auth.isLoggedIn()) this.fillUser();
  },

  onShow() { this.scheduleEventWatch(); },
  onHide() { this.stopEventWatch(); },
  onUnload() { this.stopEventWatch(); },

  // Registering is identity-bound. Gate in onReady so the <login-sheet>
  // component is rendered and selectable.
  onReady() {
    if (auth.isLoggedIn()) return;
    auth.ensureLogin(this).then((ok) => {
      if (!ok) { overlayRouter.back({ fallbackUrl: '/pages/home/home?view=discover' }); return; }
      this.fillUser();
    });
  },

  fillUser() {
    const g = getApp().globalData.user;
    if (g && g.nickName) this.setData({ user: Object.assign({}, data.USER, { nickName: g.nickName, avatar: g.avatar, initial: g.initial || g.nickName.slice(0, 1).toUpperCase() }) });
  },

  loadEvent() {
    return Promise.all([api.getEvent(this.eventId), api.getVenueSettings()])
      .then(([ev, venue]) => { if (ev) this.setData({ ev, venue, error: '' }); })
      .catch((e) => this.setData({ error: (e && e.msg) || '加载失败' }));
  },

  confirm() {
    if (this.data.submitting || !this.data.ev) return;
    if (!auth.isLoggedIn()) { auth.ensureLogin(this).then((ok) => { if (ok) { this.fillUser(); this.confirm(); } }); return; }
    this.setData({ submitting: true });
    this.stopEventWatch();
    wx.showLoading({ title: '报名中', mask: true });
    const u = this.data.user || {};
    api.registerEvent(this.data.ev.id, { nickName: u.nickName || '', avatar: u.avatar || null })
      .then(() => {
        wx.hideLoading();
        overlayRouter.replace('/pages/success/success?id=' + this.data.ev.id);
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

  startEventWatch() {
    if (this._eventWatcher || !this.eventId) return;
    this._eventWatcher = realtime.startCollectionWatch({
      collection: 'events',
      where: { _id: this.eventId, status: 'published' },
      debounceMs: 350,
      onRefresh: () => {
        if (!this.data.submitting) this.loadEvent();
      },
      onError: () => this.stopEventWatch(),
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
    if (this._eventWatcher && this._eventWatcher.close) this._eventWatcher.close();
    this._eventWatcher = null;
  },
};
