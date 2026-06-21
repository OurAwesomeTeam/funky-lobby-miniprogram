const api = require('../../../utils/api.js');
const overlayRouter = require('../../../utils/overlay-router.js');
const liveQuery = require('../../../utils/live-query.js');

const KIND_GLYPH = { signup: '✓', full: '!', draft: '✎', cancel: '×', system: '✻' };
const TAG_LABEL = { published: 'Published', draft: 'Draft', completed: 'Completed' };
function statusOf(e) { return e.status || (e.draft ? 'draft' : 'published'); }

// Converted from a Page to a Component: one of the views hosted by
// pages/home/home, toggled with `hidden`.
Component({
  options: { styleIsolation: 'apply-shared' },
  data: {
    publishedCount: 0, draftCount: 0, completedCount: 0, totalReg: 0,
    venue: null, events: [], messages: [], unread: 0,
  },

  methods: {
    // Called by the host when this view becomes visible. Refresh each time (as
    // the old onShow did); load() sets data only after the fetch resolves, so it
    // never blanks the list — switching back keeps the rendered rows on screen.
    activate() {
      this._active = true;
      this.load();
      this.startEventsWatch();
    },

    deactivate() {
      this._active = false;
      this.stopEventsWatch();
    },

    load() {
      api.adminDashboard().then((d) => {
        const all = (d && d.events) || [];
        const list = all.map((e, i) => {
          const st = statusOf(e);
          return { ev: e, index: i, st, tag: TAG_LABEL[st] };
        });
        const messages = this.data.messages.length
          ? this.data.messages
          : ((d && d.messages) || []).map((m) => Object.assign({}, m, { glyph: KIND_GLYPH[m.kind] || '✱' }));
        this.setData({
          publishedCount: (d && d.publishedCount) || 0,
          draftCount: (d && d.draftCount) || 0,
          completedCount: (d && d.completedCount) || 0,
          totalReg: (d && d.totalReg) || 0,
          venue: d && d.venue,
          events: list, messages, unread: messages.filter((m) => m.unread).length,
        });
      }).catch(() => {});
    },

    openFilter(e) { overlayRouter.open('/pages/admin-events/admin-events?filter=' + e.currentTarget.dataset.filter); },
    openEdit(e) { overlayRouter.open('/pages/admin-edit/admin-edit?id=' + e.currentTarget.dataset.id); },
    // 无 id 打开编辑页即「新建活动」模式(admin-edit.logic.js loadEvent 无 q.id 走 isNew 分支)。
    // 顶栏「+」与「活动列表」表头的「+ 新建」共用此入口。
    createEvent() { overlayRouter.open('/pages/admin-edit/admin-edit'); },
    delMessage(e) {
      const id = e.currentTarget.dataset.id;
      const messages = this.data.messages.filter((m) => m.id !== id);
      this.setData({ messages, unread: messages.filter((m) => m.unread).length });
    },

    startEventsWatch() {
      if (this._eventsWatcher) return;
      this._eventsWatcher = liveQuery.subscribe({
        collection: 'events',
        where: { status: 'published' },
        onData: () => {
          if (this._active) this.load();
        },
      });
    },

    stopEventsWatch() {
      if (this._eventsWatcher) this._eventsWatcher();
      this._eventsWatcher = null;
    },
  },

  lifetimes: {
    detached() {
      this.stopEventsWatch();
    },
  },
});
