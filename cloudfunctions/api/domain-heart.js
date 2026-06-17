// heart domain — CRUD for the heartProfiles collection (心动 Lobby resumes).
// One profile per user (keyed by _openid).
const { db, _ } = require('./lib-db');
const { ok, fail } = require('./lib-respond');
const { getRole, requireAdmin } = require('./lib-auth');
const { pick } = require('./lib-shared');
const { myProfile, canActOnProfile, publicProfile, withPhotoUrls, occupationLabel } = require('./lib-heart');
const { getPhone } = require('./lib-users');
const { COLLECTIONS, PROFILE_STATUS } = require('./lib-schema');

const col = () => db.collection(COLLECTIONS.HEART_PROFILES);
const attitudesCol = () => db.collection(COLLECTIONS.ATTITUDES);

const EDITABLE = [
  'displayName', 'gender', 'seekingGenders', 'city', 'occupation',
  'incomeRange', 'tagline', 'bio', 'photos', 'photoTint', 'roomNo',
  'birthDate', 'datingGoal', 'education', 'industry', 'jobTitle', 'mbti',
  'heightCm', 'hometown', 'livingStyle', 'relationshipStatus', 'childrenStatus',
  'companyName', 'schoolName', 'storeVisitFrequency', 'storeTimeSlots',
  'smoking', 'drinking', 'fitness', 'pets', 'languages', 'marriagePlan',
  'partnerQualities', 'interestTags', 'openers', 'favoriteSinger', 'privacy',
];

const REQUIRED = [
  ['displayName', '昵称'],
  ['birthDate', '出生日期'],
  ['gender', '本人性别'],
  ['city', '所在地'],
  ['datingGoal', '交友目标'],
  ['education', '最高学历'],
  ['industry', '当前行业'],
  ['jobTitle', '岗位名称'],
  ['mbti', 'MBTI'],
];
const GENDERS = ['male', 'female', 'non_binary_or_other'];
const MAX_PHOTOS = 9;
const MAX_OPENERS = 3;
const MAX_PARTNER_QUALITIES = 3;
const MAX_INTERESTS = 8;

function cleanString(value) {
  return value === undefined || value === null ? '' : String(value).trim();
}

function cleanArray(value, max) {
  const arr = Array.isArray(value) ? value : [];
  const seen = {};
  const out = [];
  arr.forEach((item) => {
    const v = cleanString(item);
    if (!v || seen[v]) return;
    seen[v] = true;
    if (!max || out.length < max) out.push(v);
  });
  return out;
}

function normalizeFields(fields) {
  const next = Object.assign({}, fields);
  [
    'displayName', 'birthDate', 'gender', 'city', 'datingGoal', 'education',
    'industry', 'jobTitle', 'mbti', 'heightCm', 'hometown', 'livingStyle',
    'relationshipStatus', 'childrenStatus', 'incomeRange', 'companyName',
    'schoolName', 'storeVisitFrequency', 'smoking', 'drinking', 'fitness',
    'marriagePlan', 'favoriteSinger', 'tagline', 'bio', 'photoTint', 'roomNo',
  ].forEach((key) => {
    if (next[key] !== undefined) next[key] = cleanString(next[key]);
  });
  next.seekingGenders = cleanArray(next.seekingGenders);
  next.photos = cleanArray(next.photos, MAX_PHOTOS);
  next.storeTimeSlots = cleanArray(next.storeTimeSlots);
  next.pets = cleanArray(next.pets);
  next.languages = cleanArray(next.languages);
  next.partnerQualities = cleanArray(next.partnerQualities, MAX_PARTNER_QUALITIES);
  next.interestTags = cleanArray(next.interestTags, MAX_INTERESTS);
  next.openers = cleanArray(next.openers, MAX_OPENERS);
  next.privacy = Object.assign({
    hideAge: false,
    hideIncomeEducation: false,
    hideDistrict: false,
  }, next.privacy || {});
  next.privacy.hideAge = !!next.privacy.hideAge;
  next.privacy.hideIncomeEducation = !!next.privacy.hideIncomeEducation;
  next.privacy.hideDistrict = !!next.privacy.hideDistrict;
  next.occupation = occupationLabel(next);
  return next;
}

