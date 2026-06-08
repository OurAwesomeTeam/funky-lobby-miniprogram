const api = require('../../utils/api.js');
const data = require('../../utils/data.js');
const auth = require('../../utils/auth.js');
const overlayRouter = require('../../utils/overlay-router.js');
const heartProfileEvents = require('../../utils/heart-profile-events.js');
const form = require('../../utils/heart-profile-form.js');

// Same field model / validation / upsert projection as the single-page editor.
const {
  GENDER_VALUES, GENDER_LABELS, PICKER_VALUES, PICKER_LABELS, MULTI,
  pick, cloneBlank, normalizeForm, markSeeking, markOptions, markInterestGroups,
  indexOfValue, missingRequired,
} = form;

// 12-step state machine. 0–7 are required (gated by stepValid), 8 is the
// success interstitial shown right after the profile is first created, 9–11 are
// optional polish. Step 7 also carries 昵称 displayName — the design omitted it,
// but without it missingRequired never clears and the profile can't publish.
const STEP_META = [
  { n: '1', en: 'Account', zh: '手机验证' },
  { n: '2', en: 'Photos', zh: '头像 & 相册' },
  { n: '3', en: 'Birthday', zh: '出生信息' },
  { n: '4', en: 'Gender & Seeking', zh: '性别 + 择偶取向' },
  { n: '5', en: 'Location', zh: '常驻地址' },
  { n: '6', en: 'Goal', zh: '交友目标' },
  { n: '7', en: 'Education & Work', zh: '学历 + 从业信息' },
  { n: '8', en: 'MBTI & Name', zh: 'MBTI + 昵称' },
  { n: '', en: '', zh: '' }, // 8: success interstitial (no step head)
  { n: '1', en: 'Basics', zh: '基础补充资料' },
  { n: '2', en: 'Lifestyle', zh: '生活习惯标签' },
  { n: '3', en: 'Interests & Bio', zh: '兴趣爱好 + 个人简介' },
];
const SUCCESS_STEP = 8;
const LAST_STEP = 11;

function progressPatch(step) {
  return {
    step,
    stepError: false,
    progressPct: Math.round((step / LAST_STEP) * 100),
    phaseReq: step < SUCCESS_STEP,
    stepMeta: STEP_META[step] || STEP_META[0],
  };
}

