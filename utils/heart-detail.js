const GENDER = { male: '男', female: '女', non_binary_or_other: '非二元/其他' };
const SEEK = { male: '男', female: '女', non_binary_or_other: '非二元/其他' };

function genderMark(gender) {
  if (gender === 'male') return '♂';
  if (gender === 'female') return '♀';
  if (gender === 'non_binary_or_other') return '⚥';
  return '';
}

function genderIcon(gender) {
  if (gender === 'male') return 'gender-male';
  if (gender === 'female') return 'gender-female';
  if (gender === 'non_binary_or_other') return 'gender-non-binary';
  return 'info';
}

function compact(values) {
  return (values || []).filter((value) => value !== undefined && value !== null && String(value).trim() !== '');
}

function join(values) {
  return compact(values).join(' · ');
}

function row(key, label, value) {
  const text = join(Array.isArray(value) ? value : [value]);
  return text ? { key, label, value: text } : null;
}

function section(key, title, rows) {
  const visibleRows = (rows || []).filter(Boolean);
  return visibleRows.length ? { key, title, rows: visibleRows } : null;
}

function infoRow(key, label, value) {
  const item = row(key, label, value);
  if (!item) return null;
  return item;
}

function normalizePhotoIndex(count, index) {
  if (!count) return 0;
  const n = Number(index);
  if (!Number.isFinite(n)) return 0;
  return ((Math.trunc(n) % count) + count) % count;
}

function withPhotoIndex(profile, index) {
  const c = Object.assign({}, profile || {});
  const photoItems = compact(c.photos).map((value) => String(value));
  if (!photoItems.length && c.photo) photoItems.push(c.photo);
  const photoIndex = normalizePhotoIndex(photoItems.length, index);
  c.photoItems = photoItems;
  c.photoIndex = photoIndex;
  c.photo = photoItems[photoIndex] || c.photo || '';
  c.hasMultiplePhotos = photoItems.length > 1;
  return c;
}

