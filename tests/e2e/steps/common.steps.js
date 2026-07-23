// 通用步骤:种子 Given / 屏幕导航与到达断言 / 点击 / 底部 Tab / 进入模式标记。
const assert = require('assert');
const { Given, When, Then, defineStep } = require('../gherkin/registry');
const {
  relaunch,
  waitForRoute,
  waitForData,
  waitForPage,
  callCloudRaw,
  snapshot,
  sleep,
  autoConfirmModals,
} = require('../harness');
const { EVENT_ID } = require('../fixtures');
const { resolveScreen } = require('../screens');
const { waitForSelector, mineEl, parseTitleList } = require('./support');

const TEST_NOW = '2026-06-01'; // 与 tests/e2e/project.js 写入 config.js 的 TEST_NOW 一致

// ───────────────────────── 种子 Given ─────────────────────────

// FL_NOW 约定与设计稿 7 活动数据集是一体的(见规格头部数据表):固定时间即采用该数据集。
defineStep(/^当前时间(?:被固定)?为 "([^"]*)"$/, async (world, time) => {
  assert.strictEqual(time, TEST_NOW, `规格里的当前时间应为 ${TEST_NOW}(e2e 通过 config.js TEST_NOW 固定)`);
  if (world.seed.designFixture === undefined) world.mergeSeed({ designFixture: true });
});

Given(/^活动列表加载自单一数据源$/, async (world) => {
  await world.ensureSeeded();
  const snap = await snapshot(world.miniProgram, world.envId);
  assert.strictEqual((snap.events || []).length, 11, '设计数据集应恰好有 11 个活动');
  world.vars.snap = snap;
});

Given(/^我以(普通用户|管理员)身份进入$/, async (world, role) => {
  world.mergeSeed({ userRole: role === '管理员' ? 'admin' : 'user' });
});

Given(/^我(尚未|已)创建(?:过)?心动资料$/, async (world, not) => {
  world.mergeSeed({ currentProfile: not === '已' });
});

// designFixture 已含 dj-night-1999 / screenplay-salon 的报名种子;应用种子并核验。
defineStep(/^我(?:已|曾)报名 "([^"]*)"(?:（日期 [0-9-]+）)?(?: 且未收藏其它活动)?$/, async (world, title) => {
  if (world.seed.designFixture === undefined) world.mergeSeed({ designFixture: true });
  await world.ensureSeeded();
  const snap = await snapshot(world.miniProgram, world.envId);
  const event = (snap.events || []).find((ev) => ev.title === title);
  assert(event, `数据集中没有活动「${title}」`);
  assert(
    (snap.registrations || []).some((r) => r.eventId === event._id && r.status === 'active'),
    `种子数据应包含「${title}」的有效报名`,
  );
  world.vars.snap = snap;
});

// 需要"无任何报名/收藏"前提 → designFixture:'bare'(同一数据集但不预置报名)。
Given(/^我没有任何已报名或已收藏的(?:未来|过去)活动$/, async (world) => {
  world.mergeSeed({ designFixture: 'bare' });
});

Given(/^“我的活动”的来源是“已报名或已收藏”的非草稿活动$/, async () => {
  // 纯陈述句(产品规则说明),由本功能各场景的断言共同验证。
});

Given(/^我收藏了某个活动$/, async (world) => {
  await world.ensureSeeded();
  // designFixture 里选一个未报名的未来活动,保持「收藏」独立于「报名」。
  const targetId = world.seed.designFixture ? 'wine-night-stand-808' : EVENT_ID;
  const res = await callCloudRaw(world.miniProgram, 'event', { action: 'favoriteToggle', eventId: targetId });
  assert.strictEqual(res && res.code, 0, '收藏种子活动失败');
  world.vars.favoritedId = targetId;
});

// ───────────────────────── 屏幕导航 ─────────────────────────

async function gotoScreen(world, rawName) {
  const { name, spec } = resolveScreen(rawName);
  // 屏幕的种子默认值(如心动各页需要 currentProfile):仅在未显式指定时合并。
  if (spec.seedDefaults && !world.seeded) {
    for (const [key, value] of Object.entries(spec.seedDefaults)) {
      if (world.seed[key] === undefined) world.seed[key] = value;
    }
  }
  await world.ensureSeeded();
  await autoConfirmModals(world.miniProgram);
  const el = await relaunch(world.miniProgram, spec.route);
  const scope = spec.scope === 'mine' ? await mineEl(el) : el;
  await waitForData(scope, spec.ready, `「${name}」就绪`, 12000);
  world.page = scope;
  world.vars.currentScreen = name;
  return scope;
}