function missingRequired(fields) {
  const missing = [];
  REQUIRED.forEach(([key, label]) => {
    if (!cleanString(fields[key])) missing.push(label);
  });
  if (GENDERS.indexOf(fields.gender) === -1) missing.push('本人性别');
  if (!Array.isArray(fields.seekingGenders) || !fields.seekingGenders.length) missing.push('想匹配的对象');
  if (!Array.isArray(fields.photos) || fields.photos.length < 3) missing.push('头像和至少 2 张生活照');
  return missing.filter((label, index, arr) => arr.indexOf(label) === index);
}

async function removeAnySeeking() {
  let scanned = 0;
  let updated = 0;
  const updatedIds = [];

  while (true) {
    const r = await col().skip(scanned).limit(100).get();
    const docs = r.data || [];
    if (!docs.length) break;
    scanned += docs.length;

    for (const doc of docs) {
      const values = doc.seekingGenders;
      if (!Array.isArray(values) || values.indexOf('any') === -1) continue;
      const next = values.filter((v) => v !== 'any');
      await col().doc(doc._id).update({ data: { seekingGenders: next, updatedAt: db.serverDate() } });
      updated += 1;
      updatedIds.push(doc._id);
    }
  }

  return { scanned, updated, updatedIds };
}

async function mine(event, ctx) {
  // Identity is the OpenID; no product-login gate. Returns the caller's profile
  // (by _openid) or null — the client uses null to show the create-profile gate.
  return ok(await myProfile(ctx.OPENID));
}

async function upsert(event, ctx) {
  const fields = normalizeFields(pick(event.data, EDITABLE));
  const missing = missingRequired(fields);
  if (missing.length) return fail(400, 'missing_required:' + missing[0]);
  const existing = await myProfile(ctx.OPENID);
  if (existing) {
    fields.updatedAt = db.serverDate();
    await col().doc(existing._id).update({ data: fields });
    return ok({ _id: existing._id });
  }
  const doc = Object.assign({
    _openid: ctx.OPENID, visible: true, flag: null, status: PROFILE_STATUS.PUBLISHED,
    createdAt: db.serverDate(), updatedAt: db.serverDate(),
  }, fields);
  const r = await col().add({ data: doc });
  return ok({ _id: r._id });
}

// 删资料时连带清掉与本人相关的全部 attitudes——双向(我赞过/屏蔽的人,以及赞过/
// 屏蔽我的人),不分 like 与 block。互赞判定现已改用 fromProfileId/toProfileId
// (见 lib-relations.js),重建资料拿到新 _id 后旧行不会再算成 match,所以此处清理已从
// 「正确性必需」降为「日常清理」:删掉本人名下的残留行,避免库里堆垃圾。
// 仍按 openid 双向删(行始终带 openid,且 openid 跨重建不变,能把这个人历次资料留下的
// 行一并清掉)。用两次按字段查询 + 按 _id 逐条删除(沿用 cancel/removeAnySeeking 的写法),
// 不用 where().remove() 批量删,也不用 _.or——既与既有风格一致,也能在内存假库下测到。
async function purgeAttitudesFor(openid) {
  if (!openid) return 0;
  const ids = {};
  for (const field of ['_openid', 'toOpenid']) {
    let scanned = 0;
    while (true) {
      const r = await attitudesCol().where({ [field]: openid }).skip(scanned).limit(100).get();
      const docs = r.data || [];
      if (!docs.length) break;
      scanned += docs.length;
      docs.forEach((doc) => { ids[doc._id] = true; });
    }
  }
  const list = Object.keys(ids);
  for (const id of list) {
    await attitudesCol().doc(id).remove();
  }
  return list.length;
}

async function remove(event, ctx) {
  const existing = await myProfile(ctx.OPENID);
  if (existing) await col().doc(existing._id).remove();
  await purgeAttitudesFor(ctx.OPENID);
  return ok({ deleted: !!existing });
}

