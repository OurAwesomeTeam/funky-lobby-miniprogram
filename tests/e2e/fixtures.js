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
  birthDate: '1998-04-12',
  city: '上海 - 徐汇',
  datingGoal: '同城探店，喝酒结伴',
  education: '本科',
  industry: '自媒体',
  jobTitle: '测试编辑',
  mbti: 'ENFP',
  heightCm: '168',
  hometown: '上海',
  livingStyle: '独居',
  relationshipStatus: '未婚',
  childrenStatus: '无子女',
  incomeRange: '1w-3w',
  companyName: 'Funky Test Lab',
  schoolName: 'E2E University',
  storeVisitFrequency: '到访 1-3 次',
  storeTimeSlots: ['工作日晚间', '周末深夜'],
  smoking: '不抽烟',
  drinking: '周末小酌',
  fitness: '偶尔运动',
  pets: ['养猫'],
  languages: ['普通话', '英语'],
  marriagePlan: '暂无结婚生子计划',
  partnerQualities: ['幽默', '三观契合'],
  interestTags: ['咖啡探店', '精酿品酒', '看电影'],
  tagline: '自动化测试资料',
  bio: '这是一份端到端测试创建的心动资料。',
  openers: ['你也常来 Funky Lobby 吗？', '最近看过什么好电影？', '下次一起喝一杯？'],
  favoriteSinger: '测试歌手',
  photos: ['/images/e2e_heart_daisy.jpg', '/images/e2e_heart_mutual.jpg', '/images/e2e_event_open_night.jpg'],
  photoTint: 'none',
  roomNo: 'E2E',
  privacy: {
    hideAge: false,
    hideIncomeEducation: false,
    hideDistrict: false,
  },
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
