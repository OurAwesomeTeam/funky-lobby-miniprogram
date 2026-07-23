// e2eTestHelper — test-only data reset and snapshot helper.
//
// Deploy this function only to an isolated CloudBase test environment. Every
// call must pass the same envId used by the test runner. Calls targeting the
// known production/demo environment are rejected.
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

const PROD_ENV = 'funky-lobby-release-env-d3a9637e';
const E2E_CLOUD_ENV = 'cloud1-d5gbek9nyfa557917';
const COLLECTIONS = ['users', 'events', 'registrations', 'orders', 'heartProfiles', 'attitudes', 'settings', 'invites'];
const EVENT_ID = 'e2e-main-event';
const PAST_REGISTERED_ONLY = 'e2e-past-registered';
const PAST_FAVORITE_ONLY = 'e2e-past-favorite';
const PAST_BOTH = 'e2e-past-both';
const SKIP_TARGET = 'e2e-heart-skip';
const LIKE_TARGET = 'e2e-heart-like';
const MUTUAL_TARGET = 'e2e-heart-mutual';
const GENDER_MISMATCH_TARGET = 'e2e-heart-gender-mismatch';
const SEEKING_MISMATCH_TARGET = 'e2e-heart-seeking-mismatch';
const HIDDEN_TARGET = 'e2e-heart-hidden';
const DRAFT_TARGET = 'e2e-heart-draft';
const MUTUAL_OPENID = 'e2e-openid-mutual';

const E2E_IMAGES = {
  // Prototype photos (see .design-ref/project/data.js). Portraits for the named
  // people; warm interior renders ("space_*") for secondary slots and the
  // not-visible / mismatch candidates that never need a real face.
  eventCover: '/images/event_cover_white.png',
  portraitKai: '/images/heart_portrait_kai.jpg',
  portraitYuyu: '/images/heart_portrait_1.jpg',
  portraitDaisy: '/images/heart_portrait_daisy.jpg',
  spaceDining: '/images/space_dining_wide.png',
  spaceNightShisha: '/images/space_night_shisha.png',
  spaceStorefront: '/images/space_storefront.png',
  spaceLoungeYellow: '/images/space_lounge_yellow.png',
};

function ok(data) { return { code: 0, data }; }
function fail(code, msg) { return { code, msg }; }

function guard(event) {
  if (!event.envId) return fail(400, 'missing_envId');
  if (event.envId === PROD_ENV) return fail(403, 'prod_env_forbidden');
  if (event.envId !== E2E_CLOUD_ENV) return fail(403, 'unexpected_e2e_env');
  const ctx = cloud.getWXContext();
  if (ctx.ENV && ctx.ENV !== event.envId) return fail(403, 'env_mismatch');
  return null;
}

async function ensureCollections() {
  const created = [];
  for (const name of COLLECTIONS) {
    try {
      await db.createCollection(name);
      created.push(name);
    } catch (e) {}
  }
  return created;
}

// 注意:这里的 get 失败绝不能当成"集合已空"吞掉 —— 否则 clear 静默失败后,
// 固定 _id 的种子插入会撞 E11000 重复键(曾真实发生)。读失败重试,持续失败就抛,
// 让 runner 明确报 reset 失败,而不是带着脏数据继续跑。
async function clearCollection(name) {
  const col = db.collection(name);
  let removed = 0;
  for (let round = 0; round < 60; round += 1) {
    const res = await getWithRetry(col, 3);
    const docs = res.data || [];
    if (!docs.length) return removed;
    for (const doc of docs) {
      await col.doc(doc._id).remove().catch(() => {});
      removed += 1;
    }
  }
  throw new Error(`clearCollection(${name}) exceeded max rounds`);
}

async function getWithRetry(col, attempts) {
  let lastErr = null;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await col.limit(100).get();
    } catch (e) {
      lastErr = e;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  throw lastErr;
}

async function clearAll() {
  const removed = {};
  for (const name of COLLECTIONS) {
    removed[name] = await clearCollection(name);
  }
  return removed;
}

function venue() {
  return {
    _id: 'venue',
    name: 'Funky Lobby',
    cnName: '饭趣酒堂',
    addressShort: '上海 · 淮海中路 1680',
    addressLine: '淮海中路 1680',
    addressFull: '上海市徐汇区淮海中路 1680 号 · Funky Lobby',
    addressEn: '1680 Huaihai Middle Rd',
    mapLabel: 'HUAIHAI MIDDLE RD',
    latitude: 31.207995,
    longitude: 121.440812,
    booking: {
      // 非空二维码图片让欢迎页订座弹层可被 e2e 验证(展示层;真实扫码跳转人工验证)。
      qrImage: E2E_IMAGES.spaceStorefront,
      qrCaption: '测试环境',
      appId: '',
      path: '',
      envVersion: 'develop',
    },
    updatedAt: db.serverDate(),
  };
}

