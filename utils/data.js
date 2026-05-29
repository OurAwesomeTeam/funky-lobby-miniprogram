// Funky Lobby — seed data. Ported from the design bundle's data.js.
// Asset references rewritten to local /images/ paths.

const IMG = '/images/';

const EVENTS = [
  {
    id: 'funky-open-night',
    room: '1680',
    title: 'Funky Open Night',
    subtitle: '轻松认识新朋友的开放社交夜。',
    blurb: '下班后到 Funky Lobby 坐一会儿，通过轻量破冰、自由聊天和小组换桌认识附近的新朋友。',
    date: '2026-06-12', weekday: '周五', shortDate: '6月12日',
    startTime: '19:00', endTime: '22:00',
    category: '社交', tags: ['社交', '开放夜'],
    cover: IMG + 'event_cover_white.png',
    capacity: 32, going: 21, price: 'FREE',
    schedule: [
      { time: '19:00', title: '签到入场', place: 'Lobby Front Desk' },
      { time: '19:30', title: '主题破冰', place: 'Yellow Room' },
      { time: '20:30', title: '自由交流', place: 'Lounge' },
    ],
    registered: true,
  },
  {
    id: 'screenplay-salon',
    room: '0619',
    title: 'Screenplay Salon',
    subtitle: '带一个故事点子，现场聊成更清楚的方案。',
    blurb: '适合编剧、导演和内容创作者。每个人带一个故事点子，现场用角色、冲突和场景三个角度梳理。',
    date: '2026-06-19', weekday: '周五', shortDate: '6月19日',
    startTime: '19:00', endTime: '22:00',
    category: '工作坊', tags: ['工作坊', '剧本'],
    cover: IMG + 'space_dining_wide.png',
    capacity: 16, going: 11, price: '¥ 88',
    schedule: [
      { time: '19:00', title: '点子介绍', place: 'Lobby Desk' },
      { time: '20:00', title: '小组讨论', place: 'Wine Room' },
      { time: '21:00', title: '反馈整理', place: 'Lounge' },
    ],
    registered: true, status: 'completed',
  },
  {
    id: 'city-night-exhibit',
    room: '0626',
    title: 'City Night Screening',
    subtitle: '看短片、聊城市生活和影像表达。',
    blurb: '放映几支城市主题短片，现场进行轻量导览和开放讨论，适合喜欢影像、城市观察和创作交流的人。',
    date: '2026-06-26', weekday: '周五', shortDate: '6月26日',
    startTime: '19:00', endTime: '22:00',
    category: '展览', tags: ['展览', '影像'],
    cover: IMG + 'space_night_shisha.png',
    capacity: 40, going: 28, price: '¥ 60',
    schedule: [
      { time: '19:00', title: '入场观影', place: 'Black Room' },
      { time: '20:20', title: '映后交流', place: 'Lobby' },
    ],
    registered: false, status: 'completed',
  },
  {
    id: 'dj-night-1999',
    room: '1999',
    title: 'DJ Night · 1999',
    subtitle: 'B-side 黑胶到深夜，跳一晚 80s 90s。',
    blurb: '客座 DJ 翻出 80s / 90s 的 B-side 黑胶，灯光打成日落色。带耳机过来不行，得带身体。',
    date: '2026-07-03', weekday: '周五', shortDate: '7月3日',
    startTime: '22:00', endTime: '02:00',
    category: 'DJ', tags: ['DJ', '深夜', '黑胶'],
    cover: IMG + 'space_night_shisha.png',
    capacity: 80, going: 64, price: '¥ 120',
    schedule: [
      { time: '22:00', title: '开场 Set · Resident', place: 'Lobby Floor' },
      { time: '23:30', title: '客座 DJ · 王 Eight', place: 'Lobby Floor' },
      { time: '01:00', title: 'Late Late Set', place: 'Lobby Floor' },
    ],
    registered: false,
  },
  {
    id: 'wine-night-stand-808',
    room: '0808',
    title: 'Wine Night Stand',
    subtitle: '每杯 38 起，单杯也行，整瓶更好。',
    blurb: '从自然酒到老世界都有，店里的人会站在桌旁聊一会儿，不是品酒会，是夜摊。',
    date: '2026-07-10', weekday: '周五', shortDate: '7月10日',
    startTime: '20:00', endTime: '00:00',
    category: '酒', tags: ['酒', '夜摊'],
    cover: IMG + 'space_dining_wide.png',
    capacity: 28, going: 18, price: 'PWYC',
    schedule: [
      { time: '20:00', title: '开瓶', place: 'Wine Bar' },
      { time: '21:30', title: '盲品小局', place: 'Wine Bar' },
    ],
    registered: false,
  },
  {
    id: 'shisha-late-237',
    room: '0237',
    title: 'Late Shisha',
    subtitle: '凌晨场。烟、灯、慢话题。',
    blurb: '不是派对、不是社交，是凌晨在一起。带一个不急着回答的问题来。',
    date: '2026-07-17', weekday: '周五', shortDate: '7月17日',
    startTime: '23:00', endTime: '03:00',
    category: '深夜', tags: ['深夜', '水烟'],
    cover: IMG + 'space_night_shisha.png',
    capacity: 20, going: 14, price: '¥ 158',
    schedule: [
      { time: '23:00', title: '点火', place: 'Red Room' },
      { time: '00:00', title: '不急着回答', place: 'Red Room' },
    ],
    registered: false, draft: false,
  },
  {
    id: 'pop-up-404',
    room: '0404',
    title: 'Pop-Up · Looby Goods',
    subtitle: '一年一次的 Looby 周边市集。',
    blurb: '玩偶、贴纸、明信片、房卡复制品。卖光为止。Looby Lu 本人会出现。',
    date: '2026-07-24', weekday: '周六', shortDate: '7月24日',
    startTime: '14:00', endTime: '20:00',
    category: '市集', tags: ['市集', '周边'],
    cover: IMG + 'space_storefront.png',
    capacity: 0, going: 0, price: 'FREE',
    schedule: [
      { time: '14:00', title: '开市', place: 'Lobby' },
      { time: '17:00', title: 'Looby Lu Live', place: 'Lobby' },
    ],
    registered: false, draft: true,
  },
];