async function setVisibility(event, ctx) {
  const existing = await myProfile(ctx.OPENID);
  if (!existing) return fail(404, 'no_profile');
  const patch = { visible: !!event.visible, updatedAt: db.serverDate() };
  if (patch.visible) patch.flag = null;
  await col().doc(existing._id).update({ data: patch });
  return ok({ _id: existing._id, visible: patch.visible });
}

async function browse(event, ctx) {
  const limit = Math.min(event.limit || 20, 50);
  const me = await myProfile(ctx.OPENID);
  // OpenID-only model: a deck requires the caller's own profile. No profile (or a
  // profile without seeking prefs) → the heart tab shows the create-profile gate,
  // so there is no anonymous/public deck.
  if (!me) return fail(404, 'no_profile');
  if (!Array.isArray(me.seekingGenders) || !me.seekingGenders.length) {
    return fail(404, 'no_profile');
  }

  // 划卡排除:把本人已表态过的对象剔除。这里查的是 heartProfiles(按 _openid 建),
  // 所以排除集用 openid——attitudes 行仍带 _openid/toOpenid,据此映射即可。不要改成
  // toProfileId:拿资料 _id 去比 heartProfiles._openid 会静默失效、不再排除已划过的卡。
  const seen = await db.collection(COLLECTIONS.ATTITUDES)
    .where({ _openid: ctx.OPENID }).limit(500).get();
  const excludeOpenids = seen.data.map((l) => l.toOpenid).filter(Boolean);
  const where = {
    visible: true,
    status: PROFILE_STATUS.PUBLISHED,
    _openid: _.nin([ctx.OPENID].concat(excludeOpenids)),
    gender: _.in(me.seekingGenders),
  };

  const candidates = [];
  let scanned = 0;
  while (candidates.length < limit) {
    const r = await col().where(where).skip(scanned).limit(50).get();
    const docs = r.data || [];
    if (!docs.length) break;
    scanned += docs.length;
    docs.forEach((doc) => {
      // where already filters visible/published/not-me; only mutual gender left
      if (candidates.length < limit && canActOnProfile(me, doc, { requireVisible: false })) candidates.push(doc);
    });
  }
  return ok(await withPhotoUrls(candidates.map(publicProfile)));
}

async function get(event, ctx) {
  const r = await col().doc(event.id).get().catch(() => null);
  if (!r || !r.data) return fail(404, 'not_found');
  if ((await getRole(ctx.OPENID)) === 'admin') {
    // Phone lives on the users record, not the profile; surface it for the admin
    // detail panel only. Never reaches the public/owner branches below.
    return ok(Object.assign({}, r.data, { phone: await getPhone(r.data._openid) }));
  }
  if (r.data._openid === ctx.OPENID) return ok(r.data);
  const me = await myProfile(ctx.OPENID);
  if (!me) return fail(409, 'no_profile');
  if (!canActOnProfile(me, r.data, { requireVisible: false })) return fail(403, 'forbidden');
  return ok(await withPhotoUrls(publicProfile(r.data)));
}

async function adminList(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  const r = await col().orderBy('createdAt', 'asc').limit(200).get();
  return ok(r.data);
}

async function adminUpdate(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  if (!event.id) return fail(400, 'missing_id');
  const patch = { updatedAt: db.serverDate() };
  if (event.visible !== undefined) patch.visible = !!event.visible;
  if (event.flag !== undefined) patch.flag = event.flag;
  // 管理端重新公开时清除隐藏原因(与用户自助 setVisibility 的语义对齐):
  // 原因描述的是"为什么被隐藏",资料一旦公开它就过期了。
  if (patch.visible === true && event.flag === undefined) patch.flag = null;
  await col().doc(event.id).update({ data: patch });
  return ok({ _id: event.id });
}

async function adminRemoveAnySeeking(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  return ok(await removeAnySeeking());
}

module.exports = {
  actions: {
    mine,
    upsert,
    delete: remove,
    setVisibility,
    browse,
    get,
    adminList,
    adminUpdate,
    adminRemoveAnySeeking,
  },
};
