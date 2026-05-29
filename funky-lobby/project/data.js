// Standalone-bundle resource resolver: maps __R('assets/x.png') → blob: URL when the
// page is bundled via super_inline_html, otherwise returns the path unchanged.
window.__R = window.__R || function(p){return (window.__resources && window.__resources[p]) || p;};
// Events — original 3 from the repo + 4 funky additions.
// Each event gets a "room number" treatment because Funky Lobby's cocktail
// menu names drinks as rooms; we extend the metaphor to events.

window.FL_EVENTS = [
  {
    id: 'funky-open-night',
    room: '1680',
    title: 'Funky Open Night',
    subtitle: '轻松认识新朋友的开放社交夜。',
    blurb: '下班后到 Funky Lobby 坐一会儿，通过轻量破冰、自由聊天和小组换桌认识附近的新朋友。',
    date: '2026-06-12',
    weekday: '周五',
    shortDate: '6月12日',
    startTime: '19:00',
    endTime: '22:00',
    category: '社交',
    tags: ['社交', '开放夜'],
    cover: __R('assets/event_cover_white.png'),
    capacity: 32,
    going: 21,
    price: 'FREE',
    schedule: [
      { time: '19:00', title: '签到入场', place: 'Lobby Front Desk' },
      { time: '19:30', title: '主题破冰', place: 'Yellow Room' },
      { time: '20:30', title: '自由交流', place: 'Lounge' }
    ],
    registered: true,
  },
  {
    id: 'screenplay-salon',
    room: '0619',
    title: 'Screenplay Salon',
    subtitle: '带一个故事点子，现场聊成更清楚的方案。',
    blurb: '适合编剧、导演和内容创作者。每个人带一个故事点子，现场用角色、冲突和场景三个角度梳理。',
    date: '2026-06-19',
    weekday: '周五',
    shortDate: '6月19日',
    startTime: '19:00',
    endTime: '22:00',
    category: '工作坊',
    tags: ['工作坊', '剧本'],
    cover: __R('assets/space_dining_wide.png'),
    capacity: 16,
    going: 11,
    price: '¥ 88',
    schedule: [
      { time: '19:00', title: '点子介绍', place: 'Lobby Desk' },
      { time: '20:00', title: '小组讨论', place: 'Wine Room' },
      { time: '21:00', title: '反馈整理', place: 'Lounge' }
    ],
    registered: true,
    status: 'completed',
  },
  {
    id: 'city-night-exhibit',
    room: '0626',
    title: 'City Night Screening',
    subtitle: '看短片、聊城市生活和影像表达。',
    blurb: '放映几支城市主题短片，现场进行轻量导览和开放讨论，适合喜欢影像、城市观察和创作交流的人。',
    date: '2026-06-26',
    weekday: '周五',
    shortDate: '6月26日',
    startTime: '19:00',
    endTime: '22:00',
    category: '展览',
    tags: ['展览', '影像'],
    cover: __R('assets/space_night_shisha.png'),
    capacity: 40,
    going: 28,
    price: '¥ 60',
    schedule: [
      { time: '19:00', title: '入场观影', place: 'Black Room' },
      { time: '20:20', title: '映后交流', place: 'Lobby' }
    ],
    registered: false,
    status: 'completed',
  },
  {
    id: 'dj-night-1999',
    room: '1999',
    title: 'DJ Night · 1999',
    subtitle: 'B-side 黑胶到深夜，跳一晚 80s 90s。',
    blurb: '客座 DJ 翻出 80s / 90s 的 B-side 黑胶，灯光打成日落色。带耳机过来不行，得带身体。',
    date: '2026-07-03',
    weekday: '周五',
    shortDate: '7月3日',
    startTime: '22:00',
    endTime: '02:00',
    category: 'DJ',
    tags: ['DJ', '深夜', '黑胶'],
    cover: __R('assets/space_night_shisha.png'),
    capacity: 80,
    going: 64,
    price: '¥ 120',
    schedule: [
      { time: '22:00', title: '开场 Set · Resident', place: 'Lobby Floor' },
      { time: '23:30', title: '客座 DJ · 王 Eight', place: 'Lobby Floor' },
      { time: '01:00', title: 'Late Late Set', place: 'Lobby Floor' }
    ],
    registered: false,
  },
  {
    id: 'wine-night-stand-808',
    room: '0808',
    title: 'Wine Night Stand',
    subtitle: '每杯 38 起，单杯也行，整瓶更好。',
    blurb: '从自然酒到老世界都有，店里的人会站在桌旁聊一会儿，不是品酒会，是夜摊。',
    date: '2026-07-10',
    weekday: '周五',
    shortDate: '7月10日',
    startTime: '20:00',
    endTime: '00:00',
    category: '酒',
    tags: ['酒', '夜摊'],
    cover: __R('assets/space_dining_wide.png'),
    capacity: 28,
    going: 18,
    price: 'PWYC',
    schedule: [
      { time: '20:00', title: '开瓶', place: 'Wine Bar' },
      { time: '21:30', title: '盲品小局', place: 'Wine Bar' }
    ],
    registered: false,
  },
  {
    id: 'shisha-late-237',
    room: '0237',
    title: 'Late Shisha',
    subtitle: '凌晨场。烟、灯、慢话题。',
    blurb: '不是派对、不是社交，是凌晨在一起。带一个不急着回答的问题来。',
    date: '2026-07-17',
    weekday: '周五',
    shortDate: '7月17日',
    startTime: '23:00',
    endTime: '03:00',
    category: '深夜',
    tags: ['深夜', '水烟'],
    cover: __R('assets/space_night_shisha.png'),
    capacity: 20,
    going: 14,
    price: '¥ 158',
    schedule: [
      { time: '23:00', title: '点火', place: 'Red Room' },
      { time: '00:00', title: '不急着回答', place: 'Red Room' }
    ],
    registered: false,
    draft: false,
  },
  {
    id: 'pop-up-404',
    room: '0404',
    title: 'Pop-Up · Looby Goods',
    subtitle: '一年一次的 Looby 周边市集。',
    blurb: '玩偶、贴纸、明信片、房卡复制品。卖光为止。Looby Lu 本人会出现。',
    date: '2026-07-24',
    weekday: '周六',
    shortDate: '7月24日',
    startTime: '14:00',
    endTime: '20:00',
    category: '市集',
    tags: ['市集', '周边'],
    cover: __R('assets/space_storefront.png'),
    capacity: 0,
    going: 0,
    price: 'FREE',
    schedule: [
      { time: '14:00', title: '开市', place: 'Lobby' },
      { time: '17:00', title: 'Looby Lu Live', place: 'Lobby' }
    ],
    registered: false,
    draft: true,
  },
];

