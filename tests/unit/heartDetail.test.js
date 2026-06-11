const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const { decorateProfile } = require(path.join(ROOT, 'utils/heart-detail.js'));

let passed = 0;

async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

function fullDoc() {
  return {
    displayName: 'Kai 凯',
    gender: 'male',
    seekingGenders: ['female'],
    city: '上海 - 静安',
    datingGoal: '长期关系',
    occupation: '建筑 · 建筑师',
    education: '硕士',
    mbti: 'INTJ',
    heightCm: '178',
    hometown: '浙江',
    livingStyle: '独居',
    relationshipStatus: '单身',
    childrenStatus: '无子女',
    incomeRange: '25–50k',
    companyName: '某事务所',
    schoolName: '同济大学',
    storeVisitFrequency: '每周都来',
    storeTimeSlots: ['工作日晚上', '周末下午'],
    smoking: '不抽烟',
    drinking: '社交饮酒',
    fitness: '每周 3 次',
    pets: ['猫'],
    languages: ['中文', 'English'],
    marriagePlan: '两年内',
    partnerQualities: ['真诚', '幽默'],
    interestTags: ['爬山', '布鲁斯'],
    favoriteSinger: 'Tom Waits',
    bio: '事务所小合伙人。',
    openers: ['最近爬了哪座山?', '', '推荐一张爵士唱片'],
    photos: ['/p1.jpg'],
  };
}

function sectionKeys(c) {
  return c.profileSections.map((s) => s.key);
}

function findSection(c, key) {
  return c.profileSections.find((s) => s.key === key) || null;
}

async function testFullProfileBuildsAllSectionsInOrder() {
  const c = decorateProfile(fullDoc());
  assert.deepStrictEqual(
    sectionKeys(c),
    ['work', 'more', 'income', 'store', 'habits', 'plan', 'interests'],
    '完整资料应产出全部分组且顺序与编辑表单一致'
  );
  const more = findSection(c, 'more');
  assert.strictEqual(more.rows[0].value, '178cm', '身高应带 cm 单位');
  const interests = findSection(c, 'interests');
  assert.strictEqual(interests.rows[0].value, '爬山 · 布鲁斯', '兴趣标签应以 · 连接');
}

async function testOpenersBecomeIndividualRows() {
  const c = decorateProfile(fullDoc());
  const interests = findSection(c, 'interests');
  const openerRows = interests.rows.filter((r) => r.key.indexOf('opener') === 0);
  assert.strictEqual(openerRows.length, 2, '空开场白不应成行');
  assert.strictEqual(openerRows[0].value, '最近爬了哪座山?');
  assert.strictEqual(openerRows[1].value, '推荐一张爵士唱片');
}

async function testBioStaysOutOfSections() {
  const c = decorateProfile(fullDoc());
  const rowKeys = c.profileSections.reduce((acc, s) => acc.concat(s.rows.map((r) => r.key)), []);
  assert(rowKeys.indexOf('bio') === -1, 'bio 由独立的 About 区块渲染,不应重复进分组');
  assert.strictEqual(c.bio, '事务所小合伙人。');
}

async function testEmptyOptionalFieldsDropWholeSections() {
  const c = decorateProfile({ displayName: 'A', gender: 'female', city: '上海' });
  assert.deepStrictEqual(sectionKeys(c), [], '没有任何分组字段时不应产出分组');
}

async function testPrivacyBlankedFieldsDropRowsOnly() {
  // 服务端 publicProfile 在 hideIncomeEducation 时把这三个字段置空。
  const doc = fullDoc();
  doc.education = '';
  doc.incomeRange = '';
  doc.schoolName = '';
  const c = decorateProfile(doc);
  const work = findSection(c, 'work');
  assert.deepStrictEqual(work.rows.map((r) => r.key), ['mbti'], '学历被隐藏后 work 组应只剩 MBTI');
  const income = findSection(c, 'income');
  assert.deepStrictEqual(income.rows.map((r) => r.key), ['company'], '收入与院校被隐藏后应只剩公司');
}

(async () => {
  await test('完整资料按编辑表单分组产出 profileSections', testFullProfileBuildsAllSectionsInOrder);
  await test('开场白逐条成行且跳过空串', testOpenersBecomeIndividualRows);
  await test('bio 不进入 profileSections 避免与 About 重复', testBioStaysOutOfSections);
  await test('选填字段全空时分组整组消失', testEmptyOptionalFieldsDropWholeSections);
  await test('隐私置空的字段只丢行不丢组', testPrivacyBlankedFieldsDropRowsOnly);
  console.log(`heartDetail tests: ${passed} passed`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
