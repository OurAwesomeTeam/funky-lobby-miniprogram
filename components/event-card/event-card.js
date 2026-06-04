const api = require('../../utils/api.js');
const overlayRouter = require('../../utils/overlay-router.js');

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    event: { type: Object, value: {} },
    venue: { type: Object, value: null },
    showCheckedIn: { type: Boolean, value: false },
    past: { type: Boolean, value: false },
  },
  data: { dateLabel: '', timeLabel: '', isFav: false, registered: false },
  observers: {
    event(ev) { this.compute(ev); },
  },
  lifetimes: {
    attached() { this.compute(this.data.event); },
  },
  methods: {
    compute(ev) {
      if (!ev || !ev.id) return;
      const dateLabel = (ev.shortDate || '').replace('月', '.').replace('日', '');
      this.setData({
        dateLabel,
        timeLabel: ev.startTime + '–' + ev.endTime,
        isFav: !!ev.isFav,
        registered: !!ev.registered,
      });
    },
    onOpen() {
      overlayRouter.open('/pages/detail/detail?id=' + this.data.event.id);
    },
    onRegister(e) {
      overlayRouter.open('/pages/register/register?id=' + this.data.event.id);
    },
    onToggleFavorite(e) {
      const id = this.data.event && this.data.event.id;
      if (!id) return;
      api.toggleFavorite(id)
        .then((r) => {
          const isFav = !!(r && r.isFav);
          this.setData({ isFav });
          this.triggerEvent('favoritechange', { id, isFav, favorites: (r && r.favorites) || [] });
        })
        .catch(() => wx.showToast({ title: '收藏失败', icon: 'none' }));
    },
  },
});
