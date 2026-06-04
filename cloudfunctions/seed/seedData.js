// Seed payload mirrored from the app's utils/data.js. Cloud functions are
// deployed as standalone packages and cannot require the miniprogram source,
// so the seed set is inlined here. Keep in rough sync with utils/data.js.
//
// Cover/photo paths stay as local /images/ references until migrated to cloud
// fileIDs with the migrateImages helper.

const EVENTS = [
  {
    _id: 'funky-open-night', room: '1680', title: 'Funky Open Night',
    subtitle: '轻松认识新朋友的开放社交夜。',
    blurb: '下班后到 Funky Lobby 坐一会儿，通过轻量破冰、自由聊天和小组换桌认识附近的新朋友。',
    date: '2026-06-12', weekday: '周五', shortDate: '6月12日',
    startTime: '19:00', endTime: '22:00', category: '社交', tags: ['社交', '开放夜'],
    cover: '/images/event_cover_white.png', capacity: 32, going: 21,
    price: 'FREE', priceMode: 'free', priceAmount: '88',
    schedule: [
      { time: '19:00', title: '签到入场', place: 'Lobby Front Desk' },
      { time: '19:30', title: '主题破冰', place: 'Yellow Room' },
      { time: '20:30', title: '自由交流', place: 'Lounge' },
    ],
    status: 'published',
  },
  {
    _id: 'screenplay-salon', room: '0619', title: 'Screenplay Salon',
    subtitle: '带一个故事点子，现场聊成更清楚的方案。',
    blurb: '适合编剧、导演和内容创作者。每个人带一个故事点子，现场用角色、冲突和场景三个角度梳理。',
    date: '2026-06-19', weekday: '周五', shortDate: '6月19日',
    startTime: '19:00', endTime: '22:00', category: '工作坊', tags: ['工作坊', '剧本'],
    cover: '/images/space_dining_wide.png', capacity: 16, going: 11,
    price: '¥ 88', priceMode: 'paid', priceAmount: '88',
    schedule: [
      { time: '19:00', title: '点子介绍', place: 'Lobby Desk' },
      { time: '20:00', title: '小组讨论', place: 'Wine Room' },
      { time: '21:00', title: '反馈整理', place: 'Lounge' },
    ],
    status: 'completed',
  },
  {
    _id: 'city-night-exhibit', room: '0626', title: 'City Night Screening',
    subtitle: '看短片、聊城市生活和影像表达。',
    blurb: '放映几支城市主题短片，现场进行轻量导览和开放讨论，适合喜欢影像、城市观察和创作交流的人。',
    date: '2026-06-26', weekday: '周五', shortDate: '6月26日',
    startTime: '19:00', endTime: '22:00', category: '展览', tags: ['展览', '影像'],
    cover: '/images/space_night_shisha.png', capacity: 40, going: 28,
    price: '¥ 60', priceMode: 'paid', priceAmount: '60',
    schedule: [
      { time: '19:00', title: '入场观影', place: 'Black Room' },
      { time: '20:20', title: '映后交流', place: 'Lobby' },
    ],
    status: 'completed',
  },
  {
    _id: 'dj-night-1999', room: '1999', title: 'DJ Night · 1999',
    subtitle: 'B-side 黑胶到深夜，跳一晚 80s 90s。',
    blurb: '客座 DJ 翻出 80s / 90s 的 B-side 黑胶，灯光打成日落色。带耳机过来不行，得带身体。',
    date: '2026-07-03', weekday: '周五', shortDate: '7月3日',
    startTime: '22:00', endTime: '02:00', category: 'DJ', tags: ['DJ', '深夜', '黑胶'],
    cover: '/images/space_night_shisha.png', capacity: 80, going: 64,
    price: '¥ 120', priceMode: 'paid', priceAmount: '120',
    schedule: [
      { time: '22:00', title: '开场 Set · Resident', place: 'Lobby Floor' },
      { time: '23:30', title: '客座 DJ · 王 Eight', place: 'Lobby Floor' },
      { time: '01:00', title: 'Late Late Set', place: 'Lobby Floor' },
    ],
    status: 'published',
  },
  {
    _id: 'wine-night-stand-808', room: '0808', title: 'Wine Night Stand',
    subtitle: '每杯 38 起，单杯也行，整瓶更好。',
    blurb: '从自然酒到老世界都有，店里的人会站在桌旁聊一会儿，不是品酒会，是夜摊。',
    date: '2026-07-10', weekday: '周五', shortDate: '7月10日',
    startTime: '20:00', endTime: '00:00', category: '酒', tags: ['酒', '夜摊'],
    cover: '/images/space_dining_wide.png', capacity: 28, going: 18,
    price: 'PWYC', priceMode: 'pwyc', priceAmount: '88',
    schedule: [
      { time: '20:00', title: '开瓶', place: 'Wine Bar' },
      { time: '21:30', title: '盲品小局', place: 'Wine Bar' },
    ],
    status: 'published',
  },
  {
    _id: 'shisha-late-237', room: '0237', title: 'Late Shisha',
    subtitle: '凌晨场。烟、灯、慢话题。',
    blurb: '不是派对、不是社交，是凌晨在一起。带一个不急着回答的问题来。',
    date: '2026-07-17', weekday: '周五', shortDate: '7月17日',
    startTime: '23:00', endTime: '03:00', category: '深夜', tags: ['深夜', '水烟'],
    cover: '/images/space_night_shisha.png', capacity: 20, going: 14,
    price: '¥ 158', priceMode: 'paid', priceAmount: '158',
    schedule: [
      { time: '23:00', title: '点火', place: 'Red Room' },
      { time: '00:00', title: '不急着回答', place: 'Red Room' },
    ],
    status: 'published',
  },
  {
    _id: 'pop-up-404', room: '0404', title: 'Pop-Up · Looby Goods',
    subtitle: '一年一次的 Looby 周边市集。',
    blurb: '玩偶、贴纸、明信片、房卡复制品。卖光为止。Looby Lu 本人会出现。',
    date: '2026-07-24', weekday: '周六', shortDate: '7月24日',
    startTime: '14:00', endTime: '20:00', category: '市集', tags: ['市集', '周边'],
    cover: '/images/space_storefront.png', capacity: 0, going: 0,
    price: 'FREE', priceMode: 'free', priceAmount: '88',
    schedule: [
      { time: '14:00', title: '开市', place: 'Lobby' },
      { time: '17:00', title: 'Looby Lu Live', place: 'Lobby' },
    ],
    status: 'draft',
  },
];