function eventDoc() {
  return {
    _id: EVENT_ID,
    title: 'Funky Open Night',
    subtitle: '轻松认识新朋友的开放社交夜。',
    blurb: '下班后到 Funky Lobby 坐一会儿，通过轻量破冰、自由聊天和小组换桌认识附近的新朋友。',
    date: '2026-08-08',
    weekday: '周六',
    shortDate: '8月8日',
    startTime: '19:00',
    endTime: '22:00',
    category: '社交',
    tags: ['社交', '开放夜'],
    cover: E2E_IMAGES.eventCover,
    capacity: 8,
    going: 2,
    price: 'FREE',
    priceMode: 'free',
    priceAmount: '0',
    schedule: [
      { time: '19:00', title: '签到' },
      { time: '20:00', title: '测试流程' },
    ],
    status: 'published',
    createdAt: db.serverDate(),
    updatedAt: db.serverDate(),
  };
}

function pastEventDoc(id, title, date, cover) {
  return {
    _id: id,
    title,
    subtitle: '自动化测试过往活动',
    blurb: '这是一场端到端测试用的已结束活动。',
    date,
    weekday: '周五',
    shortDate: date.slice(5).replace('-', '月') + '日',
    startTime: '19:00',
    endTime: '21:00',
    category: '测试',
    tags: ['测试', '过往'],
    cover: cover || E2E_IMAGES.eventCover,
    capacity: 12,
    going: 1,
    price: 'FREE',
    priceMode: 'free',
    priceAmount: '0',
    schedule: [
      { time: '19:00', title: '签到' },
    ],
    status: 'completed',
    createdAt: db.serverDate(),
    updatedAt: db.serverDate(),
  };
}

function designEvent(o) {
  return Object.assign({
    startTime: '19:00', endTime: '22:00', tags: [],
    capacity: 0, going: 0, price: 'FREE', priceMode: 'free', priceAmount: '0',
    schedule: [{ time: '19:00', title: '签到入场' }],
    status: 'published', createdAt: db.serverDate(), updatedAt: db.serverDate(),
  }, o);
}

