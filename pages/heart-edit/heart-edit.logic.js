const api = require('../../utils/api.js');
const data = require('../../utils/data.js');
const auth = require('../../utils/auth.js');
const overlayRouter = require('../../utils/overlay-router.js');
const heartProfileEvents = require('../../utils/heart-profile-events.js');

const GENDER_VALUES = [''].concat(data.HEART_GENDERS.map((g) => g.value));
const GENDER_LABELS = [{ value: '', label: '请选择' }].concat(data.HEART_GENDERS);
const PICKER_VALUES = {
  city: [''].concat(data.HEART_LOCATIONS),
  datingGoal: [''].concat(data.HEART_DATING_GOALS),
  education: [''].concat(data.HEART_EDUCATIONS),
  industry: [''].concat(data.HEART_INDUSTRIES),
  mbti: [''].concat(data.HEART_MBTI),
  hometown: [''].concat(data.HEART_HOMETOWNS.filter((v) => v !== '暂不填写')),
  livingStyle: [''].concat(data.HEART_LIVING_STYLES.filter((v) => v !== '暂不填写')),
  relationshipStatus: [''].concat(data.HEART_RELATIONSHIP_STATUS.filter((v) => v !== '暂不填写')),
  childrenStatus: [''].concat(data.HEART_CHILDREN_STATUS.filter((v) => v !== '暂不填写')),
  incomeRange: data.HEART_INCOMES,
  storeVisitFrequency: [''].concat(data.HEART_STORE_VISITS.filter((v) => v !== '暂不填写')),
  smoking: [''].concat(data.HEART_SMOKING.filter((v) => v !== '暂不填写')),
  drinking: [''].concat(data.HEART_DRINKING.filter((v) => v !== '暂不填写')),
  fitness: [''].concat(data.HEART_FITNESS.filter((v) => v !== '暂不填写')),
  marriagePlan: [''].concat(data.HEART_MARRIAGE_PLANS.filter((v) => v !== '暂不填写')),
};
const PICKER_LABELS = {
  city: ['请选择所在地'].concat(data.HEART_LOCATIONS),
  datingGoal: ['请选择交友目标'].concat(data.HEART_DATING_GOALS),
  education: ['请选择学历'].concat(data.HEART_EDUCATIONS),
  industry: ['请选择行业'].concat(data.HEART_INDUSTRIES),
  mbti: ['请选择 MBTI'].concat(data.HEART_MBTI),
  hometown: ['暂不填写'].concat(data.HEART_HOMETOWNS.filter((v) => v !== '暂不填写')),
  livingStyle: ['暂不填写'].concat(data.HEART_LIVING_STYLES.filter((v) => v !== '暂不填写')),
  relationshipStatus: ['暂不填写'].concat(data.HEART_RELATIONSHIP_STATUS.filter((v) => v !== '暂不填写')),
  childrenStatus: ['暂不填写'].concat(data.HEART_CHILDREN_STATUS.filter((v) => v !== '暂不填写')),
  incomeRange: data.HEART_INCOMES,
  storeVisitFrequency: ['暂不填写'].concat(data.HEART_STORE_VISITS.filter((v) => v !== '暂不填写')),
  smoking: ['暂不填写'].concat(data.HEART_SMOKING.filter((v) => v !== '暂不填写')),
  drinking: ['暂不填写'].concat(data.HEART_DRINKING.filter((v) => v !== '暂不填写')),
  fitness: ['暂不填写'].concat(data.HEART_FITNESS.filter((v) => v !== '暂不填写')),
  marriagePlan: ['暂不填写'].concat(data.HEART_MARRIAGE_PLANS.filter((v) => v !== '暂不填写')),
};
const MULTI = {
  storeTimeSlots: { source: data.HEART_STORE_TIMES, state: 'storeTimeSlotOptions' },
  pets: { source: data.HEART_PETS, state: 'petOptions' },
  languages: { source: data.HEART_LANGUAGES, state: 'languageOptions' },
  partnerQualities: { source: data.HEART_PARTNER_QUALITIES, state: 'partnerQualityOptions', max: 3 },
  interestTags: { source: null, state: 'interestGroups', max: 8 },
};
const BLANK = {
  displayName: '',
  gender: '',
  seekingGenders: [],
  birthDate: '',
  city: '',
  datingGoal: '',
  education: '',
  industry: '',
  jobTitle: '',
  mbti: '',
  heightCm: '',
  hometown: '',
  livingStyle: '',
  relationshipStatus: '',
  childrenStatus: '',
  incomeRange: '暂不公开',
  companyName: '',
  schoolName: '',
  storeVisitFrequency: '',
  storeTimeSlots: [],
  checkinPhotos: [],
  smoking: '',
  drinking: '',
  fitness: '',
  pets: [],
  languages: [],
  marriagePlan: '',
  partnerQualities: [],
  interestTags: [],
  bio: '',
  openers: ['', '', ''],
  favoriteSinger: '',
  photos: [],
  photoTint: 'none',
  roomNo: '',
  privacy: {
    hideAge: false,
    hideIncomeEducation: false,
    hideDistrict: false,
  },
};
const EDITABLE = [
  'displayName', 'gender', 'seekingGenders', 'birthDate', 'city', 'datingGoal',
  'education', 'industry', 'jobTitle', 'mbti', 'heightCm', 'hometown',
  'livingStyle', 'relationshipStatus', 'childrenStatus', 'incomeRange',
  'companyName', 'schoolName', 'storeVisitFrequency', 'storeTimeSlots',
  'checkinPhotos', 'smoking', 'drinking', 'fitness', 'pets', 'languages',
  'marriagePlan', 'partnerQualities', 'interestTags', 'bio', 'openers',
  'favoriteSinger', 'photos', 'photoTint', 'roomNo', 'privacy',
];

