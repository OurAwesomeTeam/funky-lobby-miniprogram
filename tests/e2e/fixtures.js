const PROD_ENV = 'funky-lobby-release-env-d3a9637e';
const E2E_CLOUD_ENV = 'cloud1-d5gbek9nyfa557917';

const EVENT_ID = 'e2e-main-event';
const EVENT_TITLE = 'Funky Open Night';
const UPDATED_EVENT_TITLE = 'E2E Open Night Updated';
const PAST_EVENTS = {
  registeredOnly: 'e2e-past-registered',
  favoriteOnly: 'e2e-past-favorite',
  registeredAndFavorite: 'e2e-past-both',
};

const HEART = {
  currentName: 'Kai 凯',
  editedName: 'Kai 凯 Updated',
  skipTargetId: 'e2e-heart-skip',
  likeTargetId: 'e2e-heart-like',
  mutualTargetId: 'e2e-heart-mutual',
  genderMismatchTargetId: 'e2e-heart-gender-mismatch',
  seekingMismatchTargetId: 'e2e-heart-seeking-mismatch',
  hiddenTargetId: 'e2e-heart-hidden',
  draftTargetId: 'e2e-heart-draft',
};

const CURRENT_PROFILE = {
  displayName: HEART.currentName,
  gender: 'male',
  seekingGenders: ['female', 'non_binary_or_other'],
  birthDate: '1996-04-20',
  city: '上海 - 静安',
  datingGoal: '寻找长期的伴侣',
  education: '硕士',
  industry: '建筑',
  jobTitle: '建筑师',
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
  tagline: '画图到半夜，下班只想去吃一碗 ramen。',
  bio: '事务所小合伙人。喜欢老房子、布鲁斯、骑车、爬山。不抽烟，喝一点酒。性格偏闷但不冷，一旦聊到喜欢的东西会停不下来。',
  openers: ['你第一次来 Funky Lobby 是哪一天？', '最近看过哪部电影或哪场演出让你印象很深？', '如果周末只安排一件小事，你会选咖啡、展览还是散步？'],
  favoriteSinger: '陈绮贞 / Laufey / 藤井风',
  photos: [
    '/images/heart_portrait_kai.jpg',
    '/images/space_dining_wide.png',
    '/images/space_storefront.png',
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
