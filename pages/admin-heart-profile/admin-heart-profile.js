const data = require('../../utils/data.js');
const store = require('../../utils/store.js');

const GENDER = { male: '男', female: '女', non_binary_or_other: '非二元/其他' };

Page({
  data: { p: null, genderLabel: '—', genderMark: '' },
  onLoad(q) { this.id = q.id; this.refresh(); },
  refresh() {
    const p = data.HEART_PROFILES.find((x) => x.id === this.id) || data.HEART_PROFILES[0];
    this.setData({
      p: Object.assign({}, p),
      genderLabel: GENDER[p.gender] || '—',
      genderMark: p.gender === 'male' ? '♂' : (p.gender === 'female' ? '♀' : '⚥'),
    });
  },
  toggle() {
    store.toggleVisibility(this.id);
    this.refresh();
  },
});