// The 11 events from the 2026-07 design data.js — used by the designFixture seed so
// the mini-program renders the same content the design baselines were drawn from.
// 2026-07 夹具同步(决议 16):Screenplay Salon 改期 5/15、删 funky-open-night、
// DJ Night 已报名、加五场心动周常活动(不带 heart 标志——决议 5;不带 room——决议 3)。
// the design-baseline suite compares like-for-like data. Past events (date before the
// design's FL_NOW=2026-06-01) carry status:'completed' to match the design's
// date-derived split; the market pop-up is a draft.
function designEvents() {
  return [
    designEvent({ _id: 'screenplay-salon', title: 'Screenplay Salon', subtitle: '带一个故事点子，现场聊成更清楚的方案。', blurb: '适合编剧、导演和内容创作者。每个人带一个故事点子，现场用角色、冲突和场景三个角度梳理。', date: '2026-05-15', weekday: '周五', shortDate: '5月15日', startTime: '19:00', endTime: '22:00', category: '工作坊', tags: ['工作坊', '剧本'], cover: E2E_IMAGES.spaceDining, capacity: 16, going: 11, price: '¥ 88', priceMode: 'paid', priceAmount: '88', status: 'completed', schedule: [{ time: '19:00', title: '点子介绍' }, { time: '20:00', title: '小组讨论' }, { time: '21:00', title: '反馈整理' }] }),
    designEvent({ _id: 'heart-film-0527', title: '有声电影沙龙', subtitle: '影片观赏 · 话题交流 · 趣味辩论，每周三循环开场。', blurb: '心动的 Lobby 每周三固定场。', date: '2026-05-27', weekday: '周三', shortDate: '5月27日', startTime: '19:00', endTime: '22:00', category: '心动', tags: ['心动的Lobby', '每周循环'], cover: E2E_IMAGES.spaceDining, capacity: 30, going: 28, price: 'FREE', priceMode: 'free', priceAmount: '0', status: 'completed', schedule: [] }),
    designEvent({ _id: 'heart-wine-0530', title: '葡萄酒品鉴课', subtitle: '红酒品鉴教学 · 佐餐搭配实操，每周六循环开场。', blurb: '心动的 Lobby 每周六固定场。', date: '2026-05-30', weekday: '周六', shortDate: '5月30日', startTime: '15:00', endTime: '17:00', category: '心动', tags: ['心动的Lobby', '每周循环'], cover: E2E_IMAGES.spaceLoungeYellow, capacity: 20, going: 20, price: '¥128', priceMode: 'paid', priceAmount: '128', status: 'completed', schedule: [] }),
    designEvent({ _id: 'heart-film-0603', title: '有声电影沙龙', subtitle: '影片观赏 · 话题交流 · 趣味辩论，每周三循环开场。', blurb: '心动的 Lobby 每周三固定场。看一部有意思的片子，聊角色、聊话题，顺便认识心动的人。', date: '2026-06-03', weekday: '周三', shortDate: '6月3日', startTime: '19:00', endTime: '22:00', category: '心动', tags: ['心动的Lobby', '每周循环'], cover: E2E_IMAGES.spaceDining, capacity: 30, going: 24, price: 'FREE', priceMode: 'free', priceAmount: '0', status: 'published', schedule: [] }),
    designEvent({ _id: 'heart-wine-0606', title: '葡萄酒品鉴课', subtitle: '红酒品鉴教学 · 佐餐搭配实操，每周六循环开场。', blurb: '心动的 Lobby 每周六固定场。跟着侍酒师从入门喝到会喝，桌上都是心动池里的人。', date: '2026-06-06', weekday: '周六', shortDate: '6月6日', startTime: '15:00', endTime: '17:00', category: '心动', tags: ['心动的Lobby', '每周循环'], cover: E2E_IMAGES.spaceLoungeYellow, capacity: 20, going: 17, price: '¥128', priceMode: 'paid', priceAmount: '128', status: 'published', schedule: [] }),
    designEvent({ _id: 'heart-rave-0607', title: 'Coffee Rave 晨间蹦迪', subtitle: 'DJ 现场打碟 · 轻食小食 · 晨间律动，每周日循环开场。', blurb: '心动的 Lobby 每周日固定场。早上九点，咖啡代替酒精，跳到中午再去吃 brunch。', date: '2026-06-07', weekday: '周日', shortDate: '6月7日', startTime: '09:00', endTime: '11:00', category: '心动', tags: ['心动的Lobby', '每周循环'], cover: E2E_IMAGES.spaceNightShisha, capacity: 40, going: 32, price: '¥88', priceMode: 'paid', priceAmount: '88', status: 'published', schedule: [] }),
    designEvent({ _id: 'city-night-exhibit', title: 'City Night Screening', subtitle: '看短片、聊城市生活和影像表达。', blurb: '放映几支城市主题短片，现场进行轻量导览和开放讨论，适合喜欢影像、城市观察和创作交流的人。', date: '2026-05-22', weekday: '周五', shortDate: '5月22日', startTime: '19:00', endTime: '22:00', category: '展览', tags: ['展览', '影像'], cover: E2E_IMAGES.spaceNightShisha, capacity: 40, going: 28, price: '¥ 60', priceMode: 'paid', priceAmount: '60', status: 'completed', schedule: [{ time: '19:00', title: '入场观影' }, { time: '20:20', title: '映后交流' }] }),
    designEvent({ _id: 'dj-night-1999', title: 'DJ Night · 1999', subtitle: 'B-side 黑胶到深夜，跳一晚 80s 90s。', blurb: '客座 DJ 翻出 80s / 90s 的 B-side 黑胶，灯光打成日落色。带耳机过来不行，得带身体。', date: '2026-07-03', weekday: '周五', shortDate: '7月3日', startTime: '22:00', endTime: '02:00', category: 'DJ', tags: ['DJ', '深夜', '黑胶'], cover: E2E_IMAGES.spaceNightShisha, capacity: 80, going: 64, price: '¥ 120', priceMode: 'paid', priceAmount: '120', status: 'published', schedule: [{ time: '22:00', title: '开场 Set · Resident' }, { time: '23:30', title: '客座 DJ · 王 Eight' }, { time: '01:00', title: 'Late Late Set' }] }),
    designEvent({ _id: 'wine-night-stand-808', title: 'Wine Night Stand', subtitle: '每杯 38 起，单杯也行，整瓶更好。', blurb: '从自然酒到老世界都有，店里的人会站在桌旁聊一会儿，不是品酒会，是夜摊。', date: '2026-07-10', weekday: '周五', shortDate: '7月10日', startTime: '20:00', endTime: '00:00', category: '酒', tags: ['酒', '夜摊'], cover: E2E_IMAGES.spaceDining, capacity: 28, going: 18, price: 'PWYC', priceMode: 'pwyc', priceAmount: '88', status: 'published', schedule: [{ time: '20:00', title: '开瓶' }, { time: '21:30', title: '盲品小局' }] }),
    designEvent({ _id: 'shisha-late-237', title: 'Late Shisha', subtitle: '凌晨场。烟、灯、慢话题。', blurb: '不是派对、不是社交，是凌晨在一起。带一个不急着回答的问题来。', date: '2026-07-17', weekday: '周五', shortDate: '7月17日', startTime: '23:00', endTime: '03:00', category: '深夜', tags: ['深夜', '水烟'], cover: E2E_IMAGES.spaceNightShisha, capacity: 20, going: 14, price: '¥ 158', priceMode: 'paid', priceAmount: '158', status: 'published', schedule: [{ time: '23:00', title: '点火' }, { time: '00:00', title: '不急着回答' }] }),
    designEvent({ _id: 'pop-up-404', title: 'Pop-Up · Looby Goods', subtitle: '一年一次的 Looby 周边市集。', blurb: '玩偶、贴纸、明信片、房卡复制品。卖光为止。Looby Lu 本人会出现。', date: '2026-07-24', weekday: '周六', shortDate: '7月24日', startTime: '14:00', endTime: '20:00', category: '市集', tags: ['市集', '周边'], cover: E2E_IMAGES.spaceStorefront, capacity: 0, going: 0, price: 'FREE', priceMode: 'free', priceAmount: '0', status: 'draft', schedule: [{ time: '14:00', title: '开市' }, { time: '17:00', title: 'Looby Lu Live' }] }),
  ];
}