window.FL_FILTERS = ['全部', '社交', '工作坊', '展览', 'DJ', '酒', '深夜', '市集'];

window.FL_USER = {
  nickName: 'Daisy 戴茜',
  initial: 'D',
  avatar: null,
  registered: 2,
  favorites: 5,
};

// ============================================================
// 心动的 Lobby — Heart Lobby data
// Profiles, the logged-in user's own heart profile, and matches.
// "Photos" reuse warm interior renders + tinted blocks so cards
// read like Funky Lobby's photographic / room-key aesthetic.
// ============================================================

window.FL_HEART_CANDIDATES = [
  {
    id: 'h-yuyu',
    displayName: '小柚',
    gender: 'female',
    seekingGenders: ['male', 'non_binary_or_other'],
    ageRange: '26–28',
    city: '上海',
    occupation: '插画师',
    incomeRange: '12–25k',
    tagline: '想找一个能一起跑去看周三深夜场的人。',
    bio: '住在静安。喜欢看冷门展、独立书店、自然酒、半夜的便利店。讨厌排队，讨厌很吵的局。一周可以有一晚不说话，但希望对方也愿意。',
    photo: __R('assets/heart_portrait_1.jpg'),
    photoTint: 'none',
    roomNo: '0723',
  },
  {
    id: 'h-kai',
    displayName: 'Kai 凯',
    gender: 'male',
    seekingGenders: ['female', 'non_binary_or_other'],
    ageRange: '29–31',
    city: '上海',
    occupation: '建筑师',
    incomeRange: '25–50k',
    tagline: '画图到半夜，下班只想去吃一碗 ramen。',
    bio: '事务所小合伙人。喜欢老房子、布鲁斯、骑车、爬山。不抽烟，喝一点酒。性格偏闷但不冷，一旦聊到喜欢的东西会停不下来。',
    photo: __R('assets/space_dining_wide.png'),
    photoTint: 'yellow',
    roomNo: '1102',
  },
  {
    id: 'h-mu',
    displayName: 'Mu 木子',
    gender: 'non_binary_or_other',
    seekingGenders: ['any'],
    ageRange: '24–26',
    city: '上海',
    occupation: '独立音乐人',
    incomeRange: '8–15k',
    tagline: '在写一张关于电梯和走廊的专辑。',
    bio: '做电子音乐，偶尔在小场子演出。养了一只叫"Lobby"的橘猫。喜欢慢慢认识人，不喜欢一上来就问星座、月薪、是不是 P 还是 J。',
    photo: __R('assets/space_night_shisha.png'),
    photoTint: 'wine-deep',
    roomNo: '0808',
  },
];