function copyArray(value) {
  return Array.isArray(value) ? value.slice() : [];
}

function pick(obj) {
  const o = {};
  EDITABLE.forEach((k) => {
    if (obj[k] !== undefined) o[k] = obj[k];
  });
  o.occupation = [o.industry, o.jobTitle].filter(Boolean).join(' · ');
  return o;
}

function cloneBlank() {
  const form = Object.assign({}, BLANK);
  form.seekingGenders = [];
  form.storeTimeSlots = [];
  form.pets = [];
  form.languages = [];
  form.partnerQualities = [];
  form.interestTags = [];
  form.openers = ['', '', ''];
  form.photos = [];
  form.checkinPhotos = [];
  form.privacy = Object.assign({}, BLANK.privacy);
  return form;
}

function normalizeForm(doc) {
  const form = Object.assign(cloneBlank(), pick(doc || {}));
  form.seekingGenders = copyArray(form.seekingGenders);
  form.storeTimeSlots = copyArray(form.storeTimeSlots);
  form.pets = copyArray(form.pets);
  form.languages = copyArray(form.languages);
  form.partnerQualities = copyArray(form.partnerQualities);
  form.interestTags = copyArray(form.interestTags);
  form.photos = copyArray(form.photos);
  form.checkinPhotos = copyArray(form.checkinPhotos);
  form.openers = copyArray(form.openers).concat(['', '', '']).slice(0, 3);
  form.privacy = Object.assign({}, BLANK.privacy, form.privacy || {});
  if (!form.jobTitle && form.occupation && form.industry && form.occupation.indexOf(form.industry) === 0) {
    form.jobTitle = form.occupation.replace(form.industry, '').replace(/^ · /, '');
  }
  return form;
}

function markSeeking(values) {
  const selected = values || [];
  return data.HEART_SEEKING.map((item) => Object.assign({}, item, {
    checked: selected.indexOf(item.value) > -1,
  }));
}

function markOptions(source, values) {
  const selected = values || [];
  return source.map((label) => ({
    label,
    value: label,
    checked: selected.indexOf(label) > -1,
  }));
}

function markInterestGroups(values) {
  const selected = values || [];
  return data.HEART_INTEREST_GROUPS.map((group) => ({
    title: group.title,
    items: group.items.map((label) => ({
      label,
      value: label,
      checked: selected.indexOf(label) > -1,
    })),
  }));
}

function indexOfValue(field, value) {
  const values = field === 'gender' ? GENDER_VALUES : PICKER_VALUES[field];
  const i = values ? values.indexOf(value) : -1;
  return i > -1 ? i : 0;
}

function missingRequired(form) {
  const missing = [];
  if (!form.displayName || !form.displayName.trim()) missing.push('昵称');
  if (!Array.isArray(form.photos) || form.photos.length < 3) missing.push('头像和至少 2 张生活照');
  if (!form.birthDate) missing.push('出生日期');
  if (!form.gender) missing.push('本人性别');
  if (!Array.isArray(form.seekingGenders) || !form.seekingGenders.length) missing.push('想匹配的对象');
  if (!form.city) missing.push('所在地');
  if (!form.datingGoal) missing.push('交友目标');
  if (!form.education) missing.push('最高学历');
  if (!form.industry) missing.push('当前行业');
  if (!form.jobTitle || !form.jobTitle.trim()) missing.push('岗位名称');
  if (!form.mbti) missing.push('MBTI');
  return missing;
}

function completionPatch(form) {
  const missing = missingRequired(form || {});
  const total = 11;
  return {
    missingRequired: missing,
    completionReady: missing.length === 0,
    completionText: missing.length
      ? '必填还差 ' + missing.length + ' 项：' + missing.slice(0, 2).join('、')
      : '必填已完成，可以发布',
    completionRatio: Math.max(0, Math.round(((total - missing.length) / total) * 100)),
  };
}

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
      const form = normalizeForm(doc);
      this.setData({
        isNew: !doc,
        form,
        seeking: markSeeking(form.seekingGenders),
        storeTimeSlotOptions: markOptions(data.HEART_STORE_TIMES, form.storeTimeSlots),
        petOptions: markOptions(data.HEART_PETS, form.pets),
        languageOptions: markOptions(data.HEART_LANGUAGES, form.languages),
        partnerQualityOptions: markOptions(data.HEART_PARTNER_QUALITIES, form.partnerQualities),
        interestGroups: markInterestGroups(form.interestTags),
        genderIndex: indexOfValue('gender', form.gender),
        cityIndex: indexOfValue('city', form.city),
        datingGoalIndex: indexOfValue('datingGoal', form.datingGoal),
        educationIndex: indexOfValue('education', form.education),
        industryIndex: indexOfValue('industry', form.industry),
        mbtiIndex: indexOfValue('mbti', form.mbti),
        hometownIndex: indexOfValue('hometown', form.hometown),
        livingStyleIndex: indexOfValue('livingStyle', form.livingStyle),
        relationshipStatusIndex: indexOfValue('relationshipStatus', form.relationshipStatus),
        childrenStatusIndex: indexOfValue('childrenStatus', form.childrenStatus),
        incomeRangeIndex: indexOfValue('incomeRange', form.incomeRange),
        storeVisitFrequencyIndex: indexOfValue('storeVisitFrequency', form.storeVisitFrequency),
        smokingIndex: indexOfValue('smoking', form.smoking),
        drinkingIndex: indexOfValue('drinking', form.drinking),
        fitnessIndex: indexOfValue('fitness', form.fitness),
        marriagePlanIndex: indexOfValue('marriagePlan', form.marriagePlan),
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