function heartProfile(id, openid, name, extra) {
  return Object.assign({
    _id: id,
    _openid: openid,
    displayName: name,
    // Default flipped to a female candidate seeking male — the typical visible
    // candidate for the current user Kai (male, seeking female + non_binary).
    // Each role overrides the display fields below with its prototype person.
    gender: 'female',
    seekingGenders: ['male'],
    birthDate: '1999-05-18',
    city: '上海',
    datingGoal: '长期交往，但不拒绝短期交往',
    education: '硕士',
    industry: '互联网',
    jobTitle: '测试候选人',
    occupation: '互联网 · 测试候选人',
    mbti: 'ENTP',
    heightCm: '178',
    hometown: '上海',
    livingStyle: '独居',
    relationshipStatus: '未婚',
    childrenStatus: '无子女',
    incomeRange: '3w-5w',
    companyName: 'E2E Studio 产品实验室',
    schoolName: 'E2E University 信息设计学院',
    storeVisitFrequency: '资深老客',
    storeTimeSlots: ['工作日晚间', '周末白天', '周末深夜'],
    smoking: '不抽烟',
    drinking: '经常饮酒聚会',
    fitness: '规律健身撸铁',
    pets: ['无宠物', '养猫'],
    languages: ['普通话', '英语', '韩语', '其他小语种'],
    marriagePlan: '1-3 年内考虑结婚',
    partnerQualities: ['专一', '三观契合', '情绪稳定'],
    interestTags: ['咖啡探店', '精酿品酒', '看电影', '话剧 live', '看书', '徒步露营', '主机游戏', '酒馆小聚'],
    tagline: '想找一个能一起跑去看周三深夜场的人。',
    bio: '住在静安。喜欢看冷门展、独立书店、自然酒、半夜的便利店。讨厌排队，讨厌很吵的局。一周可以有一晚不说话，但希望对方也愿意。',
    openers: ['如果只推荐一杯 Funky Lobby 的酒，你会选哪一杯？', '最近有什么展览、电影或 livehouse 值得去？', '你更喜欢临时起意的周末，还是提前计划好的约会？'],
    favoriteSinger: 'The Weeknd / 陈奕迅 / 宇多田光',
    photos: [
      E2E_IMAGES.portraitYuyu,
      E2E_IMAGES.spaceLoungeYellow,
      E2E_IMAGES.spaceStorefront,
    ],
    photoTint: 'none',
    privacy: { hideAge: false, hideIncomeEducation: false, hideDistrict: false },
    visible: true,
    flag: null,
    status: 'published',
    createdAt: db.serverDate(),
    updatedAt: db.serverDate(),
  }, extra || {});
}

