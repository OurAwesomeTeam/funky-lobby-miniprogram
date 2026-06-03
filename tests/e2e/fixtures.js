const PROD_ENV = 'funky-lobby-release-env-d3a9637e';
const E2E_CLOUD_ENV = 'cloud1-d5gbek9nyfa557917';

const EVENT_ID = 'e2e-main-event';
const EVENT_TITLE = 'E2E Open Night';
const UPDATED_EVENT_TITLE = 'E2E Open Night Updated';
const PAST_EVENTS = {
  registeredOnly: 'e2e-past-registered',
  favoriteOnly: 'e2e-past-favorite',
  registeredAndFavorite: 'e2e-past-both',
};

const HEART = {
  currentName: 'E2E Daisy',
  editedName: 'E2E Daisy Updated',
  passTargetId: 'e2e-heart-pass',
  likeTargetId: 'e2e-heart-like',
  mutualTargetId: 'e2e-heart-mutual',
  genderMismatchTargetId: 'e2e-heart-gender-mismatch',
  seekingMismatchTargetId: 'e2e-heart-seeking-mismatch',
  hiddenTargetId: 'e2e-heart-hidden',
  draftTargetId: 'e2e-heart-draft',
};

const CURRENT_PROFILE = {
  displayName: HEART.currentName,
  gender: 'female',
  seekingGenders: ['male'],
  ageRange: '26-28',
  city: '上海',
  occupation: '测试编辑',
  incomeRange: '15-25k',
  tagline: '自动化测试资料',
  bio: '这是一份端到端测试创建的心动资料。',
  photos: ['/images/heart_portrait_1.jpg'],
  photoTint: 'none',
  roomNo: 'E2E',
};

module.exports = {
  PROD_ENV,
  E2E_CLOUD_ENV,
  EVENT_ID,
  EVENT_TITLE,
  UPDATED_EVENT_TITLE,
  PAST_EVENTS,
  HEART,
  CURRENT_PROFILE,
};
