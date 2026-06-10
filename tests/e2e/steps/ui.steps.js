// ui 域步骤:欢迎页入口(entry-login)与界面布局不变量(ui-invariants)。
const assert = require('assert');
const { Given, When, Then } = require('../gherkin/registry');
const { relaunch, waitForData, assertRowLayout } = require('../harness');
const { EVENT_ID } = require('../fixtures');
const { gotoScreen } = require('./common.steps');
const { waitForSelector, mineEl, waitForMine } = require('./support');
const { installNotchedDisplayProfile, restoreDisplayProfile, assertPageAvoidsSystemChrome } = require('./geometry');

// Staff Entrance 仅对管理员可见(welcome.wxml wx:if="{{canAdmin}}"),
// 身份模型是 OpenID(无产品级登录),所以"三入口齐全"的前提是管理员身份。
Given(/^我以管理员身份打开小程序$/, async (world) => {
  world.mergeSeed({ userRole: 'admin' });
  const page = await gotoScreen(world, '欢迎页');
  await waitForData(page, (d) => d.canAdmin === true, '欢迎页管理员入口就绪', 10000);
});

Then(/^我应看到欢迎页，含品牌 Logo 与标语 "([^"]*)"$/, async (world, tagline) => {
  const page = world.page;
  await waitForSelector(page, '.fl-welcome__logo', '品牌 Logo');
  const tagEl = await waitForSelector(page, '.fl-welcome__tag', '标语');
  const text = await tagEl.text();
  assert.strictEqual(text.trim(), tagline, `标语应为「${tagline}」,实际「${text.trim()}」`);
});

const WELCOME_KIND_SELECTORS = {
  主按钮: '[data-testid="welcome-events-button"]',
  次按钮: '.fl-cta--outline',
  文字入口: '[data-testid="welcome-staff-button"]',
};

Then(/^我应看到(主按钮|次按钮|文字入口) "([^"]*)"$/, async (world, kind, label) => {
  const el = await waitForSelector(world.page, WELCOME_KIND_SELECTORS[kind], `${kind}「${label}」`);
  // CSS text-transform 会把渲染文本变全大写 → 大小写不敏感比较
  const norm = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();
  const text = norm(await el.text());
  const want = norm(label);
  assert(
    text.indexOf(want) !== -1 || want.indexOf(text) !== -1,
    `${kind}文案应含「${label}」,实际「${text}」`,
  );
});

Then(/^应弹出一张含二维码的图片$/, async (world) => {
  const page = world.page;
  const data = await waitForData(page, (d) => d.bookSheet === true, '订座弹层打开', 8000);
  assert(data.bookQr, '订座弹层应配置二维码图片(venue.booking.qrImage)');
  await waitForSelector(page, '.fl-booksheet__qr', '订座二维码图片');
});

Then(/^二维码图片已配置可识别的跳转内容（扫码跳转美团由人工验证）$/, async (world) => {
  const data = await world.page.data();
  assert(typeof data.bookQr === 'string' && data.bookQr.length > 0, '二维码图片地址为空');
});

// ───────────────────────── 界面布局不变量 ─────────────────────────

Then(/^三个分类按钮应等宽等高、顶部对齐、互不重叠且内容居中$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  const mine = await mineEl(page);
  await assertRowLayout(mine, '.fl-heart-cat__btn', {
    count: 3,
    container: '.fl-heart-cat',
    centeredInner: 'text', // 捕捉真实踩过的坑:文案没有在按钮里居中
    label: '点赞分类按钮',
  });
});

Then(/^心动子导航四个选项应等宽不重叠$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  const subnavIds = ['heart-subnav-swipe', 'heart-subnav-discover', 'heart-subnav-match', 'heart-subnav-profile'];
  const els = await Promise.all(subnavIds.map((id) => page.$(`[data-testid="${id}"]`)));
  assert(
    els.every(Boolean),
    `心动子导航 tab 缺失：${subnavIds.filter((id, i) => !els[i]).join(', ') || '(none)'}`,
  );
  await assertRowLayout(els, { count: 4, label: '心动子导航' });
});

// 核心页面清单与就绪条件(移植自旧 run.js testSystemChromeSafeDisplay)。
const CHROME_PAGES = [
  { name: '欢迎页', route: '/pages/welcome/welcome', ready: (p) => waitForData(p, (d) => d.venue || d.error, '欢迎页加载') },
  { name: '发现页', route: '/pages/discover/discover', ready: (p) => waitForData(p, (d) => d.loading === false || d.venue || d.error, '发现页加载') },
  { name: '详情页', route: `/pages/detail/detail?id=${EVENT_ID}`, ready: (p) => waitForData(p, (d) => d.ev && d.venue, '详情页加载') },
  { name: '报名页', route: `/pages/register/register?id=${EVENT_ID}`, ready: (p) => waitForData(p, (d) => d.ev && d.venue, '报名页加载') },
  { name: '报名成功页', route: `/pages/success/success?id=${EVENT_ID}`, ready: (p) => waitForData(p, (d) => d.ev && d.venue, '报名成功页加载') },
  { name: '心动页', route: '/pages/heart/heart', ready: (p) => waitForData(p, (d) => d.loading === false, '心动页加载') },
  { name: '我的心动页', route: '/pages/my-heart/my-heart', ready: (p) => waitForMine(p, (d) => d.loading === false, '我的心动页加载') },
  { name: '管理页', route: '/pages/admin/admin', ready: (p) => waitForData(p, (d) => d.venue || (d.events || []).length > 0, '管理页加载') },
];

When(/^在带刘海与底部安全区的机型档案下逐屏检查核心页面$/, async (world) => {
  await world.ensureSeeded();
  world.vars.display = await installNotchedDisplayProfile(world.miniProgram);
});

Then(/^每个核心屏幕的可见元素都不与状态栏、胶囊或底部安全区重叠$/, async (world) => {
  const display = world.vars.display;
  assert(display, '缺少前置"机型档案"步骤');
  try {
    for (const spec of CHROME_PAGES) {
      const page = await relaunch(world.miniProgram, spec.route);
      await spec.ready(page);
      await assertPageAvoidsSystemChrome(page, display, spec.name);
    }
  } finally {
    // 撤销窗口指标 mock,避免泄漏到后续场景(尤其视觉快照)。
    await restoreDisplayProfile(world.miniProgram);
  }
});