function currentProfile(openid) {
  return {
    _id: 'e2e-heart-current',
    _openid: openid,
    displayName: 'Kai 凯',
    gender: 'male',
    seekingGenders: ['female', 'non_binary_or_other'],
    birthDate: '1996-04-20',
    city: '上海 - 静安',
    datingGoal: '寻找长期的伴侣',
    education: '硕士',
    industry: '建筑',
    jobTitle: '建筑师',
    occupation: '建筑 · 建筑师',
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
      E2E_IMAGES.portraitKai,
      E2E_IMAGES.spaceDining,
      E2E_IMAGES.spaceStorefront,
    ],
    photoTint: 'none',
    privacy: { hideAge: false, hideIncomeEducation: false, hideDistrict: false },
    visible: true,
    flag: null,
    status: 'published',
    createdAt: db.serverDate(),
    updatedAt: db.serverDate(),
  };
}

async function addDoc(collection, data) {
  await db.collection(collection).add({ data });
}

async function setDoc(collection, id, data) {
  const payload = Object.assign({}, data);
  delete payload._id;
  await db.collection(collection).doc(id).set({ data: payload });
}

async function reset(event) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return fail(401, 'no_openid');
  const created = await ensureCollections();
  const removed = await clearAll();

  // 固定 _id 的种子一律走 setDoc(upsert):即便 clear 因瞬时故障漏删,reset 仍幂等。
  await setDoc('settings', 'venue', venue());
  // 服务端「今天」的固定值(api 的 lib-now.js 读它做日期闸门),与临时项目里的
  // config.TEST_NOW 同值;生产环境没有这个文档,api 回落到真实时钟。
  await setDoc('settings', 'testTime', { now: '2026-06-01' });
  if (event.designFixture) {
    // design-baseline alignment: seed the 7 .design-ref events verbatim so the
    // mini-program renders the same content the design baselines were drawn from.
    for (const ev of designEvents()) await setDoc('events', ev._id, ev);
  } else {
    await setDoc('events', EVENT_ID, eventDoc());
    if (event.pastEvents) {
      await setDoc('events', PAST_REGISTERED_ONLY, pastEventDoc(PAST_REGISTERED_ONLY, 'Screenplay Salon', '2026-05-03', E2E_IMAGES.spaceDining));
      await setDoc('events', PAST_FAVORITE_ONLY, pastEventDoc(PAST_FAVORITE_ONLY, 'City Night Screening', '2026-05-10', E2E_IMAGES.spaceNightShisha));
      await setDoc('events', PAST_BOTH, pastEventDoc(PAST_BOTH, 'Wine Night Stand', '2026-05-17', E2E_IMAGES.spaceStorefront));
    }
  }
  await setDoc('users', OPENID, {
    _id: OPENID,
    role: event.userRole || 'admin',
    nickName: 'Kai 凯',
    avatar: '/images/heart_portrait_kai.jpg',
    initial: 'K',
    favorites: event.pastEvents ? [PAST_FAVORITE_ONLY, PAST_BOTH] : [],
    createdAt: db.serverDate(),
    updatedAt: db.serverDate(),
  });
  if (event.designFixture && event.designFixture !== 'bare') {
    // dj-night-1999 (upcoming) + screenplay-salon (completed/past) are the
    // fixture's registered events → my-events incoming/past show them.
    // designFixture:'bare' keeps the same 11 events but seeds NO registrations
    // (for "我没有任何已报名或已收藏的活动" class scenarios).
    await seedRegistration(OPENID, 'dj-night-1999');
    await seedRegistration(OPENID, 'screenplay-salon');
  } else if (event.pastEvents) {
    await seedRegistration(OPENID, PAST_REGISTERED_ONLY);
    await seedRegistration(OPENID, PAST_BOTH);
  }

  const profiles = [
    // SKIP_TARGET → Mu 木子 (non_binary, age 25). Kai seeks non_binary → visible.
    heartProfile(SKIP_TARGET, 'e2e-openid-skip', 'Mu 木子', {
      gender: 'non_binary_or_other',
      seekingGenders: ['male', 'female', 'non_binary_or_other'],
      birthDate: '2001-03-15',
      city: '上海',
      datingGoal: '结交新朋友',
      industry: '音乐',
      jobTitle: '独立音乐人',
      occupation: '音乐 · 独立音乐人',
      tagline: '在写一张关于电梯和走廊的专辑。',
      bio: '做电子音乐，偶尔在小场子演出。养了一只叫“Lobby”的橘猫。喜欢慢慢认识人，不喜欢一上来就问星座、月薪、是不是 P 还是 J。',
      photos: [
        E2E_IMAGES.spaceNightShisha,
        E2E_IMAGES.spaceLoungeYellow,
        E2E_IMAGES.spaceStorefront,
      ],
    }),
    // LIKE_TARGET → 小柚 (female, age 27). Kai seeks female → visible.
    heartProfile(LIKE_TARGET, 'e2e-openid-like', '小柚', {
      gender: 'female',
      seekingGenders: ['male'],
      birthDate: '1999-06-23',
      city: '上海',
      datingGoal: '长期交往，但不拒绝短期交往',
      industry: '设计',
      jobTitle: '插画师',
      occupation: '设计 · 插画师',
      tagline: '想找一个能一起跑去看周三深夜场的人。',
      bio: '住在静安。喜欢看冷门展、独立书店、自然酒、半夜的便利店。讨厌排队，讨厌很吵的局。一周可以有一晚不说话，但希望对方也愿意。',
      photos: [
        E2E_IMAGES.portraitYuyu,
        E2E_IMAGES.spaceLoungeYellow,
        E2E_IMAGES.spaceStorefront,
      ],
    }),
    // MUTUAL_TARGET → Daisy 戴茜 (female, age 27). Kai seeks female → visible.
    heartProfile(MUTUAL_TARGET, MUTUAL_OPENID, 'Daisy 戴茜', {
      gender: 'female',
      seekingGenders: ['male'],
      birthDate: '1999-02-14',
      city: '上海 - 徐汇',
      datingGoal: '短期交往，但不拒绝长期交往',
      industry: '媒体',
      jobTitle: '杂志编辑',
      occupation: '媒体 · 杂志编辑',
      tagline: '理想的周五是六点下班、八点开瓶酒、十一点还有人陪我看完一部老片。',
      bio: '在一本城市杂志做编辑，常年跑展、看演出、夜里溜达。理想的周五是六点下班、八点开瓶酒、十一点还有人愿意陪我看完一部老片。',
      photos: [
        E2E_IMAGES.portraitDaisy,
        E2E_IMAGES.spaceLoungeYellow,
        E2E_IMAGES.spaceStorefront,
      ],
    }),
    // GENDER_MISMATCH_TARGET → 阿哲 (male, seeking female). Kai does NOT seek
    // male → must stay NOT visible to Kai.
    heartProfile(GENDER_MISMATCH_TARGET, 'e2e-openid-gender-mismatch', '阿哲', {
      gender: 'male',
      seekingGenders: ['female'],
      birthDate: '1995-09-08',
      city: '上海',
      datingGoal: '寻找长期的伴侣',
      industry: '互联网',
      jobTitle: '产品经理',
      occupation: '互联网 · 产品经理',
      tagline: '工作日忙，周末想找个人一起逛逛旧书店。',
      bio: '在一家科技公司做产品。喜欢骑车、看球、煮咖啡。话不多，但聊到对的话题会很认真。',
      photos: [
        E2E_IMAGES.spaceStorefront,
        E2E_IMAGES.spaceLoungeYellow,
        E2E_IMAGES.spaceNightShisha,
      ],
    }),
    // SEEKING_MISMATCH_TARGET → 林夕 (female, seeking female only — does NOT
    // seek male). Must stay NOT visible to Kai.
    heartProfile(SEEKING_MISMATCH_TARGET, 'e2e-openid-seeking-mismatch', '林夕', {
      gender: 'female',
      seekingGenders: ['female'],
      birthDate: '1998-11-02',
      city: '上海',
      datingGoal: '结交新朋友',
      industry: '文化',
      jobTitle: '策展人',
      occupation: '文化 · 策展人',
      tagline: '做展、看展、聊展，周末多半在美术馆。',
      bio: '独立策展人，常年泡在各种空间里。喜欢安静的人，喜欢有自己节奏的生活。',
      photos: [
        E2E_IMAGES.spaceLoungeYellow,
        E2E_IMAGES.spaceStorefront,
        E2E_IMAGES.spaceNightShisha,
      ],
    }),
    // HIDDEN_TARGET → 隐藏 小鹿 (female, seeking male, but visible:false).
    heartProfile(HIDDEN_TARGET, 'e2e-openid-hidden', '隐藏 小鹿', {
      gender: 'female',
      seekingGenders: ['male'],
      visible: false,
      flag: '照片待审核', // 管理端隐藏行需要展示隐藏原因(⚑ flag)
      birthDate: '1997-07-19',
      city: '上海',
      datingGoal: '长期交往，但不拒绝短期交往',
      industry: '咖啡',
      jobTitle: '咖啡师',
      occupation: '咖啡 · 咖啡师',
      tagline: '喜欢慢一点的早晨和一杯刚好的手冲。',
      bio: '在一家小咖啡馆工作。喜欢植物、胶片、海边。希望认识能一起安静待着也不尴尬的人。',
      photos: [
        E2E_IMAGES.spaceStorefront,
        E2E_IMAGES.spaceLoungeYellow,
        E2E_IMAGES.spaceNightShisha,
      ],
    }),
    // DRAFT_TARGET → 草稿 阿美 (female, seeking male, but status:'draft').
    heartProfile(DRAFT_TARGET, 'e2e-openid-draft', '草稿 阿美', {
      gender: 'female',
      seekingGenders: ['male'],
      status: 'draft',
      birthDate: '1996-12-30',
      city: '上海',
      datingGoal: '寻找长期的伴侣',
      industry: '教育',
      jobTitle: '老师',
      occupation: '教育 · 老师',
      tagline: '资料还在草稿里，慢慢补。',
      bio: '在学校教书。喜欢看书、做饭、养花。性格温和，希望对方真诚踏实。',
      photos: [
        E2E_IMAGES.spaceLoungeYellow,
        E2E_IMAGES.spaceStorefront,
        E2E_IMAGES.spaceNightShisha,
      ],
    }),
  ];
  if (event.currentProfile) profiles.push(currentProfile(OPENID));
  for (const profile of profiles) await setDoc('heartProfiles', profile._id, profile);
  if (event.incomingLike && event.currentProfile) {
    await seedIncomingLike(OPENID);
  }

  return ok({ admin: OPENID, created, removed, eventId: EVENT_ID });
}

