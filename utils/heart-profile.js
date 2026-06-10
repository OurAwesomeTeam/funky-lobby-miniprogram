function parseDate(value) {
  if (!value) return null;
  const parts = String(value).split('-').map((v) => parseInt(v, 10));
  if (parts.length !== 3 || parts.some((v) => !Number.isFinite(v))) return null;
  return { year: parts[0], month: parts[1], day: parts[2] };
}

// In tests, config.TEST_NOW pins "今天" so derived ages are deterministic; in
// production there is no TEST_NOW, so age is computed against the real clock.
function referenceNow() {
  try {
    const config = require('../config.js');
    const v = config && config.TEST_NOW;
    if (v) {
      const p = String(v).split('-').map(function (x) { return parseInt(x, 10); });
      if (p.length === 3 && p.every(Number.isFinite)) return new Date(p[0], p[1] - 1, p[2]);
    }
  } catch (e) {}
  return new Date();
}

function ageFromBirthDate(value, now) {
  const birth = parseDate(value);
  if (!birth) return '';
  const today = now || new Date();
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
  const age = ageFromBirthDate(profile.birthDate, referenceNow());
  const zodiac = zodiacFromBirthDate(profile.birthDate);
  if (age && zodiac) return age + ' 岁 · ' + zodiac;
  return profile.ageRange || '';
}

function publicLocation(profile) {
  if (!profile) return '';
  const city = profile.city || '';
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

function interestText(values) {
  return Array.isArray(values) ? values.join(' · ') : '';
}

function withDerivedProfile(profile) {
  if (!profile) return profile;
  const next = Object.assign({}, profile);
  next.age = ageFromBirthDate(next.birthDate, referenceNow());
  next.zodiac = zodiacFromBirthDate(next.birthDate);
  next.displayAge = ageLabel(next);
  next.displayCity = publicLocation(next);
  next.displayOccupation = occupationLabel(next);
  next.displayIncomeRange = next.privacy && next.privacy.hideIncomeEducation ? '收入已隐藏' : (next.incomeRange || '');
  next.displayEducation = next.privacy && next.privacy.hideIncomeEducation ? '学历已隐藏' : (next.education || '');
  next.displaySchoolName = next.privacy && next.privacy.hideIncomeEducation ? '' : (next.schoolName || '');
  next.interestText = interestText(next.interestTags);
  return next;
}

module.exports = {
  ageFromBirthDate,
  zodiacFromBirthDate,
  ageLabel,
  publicLocation,
  occupationLabel,
  interestText,
  withDerivedProfile,
};
