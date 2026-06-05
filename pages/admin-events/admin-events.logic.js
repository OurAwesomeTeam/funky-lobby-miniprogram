const api = require('../../utils/api.js');
const overlayRouter = require('../../utils/overlay-router.js');
const adminGuard = require('../../utils/admin-guard.js');
const realtime = require('../../utils/realtime.js');

const FILTER_META = {
  published: { en: 'Published', zh: '已发布', desc: '面向用户公开的活动' },
  draft: { en: 'Drafts', zh: '草稿', desc: '仅工作台可见，未发布' },
  completed: { en: 'Completed', zh: '已结束', desc: '已经举办过的活动' },
};
const TAG_LABEL = { published: 'Published', draft: 'Draft', completed: 'Completed' };
function statusOf(e) { return e.status || (e.draft ? 'draft' : 'published'); }

module.exports = {
  data: { meta: FILTER_META.published, rows: [], totalReg: 0, filter: 'published', venue: null, loading: true, canAdmin: false },

  onLoad(q) {
    q = q || {};
    const filter = FILTER_META[q.filter] ? q.filter : 'published';
    this.setData({ filter, meta: FILTER_META[filter] });
    adminGuard.ensurePage(this).then((ok) => {
      this._canAdmin = ok;
      if (ok) {
        this.load();
        this.startEventsWatch();
      }
    });
  },
  onShow() {
    if (!this._canAdmin) return;
    this.load();
    this.startEventsWatch();
  },
  onHide() { this.stopEventsWatch(); },
  onUnload() { this.stopEventsWatch(); },

  load() {
    Promise.all([api.listEvents({ status: this.data.filter }), api.getVenueSettings()])
      .then(([events, venue]) => {
        events = (events || []).slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
        const rows = events.map((e) => {
          const parts = (e.shortDate || '').split('月');
          return {
            id: e.id, ev: e, st: statusOf(e), tag: TAG_LABEL[statusOf(e)],
            month: parts[0] + '月', day: (parts[1] || '').replace('日', ''),
          };
        });
        this.setData({ rows, venue, totalReg: events.reduce((s, e) => s + (e.going || 0), 0), loading: false });
      })
      .catch(() => this.setData({ loading: false }));
  },

  openEdit(e) { overlayRouter.open('/pages/admin-edit/admin-edit?id=' + e.currentTarget.dataset.id); },
  newEvent() { overlayRouter.open('/pages/admin-edit/admin-edit'); },

  startEventsWatch() {
    if (this.data.filter !== 'published') {
      this.stopEventsWatch();
      return;
    }
    if (this._eventsWatcher) return;
    this._eventsWatcher = realtime.startCollectionWatch({
      collection: 'events',
      where: { status: 'published' },
      debounceMs: 350,
      onRefresh: () => this.load(),
      onError: () => this.stopEventsWatch(),
    });
  },

  stopEventsWatch() {
    if (this._eventsWatcher && this._eventsWatcher.close) this._eventsWatcher.close();
    this._eventsWatcher = null;
  },
};
