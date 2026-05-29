const store = require('../../utils/store.js');

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    event: { type: Object, value: {} },
    showCheckedIn: { type: Boolean, value: false },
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
        isFav: store.isFav(ev.id),
        registered: !!ev.registered,
      });
    },
    refreshFav() { this.setData({ isFav: store.isFav(this.data.event.id) }); },
    onOpen() {
      wx.navigateTo({ url: '/pages/detail/detail?id=' + this.data.event.id });
    },
    onRegister(e) {
      wx.navigateTo({ url: '/pages/register/register?id=' + this.data.event.id });
    },
    onToggleFav(e) {
      const on = store.toggleFav(this.data.event.id);
      this.setData({ isFav: on });
    },
  },
});