const FILTERS = ['全部', '社交', '工作坊', '展览', 'DJ', '酒', '深夜', '市集'];

const USER = {
  nickName: 'Daisy 戴茜',
  initial: 'D',
  avatar: null,
  registered: 2,
  favorites: 5,
};

// ── 心动的 Lobby — Heart Lobby data ──
const HEART_CANDIDATES = [
  {
    id: 'h-yuyu', displayName: '小柚', gender: 'female',
    seekingGenders: ['male', 'non_binary_or_other'], ageRange: '26–28',
    city: '上海', occupation: '插画师', incomeRange: '12–25k',
    tagline: '想找一个能一起跑去看周三深夜场的人。',
    bio: '住在静安。喜欢看冷门展、独立书店、自然酒、半夜的便利店。讨厌排队，讨厌很吵的局。一周可以有一晚不说话，但希望对方也愿意。',
    photo: IMG + 'heart_portrait_1.jpg', photoTint: 'none', roomNo: '0723',
  },
  {
    id: 'h-kai', displayName: 'Kai 凯', gender: 'male',
    seekingGenders: ['female', 'non_binary_or_other'], ageRange: '29–31',
    city: '上海', occupation: '建筑师', incomeRange: '25–50k',
    tagline: '画图到半夜，下班只想去吃一碗 ramen。',
    bio: '事务所小合伙人。喜欢老房子、布鲁斯、骑车、爬山。不抽烟，喝一点酒。性格偏闷但不冷，一旦聊到喜欢的东西会停不下来。',
    photo: IMG + 'space_dining_wide.png', photoTint: 'yellow', roomNo: '1102',
  },
  {
    id: 'h-mu', displayName: 'Mu 木子', gender: 'non_binary_or_other',
    seekingGenders: ['any'], ageRange: '24–26',
    city: '上海', occupation: '独立音乐人', incomeRange: '8–15k',
    tagline: '在写一张关于电梯和走廊的专辑。',
    bio: '做电子音乐，偶尔在小场子演出。养了一只叫"Lobby"的橘猫。喜欢慢慢认识人，不喜欢一上来就问星座、月薪、是不是 P 还是 J。',
    photo: IMG + 'space_night_shisha.png', photoTint: 'wine-deep', roomNo: '0808',
  },
];

