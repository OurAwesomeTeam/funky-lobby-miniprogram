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
  datingGoal: '认真恋爱，奔结婚',
  education: '硕士',
  industry: '自媒体',
  jobTitle: '内容策划负责人',
  mbti: 'ENFP',
  heightCm: '168',
  hometown: '上海',
  livingStyle: '独居',
  relationshipStatus: '未婚',
  childrenStatus: '无子女',
  incomeRange: '3w-5w',
  companyName: 'Funky Test Lab 内容组',
  schoolName: 'E2E University 新闻传播学院',
  storeVisitFrequency: '资深老客',
  storeTimeSlots: ['工作日晚间', '周末白天', '周末深夜'],
  smoking: '不抽烟',
  drinking: '周末小酌',
  fitness: '规律健身撸铁',
  pets: ['养猫', '养狗', '其他宠物'],
  languages: ['普通话', '英语', '日语', '其他小语种'],
  marriagePlan: '1-3 年内考虑结婚',
  partnerQualities: ['幽默', '上进', '情绪稳定'],
  interestTags: ['咖啡探店', '精酿品酒', '看电影', '话剧 live', '看书', '徒步露营', '自驾旅行', '酒馆小聚'],
  tagline: '周末常在 Funky Lobby，想认识能认真聊天也能一起松弛喝一杯的人。',
  bio: '这是一份端到端测试创建的完整心动资料。平时做内容策划，工作日晚上会来 Funky Lobby 坐一会儿，周末喜欢看展、看电影、试新的咖啡店，也会安排短途徒步。希望对方表达直接、情绪稳定，有自己的生活节奏，也愿意认真了解彼此。',
  openers: ['你第一次来 Funky Lobby 是哪一天？', '最近看过哪部电影或哪场演出让你印象很深？', '如果周末只安排一件小事，你会选咖啡、展览还是散步？'],
  favoriteSinger: '陈绮贞 / Laufey / 藤井风',
  photos: [
    '/images/e2e_heart_daisy.jpg',
    '/images/e2e_heart_mutual.jpg',
    '/images/e2e_event_open_night.jpg',
    '/images/e2e_heart_like.jpg',
    '/images/e2e_heart_pass.jpg',
  ],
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