async function seedRegistration(openid, eventId) {
  await addDoc('registrations', {
    _openid: openid,
    eventId,
    status: 'active',
    userSnapshot: { nickName: 'Kai 凯', initial: 'K' },
    formData: {},
    createdAt: db.serverDate(),
  });
}

async function seedIncomingLike(openid) {
  // Daisy(MUTUAL_OPENID)的资料赞当前用户。双键:openid 供读规则/watch,
  // fromProfileId/toProfileId 供互赞判定(见 cloudfunctions/api/lib-relations.js)。
  const fromRes = await db.collection('heartProfiles').where({ _openid: MUTUAL_OPENID }).limit(1).get();
  const toRes = await db.collection('heartProfiles').where({ _openid: openid }).limit(1).get();
  const fromProfileId = (fromRes.data && fromRes.data[0] && fromRes.data[0]._id) || MUTUAL_TARGET;
  const toProfileId = toRes.data && toRes.data[0] && toRes.data[0]._id;
  await addDoc('attitudes', {
    _openid: MUTUAL_OPENID,
    toOpenid: openid,
    fromProfileId,
    toProfileId,
    attitude: 'like',
    createdAt: db.serverDate(),
  });
}

async function snapshot() {
  const { OPENID } = cloud.getWXContext();
  const users = await db.collection('users').limit(100).get();
  const events = await db.collection('events').limit(100).get();
  const registrations = await db.collection('registrations').limit(100).get();
  const orders = await db.collection('orders').limit(100).get();
  const heartProfiles = await db.collection('heartProfiles').limit(100).get();
  const attitudes = await db.collection('attitudes').limit(100).get();
  const invites = await db.collection('invites').limit(100).get();
  return ok({
    openid: OPENID,
    currentUser: (users.data || []).find((u) => u._id === OPENID) || null,
    users: users.data || [],
    events: events.data || [],
    registrations: registrations.data || [],
    orders: orders.data || [],
    heartProfiles: heartProfiles.data || [],
    attitudes: attitudes.data || [],
    invites: invites.data || [],
  });
}

