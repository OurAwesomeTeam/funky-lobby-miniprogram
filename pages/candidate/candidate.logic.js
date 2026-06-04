const api = require('../../utils/api.js');
const auth = require('../../utils/auth.js');
const overlayRouter = require('../../utils/overlay-router.js');

const GENDER = { male: '男', female: '女', non_binary_or_other: '非二元/其他', private: '暂不公开' };
const SEEK = { male: '男', female: '女', non_binary_or_other: '非二元' };

module.exports = {
  data: { c: null, matched: false, genderLabel: '', seekLabel: '', genderMark: '' },

  onLoad(q) {
    this.id = q.id;
    this.matchedFlag = q.matched === '1';
    this.load();
  },

  load() {
    api.getHeartProfile(this.id).then((doc) => {
      if (!doc) return;
      const c = Object.assign({}, doc, { photo: (doc.photos && doc.photos[0]) || '' });
      this.setData({
        c, matched: this.matchedFlag,
        genderLabel: GENDER[doc.gender] || '—',
        seekLabel: (doc.seekingGenders || []).map((v) => SEEK[v] || v).join(' · '),
        genderMark: doc.gender === 'male' ? '♂' : (doc.gender === 'female' ? '♀' : '⚥'),
      });
    }).catch((e) => {
      if (e && e.msg === 'no_profile') this.promptCreate();
      else this.back();
    });
  },

  like() {
    if (!auth.isLoggedIn()) { auth.ensureLogin(this).then((ok) => { if (ok) this.like(); }); return; }
    api.likeProfile(this.id)
      .then((r) => { if (r && r.matched) wx.showToast({ title: '互相心动！', icon: 'none' }); this.back(); })
      .catch((e) => { if (e && e.msg === 'no_profile') this.promptCreate(); else this.back(); });
  },
  pass() {
    if (!auth.isLoggedIn()) { auth.ensureLogin(this).then((ok) => { if (ok) this.pass(); }); return; }
    api.passProfile(this.id).then(() => this.back()).catch(() => this.back());
  },
  undo() {
    if (!auth.isLoggedIn()) { auth.ensureLogin(this).then((ok) => { if (ok) this.undo(); }); return; }
    api.cancelLike(this.id).then(() => this.back()).catch(() => this.back());
  },

  promptCreate() {
    wx.showModal({
      title: '先创建资料', content: '创建心动资料后才能开始心动。', confirmText: '去创建',
      success: (m) => { if (m.confirm) overlayRouter.replace('/pages/heart-edit/heart-edit'); },
    });
  },

  back() { overlayRouter.back({ fallbackUrl: '/pages/home/home?view=heart' }); },
};
