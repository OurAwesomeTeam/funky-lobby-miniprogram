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
const COLLECTIONS = ['users', 'events', 'registrations', 'heartProfiles', 'likes', 'settings'];
const EVENT_ID = 'e2e-main-event';
const PAST_REGISTERED_ONLY = 'e2e-past-registered';
const PAST_FAVORITE_ONLY = 'e2e-past-favorite';
const PAST_BOTH = 'e2e-past-both';
const PASS_TARGET = 'e2e-heart-pass';
const LIKE_TARGET = 'e2e-heart-like';
const MUTUAL_TARGET = 'e2e-heart-mutual';
const GENDER_MISMATCH_TARGET = 'e2e-heart-gender-mismatch';
const SEEKING_MISMATCH_TARGET = 'e2e-heart-seeking-mismatch';
const HIDDEN_TARGET = 'e2e-heart-hidden';
const DRAFT_TARGET = 'e2e-heart-draft';
const MUTUAL_OPENID = 'e2e-openid-mutual';

const E2E_IMAGES = {
  eventCover: '/images/e2e_event_open_night.jpg',
  heartCurrent: '/images/e2e_heart_daisy.jpg',
  heartPass: '/images/e2e_heart_pass.jpg',
  heartLike: '/images/e2e_heart_like.jpg',
  heartMutual: '/images/e2e_heart_mutual.jpg',
  heartGenderMismatch: '/images/e2e_heart_gender_mismatch.jpg',
  heartSeekingMismatch: '/images/e2e_heart_seeking_mismatch.jpg',
  heartHidden: '/images/e2e_heart_hidden.jpg',
  heartDraft: '/images/e2e_heart_draft.jpg',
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

async function clearCollection(name) {
  const col = db.collection(name);
  let removed = 0;
  while (true) {
    const res = await col.limit(100).get().catch(() => ({ data: [] }));
    const docs = res.data || [];
    if (!docs.length) break;
    for (const doc of docs) {
      await col.doc(doc._id).remove().catch(() => {});
      removed += 1;
    }
  }
  return removed;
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
    room: '1680',
    addressShort: '上海 · 淮海中路 1680',
    addressLine: '淮海中路 1680',
    addressFull: '上海市徐汇区淮海中路 1680 号 · Funky Lobby',
    addressEn: '1680 Huaihai Middle Rd',
    mapLabel: 'HUAIHAI MIDDLE RD',
    latitude: 31.207995,
    longitude: 121.440812,
    booking: {
      qrImage: '',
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
    room: 'E2E',
    title: 'E2E Open Night',
    subtitle: '自动化测试活动',
    blurb: '这是一场端到端测试用活动。',
    date: '2026-08-08',
    weekday: '周六',
    shortDate: '8月8日',
    startTime: '19:00',
    endTime: '22:00',
    category: '测试',
    tags: ['测试', '自动化'],
    cover: E2E_IMAGES.eventCover,
    capacity: 8,
    going: 2,
    price: 'FREE',
    priceMode: 'free',
    priceAmount: '0',
    schedule: [
      { time: '19:00', title: '签到', place: 'Lobby' },
      { time: '20:00', title: '测试流程', place: 'Yellow Room' },
    ],
    status: 'published',
    createdAt: db.serverDate(),
    updatedAt: db.serverDate(),
  };
}

function pastEventDoc(id, title, date, room) {
  return {
    _id: id,
    room,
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
    cover: E2E_IMAGES.eventCover,
    capacity: 12,
    going: 1,
    price: 'FREE',
    priceMode: 'free',
    priceAmount: '0',
    schedule: [
      { time: '19:00', title: '签到', place: 'Lobby' },
    ],
    status: 'completed',
    createdAt: db.serverDate(),
    updatedAt: db.serverDate(),
  };
}

function heartProfile(id, openid, name, extra) {
  return Object.assign({
    _id: id,
    _openid: openid,
    displayName: name,
    gender: 'male',
    seekingGenders: ['female'],
    birthDate: '1994-09-08',
    city: '上海 - 静安',
    datingGoal: '同城探店，喝酒结伴',
    education: '本科',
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
    companyName: 'E2E Studio',
    schoolName: 'E2E University',
    storeVisitFrequency: '到访 1-3 次',
    storeTimeSlots: ['工作日晚间'],
    smoking: '不抽烟',
    drinking: '周末小酌',
    fitness: '偶尔运动',
    pets: ['无宠物'],
    languages: ['普通话', '英语'],
    marriagePlan: '暂无结婚生子计划',
    partnerQualities: ['幽默', '三观契合'],
    interestTags: ['咖啡探店', '精酿品酒'],
    tagline: '这是一张自动化测试候选卡。',
    bio: '用于验证喜欢、不喜欢和互相心动结果。',
    openers: ['测试开场白 1', '测试开场白 2', '测试开场白 3'],
    favoriteSinger: 'E2E Singer',
    photos: [E2E_IMAGES.heartPass, E2E_IMAGES.heartLike, E2E_IMAGES.eventCover],
    photoTint: 'none',
    roomNo: 'E2E',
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
    displayName: 'E2E Daisy',
    gender: 'female',
    seekingGenders: ['male'],
    birthDate: '1998-04-12',
    city: '上海 - 徐汇',
    datingGoal: '同城探店，喝酒结伴',
    education: '本科',
    industry: '自媒体',
    jobTitle: '测试编辑',
    occupation: '自媒体 · 测试编辑',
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
    photos: [E2E_IMAGES.heartCurrent, E2E_IMAGES.heartMutual, E2E_IMAGES.eventCover],
    photoTint: 'none',
    roomNo: 'E2E',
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

  await addDoc('settings', venue());
  await addDoc('events', eventDoc());
  if (event.pastEvents) {
    await addDoc('events', pastEventDoc(PAST_REGISTERED_ONLY, 'E2E Past Registered', '2026-05-03', 'P001'));
    await addDoc('events', pastEventDoc(PAST_FAVORITE_ONLY, 'E2E Past Favorite', '2026-05-10', 'P002'));
    await addDoc('events', pastEventDoc(PAST_BOTH, 'E2E Past Both', '2026-05-17', 'P003'));
  }
  await setDoc('users', OPENID, {
    _id: OPENID,
    role: event.userRole || 'admin',
    onboarded: true,
    nickName: 'E2E Admin',
    avatar: null,
    initial: 'E',
    favorites: event.pastEvents ? [PAST_FAVORITE_ONLY, PAST_BOTH] : [],
    createdAt: db.serverDate(),
    updatedAt: db.serverDate(),
  });
  if (event.pastEvents) {
    await seedRegistration(OPENID, PAST_REGISTERED_ONLY);
    await seedRegistration(OPENID, PAST_BOTH);
  }

  const profiles = [
    heartProfile(PASS_TARGET, 'e2e-openid-pass', 'E2E Pass Target', {
      photos: [E2E_IMAGES.heartPass, E2E_IMAGES.heartLike, E2E_IMAGES.eventCover],
    }),
    heartProfile(LIKE_TARGET, 'e2e-openid-like', 'E2E Like Target', {
      photos: [E2E_IMAGES.heartLike, E2E_IMAGES.heartPass, E2E_IMAGES.eventCover],
    }),
    heartProfile(MUTUAL_TARGET, MUTUAL_OPENID, 'E2E Mutual Target', {
      photos: [E2E_IMAGES.heartMutual, E2E_IMAGES.heartPass, E2E_IMAGES.eventCover],
    }),
    heartProfile(GENDER_MISMATCH_TARGET, 'e2e-openid-gender-mismatch', 'E2E Gender Mismatch', {
      gender: 'female',
      seekingGenders: ['female'],
      photos: [E2E_IMAGES.heartGenderMismatch, E2E_IMAGES.heartPass, E2E_IMAGES.eventCover],
    }),
    heartProfile(SEEKING_MISMATCH_TARGET, 'e2e-openid-seeking-mismatch', 'E2E Seeking Mismatch', {
      gender: 'male',
      seekingGenders: ['male'],
      photos: [E2E_IMAGES.heartSeekingMismatch, E2E_IMAGES.heartPass, E2E_IMAGES.eventCover],
    }),
    heartProfile(HIDDEN_TARGET, 'e2e-openid-hidden', 'E2E Hidden Target', {
      visible: false,
      photos: [E2E_IMAGES.heartHidden, E2E_IMAGES.heartPass, E2E_IMAGES.eventCover],
    }),
    heartProfile(DRAFT_TARGET, 'e2e-openid-draft', 'E2E Draft Target', {
      status: 'draft',
      photos: [E2E_IMAGES.heartDraft, E2E_IMAGES.heartPass, E2E_IMAGES.eventCover],
    }),
  ];
  if (event.currentProfile) profiles.push(currentProfile(OPENID));
  for (const profile of profiles) await addDoc('heartProfiles', profile);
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
    userSnapshot: { nickName: 'E2E Admin', initial: 'E' },
    formData: {},
    createdAt: db.serverDate(),
  });
}

async function seedIncomingLike(openid) {
  await addDoc('likes', {
    _openid: MUTUAL_OPENID,
    fromProfileId: MUTUAL_TARGET,
    toProfileId: 'e2e-heart-current',
    toOpenid: openid,
    action: 'like',
    status: 'active',
    createdAt: db.serverDate(),
  });
}

async function snapshot() {
  const { OPENID } = cloud.getWXContext();
  const users = await db.collection('users').limit(100).get();
  const events = await db.collection('events').limit(100).get();
  const registrations = await db.collection('registrations').limit(100).get();
  const heartProfiles = await db.collection('heartProfiles').limit(100).get();
  const likes = await db.collection('likes').limit(100).get();
  return ok({
    openid: OPENID,
    currentUser: (users.data || []).find((u) => u._id === OPENID) || null,
    users: users.data || [],
    events: events.data || [],
    registrations: registrations.data || [],
    heartProfiles: heartProfiles.data || [],
    likes: likes.data || [],
  });
}

async function clearLikes() {
  return ok({ removed: await clearCollection('likes') });
}

async function clearMyLike(event) {
  const { OPENID } = cloud.getWXContext();
  if (!event.toProfileId) return fail(400, 'missing_toProfileId');
  const found = await db.collection('likes')
    .where({ _openid: OPENID, toProfileId: event.toProfileId, status: 'active' })
    .get();
  for (const row of found.data || []) {
    await db.collection('likes').doc(row._id).update({ data: { status: 'cancelled' } });
  }
  return ok({ updated: (found.data || []).length });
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
    if (action === 'clearLikes') return await clearLikes();
    if (action === 'clearMyLike') return await clearMyLike(event);
    return fail(400, 'unknown_action');
  } catch (e) {
    return fail(500, e.message || 'e2e_helper_failed');
  }
};
