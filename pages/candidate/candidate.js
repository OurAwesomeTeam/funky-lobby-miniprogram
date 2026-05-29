const data = require('../../utils/data.js');

const GENDER = { male: '男', female: '女', non_binary_or_other: '非二元/其他', private: '暂不公开' };
const SEEK = { male: '男', female: '女', non_binary_or_other: '非二元', any: '不限' };

Page({
  data: { c: null, matched: false, genderLabel: '', seekLabel: '', genderMark: '' },
  onLoad(q) {
    const c = data.HEART_CANDIDATES.find((x) => x.id === q.id) || data.HEART_CANDIDATES[0];
    this.setData({
      c,
      matched: q.matched === '1',
      genderLabel: GENDER[c.gender] || '—',
      seekLabel: (c.seekingGenders || []).map((v) => SEEK[v] || v).join(' · '),
      genderMark: c.gender === 'male' ? '♂' : (c.gender === 'female' ? '♀' : '⚥'),
    });
  },
  back() { wx.navigateBack({ delta: 1, fail: () => {} }); },
});
