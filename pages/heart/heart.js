const api = require('../../utils/api.js');
const auth = require('../../utils/auth.js');

const SEEK = { male: '男', female: '女', non_binary_or_other: '非二元' };

Page({
  data: {
    current: null, next: null, seekLabel: '',
    hasMatch: false, loading: true, empty: false,
  },

  onShow() { this.load(); },

  load() {
    this.setData({ loading: true });
    api.browseHeartProfiles(30).then((deck) => {
      this.deck = deck || [];
      this.idx = 0;
      this.render();
      this.setData({ loading: false });
    }).catch((e) => {
      this.deck = [];
      this.idx = 0;
      this.render();
      this.setData({ loading: false });
      if (e && e.msg === 'no_profile') this.promptCreate();
    });
  },

  render() {
    const c = this.deck || [];
    const cur = c[this.idx] || null;
    const nxt = c[this.idx + 1] || null;
    this.setData({
      current: cur, next: nxt, empty: !cur,
      seekLabel: cur ? (cur.seekingGenders || []).map((v) => SEEK[v] || v).join(' · ') : '',
    });
  },

  advance() { this.idx += 1; this.render(); },

  onPass() {
    const cur = this.data.current;
    if (!cur) return;
    if (!auth.isLoggedIn()) { auth.ensureLogin(this); return; }
    const id = cur.id;
    this.advance();
    api.passProfile(id).catch(() => {});
  },

  onLike() {
    const cur = this.data.current;
    if (!cur) return;
    if (!auth.isLoggedIn()) { auth.ensureLogin(this); return; }
    const id = cur.id;
    this.advance();
    api.likeProfile(id).then((r) => {
      if (r && r.matched) { this.matched = r.profile; this.setData({ hasMatch: true }); }
    }).catch((e) => { if (e && e.msg === 'no_profile') this.promptCreate(); });
  },

  promptCreate() {
    wx.showModal({
      title: '先创建资料', content: '创建心动资料后才能开始心动。', confirmText: '去创建',
      success: (m) => { if (m.confirm) wx.navigateTo({ url: '/pages/heart-edit/heart-edit' }); },
    });
  },

  openCandidate() { if (this.data.current) wx.navigateTo({ url: '/pages/candidate/candidate?id=' + this.data.current.id }); },
  openMatched() { if (this.matched) wx.navigateTo({ url: '/pages/candidate/candidate?id=' + this.matched.profileId + '&matched=1' }); },
  dismissMatch() { this.setData({ hasMatch: false }); },
  goEdit() { wx.navigateTo({ url: '/pages/heart-edit/heart-edit' }); },
});