function decorateProfile(doc) {
  const c = Object.assign({}, doc || {});
  const genderLabel = GENDER[c.gender] || '';
  const seekingLabel = (c.seekingGenders || []).map((value) => SEEK[value] || value).join(' · ');
  const ageLine = c.displayAge || c.ageRange || (c.age && c.zodiac ? c.age + ' 岁 · ' + c.zodiac : '');
  const cityLine = c.displayCity || c.city || '';
  const educationLine = c.displayEducation || c.education || '';
  const occupationLine = c.displayOccupation || c.occupation || '';
  const incomeLine = c.displayIncomeRange || c.incomeRange || '';
  const schoolLine = c.displaySchoolName || c.schoolName || '';

  c.photo = (c.photos && c.photos[0]) || c.photo || '';
  c.ageRange = ageLine;
  c.city = cityLine;
  c.occupation = occupationLine;
  c.incomeRange = incomeLine;
  c.schoolName = schoolLine;
  c.genderLabel = genderLabel;
  c.genderMark = genderMark(c.gender);
  c.genderIcon = genderIcon(c.gender);
  c.seekingLabel = seekingLabel;
  c.basicLine = join([ageLine, cityLine]);
  c.workLine = join([educationLine, occupationLine, c.mbti]);
  c.incomeLine = join([incomeLine, c.companyName, schoolLine]);
  c.extraLine = join([c.heightCm ? c.heightCm + 'cm' : '', c.hometown, c.livingStyle, c.relationshipStatus, c.childrenStatus]);
  c.storeLine = join([c.storeVisitFrequency].concat(c.storeTimeSlots || []));
  c.habitLine = join([c.smoking, c.drinking, c.fitness]);
  c.petLine = join(c.pets || []);
  c.languageLine = join(c.languages || []);
  c.planLine = join([c.marriagePlan].concat(c.partnerQualities || []));
  c.openersText = compact(c.openers || []);
  c.interestText = c.interestText || join(c.interestTags || []);
  c.hasPrivacy = !!(c.privacy && (c.privacy.hideAge || c.privacy.hideIncomeEducation || c.privacy.hideDistrict));
  c.factRows = [
    row('gender', '本人性别 · Gender', genderLabel),
    row('seeking', '想认识 · Seeking', seekingLabel),
    row('goal', '交友目标 · Goal', c.datingGoal),
    row('work', '学历职业 · Work', c.workLine),
  ].filter(Boolean);
  c.infoSummary = join([ageLine, cityLine, occupationLine]);
  c.infoRows = [
    infoRow('basic', '基本', [genderLabel, ageLine, cityLine, c.heightCm ? c.heightCm + 'cm' : '']),
    infoRow('seeking', '想认识', [seekingLabel, c.datingGoal]),
    infoRow('work', '工作', [educationLine, occupationLine, c.mbti]),
    infoRow('income', '经济', [incomeLine, c.companyName, schoolLine]),
    infoRow('life', '生活', [c.hometown, c.livingStyle, c.relationshipStatus, c.childrenStatus]),
    infoRow('lobby', 'Funky', [c.storeVisitFrequency].concat(c.storeTimeSlots || [])),
    infoRow('habits', '习惯', [c.smoking, c.drinking, c.fitness]),
    infoRow('pets', '宠物', c.pets),
    infoRow('languages', '语言', c.languages),
    infoRow('plan', '规划', [c.marriagePlan].concat(c.partnerQualities || [])),
    infoRow('interests', '兴趣', c.interestTags),
    infoRow('music', '音乐', c.favoriteSinger),
    infoRow('bio', '介绍', c.bio),
    infoRow('openers', '开场', c.openersText),
  ].filter(Boolean);
  // 全屏资料详情在 Key Info 之后逐组渲染的分组。分组与行标签对应
  // heart-edit / heart-wizard 的表单分组;bio 不在此处(详情页有独立的
  // About 区块),空值的行与空组由 row()/section() 直接丢弃。
  c.profileSections = [
    section('work', 'Work · 学历从业', [
      row('education', '最高学历 · Education', educationLine),
      row('mbti', 'MBTI · Personality', c.mbti),
    ]),
    section('more', 'More · 基础补充', [
      row('height', '身高 · Height', c.heightCm ? c.heightCm + 'cm' : ''),
      row('hometown', '户籍地 · Hometown', c.hometown),
      row('living', '居住方式 · Living', c.livingStyle),
      row('relationship', '婚恋状态 · Status', c.relationshipStatus),
      row('children', '子女情况 · Children', c.childrenStatus),
    ]),
    section('income', 'Income · 经济信息', [
      row('income', '税后月收入 · Income', incomeLine),
      row('company', '就职公司 · Company', c.companyName),
      row('school', '毕业院校 · School', schoolLine),
    ]),
    section('store', 'House Only · 门店专属', [
      row('visit', '到店频次 · Visit', c.storeVisitFrequency),
      row('time', '常来时间段 · Time', c.storeTimeSlots),
    ]),
    section('habits', 'Habits · 生活习惯', [
      row('smoking', '抽烟习惯 · Smoke', c.smoking),
      row('drinking', '饮酒习惯 · Drink', c.drinking),
      row('fitness', '健身频率 · Fitness', c.fitness),
      row('pets', '宠物 · Pets', c.pets),
      row('languages', '语言能力 · Languages', c.languages),
    ]),
    section('plan', 'Relationship · 婚恋规划', [
      row('marriage', '婚恋规划 · Plan', c.marriagePlan),
      row('qualities', '看重品质 · Quality', c.partnerQualities),
    ]),
    section('interests', 'Interests · 兴趣简介', [
      row('interests', '兴趣标签 · Tags', c.interestTags),
      row('music', '喜欢的歌手 · Music', c.favoriteSinger),
    ].concat(c.openersText.map((text, i) => row('opener' + (i + 1), '开场白 ' + (i + 1) + ' · Opener', text)))),
  ].filter(Boolean);
  return withPhotoIndex(c, 0);
}

module.exports = {
  decorateProfile,
  genderMark,
  genderIcon,
  withPhotoIndex,
};
