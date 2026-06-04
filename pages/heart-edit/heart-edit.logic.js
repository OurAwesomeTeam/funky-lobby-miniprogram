const api = require('../../utils/api.js');
const data = require('../../utils/data.js');
const auth = require('../../utils/auth.js');
const overlayRouter = require('../../utils/overlay-router.js');

const BLANK = {
  displayName: '', gender: 'female', seekingGenders: [], ageRange: '26–28',
  city: '', occupation: '', incomeRange: '15–25k', tagline: '', bio: '',
  photos: [], photoTint: 'none', roomNo: '',
};
const EDITABLE = ['displayName', 'gender', 'seekingGenders', 'ageRange', 'city', 'occupation', 'incomeRange', 'tagline', 'bio', 'photos', 'photoTint', 'roomNo'];

function pick(obj) {
  const o = {};
  EDITABLE.forEach((k) => { if (obj[k] !== undefined) o[k] = obj[k]; });
  return o;
}

function markSeeking(values) {
  const selected = values || [];
  return data.HEART_SEEKING.map((item) => Object.assign({}, item, {
    checked: selected.indexOf(item.value) > -1,
  }));
}

module.exports = {
  data: {
    isNew: true, saving: false, form: null,
    genders: data.HEART_GENDERS, seeking: markSeeking([]),
    ageRanges: data.HEART_AGE_RANGES, incomes: data.HEART_INCOMES,
    genderIndex: 1, ageIndex: 0, incomeIndex: 0,
  },

  onLoad() {
    if (auth.isLoggedIn()) this.loadProfile();
  },

  // Editing your heart profile is identity-bound. Gate in onReady so the
  // <login-sheet> component is rendered and selectable.
  onReady() {
    if (auth.isLoggedIn()) return;
    auth.ensureLogin(this).then((ok) => {
      if (!ok) { overlayRouter.back({ fallbackUrl: '/pages/home/home?view=discover' }); return; }
      this.loadProfile();
    });
  },

  loadProfile() {
    api.myHeartProfile().then((doc) => {
      const form = doc ? Object.assign({}, BLANK, pick(doc)) : Object.assign({}, BLANK);
      const gVals = this.data.genders.map((g) => g.value);
      this.setData({
        isNew: !doc, form,
        seeking: markSeeking(form.seekingGenders),
        genderIndex: Math.max(0, gVals.indexOf(form.gender)),
        ageIndex: Math.max(0, this.data.ageRanges.indexOf(form.ageRange)),
        incomeIndex: Math.max(0, this.data.incomes.indexOf(form.incomeRange)),
      });
    });
  },

  onField(e) { this.setData({ ['form.' + e.currentTarget.dataset.field]: e.detail.value }); },
  onGender(e) {
    const i = +e.detail.value;
    this.setData({ genderIndex: i, 'form.gender': this.data.genders[i].value });
  },
  onAge(e) { const i = +e.detail.value; this.setData({ ageIndex: i, 'form.ageRange': this.data.ageRanges[i] }); },
  onIncome(e) { const i = +e.detail.value; this.setData({ incomeIndex: i, 'form.incomeRange': this.data.incomes[i] }); },

  toggleSeek(e) {
    const v = e.currentTarget.dataset.v;
    if (!v || !this.data.form) return;
    const arr = (this.data.form.seekingGenders || []).slice();
    const i = arr.indexOf(v);
    if (i === -1) arr.push(v); else arr.splice(i, 1);
    this.setData({ 'form.seekingGenders': arr, seeking: markSeeking(arr) });
  },

  addPhoto() {
    wx.chooseMedia({
      count: 1, mediaType: ['image'], sizeType: ['compressed'],
      success: (res) => {
        const fp = res.tempFiles[0].tempFilePath;
        const ext = (fp.match(/\.\w+$/) || ['.jpg'])[0];
        wx.showLoading({ title: '上传中', mask: true });
        wx.cloud.uploadFile({
          cloudPath: 'heart/' + Date.now() + ext,
          filePath: fp,
          success: (u) => {
            wx.hideLoading();
            const photos = (this.data.form.photos || []).concat(u.fileID);
            this.setData({ 'form.photos': photos });
          },
          fail: () => { wx.hideLoading(); wx.showToast({ title: '上传失败', icon: 'none' }); },
        });
      },
    });
  },
  removePhoto(e) {
    const i = e.currentTarget.dataset.i;
    const photos = (this.data.form.photos || []).slice();
    photos.splice(i, 1);
    this.setData({ 'form.photos': photos });
  },

  save() {
    if (this.data.saving) return;
    const f = this.data.form;
    if (!f.displayName || !f.displayName.trim()) { wx.showToast({ title: '请填写昵称', icon: 'none' }); return; }
    if (!(f.seekingGenders || []).length) { wx.showToast({ title: '请选择想认识的对象', icon: 'none' }); return; }
    this.setData({ saving: true });
    wx.showLoading({ title: '保存中', mask: true });
    api.upsertHeartProfile(pick(f))
      .then(() => {
        wx.hideLoading(); this.setData({ saving: false });
        overlayRouter.back({ fallbackUrl: '/pages/my-heart/my-heart' });
      })
      .catch((e) => { wx.hideLoading(); this.setData({ saving: false }); wx.showToast({ title: (e && e.msg) || '保存失败', icon: 'none' }); });
  },
};
