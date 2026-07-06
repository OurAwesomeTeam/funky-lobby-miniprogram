// Heart-lobby shared helpers: a user's own profile, and the gender/visibility
// gate used by both browse (heart) and like/block (like).
const { cloud, db, _ } = require('./lib-db');
const { COLLECTIONS, PROFILE_STATUS } = require('./lib-schema');

const CLOUD_FILE_PREFIX = 'cloud://';
const TEMP_URL_CHUNK = 50; // getTempFileURL hard limit per call
const TEMP_URL_MAX_AGE = 86400;

// 容器级内存缓存:同一暖容器内重复请求同一 fileID 时,跳过 getTempFileURL 远端
// 取号(点赞/Match/赞过谁等列表反复展示同一批头像,无缓存时每次都重新取号)。
// TTL 取 12h,远短于 maxAge(24h),保证命中缓存的 URL 仍有充裕剩余有效期;
// 容器重建即清空(本就是临时 URL,无需持久化)。
const TEMP_URL_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const TEMP_URL_CACHE_MAX = 5000; // 上限,防止单容器长期累积无界增长
const tempUrlCache = new Map(); // fileID -> { url, expiresAt }

function tempUrlCacheGet(fileID, now) {
  const hit = tempUrlCache.get(fileID);
  if (!hit) return null;
  if (hit.expiresAt <= now) { tempUrlCache.delete(fileID); return null; }
  return hit.url;
}

function tempUrlCacheSet(fileID, url, now) {
  // 达到上限时淘汰最早写入的一条(Map 保持插入顺序),避免无界增长。
  if (tempUrlCache.size >= TEMP_URL_CACHE_MAX && !tempUrlCache.has(fileID)) {
    const oldest = tempUrlCache.keys().next().value;
    if (oldest !== undefined) tempUrlCache.delete(oldest);
  }
  tempUrlCache.set(fileID, { url, expiresAt: now + TEMP_URL_CACHE_TTL_MS });
}

// 测试用:清空容器缓存,让各用例从干净状态开始(缓存是模块级、跨用例存活)。
function __resetTempUrlCache() { tempUrlCache.clear(); }

// WXSS background-image cannot load cloud:// fileIDs (only <image> can), and
// shipped clients render deck photos via background-image. Public read paths
// swap fileIDs for temp https URLs; non-cloud values (https, the bundle paths
// e2e fixtures use) pass through untouched. Lookup failures fall back to the
// raw value instead of failing the whole request. 命中容器缓存的 fileID 不再
// 远端取号;只有成功取到的 URL 写入缓存(失败不缓存,下次重试)。
async function tempUrlMap(values) {
  const now = Date.now();
  const seen = {};
  const map = {};
  const ids = [];
  (values || []).forEach((v) => {
    if (typeof v !== 'string' || v.indexOf(CLOUD_FILE_PREFIX) !== 0 || seen[v]) return;
    seen[v] = true;
    const cached = tempUrlCacheGet(v, now);
    if (cached) { map[v] = cached; return; }
    ids.push(v);
  });
  const chunks = [];
  for (let i = 0; i < ids.length; i += TEMP_URL_CHUNK) chunks.push(ids.slice(i, i + TEMP_URL_CHUNK));
  await Promise.all(chunks.map(async (chunk) => {
    const r = await cloud.getTempFileURL({
      fileList: chunk.map((fileID) => ({ fileID, maxAge: TEMP_URL_MAX_AGE })),
    }).catch(() => null);
    ((r && r.fileList) || []).forEach((f) => {
      if (f.fileID && f.tempFileURL) {
        map[f.fileID] = f.tempFileURL;
        tempUrlCacheSet(f.fileID, f.tempFileURL, now);
      }
    });
  }));
  return map;
}

// Swap each profile's photos to displayable URLs, in place. Accepts one profile
// or a list; only ever call this on response copies (publicProfile/snap inputs),
// never on docs about to be written back.
async function withPhotoUrls(profiles) {
  const list = Array.isArray(profiles) ? profiles : [profiles];
  const all = [];
  list.forEach((p) => { if (p && Array.isArray(p.photos)) all.push(...p.photos); });
  const map = await tempUrlMap(all);
  list.forEach((p) => {
    if (p && Array.isArray(p.photos)) p.photos = p.photos.map((v) => map[v] || v);
  });
  return profiles;
}

// Single-value variant for fields like users.avatar.
async function displayFileUrl(value) {
  const map = await tempUrlMap([value]);
  return map[value] || value;
}

async function myProfile(openid) {
  const r = await db.collection(COLLECTIONS.HEART_PROFILES).where({ _openid: openid }).limit(1).get();
  return r.data[0] || null;
}

const PROFILE_BATCH_CHUNK = 100; // 单次 _.in 查询的安全批量上限

