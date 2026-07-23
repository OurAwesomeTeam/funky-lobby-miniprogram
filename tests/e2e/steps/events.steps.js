// events 域步骤:活动时间模型 + 发现页(详情/报名/收藏/我的活动在后续波补充)。
const assert = require('assert');
const { Given, When, Then, defineStep } = require('../gherkin/registry');
const {
  relaunch,
  waitForRoute,
  waitForData,
  snapshot,
  sleep,
  tap,
  callCloudRaw,
  autoConfirmModals,
  helper,
} = require('../harness');
const { gotoScreen } = require('./common.steps');
const { waitForSelector, waitForOverlay, parseTitleList } = require('./support');

const TEST_NOW = '2026-06-01';
const STATUS_ZH = { 已结束: 'completed', 已发布: 'published', 草稿: 'draft' };
const SAME_DAY_TITLE = 'E2E Same-Day Event';

async function snapOf(world) {
  if (!world.vars.snap) {
    await world.ensureSeeded();
    world.vars.snap = await snapshot(world.miniProgram, world.envId);
  }
  return world.vars.snap;
}

function eventByTitle(snap, title) {
  const event = (snap.events || []).find((ev) => ev.title === title);
  assert(event, `数据集中没有活动「${title}」`);
  return event;
}

// ───────────────────────── 活动时间模型 ─────────────────────────

When(/^系统判断活动 "([^"]*)"（日期 ([0-9-]+)）相对当前时间的位置$/, async (world, title, date) => {
  const snap = await snapOf(world);
  // 周常活动同名不同场次(如 5/27 与 6/3 的有声电影沙龙),按 标题+日期 定位唯一场次。
  const event = (snap.events || []).find((ev) => ev.title === title && ev.date === date);
  assert(event, `数据集中没有活动「${title}」(${date})`);
  world.vars.judged = event;
});

Then(/^它应被判定为 "(过去|未来)"$/, async (world, bucket) => {
  const event = world.vars.judged;
  assert(event, '缺少前置"系统判断活动"步骤');
  const isPast = event.date < TEST_NOW;
  assert.strictEqual(isPast ? '过去' : '未来', bucket,
    `「${event.title}」(${event.date}) 相对 ${TEST_NOW} 应判定为 ${bucket}`);
});

Then(/^它的生命周期状态应为 "(已结束|已发布|草稿)"$/, async (world, zh) => {
  const event = world.vars.judged;
  assert(event, '缺少前置"系统判断活动"步骤');
  assert.strictEqual(event.status, STATUS_ZH[zh], `「${event.title}」状态应为 ${STATUS_ZH[zh]},实际 ${event.status}`);
});

Given(/^有一个活动的日期恰好等于当前时间 "([^"]*)"$/, async (world, date) => {
  assert.strictEqual(date, TEST_NOW);
  await world.ensureSeeded();
  // 经管理端编辑页真实创建一个当天活动(与旧 testEventCrud 同路径)。
  const page = await relaunch(world.miniProgram, '/pages/admin-edit/admin-edit');
  await page.setData({
    form: {
      title: SAME_DAY_TITLE,
      subtitle: '当天活动归属判定用',
      blurb: '日期等于 FL_NOW 的端到端测试活动。',
      date,
      startTime: '19:00',
      endTime: '21:00',
      category: '测试',
      tags: ['测试'],
      schedule: [],
      cover: '/images/e2e_event_open_night.jpg',
    },
    tagsText: '测试',
    capacity: 10,
    priceMode: 'free',
    amount: '0',
  });
  await tap(page, '[data-testid="admin-event-publish"]');
  await sleep(1500);
});

When(/^系统判断它的归属$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  world.vars.snap = snap;
  world.vars.judged = eventByTitle(snap, SAME_DAY_TITLE);
});

Then(/^它不应出现在过往活动列表里$/, async (world) => {
  const page = await gotoScreen(world, '我的活动 · 过往活动');
  const data = await page.data();
  assert(
    !(data.events || []).some((ev) => ev.title === SAME_DAY_TITLE || ev.id === world.vars.judged._id),
    '当天活动不应出现在过往活动列表',
  );
});

When(/^系统把全部非草稿活动分桶$/, async (world) => {
  await world.ensureSeeded();
  // 未来桶 = 发现页可见列表;过去/草稿桶 = 管理员工作台的状态标签(同一数据双视角)。
  const discover = await gotoScreen(world, '发现');
  const dData = await waitForData(discover, (d) => (d.visible || []).length > 0, '发现页活动加载');
  const future = (dData.visible || []).map((ev) => ev.title);
  const futureIds = (dData.visible || []).map((ev) => ev.id || ev._id);

  const admin = await gotoScreen(world, '活动管理工作台');
  const aData = await waitForData(admin, (d) => (d.events || []).length > 0, '工作台活动列表加载');
  const past = (aData.events || []).filter((it) => it.tag === 'Completed').map((it) => it.ev.title);
  const pastIds = (aData.events || []).filter((it) => it.tag === 'Completed').map((it) => it.ev.id || it.ev._id);
  const draft = (aData.events || []).filter((it) => it.tag === 'Draft').map((it) => it.ev.title);
  world.vars.buckets = { future, past, draft, futureIds, pastIds };
});

