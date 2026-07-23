const api = require('../../utils/api.js');
const overlayRouter = require('../../utils/overlay-router.js');
const adminGuard = require('../../utils/admin-guard.js');
const liveQuery = require('../../utils/live-query.js');
const myEvents = require('../../utils/myEvents.js');

const FILTER_META = {
  published: { en: 'Published', zh: '已发布', desc: '面向用户公开的活动' },
  draft: { en: 'Drafts', zh: '草稿', desc: '仅工作台可见，未发布' },
  completed: { en: 'Completed', zh: '已结束', desc: '已经举办过的活动' },
};
const TAG_LABEL = { published: 'Published', draft: 'Draft', completed: 'Completed' };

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
    // ADR 0003:按状态筛选用派生状态(draft 除外全由日期推导,读 config.TEST_NOW),
    // 不再让服务端按存储 status 过滤;整表来自 adminDashboard(含 venue)。
    api.adminDashboard()
      .then((d) => {
        const today = myEvents.todayStr();
        const all = ((d && d.events) || []).slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
        const events = all.filter((e) => myEvents.eventStatus(e, today) === this.data.filter);
        const rows = events.map((e) => {
          const st = myEvents.eventStatus(e, today);
          const parts = (e.shortDate || '').split('月');
          return {
            id: e.id, ev: e, st, tag: TAG_LABEL[st],
            month: parts[0] + '月', day: (parts[1] || '').replace('日', ''),
          };
        });
        this.setData({ rows, venue: d && d.venue, totalReg: events.reduce((s, e) => s + (e.going || 0), 0), loading: false });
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
    this._eventsWatcher = liveQuery.subscribe({
      collection: 'events',
      where: { status: 'published' },
      onData: () => this.load(),
    });
  },

  stopEventsWatch() {
    if (this._eventsWatcher) this._eventsWatcher();
    this._eventsWatcher = null;
  },
};
