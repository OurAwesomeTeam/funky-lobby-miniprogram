const api = require('../../utils/api.js');
const data = require('../../utils/data.js');

const KIND_GLYPH = { signup: '✓', full: '!', draft: '✎', cancel: '×', system: '✻' };
const TAG_LABEL = { published: 'Published', draft: 'Draft', completed: 'Completed' };
function statusOf(e) { return e.status || (e.draft ? 'draft' : 'published'); }

Page({
  data: {
    publishedCount: 0, draftCount: 0, completedCount: 0, totalReg: 0,
    events: [], messages: [], unread: 0,
  },

  onShow() { this.load(); },

  load() {
    Promise.all([
      api.listEvents({ status: 'published' }),
      api.listEvents({ status: 'draft' }),
      api.listEvents({ status: 'completed' }),
    ]).then(([published, drafts, completed]) => {
      published = published || []; drafts = drafts || []; completed = completed || [];
      const all = published.concat(drafts, completed)
        .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
      const totalReg = all.reduce((s, e) => s + (e.going || 0), 0);
      const list = all.map((e, i) => {
        const st = statusOf(e);
        return { ev: e, index: i, st, tag: TAG_LABEL[st] };
      });
      const messages = this.data.messages.length
        ? this.data.messages
        : data.ADMIN_MESSAGES.map((m) => Object.assign({}, m, { glyph: KIND_GLYPH[m.kind] || '✱' }));
      this.setData({
        publishedCount: published.length, draftCount: drafts.length,
        completedCount: completed.length, totalReg,
        events: list, messages, unread: messages.filter((m) => m.unread).length,
      });
    }).catch(() => {});
  },

  openFilter(e) { wx.navigateTo({ url: '/pages/admin-events/admin-events?filter=' + e.currentTarget.dataset.filter }); },
  openEdit(e) { wx.navigateTo({ url: '/pages/admin-edit/admin-edit?id=' + e.currentTarget.dataset.id }); },
  delMessage(e) {
    const id = e.currentTarget.dataset.id;
    const messages = this.data.messages.filter((m) => m.id !== id);
    this.setData({ messages, unread: messages.filter((m) => m.unread).length });
  },
});