Then(/^(.+) 落入过去集合$/, async (world, titlesText) => {
  const { past } = world.vars.buckets;
  for (const title of parseTitleList(titlesText)) {
    assert(past.includes(title), `「${title}」应在过去集合,实际过去集合: ${past.join(', ')}`);
  }
});

Then(/^(.+) 落入未来集合$/, async (world, titlesText) => {
  const { future } = world.vars.buckets;
  for (const title of parseTitleList(titlesText)) {
    assert(future.includes(title), `「${title}」应在未来集合,实际未来集合: ${future.join(', ')}`);
  }
});

// 周常活动标题跨桶重复是常态(5/27 与 6/3 的有声电影沙龙),互斥按场次 id 判定。
Then(/^任何一个场次不会同时出现在两个集合中$/, async (world) => {
  const { futureIds, pastIds } = world.vars.buckets;
  const overlap = futureIds.filter((id) => pastIds.includes(id));
  assert.strictEqual(overlap.length, 0, `未来/过去集合出现交集: ${overlap.join(', ')}`);
});

Then(/^草稿活动 "([^"]*)" 既不在未来集合也不在过去集合$/, async (world, title) => {
  const { future, past, draft } = world.vars.buckets;
  assert(!future.includes(title) && !past.includes(title), `草稿「${title}」不应落入未来/过去集合`);
  assert(draft.includes(title), `「${title}」应以草稿出现在工作台列表`);
});

Given(/^活动 "([^"]*)" 被标记为草稿$/, async (world, title) => {
  const snap = await snapOf(world);
  assert.strictEqual(eventByTitle(snap, title).status, 'draft', `「${title}」种子状态应为 draft`);
  world.vars.draftTitle = title;
});

Then(/^它不应出现在“发现”页$/, async (world) => {
  const discover = await gotoScreen(world, '发现');
  const data = await waitForData(discover, (d) => (d.visible || []).length > 0, '发现页活动加载');
  assert(!(data.visible || []).some((ev) => ev.title === world.vars.draftTitle), '草稿活动不应出现在发现页');
});

Then(/^它不应出现在“我的活动”任何子列表$/, async (world) => {
  for (const screen of ['我的活动 · 即将到来', '我的活动 · 过往活动']) {
    const page = await gotoScreen(world, screen);
    const data = await page.data();
    assert(
      !(data.events || []).some((ev) => ev.title === world.vars.draftTitle),
      `草稿活动不应出现在「${screen}」`,
    );
  }
});

Then(/^它应出现在管理员工作台的活动列表中，并显示 "Draft" 标签$/, async (world) => {
  const admin = await gotoScreen(world, '活动管理工作台');
  const data = await waitForData(admin, (d) => (d.events || []).length > 0, '工作台活动列表加载');
  const row = (data.events || []).find((it) => it.ev.title === world.vars.draftTitle);
  assert(row, '工作台活动列表缺少草稿活动');
  assert.strictEqual(row.tag, 'Draft', `草稿活动标签应为 Draft,实际 ${row.tag}`);
});

// ───────────────────────── 发现页 ─────────────────────────

function discoverScope(world) {
  assert(world.page, '尚未进入发现页(背景里应有 我处于“发现”页)');
  return world.page;
}

Then(/^我应只看到 (\d+) 张活动卡片$/, async (world, n) => {
  const view = discoverScope(world);
  const count = Number(n);
  await waitForData(view, (d) => (d.visible || []).length === count, `发现页应有 ${count} 张卡片`);
  const cards = await view.$$('[data-testid="event-card"]');
  assert.strictEqual(cards.length, count, `渲染的活动卡片应为 ${count} 张,实际 ${cards.length}`);
});

Then(/^它们是 (.+)$/, async (world, titlesText) => {
  const data = await discoverScope(world).data();
  const actual = (data.visible || []).map((ev) => ev.title).sort();
  const expected = parseTitleList(titlesText).sort();
  assert.deepStrictEqual(actual, expected);
});

Then(/^我不应看到(?:任何过往活动|草稿活动)（(.+)）$/, async (world, titlesText) => {
  const data = await discoverScope(world).data();
  const visible = (data.visible || []).map((ev) => ev.title);
  for (const title of parseTitleList(titlesText)) {
    assert(!visible.includes(title), `「${title}」不应出现在发现页`);
  }
});

Then(/^卡片顺序应为：(.+)$/, async (world, titlesText) => {
  const data = await discoverScope(world).data();
  const actual = (data.visible || []).map((ev) => ev.title);
  assert.deepStrictEqual(actual, parseTitleList(titlesText));
});

When(/^我点击筛选标签 "([^"]*)"$/, async (world, label) => {
  const view = discoverScope(world);
  const chips = await view.$$('.fl-pill-btn');
  for (const chip of chips) {
    if ((await chip.text()).trim() === label) {
      await chip.tap();
      await sleep(500);
      world.vars.filter = label;
      return;
    }
  }
  throw new Error(`发现页没有筛选标签「${label}」`);
});

