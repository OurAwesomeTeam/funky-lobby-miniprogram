const api = require('../../../utils/api.js');
const overlayRouter = require('../../../utils/overlay-router.js');
const liveQuery = require('../../../utils/live-query.js');
const myEvents = require('../../../utils/myEvents.js');

const KIND_GLYPH = { signup: '✓', full: '!', draft: '✎', cancel: '×', system: '✻' };
const TAG_LABEL = { published: 'Published', draft: 'Draft', completed: 'Completed' };
const WEEKDAY_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

// hero 右上的日期标签,如「MON · 06.01」。「今天」读 myEvents.todayStr()
// (感知 config.TEST_NOW,e2e 固定时间纪律),不直接用真实时钟。
function dateLabelOf(today) {
  // 按分量构造 Date,与 admin-edit.logic.js / heart-profile.js 的既有做法一致,
  // 避开各内核对无时区 ISO 字符串的解析差异。
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today || '');
  if (!m) return '';
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return WEEKDAY_EN[d.getDay()] + ' · ' + m[2] + '.' + m[3];
}

// Converted from a Page to a Component: one of the views hosted by
// pages/home/home, toggled with `hidden`.
Component({
  options: { styleIsolation: 'apply-shared' },
  data: {
    publishedCount: 0, draftCount: 0, completedCount: 0, totalReg: 0,
    venue: null, events: [], messages: [], unread: 0,
    dateLabel: '',
    // 「下一场」焦点卡:最近的一场未过期已发布活动(无则不渲染)。
    next: null, nextPct: 0,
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
        // ADR 0003:已结束由日期派生(draft 除外),状态标签与计数都从整表推导,
        // 不再读服务端的按存储状态计数。
        const today = myEvents.todayStr();
        const list = all.map((e, i) => {
          const st = myEvents.eventStatus(e, today);
          return { ev: e, index: i, st, tag: TAG_LABEL[st] };
        });
        const counts = { published: 0, draft: 0, completed: 0 };
        list.forEach((row) => { counts[row.st] += 1; });
        // 「下一场」= 日期最近的未过期已发布活动(服务端已按日期升序返回)。
        // 无 date 的文档永不「过期」,一旦被选中会长期霸占焦点卡且渲染空行——排除。
        const nextRow = list.find((row) => row.st === 'published' && row.ev.date);
        const next = nextRow ? nextRow.ev : null;
        const nextPct = next && next.capacity
          ? Math.min(100, Math.round(((next.going || 0) / next.capacity) * 100))
          : 0;
        const messages = this.data.messages.length
          ? this.data.messages
          : ((d && d.messages) || []).map((m) => Object.assign({}, m, { glyph: KIND_GLYPH[m.kind] || '✱' }));
        this.setData({
          publishedCount: counts.published,
          draftCount: counts.draft,
          completedCount: counts.completed,
          totalReg: (d && d.totalReg) || 0,
          venue: d && d.venue,
          dateLabel: dateLabelOf(today),
          next, nextPct,
          events: list, messages, unread: messages.filter((m) => m.unread).length,
        });
      }).catch(() => {});
    },

    openFilter(e) { overlayRouter.open('/pages/admin-events/admin-events?filter=' + e.currentTarget.dataset.filter); },
    openEdit(e) { overlayRouter.open('/pages/admin-edit/admin-edit?id=' + e.currentTarget.dataset.id); },
    openNext() {
      const next = this.data.next;
      if (next && next.id) overlayRouter.open('/pages/admin-edit/admin-edit?id=' + next.id);
    },
    // 无 id 打开编辑页即「新建活动」模式(admin-edit.logic.js loadEvent 无 q.id 走 isNew 分支)。
    // hero 下的全宽「新建活动」CTA 与「活动列表」表头的「+ 新建」共用此入口。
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