// 到达断言:不导航,只验证当前已在目标屏。
// 独立页面型屏幕可能以两种形态到达:独立路由(navigateTo)或 home 宿主上的弹层
// (overlayRouter,见 pages/home/home overlayStack)—— 这里两者都接受。
async function assertArrivedAt(world, rawName) {
  const { name, spec } = resolveScreen(rawName);
  if (spec.kind === 'view') {
    const host = await waitForRoute(world.miniProgram, '/pages/home/home', 12000);
    await waitForData(host, (d) => d.view === spec.view, `应到达「${name}」(视图=${spec.view})`, 12000);
    const el = await waitForSelector(host, `#view-${spec.view}`, `视图 #view-${spec.view}`);
    await waitForData(el, spec.ready, `「${name}」内容就绪`, 12000);
    world.page = el;
  } else {
    const scopeEl = await waitForPageOrOverlay(world.miniProgram, spec, name);
    const scope = spec.scope === 'mine' ? await mineEl(scopeEl) : scopeEl;
    await waitForData(scope, spec.ready, `「${name}」内容就绪`, 12000);
    world.page = scope;
  }
  world.vars.currentScreen = name;
}

function bareRoute(route) {
  return String(route || '').replace(/^\//, '').split('?')[0];
}

async function waitForPageOrOverlay(miniProgram, spec, name) {
  const target = bareRoute(spec.route);
  const deadline = Date.now() + 12000;
  let lastPath = null;
  while (Date.now() < deadline) {
    const current = await miniProgram.currentPage();
    lastPath = current && current.path;
    if (bareRoute(lastPath) === target) return current;
    if (bareRoute(lastPath) === 'pages/home/home') {
      const data = await current.data();
      if ((data.overlayStack || []).some((o) => o.route === target)) {
        const el = await current.$(`overlay-${target.split('/')[1]}`);
        if (el) return el;
      }
    }
    await sleep(300);
  }
  throw new Error(`应到达「${name}」(${target}),实际路由 ${lastPath}`);
}

// 路由层左缘右滑返回:在 home 宿主栈顶 overlay 的左缘触摸条上向右拖过
// 提交阈值(OVERLAY_EDGE_COMMIT_PX=70,见 pages/home/home.js)。
When(/^我从屏幕左缘向右滑动$/, async (world) => {
  const home = await waitForRoute(world.miniProgram, '/pages/home/home', 10000);
  const strip = await waitForSelector(home, '[data-testid="overlay-back-edge"]', '左缘返回触摸条');
  const pt = (x, y) => ({ identifier: 0, clientX: x, clientY: y, pageX: x, pageY: y });
  const y = 300;
  await strip.touchstart({ touches: [pt(6, y)], changedTouches: [pt(6, y)] });
  await sleep(80);
  await strip.touchmove({ touches: [pt(56, y)], changedTouches: [pt(56, y)] });
  await sleep(80);
  await strip.touchmove({ touches: [pt(106, y)], changedTouches: [pt(106, y)] });
  await sleep(80);
  await strip.touchend({ touches: [], changedTouches: [pt(106, y)] });
  await sleep(900);
});

async function gotoScreenStep(world, name) {
  await gotoScreen(world, name);
}

defineStep(/^我(?:处于|在|打开)“([^”]+?)”(?:页)?$/, gotoScreenStep);
defineStep(/^我(?:处于|在|打开) ?"([^"]+?)"(?:页)?$/, gotoScreenStep);
Given(/^我在欢迎页$/, async (world) => {
  await gotoScreen(world, '欢迎页');
});

Then(/^我应(?:进入|回到|直接进入|到达)“([^”]+?)”(?:页)?(?:作为首页)?$/, async (world, name) => {
  await assertArrivedAt(world, name);
});
Then(/^我应回到欢迎页$/, async (world) => {
  await assertArrivedAt(world, '欢迎页');
});

// ───────────────────────── 点击 ─────────────────────────

// 业务标签 → 选择器(逐波扩充)。文本型入口按钮没有 testid 的用类选择器。
const LABEL_SELECTORS = {
  'Events@Lobby·精彩活动': '[data-testid="welcome-events-button"]',
  'Staff Entrance · 工作台入口': '[data-testid="welcome-staff-button"]',
  'Book a Table · 订座/菜单': '.fl-cta--outline',
  '去发现': '.fl-empty .fl-cta',
  '确认报名 · Confirm': '[data-testid="register-confirm-button"]',
  '查看我的活动 · My Events': '[data-testid="success-my-events-button"]',
  '回到发现 · Back to Discover': '[data-testid="success-discover-button"]',
  '取消报名': '[data-testid="detail-cancel-button"]',
  '即将到来': '[data-testid="profile-my-events"]',
  '过往活动': '[data-testid="profile-past-events"]',
};