Then(/^我应只看到分类或标签匹配 "([^"]*)" 的未来活动$/, async (world, label) => {
  const snap = await snapOf(world);
  const expected = (snap.events || [])
    .filter((ev) => ev.status === 'published')
    .filter((ev) => label === '全部' || ev.category === label || (ev.tags || []).includes(label))
    .map((ev) => ev.title)
    .sort();
  const view = discoverScope(world);
  await waitForData(
    view,
    (d) => {
      const titles = (d.visible || []).map((ev) => ev.title).sort();
      return JSON.stringify(titles) === JSON.stringify(expected);
    },
    `筛选「${label}」后的活动列表(期望: ${expected.join(', ')})`,
  );
});

Then(/^筛选标签应为：(.+)$/, async (world, labels) => {
  const expected = labels.split('、').map((s) => s.trim());
  const view = discoverScope(world);
  const chips = await view.$$('.fl-pill-btn');
  const actual = [];
  for (const chip of chips) actual.push((await chip.text()).trim());
  assert.deepStrictEqual(actual, expected, '筛选 chips 应只由分类生成(全部 + 分类,按首次出现顺序)');
});

Then(/^筛选标签 "全部" 应处于选中态$/, async (world) => {
  const view = discoverScope(world);
  const chips = await view.$$('.fl-pill-btn');
  for (const chip of chips) {
    if ((await chip.text()).trim() === '全部') {
      const cls = await chip.attribute('class');
      assert(cls.indexOf('fl-pill-btn--active') !== -1, '「全部」筛选标签未处于选中态');
      return;
    }
  }
  throw new Error('发现页没有「全部」筛选标签');
});

Then(/^列表应包含全部未来非草稿活动$/, async (world) => {
  const snap = await snapOf(world);
  const expected = (snap.events || []).filter((ev) => ev.status === 'published').map((ev) => ev.title).sort();
  const data = await discoverScope(world).data();
  assert.deepStrictEqual((data.visible || []).map((ev) => ev.title).sort(), expected);
});

Given(/^在“发现”页（仅含未来活动）$/, async (world) => {
  await gotoScreen(world, '发现');
});

async function cardById(view, eventId) {
  const cards = await view.$$('[data-testid="event-card"]');
  for (const card of cards) {
    if ((await card.attribute('data-event-id')) === eventId) return card;
  }
  throw new Error(`发现页没有 id=${eventId} 的活动卡片`);
}

Then(/^已报名的活动卡片右下角应显示 "已报名" 状态且不可点击$/, async (world) => {
  const view = discoverScope(world);
  const data = await view.data();
  const registered = (data.visible || []).find((ev) => ev.registered === true);
  assert(registered, '发现页应有一张已报名活动卡片');
  const card = await cardById(view, registered.id);
  assert(await card.$('[data-testid="event-registered-inline"]'), '已报名卡片缺少「已报名」状态');
  assert.strictEqual(await card.$('[data-testid="event-register-button"]'), null, '已报名卡片不应再显示报名按钮');
});

Then(/^未报名的未来活动卡片右下角应显示 "立即报名" 按钮$/, async (world) => {
  const view = discoverScope(world);
  const data = await view.data();
  const target = (data.visible || []).find((ev) => ev.registered === false);
  assert(target, '发现页应有未报名活动卡片');
  const card = await cardById(view, target.id);
  assert(await card.$('[data-testid="event-register-button"]'), '未报名卡片缺少「立即报名」按钮');
});

Then(/^没有任何卡片显示 "已结束"（因为过去活动不出现在此页）$/, async (world) => {
  const ended = await discoverScope(world).$$('[data-testid="event-ended"]');
  assert.strictEqual(ended.length, 0, '发现页不应出现「已结束」卡片');
});

Then(/^列表末尾应显示 "([^"]*)"$/, async (world, text) => {
  const el = await waitForSelector(discoverScope(world), '.fl-foot-caps', '列表底部文案');
  assert.strictEqual((await el.text()).trim(), text);
});

When(/^我点击任意活动卡片的封面或标题区域$/, async (world) => {
  const view = discoverScope(world);
  const data = await view.data();
  const first = (data.visible || [])[0];
  assert(first, '发现页没有活动卡片');
  world.vars.openedEventId = first.id;
  const card = await cardById(view, first.id);
  await card.tap();
  await sleep(700);
});

Then(/^我应进入该活动的“活动详情”页$/, async (world) => {
  const overlay = await waitForOverlay(world.miniProgram, 'pages/detail/detail', 'overlay-detail', '活动详情弹层');
  await waitForData(
    overlay,
    (d) => d.ev && d.ev.id === world.vars.openedEventId,
    `详情页应是活动 ${world.vars.openedEventId}`,
  );
  world.page = overlay;
});

Given(/^卡片对应的是未报名的未来活动$/, async (world) => {
  if (!world.vars.currentScreen) await gotoScreen(world, '发现');
  const data = await discoverScope(world).data();
  const target = (data.visible || []).find((ev) => ev.registered === false);
  assert(target, '发现页应有未报名活动卡片');
  world.vars.targetCard = { id: target.id, title: target.title };
});

