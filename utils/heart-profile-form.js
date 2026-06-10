// Shared heart-profile form model: option dictionaries, the blank form shape,
// and the pure helpers that normalize / validate / project it.
//
// Extracted from pages/heart-edit/heart-edit.logic.js so the multi-step create
// wizard (pages/heart-wizard) and the single-page editor (pages/heart-edit)
// build on exactly the same field set, validation, and upsert projection —
// without any backend / schema change.
const data = require('./data.js');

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
  GENDER_VALUES,
  GENDER_LABELS,
  PICKER_VALUES,
  PICKER_LABELS,
  MULTI,
  BLANK,
  EDITABLE,
  copyArray,
  pick,
  cloneBlank,
  normalizeForm,
  markSeeking,
  markOptions,
  markInterestGroups,
  indexOfValue,
  missingRequired,
  completionPatch,
};
