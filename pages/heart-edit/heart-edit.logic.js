const api = require('../../utils/api.js');
const data = require('../../utils/data.js');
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
    // Identity = OpenID; editing requires an existing profile but no login step.
    this.loadProfile();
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
    const remaining = 9 - photos.length;
    if (remaining <= 0) {
      wx.showToast({ title: '最多 9 张照片', icon: 'none' });
      return;
    }
    wx.chooseMedia({
      count: remaining,
      mediaType: ['image'],
      sizeType: ['compressed'],
      success: (res) => {
        const files = res.tempFiles || [];
        if (!files.length) return;
        this.uploadPhotos(files, 'heart/').then((ids) => {
          if (ids.length) this.patchForm({ 'form.photos': photos.concat(ids) });
          if (ids.length < files.length) wx.showToast({ title: '部分照片上传失败', icon: 'none' });
        });
      },
    });
  },

  // Upload several chosen images in parallel, tolerating individual failures:
  // resolves with the fileIDs that uploaded successfully (order preserved).
  uploadPhotos(files, prefix) {
    wx.showLoading({ title: '上传中', mask: true });
    const stamp = Date.now();
    const uploads = files.map((file, i) => new Promise((resolve) => {
      const fp = file.tempFilePath;
      const ext = (fp.match(/\.\w+$/) || ['.jpg'])[0];
      wx.cloud.uploadFile({
        cloudPath: prefix + stamp + '_' + i + ext,
        filePath: fp,
        success: (u) => resolve(u.fileID),
        fail: () => resolve(null),
      });
    }));
    return Promise.all(uploads).then((ids) => {
      wx.hideLoading();
      return ids.filter(Boolean);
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
    const remaining = 3 - photos.length;
    if (remaining <= 0) {
      wx.showToast({ title: '最多 3 张打卡照片', icon: 'none' });
      return;
    }
    wx.chooseMedia({
      count: remaining,
      mediaType: ['image'],
      sizeType: ['compressed'],
      success: (res) => {
        const files = res.tempFiles || [];
        if (!files.length) return;
        this.uploadPhotos(files, 'heart-checkin/').then((ids) => {
          if (ids.length) this.patchForm({ 'form.checkinPhotos': photos.concat(ids) });
          if (ids.length < files.length) wx.showToast({ title: '部分照片上传失败', icon: 'none' });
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
    overlayRouter.back({ fallbackUrl: '/pages/heart-my-profile/heart-my-profile' });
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
        overlayRouter.replaceAll('/pages/heart-my-profile/heart-my-profile');
      })
      .catch((e) => {
        wx.hideLoading();
        this.setData({ saving: false });
        wx.showToast({ title: (e && e.msg) || '保存失败', icon: 'none' });
      });
  },
};
