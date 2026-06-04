const api = require('../../utils/api.js');
const overlayRouter = require('../../utils/overlay-router.js');

module.exports = {
  data: { ev: null, venue: null, error: '', cancelled: false },
  onLoad(q) {
    this.setData({ cancelled: q.mode === 'cancel' });
    Promise.all([api.getEvent(q.id), api.getVenueSettings()])
      .then(([ev, venue]) => { if (ev) this.setData({ ev, venue, error: '' }); })
      .catch((e) => this.setData({ error: (e && e.msg) || '加载失败' }));
  },
  goMy() { overlayRouter.replaceAll('/pages/my-events/my-events?view=upcoming'); },
  goDiscover() { overlayRouter.toHomeView('discover'); },
};
