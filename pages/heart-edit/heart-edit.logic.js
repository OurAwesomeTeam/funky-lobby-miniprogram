const api = require('../../utils/api.js');
const data = require('../../utils/data.js');
const auth = require('../../utils/auth.js');
const overlayRouter = require('../../utils/overlay-router.js');
const heartProfileEvents = require('../../utils/heart-profile-events.js');
const form = require('../../utils/heart-profile-form.js');

// Field model, validation and upsert projection now live in the shared module so
// the create wizard (pages/heart-wizard) and this editor stay in lock-step.
const {
  GENDER_VALUES, GENDER_LABELS, PICKER_VALUES, PICKER_LABELS, MULTI,
  pick, cloneBlank, normalizeForm, markSeeking, markOptions, markInterestGroups,
  indexOfValue, missingRequired, completionPatch,
} = form;

module.exports = {
  data: {
    isNew: true,
    saving: false,
    form: null,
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
    completionText: '必填还差 11 项',
    completionReady: false,
    completionRatio: 0,
    missingRequired: [],
  },

  onLoad() {
    if (auth.isLoggedIn()) this.loadProfile();
  },

  onReady() {
    if (auth.isLoggedIn()) return;
    auth.ensureLogin(this).then((ok) => {
      if (!ok) {
        overlayRouter.back({ fallbackUrl: '/pages/home/home?view=discover' });
        return;
      }
      this.loadProfile();
    });
  },

  loadProfile() {
    api.myHeartProfile().then((doc) => {
      const f = normalizeForm(doc);
      this.setData({
        isNew: !doc,
        form: f,
        seeking: markSeeking(f.seekingGenders),
        storeTimeSlotOptions: markOptions(data.HEART_STORE_TIMES, f.storeTimeSlots),
        petOptions: markOptions(data.HEART_PETS, f.pets),
        languageOptions: markOptions(data.HEART_LANGUAGES, f.languages),
        partnerQualityOptions: markOptions(data.HEART_PARTNER_QUALITIES, f.partnerQualities),
        interestGroups: markInterestGroups(f.interestTags),
        genderIndex: indexOfValue('gender', f.gender),
        cityIndex: indexOfValue('city', f.city),
        datingGoalIndex: indexOfValue('datingGoal', f.datingGoal),
        educationIndex: indexOfValue('education', f.education),
        industryIndex: indexOfValue('industry', f.industry),
        mbtiIndex: indexOfValue('mbti', f.mbti),
        hometownIndex: indexOfValue('hometown', f.hometown),
        livingStyleIndex: indexOfValue('livingStyle', f.livingStyle),
        relationshipStatusIndex: indexOfValue('relationshipStatus', f.relationshipStatus),
        childrenStatusIndex: indexOfValue('childrenStatus', f.childrenStatus),
        incomeRangeIndex: indexOfValue('incomeRange', f.incomeRange),
        storeVisitFrequencyIndex: indexOfValue('storeVisitFrequency', f.storeVisitFrequency),
        smokingIndex: indexOfValue('smoking', f.smoking),
        drinkingIndex: indexOfValue('drinking', f.drinking),
        fitnessIndex: indexOfValue('fitness', f.fitness),
        marriagePlanIndex: indexOfValue('marriagePlan', f.marriagePlan),
      }, () => this.updateCompletion());
    });
  },

  updateCompletion() {
    if (!this.data.form) return;
    this.setData(completionPatch(this.data.form));
  },

  patchForm(patch) {
    this.setData(patch, () => this.updateCompletion());
  },

  onField(e) {
    const field = e.currentTarget.dataset.field;
    this.patchForm({ ['form.' + field]: e.detail.value });
  },

  onDate(e) {
    this.patchForm({ 'form.birthDate': e.detail.value });
  },

  onPicker(e) {
    const field = e.currentTarget.dataset.field;
    const i = +e.detail.value;
    const values = PICKER_VALUES[field];
    if (!values) return;
    this.patchForm({
      ['form.' + field]: values[i] || '',
      [field + 'Index']: i,
    });
  },

  onGender(e) {
    const i = +e.detail.value;
    this.patchForm({ genderIndex: i, 'form.gender': GENDER_VALUES[i] || '' });
  },

  toggleSeek(e) {
    const v = e.currentTarget.dataset.v;
    if (!v || !this.data.form) return;
    const arr = (this.data.form.seekingGenders || []).slice();
    const i = arr.indexOf(v);
    if (i === -1) arr.push(v);
    else arr.splice(i, 1);
    this.patchForm({ 'form.seekingGenders': arr, seeking: markSeeking(arr) });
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
    this.patchForm(patch);
  },

  onOpener(e) {
    const i = +e.currentTarget.dataset.i;
    this.patchForm({ ['form.openers[' + i + ']']: e.detail.value });
  },

  onPrivacy(e) {
    const field = e.currentTarget.dataset.field;
    this.patchForm({ ['form.privacy.' + field]: !!e.detail.value });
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
            this.patchForm({ 'form.photos': photos.concat(u.fileID) });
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
    this.patchForm({ 'form.photos': photos });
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
            this.patchForm({ 'form.checkinPhotos': photos.concat(u.fileID) });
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
    this.patchForm({ 'form.checkinPhotos': photos });
  },

  cancel() {
    overlayRouter.back({ fallbackUrl: '/pages/my-heart/my-heart' });
  },

  save() {
    if (this.data.saving) return;
    const f = normalizeForm(this.data.form || {});
    const missing = missingRequired(f);
    this.setData(Object.assign({ form: f }, completionPatch(f)));
    if (missing.length) {
      wx.showToast({ title: '请补充：' + missing[0], icon: 'none' });
      return;
    }
    this.setData({ saving: true });
    wx.showLoading({ title: '保存中', mask: true });
    api.upsertHeartProfile(pick(f))
      .then(() => {
        heartProfileEvents.markChanged();
        wx.hideLoading();
        this.setData({ saving: false });
        overlayRouter.replaceAll('/pages/my-heart/my-heart');
      })
      .catch((e) => {
        wx.hideLoading();
        this.setData({ saving: false });
        wx.showToast({ title: (e && e.msg) || '保存失败', icon: 'none' });
      });
  },
};
