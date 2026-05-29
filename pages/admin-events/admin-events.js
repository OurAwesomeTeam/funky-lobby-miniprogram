const data = require('../../utils/data.js');

const FILTER_META = {
  published: { en: 'Published', zh: '已发布', desc: '面向用户公开的活动' },
  draft: { en: 'Drafts', zh: '草稿', desc: '仅工作台可见，未发布' },
  completed: { en: 'Completed', zh: '已结束', desc: '已经举办过的活动' },
};
function statusOf(e) { return e.status || (e.draft ? 'draft' : 'published'); }

Page({
  data: { meta: FILTER_META.published, rows: [], totalReg: 0 },
  onLoad(q) {
    const filter = FILTER_META[q.filter] ? q.filter : 'published';
    const meta = FILTER_META[filter];
    const tagLabel = { published: 'Published', draft: 'Draft', completed: 'Completed' };
    const events = data.EVENTS
      .filter((e) => statusOf(e) === filter)
      .slice()
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const rows = events.map((e) => {
      const parts = (e.shortDate || '').split('月');
      return {
        id: e.id, ev: e, st: statusOf(e), tag: tagLabel[statusOf(e)],
        month: parts[0] + '月', day: (parts[1] || '').replace('日', ''),
      };
    });
    this.setData({ meta, rows, totalReg: events.reduce((s, e) => s + (e.going || 0), 0) });
  },
  openEdit(e) { wx.navigateTo({ url: '/pages/admin-edit/admin-edit?id=' + e.currentTarget.dataset.id }); },
});