When(/^我点击卡片上的 "立即报名"$/, async (world) => {
  const view = discoverScope(world);
  const card = await cardById(view, world.vars.targetCard.id);
  const btn = await card.$('[data-testid="event-register-button"]');
  assert(btn, '目标卡片没有「立即报名」按钮');
  await btn.tap();
  await sleep(700);
});

Then(/^我应进入该活动的“活动报名”页$/, async (world) => {
  const overlay = await waitForOverlay(world.miniProgram, 'pages/register/register', 'overlay-register', '活动报名弹层');
  await waitForData(
    overlay,
    (d) => d.ev && d.ev.id === world.vars.targetCard.id,
    `报名页应是活动 ${world.vars.targetCard.id}`,
  );
  world.page = overlay;
});

Then(/^不应触发进入详情页（点击事件不冒泡）$/, async (world) => {
  const host = await waitForRoute(world.miniProgram, '/pages/home/home', 8000);
  const data = await host.data();
  assert(
    !(data.overlayStack || []).some((o) => o.route === 'pages/detail/detail'),
    '点击「立即报名」不应同时打开详情页(事件冒泡)',
  );
});

// ───────────────────────── 活动详情 ─────────────────────────

async function openDetailByTitle(world, title) {
  if (world.seed.designFixture === undefined) world.mergeSeed({ designFixture: true });
  await world.ensureSeeded();
  await autoConfirmModals(world.miniProgram);
  const snap = await snapOf(world);
  const event = eventByTitle(snap, title);
  const page = await relaunch(world.miniProgram, `/pages/detail/detail?id=${event._id}`);
  await waitForData(page, (d) => d.ev && d.venue, `「${title}」详情页加载`);
  world.page = page;
  world.vars.currentScreen = '活动详情';
  world.vars.detailEvent = event;
  return page;
}

defineStep(/^我打开(?:活动)? "([^"]*)" 的详情页(?:（当前时间 [0-9-]+）)?$/, async (world, title) => {
  await openDetailByTitle(world, title);
});

Given(/^我打开已报名活动 "([^"]*)" 的详情页$/, async (world, title) => {
  const page = await openDetailByTitle(world, title);
  await waitForData(page, (d) => d.ev && d.ev.registered === true, `「${title}」应为已报名状态`);
});

Then(/^我应看到封面、日期角标、收藏按钮$/, async (world) => {
  const page = world.page;
  await waitForSelector(page, '.fl-detail-cover__img', '详情页封面');
  await waitForSelector(page, '.fl-detail-cover__chip', '详情页日期角标');
  await waitForSelector(page, '[data-testid="detail-favorite-button"]', '详情页收藏按钮');
});

Then(/^我应看到标题、副标题、标签与 "([^"]*)"$/, async (world, goingChip) => {
  const page = world.page;
  const title = await waitForSelector(page, '[data-testid="detail-title"]', '详情页标题');
  assert((await title.text()).trim().length > 0, '详情页标题为空');
  await waitForSelector(page, '.fl-detail-sub', '详情页副标题');
  const chips = await page.$$('.fl-detail-tags__chip');
  assert(chips.length > 0, '详情页缺少标签');
  const texts = [];
  for (const chip of chips) texts.push((await chip.text()).trim());
  assert(texts.includes(goingChip), `标签区应含「${goingChip}」,实际 ${texts.join(' | ')}`);
});

Then(/^我应看到 "关于活动"、"当天安排"（日程）与 "怎么去"（地图\/地址）$/, async (world) => {
  const sections = await world.page.$$('.fl-section__title');
  const titles = [];
  for (const s of sections) titles.push((await s.text()).trim());
  for (const expected of ['关于活动', '当天安排', '怎么去']) {
    assert(titles.includes(expected), `详情页缺少分区「${expected}」,实际 ${titles.join(' | ')}`);
  }
});

