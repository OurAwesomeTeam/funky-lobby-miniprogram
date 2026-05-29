const data = require('../../utils/data.js');

function parsePrice(p) {
  if (!p || p === 'FREE' || /免费/.test(p)) return { mode: 'free', amount: '88' };
  if (p === 'PWYC' || /随心/.test(p)) return { mode: 'pwyc', amount: '88' };
  const m = String(p).match(/(\d+(?:\.\d+)?)/);
  return { mode: 'paid', amount: m ? m[1] : '88' };
}

Page({
  data: { ev: null, capacity: 0, priceMode: 'free', amount: '88' },
  onLoad(q) {
    const ev = data.EVENTS.find((e) => e.id === q.id) || data.EVENTS[3];
    const pp = parsePrice(ev.price);
    this.setData({ ev, capacity: ev.capacity || 0, priceMode: pp.mode, amount: pp.amount });
  },
  capDec() { this.setData({ capacity: Math.max(0, this.data.capacity - 1) }); },
  capInc() { this.setData({ capacity: this.data.capacity + 1 }); },
  setMode(e) { this.setData({ priceMode: e.currentTarget.dataset.mode }); },
  onAmount(e) { this.setData({ amount: e.detail.value }); },
});