module.exports = {
  data: {
    step: 0,
    form: null,
    saving: false,
    created: false,
    stepError: false,
    progressPct: 0,
    phaseReq: true,
    stepMeta: STEP_META[0],
    // 手机验证(mock): 手机号不进 form、不提交,仅前端校验放行。
    phone: { number: '', code: '', sent: false, countdown: 0, verified: false },
    genders: GENDER_LABELS,
    seeking: markSeeking([]),
    locationOptions: PICKER_LABELS.city,
    datingGoalOptions: PICKER_LABELS.datingGoal,
    educationOptions: PICKER_LABELS.education,
    industryOptions: PICKER_LABELS.industry,
    mbtiOptions: PICKER_LABELS.mbti,
    hometownOptions: PICKER_LABELS.hometown,
    livingStyleOptions: PICKER_LABELS.livingStyle,
    relationshipStatusOptions: PICKER_LABELS.relationshipStatus,
    childrenStatusOptions: PICKER_LABELS.childrenStatus,
    incomeOptions: PICKER_LABELS.incomeRange,
    storeVisitOptions: PICKER_LABELS.storeVisitFrequency,
    smokingOptions: PICKER_LABELS.smoking,
    drinkingOptions: PICKER_LABELS.drinking,
    fitnessOptions: PICKER_LABELS.fitness,
    marriagePlanOptions: PICKER_LABELS.marriagePlan,
    storeTimeSlotOptions: markOptions(data.HEART_STORE_TIMES, []),
    petOptions: markOptions(data.HEART_PETS, []),
    languageOptions: markOptions(data.HEART_LANGUAGES, []),
    partnerQualityOptions: markOptions(data.HEART_PARTNER_QUALITIES, []),
    interestGroups: markInterestGroups([]),
    genderIndex: 0,
    cityIndex: 0,
    datingGoalIndex: 0,
    educationIndex: 0,
    industryIndex: 0,
    mbtiIndex: 0,
    hometownIndex: 0,
    livingStyleIndex: 0,
    relationshipStatusIndex: 0,
    childrenStatusIndex: 0,
    incomeRangeIndex: 0,
    storeVisitFrequencyIndex: 0,
    smokingIndex: 0,
    drinkingIndex: 0,
    fitnessIndex: 0,
    marriagePlanIndex: 0,
  },

  onLoad(query) {
    const patch = { form: cloneBlank() };
    // e2e / dev escape hatch — skip the phone-verify gate without faking the UI.
    if (query && (query.skipPhone === '1' || query.skipPhone === 'true'
      || query.verified === '1' || query.verified === 'true')) {
      patch.phone = { number: '', code: '', sent: false, countdown: 0, verified: true };
    }
    this.setData(patch);
  },

  onReady() {
    // The Heart CTA already gates login before opening the wizard; this only
    // matters for a direct standalone-page navigation fallback.
    if (auth.isLoggedIn()) return;
    auth.ensureLogin(this).then((ok) => {
      if (!ok) overlayRouter.back({ fallbackUrl: '/pages/home/home?view=heart' });
    });
  },

  onUnload() {
    this.clearCountdown();
  },

  // ── Field handlers (shared field model with heart-edit) ──
  onField(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ ['form.' + field]: e.detail.value });
  },

  onDate(e) {
    this.setData({ 'form.birthDate': e.detail.value });
  },

  onPicker(e) {
    const field = e.currentTarget.dataset.field;
    const i = +e.detail.value;
    const values = PICKER_VALUES[field];
    if (!values) return;
    this.setData({ ['form.' + field]: values[i] || '', [field + 'Index']: i });
  },

  onGender(e) {
    const i = +e.detail.value;
    this.setData({ genderIndex: i, 'form.gender': GENDER_VALUES[i] || '' });
  },

  toggleSeek(e) {
    const v = e.currentTarget.dataset.v;
    if (!v || !this.data.form) return;
    const arr = (this.data.form.seekingGenders || []).slice();
    const i = arr.indexOf(v);
    if (i === -1) arr.push(v);
    else arr.splice(i, 1);
    this.setData({ 'form.seekingGenders': arr, seeking: markSeeking(arr) });
  },

  toggleMulti(e) {
    const field = e.currentTarget.dataset.field;
    const v = e.currentTarget.dataset.v;
    const config = MULTI[field];
    if (!config || !v || !this.data.form) return;
    const arr = (this.data.form[field] || []).slice();
    const i = arr.indexOf(v);
    if (i === -1) {
      if (config.max && arr.length >= config.max) {
        wx.showToast({ title: '最多选择 ' + config.max + ' 项', icon: 'none' });
        return;
      }
      arr.push(v);
    } else {
      arr.splice(i, 1);
    }
    const patch = { ['form.' + field]: arr };
    if (field === 'interestTags') patch.interestGroups = markInterestGroups(arr);
    else patch[config.state] = markOptions(config.source, arr);
    this.setData(patch);
  },

  onOpener(e) {
    const i = +e.currentTarget.dataset.i;
    this.setData({ ['form.openers[' + i + ']']: e.detail.value });
  },

  addPhoto() {
    const photos = (this.data.form && this.data.form.photos) || [];
    if (photos.length >= 9) {
      wx.showToast({ title: '最多 9 张照片', icon: 'none' });
      return;
    }
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      success: (res) => {
        const fp = res.tempFiles[0].tempFilePath;
        const ext = (fp.match(/\.\w+$/) || ['.jpg'])[0];
        wx.showLoading({ title: '上传中', mask: true });
        wx.cloud.uploadFile({
          cloudPath: 'heart/' + Date.now() + ext,
          filePath: fp,
          success: (u) => {
            wx.hideLoading();
            this.setData({ 'form.photos': photos.concat(u.fileID), stepError: false });
          },
          fail: () => {
            wx.hideLoading();
            wx.showToast({ title: '上传失败', icon: 'none' });
          },
        });
      },
    });
  },

  removePhoto(e) {
    const i = +e.currentTarget.dataset.i;
    const photos = ((this.data.form && this.data.form.photos) || []).slice();
    photos.splice(i, 1);
    this.setData({ 'form.photos': photos });
  },

  addCheckinPhoto() {
    const photos = (this.data.form && this.data.form.checkinPhotos) || [];
    if (photos.length >= 3) {
      wx.showToast({ title: '最多 3 张打卡照片', icon: 'none' });
      return;
    }
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      success: (res) => {
        const fp = res.tempFiles[0].tempFilePath;
        const ext = (fp.match(/\.\w+$/) || ['.jpg'])[0];
        wx.showLoading({ title: '上传中', mask: true });
        wx.cloud.uploadFile({
          cloudPath: 'heart-checkin/' + Date.now() + ext,
          filePath: fp,
          success: (u) => {
            wx.hideLoading();
            this.setData({ 'form.checkinPhotos': photos.concat(u.fileID) });
          },
          fail: () => {
            wx.hideLoading();
            wx.showToast({ title: '上传失败', icon: 'none' });
          },
        });
      },
    });
  },

  removeCheckinPhoto(e) {
    const i = +e.currentTarget.dataset.i;
    const photos = ((this.data.form && this.data.form.checkinPhotos) || []).slice();
    photos.splice(i, 1);
    this.setData({ 'form.checkinPhotos': photos });
  },

  // ── Phone verification (front-end mock) ──
  // sendCode/confirmCode are the seams a real SMS backend would plug into. The
  // phone number is never written to the form nor submitted to the cloud.
  sendCodeApi() {
    return Promise.resolve({ ok: true });
  },
  confirmCodeApi(phone, code) {
    return Promise.resolve({ ok: (code || '').trim().length >= 4 });
  },

  onPhoneInput(e) {
    this.setData({ 'phone.number': e.detail.value });
  },

  onCodeInput(e) {
    this.setData({ 'phone.code': e.detail.value });
  },

  sendCode() {
    if (this.data.phone.countdown) return;
    const num = (this.data.phone.number || '').trim();
    if (!/^1\d{10}$/.test(num)) {
      wx.showToast({ title: '请输入正确的手机号', icon: 'none' });
      return;
    }
    this.sendCodeApi(num).then(() => {
      this.setData({ 'phone.sent': true });
      this.startCountdown();
      wx.showToast({ title: '验证码已发送', icon: 'none' });
    });
  },

  startCountdown() {
    this.clearCountdown();
    this.setData({ 'phone.countdown': 60 });
    this._codeTimer = setInterval(() => {
      const left = (this.data.phone.countdown || 0) - 1;
      if (left <= 0) {
        this.clearCountdown();
        this.setData({ 'phone.countdown': 0 });
      } else {
        this.setData({ 'phone.countdown': left });
      }
    }, 1000);
  },

  clearCountdown() {
    if (this._codeTimer) {
      clearInterval(this._codeTimer);
      this._codeTimer = null;
    }
  },

  confirmCode() {
    if (this.data.phone.verified) return;
    if (!this.data.phone.sent) {
      wx.showToast({ title: '请先获取验证码', icon: 'none' });
      return;
    }
    this.confirmCodeApi(this.data.phone.number, this.data.phone.code).then((res) => {
      if (res && res.ok) {
        this.clearCountdown();
        this.setData({ 'phone.countdown': 0, 'phone.verified': true, stepError: false });
        wx.showToast({ title: '验证成功', icon: 'success' });
      } else {
        wx.showToast({ title: '验证码不正确', icon: 'none' });
      }
    });
  },

  // ── Step navigation ──
  stepValid(s) {
    const f = this.data.form || {};
    switch (s) {
      case 0: return !!this.data.phone.verified;
      case 1: return Array.isArray(f.photos) && f.photos.length >= 3;
      case 2: return !!f.birthDate;
      case 3: return !!f.gender && Array.isArray(f.seekingGenders) && f.seekingGenders.length > 0;
      case 4: return !!f.city;
      case 5: return !!f.datingGoal;
      case 6: return !!f.education && !!f.industry && !!(f.jobTitle || '').trim();
      case 7: return !!f.mbti && !!(f.displayName || '').trim();
      default: return true;
    }
  },

  goStep(n) {
    this.setData(progressPatch(n));
  },

  next() {
    const step = this.data.step;
    if (step < SUCCESS_STEP && !this.stepValid(step)) {
      this.setData({ stepError: true });
      return;
    }
    // Required block done → create the profile, only reveal success on success.
    if (step === SUCCESS_STEP - 1) {
      this.submitRequired();
      return;
    }
    this.goStep(Math.min(step + 1, LAST_STEP));
  },

  prev() {
    const step = this.data.step;
    if (step === SUCCESS_STEP) return;
    if (step === 9) {
      this.goStep(SUCCESS_STEP); // optional 第一步返回成功插页
      return;
    }
    if (step > 0) this.goStep(step - 1);
  },

  skip() {
    const step = this.data.step;
    if (step < 9) return;
    if (step === LAST_STEP) {
      this.exitWithOptional();
      return;
    }
    this.goStep(step + 1);
  },

  skipAll() {
    this.exitWithOptional();
  },

  // ── Submission (shared upsert; no new cloud fn / schema) ──
  submitRequired() {
    if (this.data.saving) return;
    const f = normalizeForm(this.data.form || {});
    const missing = missingRequired(f);
    this.setData({ form: f });
    if (missing.length) {
      this.setData({ stepError: true });
      wx.showToast({ title: '请补充：' + missing[0], icon: 'none' });
      return;
    }
    this.setData({ saving: true });
    wx.showLoading({ title: '创建中', mask: true });
    api.upsertHeartProfile(pick(f))
      .then(() => {
        heartProfileEvents.markChanged();
        wx.hideLoading();
        this.setData({ saving: false, created: true });
        this.goStep(SUCCESS_STEP);
      })
      .catch((e) => {
        wx.hideLoading();
        this.setData({ saving: false });
        wx.showToast({ title: (e && e.msg) || '创建失败', icon: 'none' });
      });
  },

  submitOptional() {
    const f = normalizeForm(this.data.form || {});
    this.setData({ form: f });
    return api.upsertHeartProfile(pick(f)).then(() => heartProfileEvents.markChanged());
  },

  // ── Exit flows ──
  goPolish() {
    this.goStep(9);
  },

  goBrowse() {
    // Profile already created at step 7; nothing new to persist.
    this.closeToHeart();
  },

  // step 11 完成 / 中途跳过退出:带选填再 upsert 一次(云端走更新)。
  exitWithOptional() {
    if (this.data.saving) return;
    this.setData({ saving: true });
    wx.showLoading({ title: '保存中', mask: true });
    this.submitOptional()
      .then(() => {
        wx.hideLoading();
        this.setData({ saving: false });
        this.closeToHeart();
      })
      .catch(() => {
        // Required data is already published; don't trap the user on a retry.
        wx.hideLoading();
        this.setData({ saving: false });
        this.closeToHeart();
      });
  },

  onClose() {
    if (this.data.created) this.exitWithOptional();
    else this.closeToHeart(); // 必填未齐就关闭:不提交,needsProfile 仍 true。
  },

  closeToHeart() {
    overlayRouter.toHomeView('heart');
  },

  noop() {},
};