Then(/^底部应显示票价 "([^"]*)" 与对应说明 "([^"]*)"$/, async (world, price, sub) => {
  const el = await waitForSelector(world.page, '.fl-cta-bar__price', '详情页票价');
  const text = (await el.text()).replace(/\s+/g, '');
  assert(text.indexOf(price.replace(/\s+/g, '')) !== -1, `票价区应含「${price}」,实际「${text}」`);
  assert(text.indexOf(sub.replace(/\s+/g, '')) !== -1, `票价说明应含「${sub}」,实际「${text}」`);
});

const DETAIL_CTA = {
  立即报名: '[data-testid="detail-register-button"]',
  取消报名: '[data-testid="detail-cancel-button"]',
  已结束: '[data-testid="detail-ended"]',
};

Then(/^底部按钮应为 "(立即报名|取消报名|已结束)"$/, async (world, label) => {
  await waitForSelector(world.page, DETAIL_CTA[label], `底部按钮「${label}」`);
  for (const [other, selector] of Object.entries(DETAIL_CTA)) {
    if (other === label) continue;
    assert.strictEqual(await world.page.$(selector), null, `不应同时出现「${other}」按钮`);
  }
});

Then(/^按钮可点击状态应为 "(是|否)"$/, async (world, clickable) => {
  if (clickable === '是') {
    // 详情页 CTA 是 view 标签(非 disabled 语义),存在即可点 —— 上一步已断言存在。
    return;
  }
  // 不可点击 = 没有任何可操作按钮,且 goRegister 守卫直接返回(路由不变)。
  assert.strictEqual(await world.page.$(DETAIL_CTA.立即报名), null, '不应出现立即报名按钮');
  assert.strictEqual(await world.page.$(DETAIL_CTA.取消报名), null, '不应出现取消报名按钮');
  await world.page.callMethod('goRegister');
  await sleep(800);
  const current = await world.miniProgram.currentPage();
  const path = String(current.path || '').replace(/^\//, '').split('?')[0];
  assert.strictEqual(path, 'pages/detail/detail', '已结束活动触发报名不应发生任何跳转');
});

Given(/^我从“过往活动”进入 "([^"]*)" 的详情页$/, async (world, title) => {
  if (world.seed.designFixture === undefined) world.mergeSeed({ designFixture: true });
  const page = await gotoScreen(world, '我的活动 · 过往活动');
  const data = await waitForData(page, (d) => (d.events || []).some((ev) => ev.title === title), `过往列表含「${title}」`);
  const target = (data.events || []).find((ev) => ev.title === title);
  const row = await myEventRow(page, target.id);
  const card = await row.$('[data-testid="event-card"]');
  assert(card, '过往活动行缺少卡片');
  await card.tap();
  const detail = await waitForRoute(world.miniProgram, '/pages/detail/detail', 12000);
  await waitForData(detail, (d) => d.ev && d.ev.title === title, '详情页加载');
  world.page = detail;
  world.vars.currentScreen = '活动详情';
  world.vars.detailEvent = { _id: target.id, title };
});

Then(/^底部按钮应显示 "已结束" 且为禁用态$/, async (world) => {
  await waitForSelector(world.page, DETAIL_CTA.已结束, '已结束按钮');
  assert.strictEqual(await world.page.$(DETAIL_CTA.立即报名), null, '不应出现立即报名按钮');
  assert.strictEqual(await world.page.$(DETAIL_CTA.取消报名), null, '不应出现取消报名按钮');
});

Then(/^我无法对其发起报名$/, async (world) => {
  await world.page.callMethod('goRegister');
  await sleep(800);
  const current = await world.miniProgram.currentPage();
  const path = String(current.path || '').replace(/^\//, '').split('?')[0];
  assert.strictEqual(path, 'pages/detail/detail', '已结束活动不应能进入报名页');
});

Then(/^该活动的报名状态应被置为未报名$/, async (world) => {
  const event = world.vars.detailEvent;
  // 取消 → 确认弹窗(已自动确认) → 取消成功页
  const success = await waitForRoute(world.miniProgram, '/pages/success/success', 15000);
  await waitForData(success, (d) => d.ev && d.ev.id === event._id && d.cancelled === true, '取消成功页');
  const snap = await snapshot(world.miniProgram, world.envId);
  assert(
    !(snap.registrations || []).some((r) => r.eventId === event._id && r.status === 'active'),
    '取消后数据库仍有 active 报名记录',
  );
  const page = await relaunch(world.miniProgram, `/pages/detail/detail?id=${event._id}`);
  await waitForData(page, (d) => d.ev && d.ev.registered === false, '取消后详情页未报名状态');
});

// ───────────────────────── 活动报名 ─────────────────────────

Given(/^我从 "([^"]*)" 进入“活动报名”页$/, async (world, title) => {
  const page = await openDetailByTitle(world, title);
  await waitForData(page, (d) => d.ev && d.ev.registered === false, `「${title}」应为未报名状态`);
  await tap(page, '[data-testid="detail-register-button"]');
  const register = await waitForRoute(world.miniProgram, '/pages/register/register', 12000);
  await waitForData(register, (d) => d.ev && d.venue, '报名确认页加载');
  world.page = register;
  world.vars.currentScreen = '活动报名';
});

Given(/^我在 "([^"]*)" 的报名页$/, async (world, title) => {
  if (world.seed.designFixture === undefined) world.mergeSeed({ designFixture: true });
  await world.ensureSeeded();
  const snap = await snapOf(world);
  const event = eventByTitle(snap, title);
  const page = await relaunch(world.miniProgram, `/pages/register/register?id=${event._id}`);
  await waitForData(page, (d) => d.ev && d.venue, '报名确认页加载');
  world.page = page;
  world.vars.currentScreen = '活动报名';
  world.vars.detailEvent = event;
});

Then(/^我应看到票券样式的活动迷你卡（票头日期、标题、地点、姓名单列）$/, async (world) => {
  const page = world.page;
  await waitForSelector(page, '.fl-checkin-card', '票券迷你卡');
  await waitForSelector(page, '.fl-reg-date', '票头日期');
  const title = await waitForSelector(page, '.fl-reg-title', '票券标题');
  assert((await title.text()).trim().length > 0, '票券标题为空');
  await waitForSelector(page, '.fl-reg-loc', '票券时间/地点');
  // 2026-07 设计更新:穿孔线下只剩「姓名」一栏(单列),不再有日期/序号格。
  const caps = await page.$$('.fl-reg-grid__cap');
  const capTexts = [];
  for (const cap of caps) capTexts.push((await cap.text()).trim());
  assert.deepStrictEqual(capTexts, ['姓名'], `票面应只有「姓名」单列,实际 ${capTexts.join(' | ')}`);
});

