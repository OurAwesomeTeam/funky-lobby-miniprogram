const api = require('../../utils/api.js');
const adminGuard = require('../../utils/admin-guard.js');

function fmt(d) {
  if (!d) return '';
  try {
    const dt = new Date(d);
    const p = (n) => (n < 10 ? '0' : '') + n;
    return (dt.getMonth() + 1) + '月' + dt.getDate() + '日 ' + p(dt.getHours()) + ':' + p(dt.getMinutes());
  } catch (e) { return ''; }
}

module.exports = {
  data: { title: '报名名单', rows: [], count: 0, loading: true, canAdmin: false },

  onLoad(q) {
    q = q || {};
    this.eventId = q.id;
    this.setData({ title: q.title ? decodeURIComponent(q.title) : '报名名单' });
    adminGuard.ensurePage(this).then((ok) => {
      if (ok) this.load();
    });
  },

  load() {
    api.listRegistrations(this.eventId)
      .then((list) => {
        const rows = (list || []).map((r) => ({
          id: r._id,
          name: (r.userSnapshot && r.userSnapshot.nickName) || '匿名用户',
          when: fmt(r.createdAt),
        }));
        this.setData({ rows, count: rows.length, loading: false });
      })
      .catch(() => this.setData({ loading: false }));
  },
};