// 直写一条邀约种子(约会邀约场景的前置状态,不经 api 网关)。
// direction: 'received'(默认,对方→我) | 'sent'(我→对方);对方默认 Daisy(MUTUAL_OPENID),
// 可用 otherOpenid 指定(如第二条收到邀约来自小柚)。status 'confirmed' 时自动补
// confirmedEventId/confirmedBy(收到方)/camera 双侧空记录,confirmedSeen 控制发出方
// 是否已查看。前置要求:currentProfile 已种(需要我的资料 _id 作关系主体)。
async function seedInvite(event) {
  const { OPENID } = cloud.getWXContext();
  const mineRes = await db.collection('heartProfiles').where({ _openid: OPENID }).limit(1).get();
  const mine = mineRes.data && mineRes.data[0];
  const otherOpenid = event.otherOpenid || MUTUAL_OPENID;
  const otherRes = await db.collection('heartProfiles').where({ _openid: otherOpenid }).limit(1).get();
  const other = otherRes.data && otherRes.data[0];
  if (!mine || !other) return fail(400, 'profiles_missing');
  const from = event.direction === 'sent' ? mine : other;
  const to = event.direction === 'sent' ? other : mine;
  const status = event.status || 'pending';
  const doc = {
    _openid: from._openid,
    toOpenid: to._openid,
    fromProfileId: from._id,
    toProfileId: to._id,
    eventIds: Array.isArray(event.eventIds) && event.eventIds.length
      ? event.eventIds
      : ['heart-film-0603', 'heart-wine-0606'],
    message: event.message || '',
    status,
    counterOf: null,
    snoozedAt: event.snoozed ? db.serverDate() : null,
    confirmedEventId: null,
    confirmedBy: null,
    confirmedAt: null,
    confirmedSeenAt: null,
    camera: {},
    createdAt: db.serverDate(),
    updatedAt: db.serverDate(),
  };
  if (status === 'confirmed') {
    doc.confirmedEventId = event.confirmedEventId || doc.eventIds[0];
    doc.confirmedBy = to._id;
    doc.confirmedAt = db.serverDate();
    const camera = {};
    camera[from._id] = { onCamera: null, voucherAmount: null };
    camera[to._id] = { onCamera: null, voucherAmount: null };
    doc.camera = camera;
    if (event.confirmedSeen) doc.confirmedSeenAt = db.serverDate();
  }
  const added = await addDocWithId('invites', doc);
  return ok({ inviteId: added });
}

