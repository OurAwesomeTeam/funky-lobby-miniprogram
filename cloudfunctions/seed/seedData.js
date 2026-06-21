// Seed payload for bootstrap-only data. Real events are created and managed in
// the cloud admin UI now, so seed must not create fake event records.
const EVENTS = [];

// Demo heart profiles. _openid uses synthetic 'seed-*' ids so the browse deck
// has content before real users create their own profiles.
const HEART_PROFILES = [
  {
    _openid: 'seed-h-yuyu', displayName: '小柚', gender: 'female',
    seekingGenders: ['male', 'non_binary_or_other'], birthDate: '1998-03-18',
    ageRange: '28 岁 · 双鱼座',
    city: '上海 - 静安', datingGoal: '轻松约会，随缘相处',
    education: '本科', industry: '自媒体', jobTitle: '插画师', occupation: '自媒体 · 插画师',
    mbti: 'INFP', heightCm: '165', hometown: '杭州', livingStyle: '独居',
    relationshipStatus: '未婚', childrenStatus: '无子女', incomeRange: '1w-3w',
    companyName: '自由插画工作室', schoolName: '中国美术学院', storeVisitFrequency: '到访 1-3 次',
    storeTimeSlots: ['工作日晚间'], smoking: '不抽烟', drinking: '周末小酌',
    fitness: '偶尔运动', pets: ['养猫'], languages: ['普通话', '英语'],
    marriagePlan: '暂无结婚生子计划', partnerQualities: ['幽默', '三观契合'],
    interestTags: ['咖啡探店', '看电影', '看书', '酒馆小聚'],
    tagline: '想找一个能一起跑去看周三深夜场的人。',
    bio: '住在静安，平时接插画和视觉内容项目。喜欢看冷门展、独立书店、自然酒、半夜的便利店。讨厌排队，也不太适应很吵的局。一周可以有一晚不说话，但希望对方也愿意一起散步、看电影、在吧台慢慢聊天。',
    openers: ['你最近看过什么展？', 'Funky Lobby 哪杯酒你最常点？', '下次一起看深夜场？'],
    favoriteSinger: 'Lana Del Rey',
    photos: [
      'cloud://funky-lobby-release-env-d3a9637e.6675-funky-lobby-release-env-d3a9637e-1438454485/heart/seed/generated-20260604/yuyu-1.jpg',
      'cloud://funky-lobby-release-env-d3a9637e.6675-funky-lobby-release-env-d3a9637e-1438454485/heart/seed/generated-20260604/yuyu-2.jpg',
      'cloud://funky-lobby-release-env-d3a9637e.6675-funky-lobby-release-env-d3a9637e-1438454485/heart/seed/generated-20260604/yuyu-3.jpg',
    ],
    photoTint: 'none', roomNo: '0723',
    privacy: { hideAge: false, hideIncomeEducation: false, hideDistrict: false },
    visible: true, flag: null, status: 'published',
  },
  {
    _openid: 'seed-h-kai', displayName: 'Kai 凯', gender: 'male',
    seekingGenders: ['male', 'female'], birthDate: '1994-10-03',
    ageRange: '31 岁 · 天秤座',
    city: '上海 - 徐汇', datingGoal: '认真恋爱，奔结婚',
    education: '硕士', industry: '自由职业', jobTitle: '建筑师', occupation: '自由职业 · 建筑师',
    mbti: 'INTJ', heightCm: '181', hometown: '南京', livingStyle: '独居',
    relationshipStatus: '未婚', childrenStatus: '无子女', incomeRange: '3w-5w',
    companyName: '合伙建筑工作室', schoolName: '同济大学', storeVisitFrequency: '资深老客',
    storeTimeSlots: ['周末深夜'], smoking: '不抽烟', drinking: '周末小酌',
    fitness: '规律健身撸铁', pets: ['无宠物'], languages: ['普通话', '英语'],
    marriagePlan: '1-3 年内考虑结婚', partnerQualities: ['专一', '情绪稳定'],
    interestTags: ['精酿品酒', '徒步露营', '看书'],
    tagline: '画图到半夜，下班只想去吃一碗 ramen。',
    bio: '事务所小合伙人，主要做城市更新和小型商业空间。喜欢老房子、布鲁斯、骑车、爬山。不抽烟，喝一点酒。性格偏闷但不冷，一旦聊到喜欢的东西会停不下来。希望认真认识一个生活节奏稳定、愿意一起规划周末的人。',
    openers: ['最近有不错的 ramen 店吗？', '你喜欢老房子吗？', '周末要不要去走走？'],
    favoriteSinger: 'John Mayer',
    photos: [
      'cloud://funky-lobby-release-env-d3a9637e.6675-funky-lobby-release-env-d3a9637e-1438454485/heart/seed/generated-20260604/kai-1.jpg',
      'cloud://funky-lobby-release-env-d3a9637e.6675-funky-lobby-release-env-d3a9637e-1438454485/heart/seed/generated-20260604/kai-2.jpg',
      'cloud://funky-lobby-release-env-d3a9637e.6675-funky-lobby-release-env-d3a9637e-1438454485/heart/seed/generated-20260604/kai-3.jpg',
    ],
    photoTint: 'yellow', roomNo: '1102',
    privacy: { hideAge: false, hideIncomeEducation: false, hideDistrict: false },
    visible: true, flag: null, status: 'published',
  },
  {
    _openid: 'seed-h-mu', displayName: 'Mu 木子', gender: 'non_binary_or_other',
    seekingGenders: ['male', 'female', 'non_binary_or_other'], birthDate: '2000-06-12',
    ageRange: '25 岁 · 双子座',
    city: '上海 - 长宁', datingGoal: '暂时观望，随便聊聊',
    education: '本科', industry: '自由职业', jobTitle: '独立音乐人', occupation: '自由职业 · 独立音乐人',
    mbti: 'ISFP', heightCm: '172', hometown: '上海', livingStyle: '合租',
    relationshipStatus: '未婚', childrenStatus: '无子女', incomeRange: '5k-1w',
    companyName: '独立音乐项目 Mu Works', schoolName: '', storeVisitFrequency: '到访 1-3 次',
    storeTimeSlots: ['工作日晚间', '周末深夜'], smoking: '偶尔应酬抽烟',
    drinking: '经常饮酒聚会', fitness: '几乎不运动', pets: ['养猫'],
    languages: ['普通话', '英语'], marriagePlan: '暂无结婚生子计划',
    partnerQualities: ['细心', '三观契合'], interestTags: ['主机游戏', '话剧 live', '精酿品酒'],
    tagline: '在写一张关于电梯和走廊的专辑。',
    bio: '做电子音乐，偶尔在小场子演出。养了一只叫"Lobby"的橘猫。喜欢慢慢认识人，不喜欢一上来就问星座、月薪、是不是 P 还是 J。最近在写一张关于电梯和走廊的专辑，也会在工作日晚上来 Lobby 找一张安静的桌子写采样。',
    openers: ['你最近在听什么？', '有喜欢的小场子吗？', '如果今晚只点一杯，你会点什么？'],
    favoriteSinger: 'FKJ',
    photos: [
      'cloud://funky-lobby-release-env-d3a9637e.6675-funky-lobby-release-env-d3a9637e-1438454485/heart/seed/generated-20260604/mu-1.jpg',
      'cloud://funky-lobby-release-env-d3a9637e.6675-funky-lobby-release-env-d3a9637e-1438454485/heart/seed/generated-20260604/mu-2.jpg',
      'cloud://funky-lobby-release-env-d3a9637e.6675-funky-lobby-release-env-d3a9637e-1438454485/heart/seed/generated-20260604/mu-3.jpg',
    ],
    photoTint: 'wine-deep', roomNo: '0808',
    privacy: { hideAge: false, hideIncomeEducation: true, hideDistrict: true },
    visible: true, flag: null, status: 'published',
  },
  {
    _openid: 'seed-h-x', displayName: 'X 阿建', gender: 'male',
    seekingGenders: ['male', 'female'], birthDate: '1991-12-09',
    ageRange: '34 岁 · 射手座',
    city: '上海 - 徐汇', datingGoal: '同城探店，喝酒结伴',
    education: '本科', industry: '自由职业', jobTitle: '独立摄影师', occupation: '自由职业 · 独立摄影师',
    mbti: 'ISTP', heightCm: '176', hometown: '苏州', livingStyle: '独居',
    relationshipStatus: '未婚', childrenStatus: '无子女', incomeRange: '3w-5w',
    companyName: '自由摄影工作室', schoolName: '上海视觉艺术学院', storeVisitFrequency: '资深老客',
    storeTimeSlots: ['周末深夜'], smoking: '偶尔应酬抽烟', drinking: '周末小酌',
    fitness: '偶尔运动', pets: ['无宠物'], languages: ['普通话'],
    marriagePlan: '暂无结婚生子计划', partnerQualities: ['颜值合眼缘', '情绪稳定'],
    interestTags: ['自驾旅行', '看电影', '桌游'],
    tagline: '拍黑白胶片，常驻徐汇。',
    bio: '拍黑白胶片，常驻徐汇。工作日接商业拍摄，周末偶尔在 Lobby 客串 DJ 或帮朋友拍活动照。喜欢直接、轻松的聊天，也喜欢临时起意的夜宵和短途自驾。希望认识一个不太拧巴、能一起喝一杯也能各自安静待着的人。',
    openers: ['你喜欢胶片吗？', '今晚拍一张黑白照？', '周末要不要听 DJ set？'],
    favoriteSinger: 'The xx',
    photos: [
      'cloud://funky-lobby-release-env-d3a9637e.6675-funky-lobby-release-env-d3a9637e-1438454485/heart/seed/generated-20260604/x-1.jpg',
      'cloud://funky-lobby-release-env-d3a9637e.6675-funky-lobby-release-env-d3a9637e-1438454485/heart/seed/generated-20260604/x-2.jpg',
      'cloud://funky-lobby-release-env-d3a9637e.6675-funky-lobby-release-env-d3a9637e-1438454485/heart/seed/generated-20260604/x-3.jpg',
    ],
    photoTint: 'none', roomNo: '0231',
    privacy: { hideAge: false, hideIncomeEducation: false, hideDistrict: false },
    visible: true, flag: null, status: 'published',
  },
];