// 按 _id 批量取资料文档,返回 { id: doc } 映射(查不到的 id 不在映射里)。
// 取代「逐个 doc(id).get()」的串行 N+1:同一批 id 一次 where(_.in) 查回,
// 超过一批时各批并发。
async function profilesByIds(ids) {
  const unique = [];
  const seen = {};
  (ids || []).forEach((id) => {
    if (!id || seen[id]) return;
    seen[id] = true;
    unique.push(id);
  });
  const byId = {};
  const chunks = [];
  for (let i = 0; i < unique.length; i += PROFILE_BATCH_CHUNK) chunks.push(unique.slice(i, i + PROFILE_BATCH_CHUNK));
  await Promise.all(chunks.map(async (chunk) => {
    const r = await db.collection(COLLECTIONS.HEART_PROFILES)
      .where({ _id: _.in(chunk) }).get().catch(() => null);
    ((r && r.data) || []).forEach((doc) => { if (doc && doc._id) byId[doc._id] = doc; });
  }));
  return byId;
}

function parseDate(value) {
  if (!value) return null;
  const parts = String(value).split('-').map((v) => parseInt(v, 10));
  if (parts.length !== 3 || parts.some((v) => !Number.isFinite(v))) return null;
  return { year: parts[0], month: parts[1], day: parts[2] };
}

function ageFromBirthDate(value) {
  const birth = parseDate(value);
  if (!birth) return '';
  const today = new Date();
  let age = today.getFullYear() - birth.year;
  const month = today.getMonth() + 1;
  const day = today.getDate();
  if (month < birth.month || (month === birth.month && day < birth.day)) age -= 1;
  return age >= 0 && age < 120 ? String(age) : '';
}

function zodiacFromBirthDate(value) {
  const birth = parseDate(value);
  if (!birth) return '';
  const md = birth.month * 100 + birth.day;
  if (md >= 120 && md <= 218) return '水瓶座';
  if (md >= 219 && md <= 320) return '双鱼座';
  if (md >= 321 && md <= 419) return '白羊座';
  if (md >= 420 && md <= 520) return '金牛座';
  if (md >= 521 && md <= 621) return '双子座';
  if (md >= 622 && md <= 722) return '巨蟹座';
  if (md >= 723 && md <= 822) return '狮子座';
  if (md >= 823 && md <= 922) return '处女座';
  if (md >= 923 && md <= 1023) return '天秤座';
  if (md >= 1024 && md <= 1122) return '天蝎座';
  if (md >= 1123 && md <= 1221) return '射手座';
  return '摩羯座';
}

function ageLabel(profile) {
  if (!profile) return '';
  if (profile.privacy && profile.privacy.hideAge) return '年龄已隐藏';
  const age = ageFromBirthDate(profile.birthDate);
  const zodiac = zodiacFromBirthDate(profile.birthDate);
  if (age && zodiac) return age + ' 岁 · ' + zodiac;
  return profile.ageRange || '';
}

function publicLocation(profile) {
  const city = profile && profile.city ? profile.city : '';
  if (!city) return '';
  if (!(profile.privacy && profile.privacy.hideDistrict)) return city;
  return city.split(' - ')[0] || city;
}

function occupationLabel(profile) {
  if (!profile) return '';
  const parts = [];
  if (profile.industry) parts.push(profile.industry);
  if (profile.jobTitle) parts.push(profile.jobTitle);
  return parts.join(' · ') || profile.occupation || '';
}

function publicProfile(profile) {
  if (!profile) return profile;
  const next = Object.assign({}, profile);
  // Legacy docs may still carry a per-user roomNo (客房号); the app no longer has
  // a room concept, so never expose it on public read paths (browse/get).
  delete next.roomNo;
  const privacy = next.privacy || {};
  next.ageRange = ageLabel(next);
  next.city = publicLocation(next);
  next.occupation = occupationLabel(next);
  if (privacy.hideIncomeEducation) {
    next.incomeRange = '';
    next.education = '';
    next.schoolName = '';
  }
  return next;
}

function hasGenderInterest(seekingGenders, gender) {
  return Array.isArray(seekingGenders) && seekingGenders.indexOf(gender) > -1;
}

// Whether `me` may act on `target`. Unifies the two copies that had drifted:
//   - requireVisible:true  (default) — like/block: target must be visible,
//     published, and not me, in addition to mutual gender interest.
//   - requireVisible:false           — browse: mutual gender interest only.
//     The browse query already filters visible/published/not-me via `where`,
//     so the extra checks are redundant there.
function canActOnProfile(me, target, options) {
  const requireVisible = !options || options.requireVisible !== false;
  if (!me || !target) return false;
  if (requireVisible) {
    if (target.visible !== true) return false;
    if (target.status !== PROFILE_STATUS.PUBLISHED) return false;
    if (target._openid === me._openid) return false;
  }
  return (
    hasGenderInterest(me.seekingGenders, target.gender) &&
    hasGenderInterest(target.seekingGenders, me.gender)
  );
}

module.exports = {
  myProfile,
  profilesByIds,
  hasGenderInterest,
  canActOnProfile,
  publicProfile,
  withPhotoUrls,
  displayFileUrl,
  ageFromBirthDate,
  zodiacFromBirthDate,
  occupationLabel,
  __resetTempUrlCache,
};