Then(/^我应看到微信资料卡与“报名须知”$/, async (world) => {
  await waitForSelector(world.page, '.fl-wechat-card', '微信资料卡');
  const notice = await waitForSelector(world.page, '.fl-notice__title', '报名须知');
  assert((await notice.text()).indexOf('报名须知') !== -1, '报名须知标题文案不符');
});

Then(/^成功页应显示 "([^"]*)" 及其日期时间$/, async (world, lockText) => {
  const page = await waitForRoute(world.miniProgram, '/pages/success/success', 12000);
  const el = await waitForSelector(page, '.fl-confirm__event', '成功页锁定文案');
  assert.strictEqual((await el.text()).trim(), lockText);
  const data = await page.data();
  assert(data.ev && data.ev.date && data.ev.startTime, '成功页缺少活动日期时间数据');
  world.vars.registeredEventId = data.ev.id;
});

Given(/^我在“报名成功”页$/, async (world) => {
  // 真实完成一次报名(designFixture 的 Wine Night Stand,种子未报名),停在成功页。
  if (world.seed.designFixture === undefined) world.mergeSeed({ designFixture: true });
  await world.ensureSeeded();
  const snap = await snapOf(world);
  const event = eventByTitle(snap, 'Wine Night Stand');
  let page = await relaunch(world.miniProgram, `/pages/register/register?id=${event._id}`);
  await waitForData(page, (d) => d.ev && d.venue, '报名确认页加载');
  await tap(page, '[data-testid="register-confirm-button"]');
  page = await waitForRoute(world.miniProgram, '/pages/success/success', 15000);
  await waitForData(page, (d) => d.ev && d.ev.id === event._id && !d.cancelled, '报名成功页加载');
  world.page = page;
  world.vars.currentScreen = '报名成功';
  world.vars.registeredEventId = event._id;
});

Then(/^该活动应被标记为已报名$/, async (world) => {
  const eventId = world.vars.registeredEventId;
  assert(eventId, '缺少已报名的活动上下文');
  const snap = await snapshot(world.miniProgram, world.envId);
  assert(
    (snap.registrations || []).some((r) => r.eventId === eventId && r.status === 'active'),
    '数据库缺少 active 报名记录',
  );
});

// ───────────────────────── 活动收藏 ─────────────────────────

Given(/^我在“发现”页看到 "([^"]*)" 卡片$/, async (world, title) => {
  if (world.seed.designFixture === undefined) world.mergeSeed({ designFixture: true });
  const view = await gotoScreen(world, '发现');
  const data = await waitForData(view, (d) => (d.visible || []).some((ev) => ev.title === title), `发现页卡片「${title}」`);
  const target = (data.visible || []).find((ev) => ev.title === title);
  world.vars.favCard = { id: target.id, title };
});

When(/^我(?:再次)?点击(?:卡片上的)?收藏（?(?:书签)?）?按钮$/, async (world) => {
  const card = await cardById(world.page, world.vars.favCard.id);
  const btn = await card.$('[data-testid="event-favorite-button"]');
  assert(btn, '卡片缺少收藏按钮');
  await btn.tap();
  await sleep(800);
});

Then(/^该活动应变为(已|未)收藏$/, async (world, state) => {
  const want = state === '已';
  const { id, title } = world.vars.favCard;
  await waitForData(
    world.page,
    (d) => ((d.visible || []).find((ev) => ev.id === id) || {}).isFav === want,
    `「${title}」应为${state}收藏`,
  );
  const snap = await snapshot(world.miniProgram, world.envId);
  const favs = (snap.currentUser && snap.currentUser.favorites) || [];
  assert.strictEqual(favs.includes(id), want, `favorites ${want ? '应' : '不应'}包含 ${id}`);
});

When(/^我刷新或重新打开小程序$/, async (world) => {
  // 自动化无法真正冷启动;以 app.bootstrap() + 重新进入页面 作为等价替代。
  await world.miniProgram.evaluate(() => new Promise((resolve) => {
    const app = getApp();
    if (!app || !app.bootstrap) { resolve(null); return; }
    Promise.resolve(app.bootstrap()).then(resolve).catch(resolve);
  }));
  await gotoScreen(world, '发现');
});

Then(/^该活动应仍处于已收藏状态$/, async (world) => {
  const id = world.vars.favoritedId;
  assert(id, '缺少前置"我收藏了某个活动"步骤');
  const snap = await snapshot(world.miniProgram, world.envId);
  assert(((snap.currentUser && snap.currentUser.favorites) || []).includes(id), '重新打开后 favorites 丢失');
  await waitForData(
    world.page,
    (d) => ((d.visible || []).find((ev) => ev.id === id) || {}).isFav === true,
    '发现页卡片仍显示已收藏',
  );
});