async function addDocWithId(collection, data) {
  const res = await db.collection(collection).add({ data });
  return res._id;
}

async function clearAttitudes() {
  return ok({ removed: await clearCollection('attitudes') });
}

async function clearMyLike(event) {
  const { OPENID } = cloud.getWXContext();
  if (!event.targetProfileId) return fail(400, 'missing_targetProfileId');
  const target = await db.collection('heartProfiles').doc(event.targetProfileId).get().catch(() => null);
  if (!target || !target.data) return fail(404, 'target_not_found');
  const found = await db.collection('attitudes')
    .where({ _openid: OPENID, toOpenid: target.data._openid, attitude: 'like' })
    .get();
  for (const row of found.data || []) {
    await db.collection('attitudes').doc(row._id).remove();
  }
  return ok({ removed: (found.data || []).length });
}

async function markMyProfilesSeen(event) {
  const ids = Array.isArray(event.profileIds) ? event.profileIds.filter(Boolean) : [];
  if (!ids.length) return fail(400, 'missing_profileIds');
  let hidden = 0;
  for (const profileId of ids) {
    const target = await db.collection('heartProfiles').doc(profileId).get().catch(() => null);
    if (!target || !target.data) continue;
    await db.collection('heartProfiles').doc(profileId).update({
      data: { visible: false, updatedAt: db.serverDate() },
    });
    hidden += 1;
  }
  return ok({ hidden });
}

async function updateHeartProfile(event) {
  if (!event.profileId) return fail(400, 'missing_profileId');
  const patch = Object.assign({}, event.patch || {});
  delete patch._id;
  delete patch._openid;
  patch.updatedAt = db.serverDate();
  await db.collection('heartProfiles').doc(event.profileId).update({ data: patch });
  return ok({ profileId: event.profileId });
}

// 把所有 pending 订单的 expireAt 改到过去 —— 供「未支付订单超时释放」场景把
// 15 分钟窗口压缩成立即过期,再由业务侧的惰性清理(order.create/event.get)处理。
async function expireOrders() {
  const found = await db.collection('orders').where({ status: 'pending' }).get();
  const past = new Date(Date.now() - 60 * 1000);
  for (const row of found.data || []) {
    await db.collection('orders').doc(row._id).update({ data: { expireAt: past } });
  }
  return ok({ expired: (found.data || []).length });
}

exports.main = async (event) => {
  const blocked = guard(event || {});
  if (blocked) return blocked;
  const action = event.action;
  try {
    if (action === 'reset') return await reset(event);
    if (action === 'snapshot') return await snapshot();
    if (action === 'seedIncomingLike') {
      const { OPENID } = cloud.getWXContext();
      await seedIncomingLike(OPENID);
      return ok({});
    }
    if (action === 'seedInvite') return await seedInvite(event);
    if (action === 'clearAttitudes') return await clearAttitudes();
    if (action === 'clearMyLike') return await clearMyLike(event);
    if (action === 'markMyProfilesSeen') return await markMyProfilesSeen(event);
    if (action === 'updateHeartProfile') return await updateHeartProfile(event);
    if (action === 'expireOrders') return await expireOrders();
    return fail(400, 'unknown_action');
  } catch (e) {
    return fail(500, e.message || 'e2e_helper_failed');
  }
};