const HEART_ME = {
  id: 'h-me', displayName: 'Daisy 戴茜', gender: 'female', genderLabel: '女',
  seekingGenders: ['male', 'non_binary_or_other'], seekingLabel: '男 · 非二元/其他',
  ageRange: '26–28', city: '上海 · 徐汇', occupation: '杂志编辑', incomeRange: '15–25k',
  tagline: '深夜电影 + 自然酒 = 整周回血。',
  bio: '在一本城市杂志做编辑，常年跑展、看演出、夜里溜达。理想的周五是六点下班、八点开瓶酒、十一点还有人愿意陪我看完一部老片。',
  photos: [IMG + 'heart_portrait_1.jpg', IMG + 'space_lounge_yellow.png', IMG + 'space_storefront.png'],
  status: 'published',
};

const HEART_STATS = { receivedLikeCount: 14, matchCount: 2 };

const HEART_MATCHES = [
  {
    profileId: 'h-kai', displayName: 'Kai 凯', gender: 'male', ageRange: '29–31',
    city: '上海', incomeRange: '25–50k',
    bio: '事务所小合伙人。喜欢老房子、布鲁斯、骑车、爬山。',
    photo: IMG + 'space_dining_wide.png', photoTint: 'yellow', roomNo: '1102', matchedAt: '2 天前',
  },
  {
    profileId: 'h-luna', displayName: 'Luna 露娜', gender: 'female', ageRange: '27–29',
    city: '上海', incomeRange: '15–25k',
    bio: '剧场灯光设计，喜欢拍胶片。',
    photo: IMG + 'space_storefront.png', photoTint: 'wine', roomNo: '0511', matchedAt: '5 天前',
  },
];

const HEART_GENDERS = [
  { value: 'male', label: '男' },
  { value: 'female', label: '女' },
  { value: 'non_binary_or_other', label: '非二元/其他' },
  { value: 'private', label: '暂不公开' },
];
const HEART_SEEKING = [
  { value: 'male', label: '男' },
  { value: 'female', label: '女' },
  { value: 'non_binary_or_other', label: '非二元/其他' },
  { value: 'any', label: '不限' },
];
const HEART_AGE_RANGES = ['<22', '22–25', '26–28', '29–31', '32–35', '35+'];
const HEART_INCOMES = ['暂不公开', '<10k', '10–25k', '25–50k', '50k+'];

