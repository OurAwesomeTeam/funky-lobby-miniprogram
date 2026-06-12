const api = require('../../utils/api.js');
const overlayRouter = require('../../utils/overlay-router.js');
const liveQuery = require('../../utils/live-query.js');

module.exports = {
  data: { ev: null, venue: null, error: '', cancelled: false },
  onLoad(q) {
    this.eventId = q.id;
    this.setData({ cancelled: q.mode === 'cancel' });
    this.loadEvent();
    this.scheduleEventWatch();
  },
  onShow() { this.scheduleEventWatch(); },
  onHide() { this.stopEventWatch(); },
  onUnload() { this.stopEventWatch(); },
  loadEvent() {
    return Promise.all([api.getEvent(this.eventId), api.getVenueSettings()])
      .then(([ev, venue]) => { if (ev) this.setData({ ev, venue, error: '' }); })
      .catch((e) => this.setData({ error: (e && e.msg) || '加载失败' }));
  },
  goMy() { overlayRouter.replaceAll('/pages/my-events/my-events?view=upcoming'); },
  goDiscover() { overlayRouter.toHomeView('discover'); },
  startEventWatch() {
    if (this._eventWatcher || !this.eventId) return;
    this._eventWatcher = liveQuery.subscribe({
      collection: 'events',
      where: { _id: this.eventId, status: 'published' },
      onData: () => this.loadEvent(),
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