async function clickLabel(world, label) {
  const selector = LABEL_SELECTORS[label];
  assert(selector, `LABEL_SELECTORS 缺少「${label}」(tests/e2e/steps/common.steps.js)`);
  const scope = world.page || (await world.miniProgram.currentPage());
  const el = await waitForSelector(scope, selector, `按钮「${label}」`);
  await el.tap();
  await sleep(600);
}

When(/^我点击 "([^"]*)"$/, clickLabel);
When(/^我点击“([^”]*)”$/, clickLabel);

// ───────────────────────── 底部 Tab ─────────────────────────

const TAB_IDS = { 发现: 'discover', 心动: 'heart', 个人中心: 'profile', 活动管理: 'admin', 心动管理: 'admin-heart' };

async function tapTab(world, tabName) {
  const id = TAB_IDS[tabName];
  assert(id, `未知底部 Tab:${tabName}`);
  const host = await waitForRoute(world.miniProgram, '/pages/home/home', 10000);
  const el = await waitForSelector(host, `.fl-tabbar__item[data-id="${id}"]`, `底部 Tab ${tabName}`);
  await el.tap();
  await waitForPage(host);
  return host;
}

When(/^我点击底部 "([^"]*)" Tab(?: 而我尚未创建心动资料)?$/, async (world, tabName) => {
  // 带"尚未创建心动资料"从句的变体:资料有无由前置 Given 的种子控制,这里只负责点击。
  if (!world.vars.currentScreen) await gotoScreen(world, '发现');
  await tapTab(world, tabName);
});

// 「但是 若我已创建过心动资料」→ 中途换种子重进,再点同一 Tab(分流场景的第二分支)。
defineStep(/^若我已创建过心动资料$/, async (world) => {
  await world.reseed({ currentProfile: true });
  await gotoScreen(world, '发现');
  await tapTab(world, '心动');
});

async function assertTabSet(world, namesText) {
  const ids = parseTitleList(namesText).map((n) => {
    assert(TAB_IDS[n], `未知底部 Tab 名称:${n}`);
    return TAB_IDS[n];
  });
  const host = await waitForRoute(world.miniProgram, '/pages/home/home', 10000);
  const items = await host.$$('.fl-tabbar__item');
  const actual = [];
  for (const item of items) actual.push(await item.attribute('data-id'));
  assert.deepStrictEqual(actual, ids, `底部 Tab 应为 ${ids.join(',')},实际 ${actual.join(',')}`);
}

Then(/^底部应显示三个 Tab：(.+)$/, async (world, names) => {
  if (!world.vars.currentScreen) {
    // 仅有身份 Given 的场景:先进入该身份的首屏再看底栏
    await gotoScreen(world, world.seed.userRole === 'user' ? '发现' : '活动管理工作台');
  }
  await assertTabSet(world, names);
});

Then(/^底部导航应切换为管理员的三个 Tab：(.+)$/, async (world, names) => {
  await assertTabSet(world, names);
});

Then(/^当前所在页面对应的 Tab 应高亮$/, async (world) => {
  const host = await waitForRoute(world.miniProgram, '/pages/home/home', 10000);
  const data = await host.data();
  const active = await host.$(`.fl-tabbar__item[data-id="${data.view}"]`);
  assert(active, `找不到当前视图 ${data.view} 对应的 Tab`);
  const cls = await active.attribute('class');
  assert(cls.indexOf('fl-tabbar__item--active') !== -1, `当前视图 ${data.view} 的 Tab 未高亮:${cls}`);
});

// ───────────────────────── 进入模式标记 ─────────────────────────

Then(/^我应以用户模式进入$/, async (world) => {
  const mode = await world.miniProgram.evaluate(() => wx.getStorageSync('fl:app-mode'));
  assert.strictEqual(mode, 'user', `appMode 应为 user,实际 ${JSON.stringify(mode)}`);
});

Then(/^我应以管理员模式进入$/, async (world) => {
  const state = await world.miniProgram.evaluate(() => ({
    mode: wx.getStorageSync('fl:app-mode'),
    isAdmin: !!(getApp().globalData && getApp().globalData.isAdmin),
  }));
  assert.strictEqual(state.isAdmin, true, '管理员标记(globalData.isAdmin)未生效');
  assert.strictEqual(state.mode, 'admin', `appMode 应为 admin,实际 ${state.mode}`);
});

module.exports = { gotoScreen, assertArrivedAt, tapTab, LABEL_SELECTORS, TAB_IDS };