// Admin heart profiles (visibility-managed). Derived from candidates + extras.
const HEART_PROFILES = [
  {
    id: 'h-me', displayName: 'Daisy 戴茜', city: '上海', ageRange: '28–32', gender: 'female',
    occupation: '品牌策划 · Brand Lead', photo: IMG + 'heart_portrait_1.jpg',
    bio: '常驻 Funky Lobby 的二楼座位。喜欢手冲、唱片店、和会讲故事的人。',
    receivedLikes: 14, matches: 2, visible: true, flag: null,
  },
  {
    id: 'h-yuyu', displayName: '小柚', city: '上海', ageRange: '26–28', gender: 'female',
    occupation: '插画师', photo: IMG + 'heart_portrait_1.jpg',
    bio: '住在静安。喜欢看冷门展、独立书店、自然酒、半夜的便利店。',
    receivedLikes: 9, matches: 1, visible: true, flag: null,
  },
  {
    id: 'h-kai', displayName: 'Kai 凯', city: '上海', ageRange: '29–31', gender: 'male',
    occupation: '建筑师', photo: IMG + 'space_dining_wide.png',
    bio: '事务所小合伙人。喜欢老房子、布鲁斯、骑车、爬山。',
    receivedLikes: 23, matches: 4, visible: false, flag: '用户本人申请暂时隐藏',
  },
  {
    id: 'h-mu', displayName: 'Mu 木子', city: '上海', ageRange: '24–26', gender: 'non_binary_or_other',
    occupation: '独立音乐人', photo: IMG + 'space_night_shisha.png',
    bio: '做电子音乐，偶尔在小场子演出。养了一只叫"Lobby"的橘猫。',
    receivedLikes: 6, matches: 0, visible: true, flag: null,
  },
  {
    id: 'h-x', displayName: 'X 阿建', city: '上海', ageRange: '30–34', gender: 'male',
    occupation: '独立摄影师 · Photographer', photo: IMG + 'space_storefront.png',
    bio: '拍黑白胶片，常驻徐汇。周末偶尔在 Lobby 客串 DJ。',
    receivedLikes: 31, matches: 0, visible: false, flag: '管理员复核中 · 资料疑似不完整',
  },
];

const HEART_MATCH_PAIRS = [
  { id: 'm-001', when: '2 小时前', a: { name: 'Daisy 戴茜', gender: 'female', photo: IMG + 'heart_portrait_1.jpg' }, b: { name: 'Kai 凯', gender: 'male', photo: IMG + 'space_dining_wide.png' } },
  { id: 'm-002', when: '今天 11:24', a: { name: 'Daisy 戴茜', gender: 'female', photo: IMG + 'heart_portrait_1.jpg' }, b: { name: 'Luna 露娜', gender: 'female', photo: IMG + 'space_storefront.png' } },
  { id: 'm-003', when: '昨天', a: { name: 'Kai 凯', gender: 'male', photo: IMG + 'space_dining_wide.png' }, b: { name: '小柚', gender: 'female', photo: IMG + 'heart_portrait_1.jpg' } },
  { id: 'm-004', when: '昨天', a: { name: 'Kai 凯', gender: 'male', photo: IMG + 'space_dining_wide.png' }, b: { name: 'Vee 微微', gender: 'female', photo: IMG + 'space_dining_wide.png' } },
  { id: 'm-005', when: '3 天前', a: { name: 'Kai 凯', gender: 'male', photo: IMG + 'space_dining_wide.png' }, b: { name: 'Mira 米拉', gender: 'non_binary_or_other', photo: IMG + 'space_lounge_yellow.png' } },
];

const ADMIN_MESSAGES = [
  { id: 'm-1', unread: true, kind: 'signup', title: '新报名 · 12 人', desc: 'DJ Night · 1999 今天又来了 12 个客人。', time: '2 分钟前' },
  { id: 'm-2', unread: true, kind: 'full', title: 'Funky Open Night 即将满员', desc: '当前 21/32，临近上限。是否增加 8 个名额？', time: '今天 12:08' },
  { id: 'm-3', unread: false, kind: 'draft', title: '草稿待发布', desc: 'Looby Goods 还在草稿，记得 7 月前发布。', time: '昨天' },
  { id: 'm-4', unread: false, kind: 'cancel', title: '一个报名取消', desc: 'Wine Night Stand · Daisy 取消了报名。', time: '昨天' },
  { id: 'm-5', unread: false, kind: 'system', title: '系统 · 7 月账单', desc: '本月报名总额 ¥ 12,840。点击查看明细。', time: '上周' },
];

module.exports = {
  EVENTS, FILTERS, USER,
  HEART_CANDIDATES, HEART_ME, HEART_STATS, HEART_MATCHES,
  HEART_GENDERS, HEART_SEEKING, HEART_AGE_RANGES, HEART_INCOMES,
  HEART_PROFILES, HEART_MATCH_PAIRS, ADMIN_MESSAGES,
};