// "我"的心动资料 — logged-in user
window.FL_HEART_ME = {
  id: 'h-me',
  displayName: 'Daisy 戴茜',
  gender: 'female',
  genderLabel: '女',
  seekingGenders: ['male', 'non_binary_or_other'],
  seekingLabel: '男 · 非二元/其他',
  ageRange: '26–28',
  city: '上海 · 徐汇',
  occupation: '杂志编辑',
  incomeRange: '15–25k',
  tagline: '深夜电影 + 自然酒 = 整周回血。',
  bio: '在一本城市杂志做编辑，常年跑展、看演出、夜里溜达。理想的周五是六点下班、八点开瓶酒、十一点还有人愿意陪我看完一部老片。',
  photos: [__R('assets/heart_portrait_1.jpg'), __R('assets/space_lounge_yellow.png'), __R('assets/space_storefront.png')],
  status: 'published',
};

// 心动结果
window.FL_HEART_STATS = {
  receivedLikeCount: 14,
  matchCount: 2,
};

window.FL_HEART_MATCHES = [
  {
    profileId: 'h-kai',
    displayName: 'Kai 凯',
    gender: 'male',
    ageRange: '29–31',
    city: '上海',
    incomeRange: '25–50k',
    bio: '事务所小合伙人。喜欢老房子、布鲁斯、骑车、爬山。',
    photo: __R('assets/space_dining_wide.png'),
    photoTint: 'yellow',
    roomNo: '1102',
    matchedAt: '2 天前',
  },
  {
    profileId: 'h-luna',
    displayName: 'Luna 露娜',
    gender: 'female',
    ageRange: '27–29',
    city: '上海',
    incomeRange: '15–25k',
    bio: '剧场灯光设计，喜欢拍胶片。',
    photo: __R('assets/space_storefront.png'),
    photoTint: 'wine',
    roomNo: '0511',
    matchedAt: '5 天前',
  },
];

// Gender option dictionary (used by edit form)
window.FL_HEART_GENDERS = [
  { value: 'male', label: '男' },
  { value: 'female', label: '女' },
  { value: 'non_binary_or_other', label: '非二元/其他' },
  { value: 'private', label: '暂不公开' },
];
window.FL_HEART_SEEKING = [
  { value: 'male', label: '男' },
  { value: 'female', label: '女' },
  { value: 'non_binary_or_other', label: '非二元/其他' },
  { value: 'any', label: '不限' },
];
window.FL_HEART_AGE_RANGES = ['<22', '22–25', '26–28', '29–31', '32–35', '35+'];
window.FL_HEART_INCOMES = ['暂不公开', '<10k', '10–25k', '25–50k', '50k+'];