Then(/^一个活动可以只收藏不报名，也可以只报名不收藏$/, async (world) => {
  if (world.seed.designFixture === undefined) world.mergeSeed({ designFixture: true });
  await world.ensureSeeded();
  // 造"只收藏不报名":收藏 Wine Night Stand;"只报名不收藏"由种子的 dj-night-1999 提供。
  const res = await callCloudRaw(world.miniProgram, 'event', { action: 'favoriteToggle', eventId: 'wine-night-stand-808' });
  assert.strictEqual(res && res.code, 0, '收藏 Wine Night Stand 失败');
  const snap = await snapshot(world.miniProgram, world.envId);
  const favs = (snap.currentUser && snap.currentUser.favorites) || [];
  const registeredIds = (snap.registrations || []).filter((r) => r.status === 'active').map((r) => r.eventId);
  assert(favs.includes('wine-night-stand-808') && !registeredIds.includes('wine-night-stand-808'), 'Wine Night Stand 应为只收藏不报名');
  assert(registeredIds.includes('dj-night-1999') && !favs.includes('dj-night-1999'), 'DJ Night 应为只报名不收藏');
});

Then(/^“我的活动”同时收纳已收藏或已报名的活动$/, async (world) => {
  const page = await gotoScreen(world, '我的活动 · 即将到来');
  await waitForData(
    page,
    (d) => {
      const ids = (d.events || []).map((ev) => ev.id);
      return ids.includes('wine-night-stand-808') && ids.includes('dj-night-1999');
    },
    '即将到来应同时包含已收藏与已报名活动',
  );
});

// ───────────────────────── 我的活动 ─────────────────────────

// 注:排除含 "=" 的文本,避免吞掉 admin 指标句式(我应看到 "Published 已发布 = 4")
Then(/^我应看到 "([^"=]*)"(?:（未来）)?$/, async (world, text) => {
  const screen = world.vars.currentScreen || '';
  if (screen.indexOf('我的活动') === 0) {
    await waitForData(
      world.page,
      (d) => (d.events || []).some((ev) => ev.title === text),
      `「${screen}」列表应包含「${text}」`,
    );
    return;
  }
  if (screen === '活动报名') {
    // 步骤条文案在 .fl-hero__eyebrow 的子 <text> 节点里;父子两层都试,失败时带上实际文本
    const deadline = Date.now() + 8000;
    let actual = '';
    while (Date.now() < deadline) {
      const candidates = [];
      const parent = await world.page.$('.fl-hero__eyebrow');
      if (parent) candidates.push(parent);
      const child = await world.page.$('.fl-hero__eyebrow text');
      if (child) candidates.push(child);
      for (const el of candidates) {
        actual = await el.text();
        // CSS text-transform 渲染大写 → 大小写不敏感
        if (String(actual).toLowerCase().indexOf(text.toLowerCase()) !== -1) return;
      }
      await sleep(300);
    }
    throw new Error(`报名页应显示「${text}」,实际「${actual}」`);
  }
  throw new Error(`「我应看到 "${text}"」尚未支持当前屏幕:${screen}`);
});

Then(/^列表标题区应显示 "([^"]*)" 与“([^”]*)”$/, async (world, display, zh) => {
  const data = await world.page.data();
  assert.strictEqual(data.copy && data.copy.display, display);
  assert.strictEqual(data.copy && data.copy.title, zh);
});

Then(/^过往活动卡片一律显示 "已结束"，已报名的过往卡片封面仍保留报名印记$/, async (world) => {
  // 已报名分支:种子的 screenplay-salon——行内角标是「已结束」(优先于「已报名」),
  // 封面的「已报名 ✻」印记保留。
  let row = await myEventRow(world.page, 'screenplay-salon');
  assert(await row.$('[data-testid="event-ended"]'), '已报名过往卡片应显示「已结束」');
  assert.strictEqual(await row.$('[data-testid="event-registered-inline"]'), null, '「已结束」优先:行内不再显示「已报名」');
  assert(await row.$('[data-testid="event-registered-stamp"]'), '封面的报名印记应保留');

  // 仅收藏分支:现场收藏过往的 city-night-exhibit 再回到过往列表
  const res = await callCloudRaw(world.miniProgram, 'event', { action: 'favoriteToggle', eventId: 'city-night-exhibit' });
  assert.strictEqual(res && res.code, 0, '收藏过往活动失败');
  const page = await gotoScreen(world, '我的活动 · 过往活动');
  await waitForData(page, (d) => (d.events || []).some((ev) => ev.id === 'city-night-exhibit'), '仅收藏过往活动出现在列表');
  row = await myEventRow(page, 'city-night-exhibit');
  assert(await row.$('[data-testid="event-ended"]'), '仅收藏未报名的过往卡片应显示「已结束」');
});

async function myEventRow(page, eventId) {
  const rows = await page.$$('[data-testid="my-event-row"]');
  for (const row of rows) {
    if ((await row.attribute('data-event-id')) === eventId) return row;
  }
  throw new Error(`列表中没有 id=${eventId} 的活动卡片`);
}

Then(/^我应看到空状态 "([^"]*)"$/, async (world, text) => {
  // 两种空态形态:通用空卡(.fl-empty__title)与管理端列表空行(.fl-admin-list-empty)
  const deadline = Date.now() + 8000;
  let actual = '';
  while (Date.now() < deadline) {
    for (const selector of ['.fl-empty__title', '.fl-admin-list-empty']) {
      const el = await world.page.$(selector);
      if (el) {
        actual = (await el.text()).trim();
        if (actual === text) return;
      }
    }
    await sleep(300);
  }
  throw new Error(`空状态应为「${text}」,实际「${actual}」`);
});

