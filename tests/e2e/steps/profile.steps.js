// profile 域步骤:个人中心资料/统计。
const assert = require('assert');
const { Then } = require('../gherkin/registry');
const { gotoScreen } = require('./common.steps');
const { waitForSelector } = require('./support');

Then(/^我应看到头像、昵称 "([^"]*)"、会员号$/, async (world, nick) => {
  const view = world.page;
  await waitForSelector(view, '.fl-avatar', '个人中心头像');
  const name = await waitForSelector(view, '.fl-profile-name', '个人中心昵称');
  assert.strictEqual((await name.text()).trim(), nick);
  const memberRows = await view.$$('.fl-mutecaps');
  const texts = [];
  for (const el of memberRows) texts.push((await el.text()).trim());
  assert(texts.some((t) => t.indexOf('会员') !== -1), `个人中心缺少会员号行,实际 ${texts.join(' | ')}`);
});

Then(/^我应看到「Heart Lobby · 心动」区块的「心动资料」与「我的点赞」入口$/, async (world) => {
  const view = world.page;
  await waitForSelector(view, '[data-testid="profile-heart-profile"]', '「心动资料」入口行');
  const likes = await waitForSelector(view, '[data-testid="profile-heart-likes"]', '「我的点赞」入口行');
  const text = (await likes.text()).replace(/\s+/g, ' ');
  assert(text.indexOf('我的点赞') !== -1, `入口行应含「我的点赞」,实际「${text}」`);
});

Then(/^「我的点赞」副题应显示收到与 Match 计数$/, async (world) => {
  const view = world.page;
  const { waitForData } = require('../harness');
  // 计数为异步请求:等 heartStatsLoaded 后,副题文案应与视图数据一致。
  const data = await waitForData(view, (d) => d.heartStatsLoaded === true, '心动计数加载');
  const likes = await waitForSelector(view, '[data-testid="profile-heart-likes"]', '「我的点赞」入口行');
  const text = (await likes.text()).replace(/\s+/g, ' ');
  // CSS text-transform 会把英文渲染成大写(Match → MATCH),按大小写不敏感比对。
  const expected = `收到 ${data.heartStats.received} · Match ${data.heartStats.mutual}`;
  assert(
    text.toLowerCase().indexOf(expected.toLowerCase()) !== -1,
    `副题应含「${expected}」,实际「${text}」`,
  );
});

Then(/^我应看到统计 "([^"]*)" 与 "([^"]*)" 两个可点击数字$/, async (world, a, b) => {
  const view = world.page;
  const cells = [
    { testid: 'profile-my-events', label: a },
    { testid: 'profile-past-events', label: b },
  ];
  for (const cell of cells) {
    const el = await waitForSelector(view, `[data-testid="${cell.testid}"]`, `统计卡 ${cell.label}`);
    const [en, zh] = cell.label.split('·').map((s) => s.trim());
    // CSS text-transform 渲染大写 → 大小写不敏感
    const text = (await el.text()).replace(/\s+/g, ' ').toLowerCase();
    assert(
      text.indexOf(en.toLowerCase()) !== -1 && text.indexOf(zh) !== -1,
      `统计卡应含「${cell.label}」,实际「${text}」`,
    );
  }
});

Then(/^两个数字应与“我的活动”对应子列表的数量一致$/, async (world) => {
  const profileData = await world.page.data();
  const upcoming = profileData.user.upcoming;
  const past = profileData.user.past;

  const upcomingPage = await gotoScreen(world, '我的活动 · 即将到来');
  const upcomingData = await upcomingPage.data();
  assert.strictEqual((upcomingData.events || []).length, upcoming,
    `即将到来数量:统计 ${upcoming} vs 列表 ${(upcomingData.events || []).length}`);

  const pastPage = await gotoScreen(world, '我的活动 · 过往活动');
  const pastData = await pastPage.data();
  assert.strictEqual((pastData.events || []).length, past,
    `过往活动数量:统计 ${past} vs 列表 ${(pastData.events || []).length}`);
});