// Demo heart profiles. _openid uses synthetic 'seed-*' ids so the browse deck
// has content before real users create their own profiles.
const HEART_PROFILES = [
  {
    _openid: 'seed-h-yuyu', displayName: '小柚', gender: 'female',
    seekingGenders: ['male', 'non_binary_or_other'], ageRange: '26–28',
    city: '上海', occupation: '插画师', incomeRange: '10–25k',
    tagline: '想找一个能一起跑去看周三深夜场的人。',
    bio: '住在静安。喜欢看冷门展、独立书店、自然酒、半夜的便利店。讨厌排队，讨厌很吵的局。一周可以有一晚不说话，但希望对方也愿意。',
    photos: ['/images/heart_portrait_1.jpg'], photoTint: 'none', roomNo: '0723',
    visible: true, flag: null, status: 'published',
  },
  {
    _openid: 'seed-h-kai', displayName: 'Kai 凯', gender: 'male',
    seekingGenders: ['female', 'non_binary_or_other'], ageRange: '29–31',
    city: '上海', occupation: '建筑师', incomeRange: '25–50k',
    tagline: '画图到半夜，下班只想去吃一碗 ramen。',
    bio: '事务所小合伙人。喜欢老房子、布鲁斯、骑车、爬山。不抽烟，喝一点酒。性格偏闷但不冷，一旦聊到喜欢的东西会停不下来。',
    photos: ['/images/space_dining_wide.png'], photoTint: 'yellow', roomNo: '1102',
    visible: true, flag: null, status: 'published',
  },
  {
    _openid: 'seed-h-mu', displayName: 'Mu 木子', gender: 'non_binary_or_other',
    seekingGenders: [], ageRange: '24–26',
    city: '上海', occupation: '独立音乐人', incomeRange: '<10k',
    tagline: '在写一张关于电梯和走廊的专辑。',
    bio: '做电子音乐，偶尔在小场子演出。养了一只叫"Lobby"的橘猫。喜欢慢慢认识人，不喜欢一上来就问星座、月薪、是不是 P 还是 J。',
    photos: ['/images/space_night_shisha.png'], photoTint: 'wine-deep', roomNo: '0808',
    visible: true, flag: null, status: 'published',
  },
  {
    _openid: 'seed-h-x', displayName: 'X 阿建', gender: 'male',
    seekingGenders: ['female'], ageRange: '32–35',
    city: '上海', occupation: '独立摄影师', incomeRange: '25–50k',
    tagline: '拍黑白胶片，常驻徐汇。',
    bio: '拍黑白胶片，常驻徐汇。周末偶尔在 Lobby 客串 DJ。',
    photos: ['/images/space_storefront.png'], photoTint: 'none', roomNo: '0231',
    visible: false, flag: '管理员复核中 · 资料疑似不完整', status: 'published',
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
    qrImage: 'cloud://cloud1-d5gbek9nyfa557917.636c-cloud1-d5gbek9nyfa557917-1438454485/book/book_poster.jpg',
    qrCaption: '长按图中小程序码 · 打开订座 / 菜单',
    appId: 'wx2c348cf579062e56',
    path: '/pages/restaurant/restaurant?act_page_code=&poi_id=1938004088',
    envVersion: 'release',
  },
};

module.exports = { EVENTS, HEART_PROFILES, VENUE_SETTINGS };
