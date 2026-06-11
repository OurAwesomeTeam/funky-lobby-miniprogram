// Heart-lobby shared helpers: a user's own profile, and the gender/visibility
// gate used by both browse (heart) and like/block (like).
const { cloud, db } = require('./lib-db');
const { COLLECTIONS, PROFILE_STATUS } = require('./lib-schema');

const CLOUD_FILE_PREFIX = 'cloud://';
const TEMP_URL_CHUNK = 50; // getTempFileURL hard limit per call
const TEMP_URL_MAX_AGE = 86400;

// WXSS background-image cannot load cloud:// fileIDs (only <image> can), and
// shipped clients render deck photos via background-image. Public read paths
// swap fileIDs for temp https URLs; non-cloud values (https, the bundle paths
// e2e fixtures use) pass through untouched. Lookup failures fall back to the
// raw value instead of failing the whole request.
async function tempUrlMap(values) {
  const seen = {};
  const ids = [];
  (values || []).forEach((v) => {
    if (typeof v !== 'string' || v.indexOf(CLOUD_FILE_PREFIX) !== 0 || seen[v]) return;
    seen[v] = true;
    ids.push(v);
  });
  const chunks = [];
  for (let i = 0; i < ids.length; i += TEMP_URL_CHUNK) chunks.push(ids.slice(i, i + TEMP_URL_CHUNK));
  const map = {};
  await Promise.all(chunks.map(async (chunk) => {
    const r = await cloud.getTempFileURL({
      fileList: chunk.map((fileID) => ({ fileID, maxAge: TEMP_URL_MAX_AGE })),
    }).catch(() => null);
    ((r && r.fileList) || []).forEach((f) => {
      if (f.fileID && f.tempFileURL) map[f.fileID] = f.tempFileURL;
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
  hasGenderInterest,
  canActOnProfile,
  publicProfile,
  withPhotoUrls,
  displayFileUrl,
  ageFromBirthDate,
  zodiacFromBirthDate,
  occupationLabel,
};