const VENUE_SETTINGS = {
  _id: 'venue',
  name: 'Funky Lobby',
  cnName: '饭趣酒堂',
  room: '1680',
  addressShort: '上海 · 淮海中路 1680',
  addressLine: '淮海中路 1680',
  addressFull: '上海市徐汇区淮海中路 1680 号 · Funky Lobby',
  addressEn: '1680 Huaihai Middle Rd',
  mapLabel: 'HUAIHAI MIDDLE RD',
  latitude: 31.207995,
  longitude: 121.440812,
  booking: {
    // 这个 fileID 属于 e2e 环境 cloud1 的存储,只是给 e2e 用的占位海报。
    // 订座弹层是在客户端用 wx.cloud.downloadFile / <image src="cloud://"> 取图的,
    // 都按小程序初始化时绑定的环境去对应的存储桶取文件;fileID 属于哪个环境,
    // 就只有连那个环境的设备能渲染出来。所以换一个环境(比如线上 release)首次
    // 灌种子后,必须把订座海报上传到那个环境自己的存储,再把这里(实际是该环境
    // settings/venue.booking.qrImage)改成该环境的 fileID,否则真机上图是空白的
    // (开发者工具里用开发者登录态能跨环境取到,看不出问题)。
    // 注意 seedSettings 是"没有才插入":venue 文档已存在的环境不会被种子覆盖,
    // 要改就直接改那个环境的数据库。
    qrImage: 'cloud://cloud1-d5gbek9nyfa557917.636c-cloud1-d5gbek9nyfa557917-1438454485/book/book_poster.jpg',
    qrCaption: '长按图中小程序码 · 打开订座 / 菜单',
    appId: 'wx2c348cf579062e56',
    path: '/pages/restaurant/restaurant?act_page_code=&poi_id=1938004088',
    envVersion: 'release',
  },
};

module.exports = { EVENTS, HEART_PROFILES, VENUE_SETTINGS };