Then(/^我应看到按钮 "去发现"$/, async (world) => {
  await waitForSelector(world.page, '.fl-empty .fl-cta', '「去发现」按钮');
});

// ───────────────────────── 活动付费报名 ─────────────────────────

Then(/^报名确认按钮应显示 "([^"]*)"$/, async (world, label) => {
  const el = await waitForSelector(world.page, '[data-testid="register-confirm-button"]', '报名确认按钮');
  const text = (await el.text()).replace(/\s+/g, '');
  assert(text.indexOf(label.replace(/\s+/g, '')) !== -1, `确认按钮应含「${label}」,实际「${text}」`);
});

Given(/^我为 "([^"]*)" 创建了一笔未支付订单$/, async (world, title) => {
  // 'bare':同一份 7 活动数据集但不预置任何报名,占座数学干净。
  if (world.seed.designFixture === undefined) world.mergeSeed({ designFixture: 'bare' });
  await world.ensureSeeded();
  const snap = await snapshot(world.miniProgram, world.envId);
  const event = eventByTitle(snap, title);
  const res = await callCloudRaw(world.miniProgram, 'order', {
    action: 'create', eventId: event._id, userSnapshot: { nickName: 'Kai 凯' },
  });
  assert(res && res.code === 0, `下单失败:${JSON.stringify(res)}`);
  world.vars.order = res.data;
  world.vars.detailEvent = event;
  world.vars.goingBefore = event.going;
});

When(/^我取消该笔订单$/, async (world) => {
  assert(world.vars.order, '缺少订单上下文');
  const res = await callCloudRaw(world.miniProgram, 'order', { action: 'cancel', orderId: world.vars.order.orderId });
  assert(res && res.code === 0, `取消订单失败:${JSON.stringify(res)}`);
});

When(/^该订单超时后有人再次查询活动详情$/, async (world) => {
  await helper(world.miniProgram, world.envId, 'expireOrders');
  const res = await callCloudRaw(world.miniProgram, 'event', { action: 'get', id: world.vars.detailEvent._id });
  assert(res && res.code === 0, `event.get 失败:${JSON.stringify(res)}`);
});

Then(/^数据库中该订单应为(已取消|已过期)且无占座报名残留$/, async (world, stateZh) => {
  const expected = stateZh === '已取消' ? 'cancelled' : 'expired';
  const snap = await snapshot(world.miniProgram, world.envId);
  const order = (snap.orders || []).find((o) => o._id === world.vars.order.orderId);
  assert(order, '快照中找不到该订单');
  assert.strictEqual(order.status, expected, `订单状态应为 ${expected},实际 ${order.status}`);
  const eventId = world.vars.detailEvent._id;
  assert(
    !(snap.registrations || []).some((r) => r.eventId === eventId && (r.status === 'pending' || r.status === 'active')),
    '仍有占座/生效的报名残留',
  );
  const ev = (snap.events || []).find((e) => e._id === eventId);
  assert.strictEqual(ev.going, world.vars.goingBefore, `going 应回落到 ${world.vars.goingBefore},实际 ${ev.going}`);
});

Then(/^数据库中该活动应有我的已支付订单与生效报名$/, async (world) => {
  const eventId = world.vars.detailEvent && world.vars.detailEvent._id;
  assert(eventId, '缺少活动上下文(须先经"我在 X 的报名页")');
  const snap = await snapshot(world.miniProgram, world.envId);
  const order = (snap.orders || []).find((o) => o.eventId === eventId && o.status === 'paid');
  assert(order, '应存在已支付订单');
  assert.strictEqual(order.provider, 'mock', 'cloud1 应走 mock provider');
  const reg = (snap.registrations || []).find((r) => r.eventId === eventId && r.status === 'active');
  assert(reg, '应存在 active 报名');
  assert.strictEqual(reg.orderId, order._id, '报名应关联该订单');
  world.vars.paidOrderId = order._id;
  world.vars.registeredEventId = eventId;
});

When(/^我从详情页取消该活动的报名$/, async (world) => {
  const eventId = world.vars.registeredEventId;
  assert(eventId, '缺少已报名活动上下文');
  const page = await relaunch(world.miniProgram, `/pages/detail/detail?id=${eventId}`);
  await waitForData(page, (d) => d.ev && d.ev.registered === true, '详情页已报名状态');
  await autoConfirmModals(world.miniProgram);
  await tap(page, '[data-testid="detail-cancel-button"]');
  await waitForRoute(world.miniProgram, '/pages/success/success', 15000);
  world.page = page;
});

Then(/^数据库中该订单应为已退款且报名已取消$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const order = (snap.orders || []).find((o) => o._id === world.vars.paidOrderId);
  assert(order, '快照中找不到已支付订单');
  assert.strictEqual(order.status, 'refunded', `订单状态应为 refunded,实际 ${order.status}`);
  assert(
    !(snap.registrations || []).some((r) => r.eventId === world.vars.registeredEventId && r.status === 'active'),
    '仍有 active 报名',
  );
});
