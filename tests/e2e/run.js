const assert = require('assert');
const { assertEnv, copyProject } = require('./project');
const {
  prepareVisualRun,
  captureVisualSnapshot,
  summarizeVisualResults,
} = require('./visual');
const {
  prepareDesignRun,
  captureDesignSnapshot,
} = require('./design-compare');
const {
  launch,
  relaunch,
  waitForRoute,
  tap,
  triggerTap,
  textOf,
  classOf,
  dataOf,
  waitForData,
  callCloudRaw,
  resetData,
  snapshot,
  autoConfirmModals,
  dumpState,
  helper,
  sleep,
  assertRowLayout,
} = require('./harness');
const {
  EVENT_ID,
  EVENT_TITLE,
  UPDATED_EVENT_TITLE,
  PAST_EVENTS,
  HEART,
  CURRENT_PROFILE,
} = require('./fixtures');
const { buildFlowCases } = require('./flows');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// 把 e2e 的「微信开发者工具」窗口移到一块空的专用显示器(WechatDevMonitor),让模拟器全程不被遮挡 →
// miniProgram.screenshot() 截图稳定(否则 DevTools 被最小化/遮蔽会截图超时 / Connection closed)。
//   snapshot:launch 前记录现有窗口(用于识别 e2e 新开的那个,绝不动你别的项目的窗口)
//   move-out:launch 后把"新出现的"窗口移到专屏  ·  move-back:结束后把它还原回原位置
// 实现:跨平台的 Python 脚本 tools/e2e-devtools-window.py(pywinctl,macOS/Windows 通用),
// 取代旧的 Hammerspoon 脚本。没装依赖 / 没有名为 WechatDevMonitor 的显示器时静默跳过,不影响测试;
// 用 E2E_DEVTOOLS_MONITOR=0 显式禁用。macOS 上移动别的 App 窗口需给运行测试的终端开「辅助功能」权限。
const DEVTOOLS_WINDOW_SCRIPT = path.resolve(__dirname, '../../tools/e2e-devtools-window.py');
function devtoolsPython() {
  if (process.env.E2E_DEVTOOLS_PYTHON) return process.env.E2E_DEVTOOLS_PYTHON;
  // 优先用项目本地虚拟环境(见 tools/requirements-e2e.txt),否则退回系统 python3。
  const venv = process.platform === 'win32'
    ? path.resolve(__dirname, '../../tools/.venv/Scripts/python.exe')
    : path.resolve(__dirname, '../../tools/.venv/bin/python');
  return fs.existsSync(venv) ? venv : (process.platform === 'win32' ? 'python' : 'python3');
}
function devtoolsWindow(cmd) {
  if (process.env.E2E_DEVTOOLS_MONITOR === '0') return;
  try {
    execFileSync(devtoolsPython(), [DEVTOOLS_WINDOW_SCRIPT, cmd], { stdio: 'ignore', timeout: 8000 });
  } catch (e) {}
}

const CASES = [
  { suite: 'events', name: '活动 CRUD', fn: testEventCrud },
  { suite: 'events', name: '收藏、报名与撤销', fn: testFavoriteAndRegistration },
  { suite: 'events', name: '过往活动页', fn: testPastEventsPage },
  { suite: 'events', name: '详情页取消报名', fn: testCancelRegistrationOnDetail },
  { suite: 'profile', name: '个人中心统计区', fn: testProfileMetricRenderingAndNavigation },
  { suite: 'heart', name: '心动资料 CRUD', fn: testHeartProfileCrud },
  { suite: 'heart', name: '个人中心心动入口显隐', fn: testProfileHeartLobbyVisibility },
  { suite: 'heart', name: '心动候选可见性', fn: testHeartCandidateVisibility },
  { suite: 'heart', name: '心动空 deck 收到资料更新后显示新卡', fn: testHeartRealtimeProfileUpdateRefillsEmptyDeck },
  { suite: 'heart', name: '心动未登录操作门禁', fn: testHeartLoginGateActions },
  { suite: 'heart', name: '喜欢、跳过、屏蔽与互相心动', fn: testHeartActions },
  { suite: 'heart', name: '管理员心动管理可见互相心动', fn: testAdminHeartMatches },
  { suite: 'heart', name: '通过子导航打开我的心动', fn: testHeartOpenMineViaSubnav },
  { suite: 'ui', name: '心动按钮行布局（等宽不重叠）', fn: testHeartLayoutInvariants },
  { suite: 'ui', name: 'UI 不被系统区域遮挡', fn: testSystemChromeSafeDisplay },
  { suite: 'visual', name: '视觉快照', fn: testVisualSnapshots },
  { suite: 'design', name: '设计基线对比', fn: testDesignSnapshots },
  // Navigation-flow suite: data-driven "在 X 屏，做 O 操作，应到达 Y 屏" cases,
  // generated from the design baseline transition graph (see tests/e2e/flows.js).
  ...buildFlowCases(),
];

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }
  if (options.list) {
    printCases();
    return;
  }
  const selected = selectCases(options);
  if (!selected.length) {
    throw new Error(`没有匹配的 E2E 用例。可用 suite: ${suiteNames().join(', ')}`);
  }

  const envId = assertEnv();
  const projectPath = copyProject();
  devtoolsWindow('snapshot');        // launch 前记录现有 DevTools 窗口(用于识别 e2e 新开的那个)
  const miniProgram = await launch(projectPath);
  attachDebugLogs(miniProgram);
  devtoolsWindow('move-out');        // 把 e2e 的 DevTools 窗口移到专用显示器(WechatDevMonitor)
  // 中文字体经 jsDelivr(loadFontFace 网络加载)异步就绪,这里等首次加载完成,
  // 否则视觉基线可能在字体加载前截图导致回退系统字体、基线抖动。仅首次等待,
  // 后续 case 共用同一已加载字体。可用 E2E_FONT_WARMUP_MS 调整(默认 8000)。
  await new Promise((resolve) => setTimeout(resolve, Number(process.env.E2E_FONT_WARMUP_MS) || 8000));
  try {
    console.log(`E2E cases: ${selected.map((c) => c.name).join(' / ')}`);
    for (const testCase of selected) {
      await runCase(testCase.name, () => testCase.fn(miniProgram, envId, options));
    }
  } catch (e) {
    console.error(await dumpState(miniProgram));
    throw e;
  } finally {
    await miniProgram.close();
    devtoolsWindow('move-back');       // e2e 结束:把 DevTools 窗口还原回原位置
  }
}

function attachDebugLogs(miniProgram) {
  if (!process.env.E2E_DEBUG_LOGS || !miniProgram || !miniProgram.on) return;
  miniProgram.on('console', (msg) => {
    console.log('[mp:console]', JSON.stringify(msg));
  });
  miniProgram.on('exception', (err) => {
    console.log('[mp:exception]', JSON.stringify(err));
  });
}

function parseArgs(args) {
  const options = { suites: [], cases: [], list: false, help: false, updateVisualBaseline: false };
  args.forEach((arg) => {
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--list') {
      options.list = true;
    } else if (arg.startsWith('--suite=')) {
      options.suites.push(...splitValues(arg.slice('--suite='.length)));
    } else if (arg.startsWith('--case=')) {
      options.cases.push(...splitValues(arg.slice('--case='.length)));
    } else if (arg === '--update-visual-baseline') {
      options.updateVisualBaseline = true;
    } else if (arg.trim()) {
      throw new Error(`未知 E2E 参数：${arg}`);
    }
  });
  options.suites = unique(options.suites.map(normalizeFilter));
  options.cases = unique(options.cases.map(normalizeFilter));
  return options;
}

function splitValues(value) {
  return String(value || '').split(',').map((v) => v.trim()).filter(Boolean);
}

function unique(values) {
  return Array.from(new Set(values));
}

function normalizeFilter(value) {
  return String(value || '').trim().toLowerCase();
}

function selectCases(options) {
  if (!options.suites.length && !options.cases.length) return CASES;
  return CASES.filter((testCase) => {
    const suiteOk = !options.suites.length || options.suites.includes(normalizeFilter(testCase.suite));
    const caseOk = !options.cases.length || options.cases.includes(normalizeFilter(testCase.name));
    return suiteOk && caseOk;
  });
}

function suiteNames() {
  return unique(CASES.map((testCase) => testCase.suite));
}

function printCases() {
  for (const suite of suiteNames()) {
    console.log(`${suite}:`);
    CASES.filter((testCase) => testCase.suite === suite).forEach((testCase) => {
      console.log(`  - ${testCase.name}`);
    });
  }
}

function printHelp() {
  console.log([
    'Usage:',
    '  npm run test:e2e',
    '  npm run test:e2e -- --suite=events',
    '  npm run test:e2e -- --suite=heart',
    '  npm run test:e2e -- --suite=visual',
    '  npm run test:e2e -- --case=管理员心动管理可见互相心动',
    '',
    'Options:',
    '  --suite=<name>[,<name>]  Run suites: ' + suiteNames().join(', '),
    '  --case=<name>[,<name>]   Run case names exactly as listed',
    '  --update-visual-baseline Update visual baseline images instead of comparing',
    '  --list                  Print suites and cases without launching DevTools',
  ].join('\n'));
}

async function eventIdsOnPage(page) {
  const rows = await page.$$('[data-testid="my-event-row"]');
  const ids = [];
  for (const row of rows) {
    ids.push(await row.attribute('data-event-id'));
  }
  return ids;
}

async function runCase(name, fn) {
  process.stdout.write(`\n- ${name}... `);
  await fn();
  console.log('ok');
}

async function waitForSelector(page, selector, label, timeout) {
  const deadline = Date.now() + (timeout || 8000);
  let el = null;
  while (Date.now() < deadline) {
    el = await page.$(selector);
    if (el) return el;
    await sleep(300);
  }
  throw new Error(`${label || selector} 等待超时`);
}

async function waitForText(page, selector, expected, label, timeout) {
  const deadline = Date.now() + (timeout || 8000);
  let last = '';
  while (Date.now() < deadline) {
    const el = await page.$(selector);
    if (el) {
      last = await el.text();
      if (last.indexOf(expected) !== -1) return last;
    }
    await sleep(300);
  }
  throw new Error(`${label || selector} 等待文本超时：期望 ${expected}，实际 ${last}`);
}

async function waitForOverlay(miniProgram, route, selector, label, timeout) {
  const host = await waitForRoute(miniProgram, '/pages/home/home', timeout);
  await waitForData(
    host,
    (d) => (d.overlayStack || []).some((item) => item.route === route),
    label || `${route} 弹层`,
    timeout,
  );
  return waitForSelector(host, selector, label || `${route} 弹层`, timeout);
}

async function changeCandidatePhotoBySwiper(page, index) {
  const photo = await waitForSelector(page, '[data-testid="candidate-photo-swiper"]', '候选详情照片 swiper');
  await photo.swipeTo(index);
}

// The 我的心动 UI now lives in the shared <heart-mine> component, so its data
// and buttons are read/tapped through the component element rather than the
// hosting page.
async function mineEl(page) {
  const el = (await page.$('[data-testid="heart-mine"]')) || (await page.$('heart-mine'));
  assert(el, '找不到 heart-mine 组件');
  return el;
}

async function mineData(page) {
  return (await mineEl(page)).data();
}

function hasProfileRow(data, key, value) {
  const sections = (data && data.me && data.me.profileSections) || [];
  return sections.some((section) => (section.rows || []).some((row) => (
    row.key === key && (value === undefined || row.value === value)
  )));
}

function profileOpenid(snap, profileId) {
  const profile = ((snap && snap.heartProfiles) || []).find((p) => p._id === profileId);
  return profile && profile._openid;
}

function hasLikeAttitude(snap, targetProfileId, fromOpenid) {
  const targetOpenid = profileOpenid(snap, targetProfileId);
  if (!targetOpenid) return false;
  return ((snap && snap.attitudes) || []).some((row) => (
    row.toOpenid === targetOpenid &&
    row.attitude === 'like' &&
    (!fromOpenid || row._openid === fromOpenid)
  ));
}

function hasBlockAttitude(snap, targetProfileId, fromOpenid) {
  const targetOpenid = profileOpenid(snap, targetProfileId);
  if (!targetOpenid) return false;
  return ((snap && snap.attitudes) || []).some((row) => (
    row.toOpenid === targetOpenid &&
    row.attitude === 'block' &&
    (!fromOpenid || row._openid === fromOpenid)
  ));
}

async function mineTap(page, selector) {
  const host = await mineEl(page);
  // Prefer scoping into the component; fall back to a page-wide match.
  const el = (await host.$(selector)) || (await page.$(selector));
  assert(el, `找不到元素：${selector}`);
  await el.tap();
  await sleep(400);
}

async function tapLeavingPage(page, selector) {
  try {
    await tap(page, selector);
  } catch (e) {
    if (String((e && e.message) || e).indexOf('page destroyed') !== -1) {
      await sleep(800);
      return;
    }
    throw e;
  }
}

async function waitForMine(page, predicate, label, timeout) {
  const deadline = Date.now() + (timeout || 8000);
  let last = null;
  while (Date.now() < deadline) {
    last = await mineData(page);
    if (predicate(last)) return last;
    await sleep(300);
  }
  throw new Error(`${label || '我的心动面板'} 等待超时：${JSON.stringify(last)}`);
}

async function waitForSnapshot(miniProgram, envId, predicate, label, timeout) {
  const deadline = Date.now() + (timeout || 10000);
  let last = null;
  while (Date.now() < deadline) {
    last = await snapshot(miniProgram, envId);
    if (predicate(last)) return last;
    await sleep(500);
  }
  throw new Error(`${label || '云端快照'} 等待超时：${JSON.stringify(last)}`);
}

async function signOutCurrentUser(miniProgram) {
  const loggedOut = await callCloudRaw(miniProgram, 'login', { action: 'logout' });
  assert.strictEqual(loggedOut && loggedOut.code, 0, '测试用户登出失败');
  await miniProgram.evaluate(() => new Promise((resolve) => {
    const app = getApp();
    if (!app || !app.bootstrap) {
      resolve(null);
      return;
    }
    Promise.resolve(app.bootstrap()).then(resolve).catch(resolve);
  }));
}

async function heartLoginSheetData(miniProgram) {
  return miniProgram.evaluate(() => {
    const pages = getCurrentPages();
    const page = pages[pages.length - 1];
    const heart = (page && page.selectComponent && page.selectComponent('#view-heart')) || page;
    const login = heart && heart.selectComponent && heart.selectComponent('#login');
    return login ? login.data : null;
  });
}

async function waitForHeartLoginSheet(miniProgram, open, label, timeout) {
  const deadline = Date.now() + (timeout || 8000);
  let last = null;
  while (Date.now() < deadline) {
    last = await heartLoginSheetData(miniProgram);
    if (last && last.open === open) return last;
    await sleep(300);
  }
  throw new Error(`${label || '登录弹层'} 等待超时：${JSON.stringify(last)}`);
}

async function completeHeartLogin(miniProgram, nickName) {
  const ok = await miniProgram.evaluate((name) => {
    const pages = getCurrentPages();
    const page = pages[pages.length - 1];
    const heart = (page && page.selectComponent && page.selectComponent('#view-heart')) || page;
    const login = heart && heart.selectComponent && heart.selectComponent('#login');
    if (!login) return false;
    login.setData({ nickName: name, avatarUrl: '' });
    login.confirm();
    return true;
  }, nickName || 'E2E Login');
  assert.strictEqual(ok, true, '找不到 Heart Lobby 登录弹层');
}

async function testEventCrud(miniProgram, envId) {
  await resetData(miniProgram, envId);
  let page = await relaunch(miniProgram, '/pages/admin-edit/admin-edit');
  await page.setData({
    form: {
      title: 'E2E CRUD Draft',
      subtitle: '自动化创建活动',
      blurb: '这是通过管理编辑页创建的测试活动。',
      room: 'T001',
      date: '2026-08-01',
      startTime: '19:30',
      endTime: '21:30',
      category: '测试',
      tags: ['测试'],
      schedule: [],
      cover: '/images/e2e_event_open_night.jpg',
    },
    tagsText: '测试 自动化',
    capacity: 9,
    priceMode: 'paid',
    amount: '66',
  });
  await tap(page, '[data-testid="admin-event-publish"]');
  await sleep(1500);

  let snap = await snapshot(miniProgram, envId);
  const created = snap.events.find((ev) => ev.title === 'E2E CRUD Draft');
  assert(created, '新建活动没有写入数据库');
  assert.strictEqual(created.status, 'published');

  page = await relaunch(miniProgram, '/pages/discover/discover');
  let data = await waitForData(page, (d) => (d.visible || []).some((ev) => ev.title === 'E2E CRUD Draft'), '发现页新建活动');
  assert((data.visible || []).some((ev) => ev.title === 'E2E CRUD Draft'), '发现页没有显示新建活动');

  page = await relaunch(miniProgram, `/pages/admin-edit/admin-edit?id=${created._id}`);
  await page.setData({
    'form.title': UPDATED_EVENT_TITLE,
    capacity: 11,
    priceMode: 'paid',
    amount: '77',
  });
  await tap(page, '[data-testid="admin-event-publish"]');
  await sleep(1500);

  page = await relaunch(miniProgram, `/pages/detail/detail?id=${created._id}`);
  data = await waitForData(page, (d) => d.ev && d.ev.title === UPDATED_EVENT_TITLE, '详情页更新后的活动');
  assert.strictEqual(data.ev.title, UPDATED_EVENT_TITLE);
  assert.strictEqual(data.ev.capacity, 11);
  assert.strictEqual(data.ev.price, '¥ 77');

  page = await relaunch(miniProgram, `/pages/admin-edit/admin-edit?id=${created._id}`);
  await autoConfirmModals(miniProgram);
  await tap(page, '[data-testid="admin-event-delete"]');
  await sleep(1000);
  snap = await snapshot(miniProgram, envId);
  assert(!snap.events.some((ev) => ev._id === created._id), '删除活动后数据库仍然存在');
}

async function testFavoriteAndRegistration(miniProgram, envId) {
  await resetData(miniProgram, envId);

  let page = await relaunch(miniProgram, `/pages/detail/detail?id=${EVENT_ID}`);
  await waitForData(page, (d) => d.ev && d.ev.id === EVENT_ID, '详情页测试活动');
  await tap(page, '[data-testid="detail-favorite-button"]');
  let data = await waitForData(page, (d) => d.isFav === true, '详情页收藏状态');
  assert.strictEqual(data.isFav, true, '详情页收藏状态没有点亮');
  let cls = await classOf(page, '[data-testid="detail-favorite-button"]');
  assert(cls.indexOf('fl-fav-btn--on') >= 0, '收藏按钮样式没有变为已收藏');
  let snap = await snapshot(miniProgram, envId);
  assert(snap.currentUser.favorites.includes(EVENT_ID), 'favoriteList 没有包含测试活动');

  // The favorited (and upcoming) event surfaces in the combined incoming events list.
  page = await relaunch(miniProgram, '/pages/my-events/my-events?view=upcoming');
  data = await waitForData(page, (d) => (d.events || []).some((ev) => ev.id === EVENT_ID), '即将到来页（收藏）');
  assert((data.events || []).some((ev) => ev.id === EVENT_ID), '即将到来页没有显示收藏活动');

  page = await relaunch(miniProgram, `/pages/detail/detail?id=${EVENT_ID}`);
  await waitForData(page, (d) => d.ev && d.ev.id === EVENT_ID && d.isFav === true, '详情页已收藏活动');
  await tap(page, '[data-testid="detail-favorite-button"]');
  data = await waitForData(page, (d) => d.isFav === false, '详情页取消收藏状态');
  assert.strictEqual(data.isFav, false, '取消收藏后详情页仍显示已收藏');
  snap = await snapshot(miniProgram, envId);
  assert(!snap.currentUser.favorites.includes(EVENT_ID), '取消收藏后 favoriteList 仍包含测试活动');

  await tap(page, '[data-testid="detail-register-button"]');
  await sleep(800);
  let current = await miniProgram.currentPage();
  await waitForData(current, (d) => d.ev && d.venue, '报名确认页');
  assert(await current.$('[data-testid="register-confirm-button"]'), '报名确认按钮没有渲染');
  await tap(current, '[data-testid="register-confirm-button"]');
  current = await waitForRoute(miniProgram, '/pages/success/success', 15000);
  data = await waitForData(current, (d) => d.ev && d.ev.id === EVENT_ID, '报名成功页');
  assert(data.ev && data.ev.id === EVENT_ID, '报名成功页没有显示测试活动');

  page = await relaunch(miniProgram, `/pages/detail/detail?id=${EVENT_ID}`);
  data = await waitForData(page, (d) => d.ev && d.ev.registered === true, '详情页已报名状态');
  assert.strictEqual(data.ev.registered, true, '详情页没有显示已报名');
  snap = await snapshot(miniProgram, envId);
  assert(snap.registrations.some((r) => r.eventId === EVENT_ID && r.status === 'active'), '数据库没有 active 报名记录');

  page = await relaunch(miniProgram, '/pages/my-events/my-events?view=upcoming');
  data = await waitForData(page, (d) => (d.events || []).some((ev) => ev.id === EVENT_ID), '即将到来页');
  assert((data.events || []).some((ev) => ev.id === EVENT_ID), '即将到来页没有测试活动');
  assert.strictEqual(await page.$('[data-testid="my-event-cancel"]'), null, '即将到来页不应直接显示取消报名按钮');
  await tap(page, '[data-testid="event-card"]');
  page = await waitForRoute(miniProgram, `/pages/detail/detail?id=${EVENT_ID}`);
  data = await waitForData(page, (d) => d.ev && d.ev.id === EVENT_ID && d.ev.registered === true, '从即将到来页进入已报名详情页');
  assert.strictEqual(data.ev.registered, true, '即将到来页点入详情后没有显示已报名');
  await autoConfirmModals(miniProgram);
  await tap(page, '[data-testid="detail-cancel-button"]');
  current = await waitForRoute(miniProgram, '/pages/success/success', 15000);
  data = await waitForData(current, (d) => d.ev && d.ev.id === EVENT_ID && d.cancelled === true, '取消报名成功页');
  assert.strictEqual(data.cancelled, true, '详情页取消报名后没有进入取消成功页');
  page = await relaunch(miniProgram, '/pages/my-events/my-events?view=upcoming');
  data = await waitForData(page, (d) => !(d.events || []).some((ev) => ev.id === EVENT_ID), '取消报名后的即将到来页');
  assert(!(data.events || []).some((ev) => ev.id === EVENT_ID), '取消报名后即将到来页仍有测试活动');
  snap = await snapshot(miniProgram, envId);
  const event = snap.events.find((ev) => ev._id === EVENT_ID);
  assert.strictEqual(event.going, 2, '取消报名后 going 没有回退');
}

// Redesign: profile dropped all Heart-Lobby UI (no 心动的 Lobby stat group / mutual
// metric / heart account row) and the events stats now render as fl-pf-stat cells
// (.fl-pf-stat__en / .fl-pf-stat__zh) instead of the old fl-metric markup. The
// profile component no longer exposes heartProfileChecked / hasHeartProfile /
// matchCount data. So this only covers the two events metrics + their navigation.
async function testProfileMetricRenderingAndNavigation(miniProgram, envId) {
  await resetData(miniProgram, envId, { currentProfile: true, pastEvents: true });

  let page = await relaunch(miniProgram, '/pages/profile/profile');
  let data = await waitForData(
    page,
    (d) => d.loggedIn === true && d.statsLoading === false,
    '个人中心统计区加载',
  );
  assert.strictEqual(data.user.upcoming, 0, '个人中心即将到来数量应为 0');
  assert.strictEqual(data.user.past, 3, '个人中心过往活动数量应为 3');

  const incomingLabel = await textOf(page, '[data-testid="profile-my-events"] .fl-pf-stat__en');
  assert.strictEqual(incomingLabel.trim().toLowerCase(), 'incoming', '即将到来卡片缺少 Incoming 文案');
  const incomingSub = await textOf(page, '[data-testid="profile-my-events"] .fl-pf-stat__zh');
  assert.strictEqual(incomingSub.trim(), '即将到来', '即将到来卡片缺少中文文案');
  const pastLabel = await textOf(page, '[data-testid="profile-past-events"] .fl-pf-stat__en');
  assert.strictEqual(pastLabel.trim().toLowerCase(), 'past', '过往活动卡片缺少 Past 文案');
  const pastSub = await textOf(page, '[data-testid="profile-past-events"] .fl-pf-stat__zh');
  assert.strictEqual(pastSub.trim(), '过往活动', '过往活动卡片缺少中文文案');
  // Heart-Lobby stat group/metric was removed from the profile view entirely.
  assert.strictEqual(await page.$('[data-testid="profile-heart-metric-group"]'), null, '个人中心不应再显示心动统计分组');
  assert.strictEqual(await page.$('[data-testid="profile-heart-metric"]'), null, '个人中心不应再显示互相心动卡片');

  await tap(page, '[data-testid="profile-my-events"]');
  page = await waitForOverlay(miniProgram, 'pages/my-events/my-events', 'overlay-my-events', '点击即将到来后的活动弹层');
  data = await waitForData(page, (d) => d.view === 'upcoming' && d.loading === false, '点击即将到来后进入页面');
  assert.strictEqual(data.view, 'upcoming', '点击即将到来没有进入 upcoming 视图');

  page = await relaunch(miniProgram, '/pages/profile/profile');
  await waitForData(page, (d) => d.loggedIn === true && d.statsLoading === false, '个人中心重新加载');
  await tap(page, '[data-testid="profile-past-events"]');
  page = await waitForOverlay(miniProgram, 'pages/my-events/my-events', 'overlay-my-events', '点击过往活动后的活动弹层');
  data = await waitForData(page, (d) => d.view === 'past' && d.loading === false, '点击过往活动后进入页面');
  assert.strictEqual(data.view, 'past', '点击过往活动没有进入 past 视图');
}

async function testPastEventsPage(miniProgram, envId) {
  await resetData(miniProgram, envId, { pastEvents: true });

  const page = await relaunch(miniProgram, '/pages/my-events/my-events?view=past');
  const data = await waitForData(page, (d) => d.view === 'past' && d.loading === false && (d.events || []).length === 3, '过往活动页加载');
  const ids = (data.events || []).map((ev) => ev.id);
  assert(ids.includes(PAST_EVENTS.registeredOnly), '过往活动页缺少已报名的 completed 活动');
  assert(ids.includes(PAST_EVENTS.favoriteOnly), '过往活动页缺少已收藏未报名的 completed 活动');
  assert(ids.includes(PAST_EVENTS.registeredAndFavorite), '过往活动页缺少已收藏且已报名的 completed 活动');
  assert(!ids.includes(EVENT_ID), '过往活动页不应显示未结束的主测试活动');

  const registeredOnly = data.events.find((ev) => ev.id === PAST_EVENTS.registeredOnly);
  const favoriteOnly = data.events.find((ev) => ev.id === PAST_EVENTS.favoriteOnly);
  const both = data.events.find((ev) => ev.id === PAST_EVENTS.registeredAndFavorite);
  assert.strictEqual(registeredOnly.registered, true, '已报名 completed 活动没有 registered 标记');
  assert.strictEqual(registeredOnly.isFav, false, '仅已报名 completed 活动不应有 isFav 标记');
  assert.strictEqual(favoriteOnly.registered, false, '仅收藏 completed 活动不应有 registered 标记');
  assert.strictEqual(favoriteOnly.isFav, true, '仅收藏 completed 活动没有 isFav 标记');
  assert.strictEqual(both.registered, true, '已收藏且已报名 completed 活动没有 registered 标记');
  assert.strictEqual(both.isFav, true, '已收藏且已报名 completed 活动没有 isFav 标记');

  const rowIds = await eventIdsOnPage(page);
  assert(rowIds.includes(PAST_EVENTS.registeredOnly), '过往活动页未渲染已报名 completed 活动卡片');
  assert(rowIds.includes(PAST_EVENTS.favoriteOnly), '过往活动页未渲染仅收藏 completed 活动卡片');
  assert(rowIds.includes(PAST_EVENTS.registeredAndFavorite), '过往活动页未渲染收藏且报名 completed 活动卡片');
  assert.strictEqual(await page.$('[data-testid="my-event-cancel"]'), null, '过往活动页不应显示取消报名按钮');
}

// Cancelling from the event detail page: a registered event shows a 取消报名
// button that confirms via a modal and then lands on the 取消成功 page.
async function testCancelRegistrationOnDetail(miniProgram, envId) {
  await resetData(miniProgram, envId);

  // Sign up for the seeded event so the detail page has something to cancel.
  let page = await relaunch(miniProgram, `/pages/detail/detail?id=${EVENT_ID}`);
  await waitForData(page, (d) => d.ev && d.ev.id === EVENT_ID, '详情页测试活动');
  await tap(page, '[data-testid="detail-register-button"]');
  await sleep(800);
  let current = await miniProgram.currentPage();
  await waitForData(current, (d) => d.ev && d.venue, '报名确认页');
  assert(await current.$('[data-testid="register-confirm-button"]'), '报名确认按钮没有渲染');
  await tap(current, '[data-testid="register-confirm-button"]');
  current = await waitForRoute(miniProgram, '/pages/success/success', 15000);
  await waitForData(current, (d) => d.ev && d.ev.id === EVENT_ID, '报名成功页');

  // Re-open detail: it now offers 取消报名 instead of 立即报名.
  page = await relaunch(miniProgram, `/pages/detail/detail?id=${EVENT_ID}`);
  let data = await waitForData(page, (d) => d.ev && d.ev.registered === true, '详情页已报名状态');
  assert.strictEqual(data.ev.registered, true, '详情页没有显示已报名');
  assert(await page.$('[data-testid="detail-cancel-button"]'), '已报名详情页没有显示取消报名按钮');
  let snap = await snapshot(miniProgram, envId);
  assert(snap.registrations.some((r) => r.eventId === EVENT_ID && r.status === 'active'), '取消前数据库缺少 active 报名记录');

  // 取消报名 → 确认弹窗（自动确认）→ 取消成功页。
  await autoConfirmModals(miniProgram);
  await tap(page, '[data-testid="detail-cancel-button"]');
  current = await waitForRoute(miniProgram, '/pages/success/success', 15000);
  data = await waitForData(current, (d) => d.ev && d.ev.id === EVENT_ID && d.cancelled === true, '取消成功页');
  assert.strictEqual(data.cancelled, true, '取消报名没有进入取消成功页');
  assert(await current.$('[data-testid="register-cancel-page"]'), '没有渲染取消成功页');
  assert(await current.$('[data-testid="register-cancel-stamp"]'), '取消成功页缺少取消成功印章');

  // 数据库：报名置为 cancelled，名额回退到种子值 going=2。
  snap = await snapshot(miniProgram, envId);
  assert(!snap.registrations.some((r) => r.eventId === EVENT_ID && r.status === 'active'), '取消后数据库仍有 active 报名记录');
  const event = snap.events.find((ev) => ev._id === EVENT_ID);
  assert.strictEqual(event.going, 2, '取消报名后 going 没有回退');

  // 详情页恢复未报名态：重新显示立即报名按钮。
  page = await relaunch(miniProgram, `/pages/detail/detail?id=${EVENT_ID}`);
  data = await waitForData(page, (d) => d.ev && d.ev.registered === false, '取消后详情页未报名状态');
  assert.strictEqual(data.ev.registered, false, '取消后详情页仍显示已报名');
  assert(await page.$('[data-testid="detail-register-button"]'), '取消后详情页没有恢复立即报名按钮');
}

async function testHeartProfileCrud(miniProgram, envId) {
  await resetData(miniProgram, envId);
  let page = await relaunch(miniProgram, '/pages/my-heart/my-heart');
  let data = await waitForMine(page, (d) => d.loading === false && d.hasProfile === false, '无心动资料状态');
  assert.strictEqual(data.hasProfile, false, '重置后不应存在当前用户心动资料');
  await mineTap(page, '[data-testid="heart-profile-create"]');
  await sleep(800);

  page = await miniProgram.currentPage();
  await page.setData({ form: CURRENT_PROFILE, seeking: [] });
  await tap(page, '[data-testid="heart-profile-save"]');
  await sleep(1000);

  page = await relaunch(miniProgram, '/pages/my-heart/my-heart');
  data = await waitForMine(page, (d) => d.hasProfile === true && d.me, '创建后的心动资料');
  assert.strictEqual(data.hasProfile, true, '创建资料后我的心动页没有资料');
  assert.strictEqual(data.me.displayName, HEART.currentName);

  await mineTap(page, '[data-testid="heart-profile-edit"]');
  await sleep(800);
  page = await miniProgram.currentPage();
  await page.setData({
    'form.displayName': HEART.editedName,
    'form.city': '杭州 - 西湖',
    'form.industry': '自媒体',
    'form.jobTitle': '测试导演',
    'form.privacy.hideDistrict': true,
  });
  await tap(page, '[data-testid="heart-profile-save"]');
  await sleep(1000);

  page = await relaunch(miniProgram, '/pages/my-heart/my-heart');
  data = await waitForMine(page, (d) => d.me && d.me.displayName === HEART.editedName, '编辑后的心动资料');
  assert.strictEqual(data.me.displayName, HEART.editedName);
  assert.strictEqual(data.me.city, '杭州');
  assert.strictEqual(data.me.displayCity, '杭州');
  assert.strictEqual(data.me.occupation, '自媒体 · 测试导演');

  await autoConfirmModals(miniProgram);
  await mineTap(page, '[data-testid="heart-profile-delete"]');
  await sleep(1200);
  data = await waitForMine(page, (d) => d.loading === false && d.hasProfile === false, '删除后的无心动资料状态');
  assert.strictEqual(data.hasProfile, false, '删除资料后仍显示个人资料');
}

// Redesign: the profile view no longer surfaces ANY Heart-Lobby entry (the 心动的
// Lobby stat group, the互相心动 metric and the heart account list row were all
// removed, along with goHeart). The Heart panel is reached only via the Heart
// sub-nav now. This formerly-"心动入口显隐" test is repurposed to assert the heart
// entry is absent regardless of whether the current user has a heart profile.
async function testProfileHeartLobbyVisibility(miniProgram, envId) {
  await resetData(miniProgram, envId);

  let page = await relaunch(miniProgram, '/pages/profile/profile');
  await waitForData(
    page,
    (d) => d.loggedIn === true && d.statsLoading === false,
    '个人中心无心动资料状态',
  );
  assert.strictEqual(await page.$('[data-testid="profile-heart-metric-group"]'), null, '个人中心不应再显示顶部心动统计卡');
  assert.strictEqual(await page.$('[data-testid="profile-heart-metric"]'), null, '个人中心不应再显示互相心动卡片');
  assert.strictEqual(await page.$('[data-testid="profile-heart-list-row"]'), null, '个人中心账户列表不应再显示心动入口');

  // Even with a heart profile (and an incoming like), the profile view must stay
  // free of any Heart-Lobby surface.
  await resetData(miniProgram, envId, { currentProfile: true, incomingLike: true });

  page = await relaunch(miniProgram, '/pages/profile/profile');
  await waitForData(
    page,
    (d) => d.loggedIn === true && d.statsLoading === false,
    '个人中心有心动资料状态',
  );
  assert.strictEqual(await page.$('[data-testid="profile-heart-metric-group"]'), null, '有心动资料时个人中心仍不应显示心动统计卡');
  assert.strictEqual(await page.$('[data-testid="profile-heart-metric"]'), null, '有心动资料时个人中心仍不应显示互相心动卡片');
  assert.strictEqual(await page.$('[data-testid="profile-heart-list-row"]'), null, '有心动资料时个人中心账户列表仍不应显示心动入口');
}

async function readHeartDeckIds(miniProgram) {
  // The heart deck now lives on the #view-heart component inside the host page,
  // not on the page itself.
  return miniProgram.evaluate(() => {
    const pages = getCurrentPages();
    const page = pages[pages.length - 1];
    const heart = (page && page.selectComponent && page.selectComponent('#view-heart')) || page;
    const sessionState = heart && heart._session && heart._session.getDebugState
      ? heart._session.getDebugState()
      : {};
    return {
      currentId: heart && heart.data && heart.data.current && (heart.data.current.id || heart.data.current._id),
      deckIds: ((sessionState && sessionState.deck) || []).map((p) => p.id || p._id),
    };
  });
}

async function waitForHeartWatchReady(miniProgram, timeout) {
  const deadline = Date.now() + (timeout || 8000);
  let last = null;
  while (Date.now() < deadline) {
    last = await readHeartWatchState(miniProgram);
    if (last && last.hasWatcher && last.ready && last.active) return last;
    await sleep(300);
  }
  throw new Error(`心动资料 watch 未就绪：${JSON.stringify(last)}`);
}

async function readHeartWatchState(miniProgram) {
  return miniProgram.evaluate(() => {
    const pages = getCurrentPages();
    const page = pages[pages.length - 1];
    const heart = (page && page.selectComponent && page.selectComponent('#view-heart')) || page;
    const sessionState = heart && heart._session && heart._session.getDebugState
      ? heart._session.getDebugState()
      : {};
    return {
      hasWatcher: !!sessionState.heartProfileWatcher,
      ready: !!sessionState.heartProfileWatchReady,
      active: !!sessionState.active,
      changeCount: sessionState.heartProfileWatchChangeCount || 0,
      refreshCount: sessionState.heartProfileWatchRefreshCount || 0,
      loading: !!(heart && heart.data && heart.data.loading),
      empty: !!(heart && heart.data && heart.data.empty),
      currentId: heart && heart.data && heart.data.current && (heart.data.current.id || heart.data.current._id),
    };
  });
}

async function waitForHeartWatchChange(miniProgram, minChangeCount, timeout) {
  const deadline = Date.now() + (timeout || 10000);
  let last = null;
  while (Date.now() < deadline) {
    last = await readHeartWatchState(miniProgram);
    if (last && last.changeCount >= minChangeCount) return last;
    await sleep(300);
  }
  throw new Error(`心动资料 watch 没收到更新：${JSON.stringify(last)}`);
}

async function testHeartCandidateVisibility(miniProgram, envId) {
  await resetData(miniProgram, envId, { currentProfile: true, userRole: 'user' });

  let page = await relaunch(miniProgram, '/pages/heart/heart');
  await waitForData(page, (d) => d.loading === false, '心动候选加载');
  const visible = await readHeartDeckIds(miniProgram);
  const ids = visible.deckIds || [];

  assert(ids.includes(HEART.skipTargetId), '符合双向性别偏好的候选没有出现在心动 deck');
  assert(ids.includes(HEART.likeTargetId), '第二个符合双向性别偏好的候选没有出现在心动 deck');
  assert(ids.includes(HEART.mutualTargetId), '互相心动候选没有出现在心动 deck');
  assert(!ids.includes(HEART.genderMismatchTargetId), '当前用户不感兴趣的性别不应出现在心动 deck');
  assert(!ids.includes(HEART.seekingMismatchTargetId), '对当前用户性别不感兴趣的候选不应出现在心动 deck');
  assert(!ids.includes(HEART.hiddenTargetId), '隐藏资料不应出现在心动 deck');
  assert(!ids.includes(HEART.draftTargetId), '草稿资料不应出现在心动 deck');

  const blocked = await callCloudRaw(miniProgram, 'heartProfile', {
    action: 'get',
    id: HEART.seekingMismatchTargetId,
  });
  assert.strictEqual(blocked && blocked.code, 403, '普通用户不应能读取不符合双向性别偏好的候选详情');
}

async function testHeartRealtimeProfileUpdateRefillsEmptyDeck(miniProgram, envId) {
  await resetData(miniProgram, envId, { currentProfile: true, userRole: 'user' });
  await helper(miniProgram, envId, 'markMyProfilesSeen', {
    profileIds: [HEART.skipTargetId, HEART.likeTargetId, HEART.mutualTargetId],
  });

  const page = await relaunch(miniProgram, '/pages/heart/heart');
  await waitForData(
    page,
    (d) => d.loading === false && d.needsProfile === false && d.empty === true && !d.current,
    '已划完所有可见心动候选',
  );
  const before = await readHeartDeckIds(miniProgram);
  assert.strictEqual((before.deckIds || []).length, 0, '准备空 deck 失败，仍有可划候选');
  await waitForHeartWatchReady(miniProgram);
  await miniProgram.evaluate(() => {
    const pages = getCurrentPages();
    const host = pages[pages.length - 1];
    const heart = host && host.selectComponent && host.selectComponent('#view-heart');
    if (heart && heart.stopEmptyDeckRefresh) heart.stopEmptyDeckRefresh();
  });

  await helper(miniProgram, envId, 'updateHeartProfile', {
    profileId: HEART.seekingMismatchTargetId,
    patch: {
      seekingGenders: ['male'],
      displayName: 'E2E Realtime Target',
      tagline: '资料更新后进入当前划卡窗口。',
    },
  });
  const snap = await snapshot(miniProgram, envId);
  const updated = (snap.heartProfiles || []).find((p) => p._id === HEART.seekingMismatchTargetId);
  assert(updated, '更新资料后云端快照里找不到目标资料');
  assert.strictEqual(updated.displayName, 'E2E Realtime Target', '测试 helper 没有更新目标资料昵称');
  assert.deepStrictEqual(updated.seekingGenders, ['male'], '测试 helper 没有更新目标资料择偶标准');
  await waitForHeartWatchChange(miniProgram, 2, 10000);

  const data = await waitForData(
    page,
    (d) => d.loading === false && d.current && (d.current.id || d.current._id) === HEART.seekingMismatchTargetId,
    '收到心动资料更新后刷新出新候选',
    10000,
  );
  assert.strictEqual(data.empty, false, '收到资料更新后页面仍停在空 deck');
  assert.strictEqual(data.current.displayName, 'E2E Realtime Target', '新出现的卡片不是更新后的资料');
}

async function testHeartLoginGateActions(miniProgram, envId) {
  await resetData(miniProgram, envId, { currentProfile: true, userRole: 'user' });
  await signOutCurrentUser(miniProgram);

  let page = await relaunch(miniProgram, '/pages/heart/heart');
  let data = await waitForData(
    page,
    (d) => d.loading === false && d.needsProfile === false && d.current,
    '未登录有资料用户心动 deck 加载',
  );
  assert.strictEqual(data.needsProfile, false, '未登录用户进入心动页不应直接显示创建资料提示');
  const likeTargetId = data.current.id || data.current._id;
  await tap(page, '[data-testid="heart-like-button"]');
  await waitForHeartLoginSheet(miniProgram, true, '点击喜欢后登录弹层打开');
  await completeHeartLogin(miniProgram, 'E2E Gate Login');
  await waitForHeartLoginSheet(miniProgram, false, '点击喜欢后登录弹层关闭');
  let snap = await waitForSnapshot(
    miniProgram,
    envId,
    (s) => hasLikeAttitude(s, likeTargetId),
    '登录后已有资料继续执行喜欢动作',
  );
  assert(hasLikeAttitude(snap, likeTargetId), '登录后已有资料时没有继续执行喜欢动作');

  await resetData(miniProgram, envId, { userRole: 'user' });
  await signOutCurrentUser(miniProgram);
  page = await relaunch(miniProgram, '/pages/heart/heart');
  data = await waitForData(
    page,
    (d) => d.loading === false && d.needsProfile === false && d.current,
    '未登录无资料用户心动 deck 加载',
  );
  const blockedLikeTargetId = data.current.id || data.current._id;
  await tap(page, '[data-testid="heart-like-button"]');
  await waitForHeartLoginSheet(miniProgram, true, '无资料用户点击喜欢后登录弹层打开');
  await completeHeartLogin(miniProgram, 'E2E Needs Profile');
  await waitForData(page, (d) => d.loading === false && d.needsProfile === true, '登录后无资料提示创建资料');
  snap = await snapshot(miniProgram, envId);
  assert(
    !hasLikeAttitude(snap, blockedLikeTargetId, snap.openid),
    '登录后无资料时不应写入喜欢记录',
  );

  // Redesign: the old swipe-up "我的心动" sheet (and its heart-mine-handle login
  // gate + d.sheetOpen state) was removed. The mine panel now opens via the Heart
  // sub-nav, which routes to /pages/my-heart/my-heart unconditionally (the panel
  // itself renders a signed-out state rather than forcing a login sheet). So the
  // former third block — asserting an unauthenticated mine-open is login-gated — no
  // longer has a UI surface to exercise and has been dropped. The like-action login
  // gate above still fully covers this test's intent.
}

async function testHeartActions(miniProgram, envId) {
  await resetData(miniProgram, envId, { currentProfile: true, incomingLike: true });

  let page = await relaunch(miniProgram, '/pages/heart/heart');
  await waitForData(page, (d) => d.loading === false && d.current, '跳过前心动 deck 加载');
  // Redesign: tapping the full-bleed card no longer opens the candidate page (a
  // tap now pages through the card photos; only the center expand button opens the
  // in-deck fullscreen detail). So "skip advances the deck" is exercised through
  // the deck's own skip button (heart-skip-x-button). We still position the deck to
  // a deterministic target via the session debug seam.
  const positioned = await miniProgram.evaluate((targetId) => {
    const pages = getCurrentPages();
    const host = pages[pages.length - 1];
    const heart = host && host.selectComponent && host.selectComponent('#view-heart');
    const state = heart && heart._session && heart._session.getDebugState
      ? heart._session.getDebugState()
      : null;
    const deck = (state && state.deck) || [];
    const idx = deck.findIndex((item) => String(item.id || item._id) === String(targetId));
    if (!heart || !state || idx < 0) return null;
    state.idx = idx;
    const current = deck[idx];
    const next = deck[(idx + 1) % deck.length] || null;
    heart.setData({
      current,
      empty: false,
      needsProfile: false,
      seekLabel: (current.seekingGenders || []).map((value) => (
        value === 'male' ? '男' : (value === 'female' ? '女' : value)
      )).join(' · '),
    });
    return {
      currentId: current.id || current._id,
      nextId: next && (next.id || next._id),
    };
  }, HEART.skipTargetId);
  assert(positioned && positioned.currentId === HEART.skipTargetId, '没有把 Heart deck 定位到跳过目标');
  assert(positioned.nextId, '跳过目标后没有下一张候选');
  await tap(page, '[data-testid="heart-skip-x-button"]');
  await sleep(1000);
  let snap = await snapshot(miniProgram, envId);
  assert(!hasLikeAttitude(snap, HEART.skipTargetId), '跳过不应写入 like 态度');
  const afterSkip = await readHeartDeckIds(miniProgram);
  assert.strictEqual(afterSkip.currentId, positioned.nextId, '跳过没有推进 Heart deck 当前卡');

  // The candidate page is now reached from the match / 赞过谁 lists (and the match
  // takeover), not from the deck — relaunch it directly to verify its photo swiper.
  page = await relaunch(miniProgram, `/pages/candidate/candidate?id=${HEART.skipTargetId}`);
  let data = await waitForData(
    page,
    (d) => d.c && d.c.hasMultiplePhotos && d.c.photoIndex === 0,
    '候选详情多照片加载',
  );
  const secondPhoto = data.c.photoItems[1];
  await changeCandidatePhotoBySwiper(page, 1);
  data = await waitForData(
    page,
    (d) => d.c && d.c.photoIndex === 1 && d.c.photo === secondPhoto,
    '候选详情照片 swiper 切换',
  );
  assert.strictEqual(data.c.photo, secondPhoto, '候选详情 swiper 切换后没有显示第二张照片');

  // Redesign: block on the candidate page now goes through a confirm dialog —
  // candidate-block-button opens candidate-block-dialog, then candidate-block-confirm
  // commits and navigates away.
  page = await relaunch(miniProgram, `/pages/candidate/candidate?id=${HEART.skipTargetId}`);
  await tap(page, '[data-testid="candidate-block-button"]');
  await waitForSelector(page, '[data-testid="candidate-block-dialog"]', '候选屏蔽确认弹窗');
  await tapLeavingPage(page, '[data-testid="candidate-block-confirm"]');
  snap = await waitForSnapshot(
    miniProgram,
    envId,
    (s) => hasBlockAttitude(s, HEART.skipTargetId),
    '详情页屏蔽写入 block 记录',
  );
  assert(hasBlockAttitude(snap, HEART.skipTargetId), '屏蔽没有写入 block attitude');

  page = await relaunch(miniProgram, `/pages/candidate/candidate?id=${HEART.likeTargetId}`);
  await tapLeavingPage(page, '[data-testid="candidate-like-button"]');
  await sleep(1000);
  snap = await snapshot(miniProgram, envId);
  assert(hasLikeAttitude(snap, HEART.likeTargetId), '喜欢没有写入 like 态度');
  assert(!snap.attitudes.some((row) => row.action || row.status || row.fromProfileId || row.toProfileId), 'attitude 记录不应保存 action/status/profile id');

  await helper(miniProgram, envId, 'clearMyLike', { targetProfileId: HEART.mutualTargetId });
  page = await relaunch(miniProgram, '/pages/heart/heart');
  snap = await snapshot(miniProgram, envId);
  const mutual = snap.heartProfiles.find((p) => p._id === HEART.mutualTargetId);
  assert(mutual, '缺少互相心动候选资料');
  await page.setData({
    current: Object.assign({}, mutual, { id: mutual._id, photo: mutual.photos[0] }),
    next: null,
    empty: false,
    loading: false,
  });
  await tap(page, '[data-testid="heart-like-button"]');
  await sleep(1200);
  data = await dataOf(page);
  assert.strictEqual(data.hasMatch, true, '互相心动后页面没有显示匹配提示');
  // Redesign: the match celebration is a full-screen takeover (heart-match-banner)
  // with detail / continue actions.
  assert(await page.$('[data-testid="heart-match-banner"]'), '互相心动后没有显示全屏 Match 庆祝层');

  // Redesign: the results view now has three flat categories (收到点赞 / 我的 Match /
  // 赞过谁) switched via heart-cat-* buttons — the old single heart-results-tab is
  // gone. Select 我的 Match (heart-cat-match) to read the mutual list.
  page = await relaunch(miniProgram, '/pages/my-heart/my-heart?tab=results');
  await mineTap(page, '[data-testid="heart-cat-match"]');
  data = await waitForMine(page, (d) => d.stats && d.stats.matchCount === 1, '互相心动数量');
  assert.strictEqual(data.stats.matchCount, 1, '我的心动结果没有显示互相心动数量');
  assert((data.matches || []).some((m) => m.profileId === HEART.mutualTargetId), '互相心动列表没有对方资料');

  // Redesign: the old candidate-undo-button is renamed candidate-unlike-button and
  // now goes through a confirm dialog (candidate-unlike-dialog →
  // candidate-unlike-confirm). It is shown when matched=1 (or relation=liked).
  page = await relaunch(miniProgram, `/pages/candidate/candidate?id=${HEART.mutualTargetId}&matched=1`);
  await waitForData(page, (d) => d.relation === 'matched', '候选已 Match 状态');
  await tap(page, '[data-testid="candidate-unlike-button"]');
  await waitForSelector(page, '[data-testid="candidate-unlike-dialog"]', '候选取消点赞确认弹窗');
  await tapLeavingPage(page, '[data-testid="candidate-unlike-confirm"]');
  await sleep(1200);
  page = await relaunch(miniProgram, '/pages/my-heart/my-heart?tab=results');
  await mineTap(page, '[data-testid="heart-cat-match"]');
  data = await waitForMine(page, (d) => d.stats && d.stats.matchCount === 0, '撤回后互相心动数量');
  assert.strictEqual(data.stats.matchCount, 0, '撤回后互相心动数量没有回到 0');
}

async function testAdminHeartMatches(miniProgram, envId) {
  await resetData(miniProgram, envId, { currentProfile: true, incomingLike: true, userRole: 'admin' });

  const liked = await callCloudRaw(miniProgram, 'like', {
    action: 'like',
    targetProfileId: HEART.mutualTargetId,
  });
  assert.strictEqual(liked && liked.code, 0, '管理员测试用户发起喜欢失败');
  assert.strictEqual(liked.data && liked.data.matched, true, '没有生成互相心动');

  const page = await relaunch(miniProgram, '/pages/admin-heart/admin-heart');
  const data = await waitForData(
    page,
    (d) => d.totalMatches === 1 && (d.matchPairs || []).length === 1,
    '管理员心动管理互相心动明细',
  );
  assert.strictEqual(data.totalMatches, 1, '管理员心动管理页没有显示互相心动总数');

  const pair = (data.matchPairs || [])[0];
  const profileIds = [pair && pair.a && pair.a.profileId, pair && pair.b && pair.b.profileId];
  assert(profileIds.includes('e2e-heart-current'), '管理员互相心动明细缺少当前用户资料');
  assert(profileIds.includes(HEART.mutualTargetId), '管理员互相心动明细缺少对方资料');

  const current = (data.profiles || []).find((p) => p.id === 'e2e-heart-current');
  const mutual = (data.profiles || []).find((p) => p.id === HEART.mutualTargetId);
  assert(current && current.matches === 1, '管理员资料列表没有给当前用户标记互相心动数量');
  assert(mutual && mutual.matches === 1, '管理员资料列表没有给对方资料标记互相心动数量');

  const rows = await page.$$('.fl-admin-match-pair');
  assert.strictEqual(rows.length, 1, '管理员心动管理页没有渲染互相心动明细行');
  const rowText = await rows[0].text();
  assert(rowText.includes(HEART.currentName), '管理员互相心动明细行没有显示当前用户昵称');
  assert(rowText.includes('Daisy 戴茜'), '管理员互相心动明细行没有显示对方昵称');

  await tap(page, `[data-id="${HEART.mutualTargetId}"]`);
  const host = await miniProgram.currentPage();
  await waitForData(
    host,
    (d) => (d.overlayStack || []).some((item) => item.route === 'pages/admin-heart-profile/admin-heart-profile'),
    '管理员心动资料详情弹层',
  );
  // Redesign: admin-heart-profile is now a moderation layout. The old tagline /
  // info-work fields are gone; assert on the bio, the status strip and the
  // visibility toggle that this page now exposes.
  await waitForText(host, '[data-testid="admin-heart-profile-page"]', 'Daisy 戴茜', '管理员心动资料详情昵称');
  await waitForText(host, '[data-testid="admin-heart-profile-info-bio"]', '在一本城市杂志做编辑', '管理员心动资料详情用户介绍');
  assert(await host.$('[data-testid="admin-heart-profile-status"]'), '管理员心动资料详情缺少状态条');
  assert(await host.$('[data-testid="admin-heart-profile-toggle"]'), '管理员心动资料详情缺少显示/隐藏按钮');
}

// Redesign: the swipe-up "我的心动" sheet (heart-mine-handle / heart-mine-sheet /
// fl-mine-sheet__grab) was removed. The mine panel now opens from the Heart sub-nav
// — tapping heart-subnav-profile / heart-subnav-match runs overlayRouter.replaceAll
// to the /pages/my-heart/my-heart overlay on the home host. This test is renamed
// "通过子导航打开我的心动" and asserts the overlay route + the panel's profile
// content (and that an edit round-trips), the same intent the swipe-up flow had.
async function testHeartOpenMineViaSubnav(miniProgram, envId) {
  await resetData(miniProgram, envId, { currentProfile: true, userRole: 'user' });
  const seeded = await callCloudRaw(miniProgram, 'heartProfile', {
    action: 'upsert',
    data: Object.assign({}, CURRENT_PROFILE, { smoking: '' }),
  });
  assert.strictEqual(seeded && seeded.code, 0, '准备无抽烟习惯的当前资料失败');

  const page = await relaunch(miniProgram, '/pages/heart/heart');
  await waitForData(page, (d) => d.loading === false, '心动 Lobby 加载');

  // Open the 个人资料 panel via the Heart sub-nav tab.
  const subnavProfile = await page.$('[data-testid="heart-subnav-profile"]');
  assert(subnavProfile, '心动 Lobby 缺少子导航“个人资料”入口');
  await subnavProfile.tap();
  // replaceAll pushes the my-heart overlay onto the home host's overlay stack.
  const host = await waitForRoute(miniProgram, '/pages/home/home');
  await waitForData(
    host,
    (d) => (d.overlayStack || []).some((item) => item.route === 'pages/my-heart/my-heart'),
    '子导航打开我的心动弹层',
  );

  // The overlay hosts the shared <heart-mine> component, which loads the profile.
  const mine = await waitForMine(host, (d) => d.loading === false && d.hasProfile === true && d.tab === 'profile', '面板内资料加载');
  assert.strictEqual(mine.hasProfile, true, '我的心动面板没有显示资料');
  assert.strictEqual(mine.me.displayName, CURRENT_PROFILE.displayName, '我的心动面板昵称不正确');
  assert(!hasProfileRow(mine, 'smoking'), '未填写抽烟习惯时不应显示抽烟行');

  await mineTap(host, '[data-testid="heart-profile-edit"]');
  await waitForRoute(miniProgram, '/pages/home/home');
  const edit = await waitForSelector(host, 'overlay-heart-edit', '心动资料编辑弹层');
  await waitForData(edit, (d) => d.form && d.form.displayName === CURRENT_PROFILE.displayName, '心动资料编辑表单加载');
  await edit.callMethod('onPicker', {
    currentTarget: { dataset: { field: 'smoking' } },
    detail: { value: 1 },
  });
  await waitForData(edit, (d) => d.form && d.form.smoking === '不抽烟', '选择抽烟习惯后表单更新');
  await tap(host, '[data-testid="heart-profile-save"]');
  await waitForData(host, (d) => !(d.overlayStack || []).some((item) => item.route === 'pages/heart-edit/heart-edit'), '保存后关闭编辑弹层');
  const refreshed = await waitForMine(host, (d) => d.me && d.me.smoking === '不抽烟' && hasProfileRow(d, 'smoking', '不抽烟'), '保存后即时显示抽烟习惯');
  assert(hasProfileRow(refreshed, 'smoking', '不抽烟'), '保存抽烟习惯后我的资料没有即时显示');
}

async function testSystemChromeSafeDisplay(miniProgram, envId) {
  await resetData(miniProgram, envId, { currentProfile: true, userRole: 'admin' });
  const display = await installNotchedDisplayProfile(miniProgram);
  const pages = [
    {
      name: '欢迎页',
      route: '/pages/welcome/welcome',
      ready: (page) => waitForData(page, (d) => d.venue || d.error, '欢迎页加载'),
    },
    {
      name: '发现页',
      route: '/pages/discover/discover',
      ready: (page) => waitForData(page, (d) => d.loading === false || d.venue || d.error, '发现页加载'),
    },
    {
      name: '详情页',
      route: `/pages/detail/detail?id=${EVENT_ID}`,
      ready: (page) => waitForData(page, (d) => d.ev && d.venue, '详情页加载'),
    },
    {
      name: '报名页',
      route: `/pages/register/register?id=${EVENT_ID}`,
      ready: (page) => waitForData(page, (d) => d.ev && d.venue, '报名页加载'),
    },
    {
      name: '报名成功页',
      route: `/pages/success/success?id=${EVENT_ID}`,
      ready: (page) => waitForData(page, (d) => d.ev && d.venue, '报名成功页加载'),
    },
    {
      name: '心动页',
      route: '/pages/heart/heart',
      ready: (page) => waitForData(page, (d) => d.loading === false, '心动页加载'),
      // Redesign: the swipe-up 我的心动 sheet (and its sheetH/openSheet/sheetY state)
      // is gone, so the former heart-sheet notch assertion was dropped; the generic
      // assertPageAvoidsSystemChrome below still covers the heart deck chrome.
    },
    {
      name: '我的心动页',
      route: '/pages/my-heart/my-heart',
      ready: (page) => waitForMine(page, (d) => d.loading === false, '我的心动页加载'),
    },
    {
      name: '管理页',
      route: '/pages/admin/admin',
      ready: (page) => waitForData(page, (d) => d.venue || (d.events || []).length > 0, '管理页加载'),
    },
  ];

  for (const spec of pages) {
    const page = await relaunch(miniProgram, spec.route);
    await spec.ready(page);
    if (spec.afterReady) await spec.afterReady(page);
    await assertPageAvoidsSystemChrome(page, display, spec.name);
  }
}

// Geometry-based layout invariants for the redesigned button rows. Catches the
// class of visual bug that throws no error / logs no warning: a chip or nav row
// rendering overlapping, unequal-width, or jammed (e.g. a design <button>
// ported to a <view> losing default centering/sizing — the bug that broke the
// 收到点赞 / 我的 Match / 赞过谁 chips).
async function testHeartLayoutInvariants(miniProgram, envId) {
  // Pure layout check — the chips / sub-nav render from static markup whenever
  // tab === 'results', so it needs no cloud data (keeps it off the flaky reset
  // path and fast).
  const page = await relaunch(miniProgram, '/pages/my-heart/my-heart?tab=results');
  await waitForMine(page, (d) => d.tab === 'results', '点赞结果页加载');

  // 三个分类按钮：等宽 + 等高 + 顶部对齐 + 不重叠 + 在 .fl-heart-cat 容器内。
  const mine = await mineEl(page);
  await assertRowLayout(mine, '.fl-heart-cat__btn', {
    count: 3,
    container: '.fl-heart-cat',
    centeredInner: 'text', // catches the actual bug: label not centered in the chip
    label: '点赞分类按钮',
  });

  // 心动子导航 4 个 tab：等宽 + 不重叠。按精确 testid 取元素（跨组件可靠）。
  const subnavIds = ['heart-subnav-swipe', 'heart-subnav-discover', 'heart-subnav-match', 'heart-subnav-profile'];
  const subnavEls = await Promise.all(subnavIds.map((id) => page.$(`[data-testid="${id}"]`)));
  assert(
    subnavEls.every(Boolean),
    `心动子导航 tab 缺失：${subnavIds.filter((id, i) => !subnavEls[i]).join(', ') || '(none)'}`,
  );
  await assertRowLayout(subnavEls, { count: 4, label: '心动子导航' });
}

async function testVisualSnapshots(miniProgram, envId, options) {
  const visual = prepareVisualRun({
    updateBaseline: options && options.updateVisualBaseline,
  });
  const results = [];

  await resetData(miniProgram, envId, {
    currentProfile: true,
    incomingLike: true,
    pastEvents: true,
    userRole: 'admin',
  });
  const liked = await callCloudRaw(miniProgram, 'like', {
    action: 'like',
    targetProfileId: HEART.mutualTargetId,
  });
  assert.strictEqual(liked && liked.code, 0, '视觉快照准备互相心动失败');
  assert.strictEqual(liked.data && liked.data.matched, true, '视觉快照没有生成互相心动');

  const specs = [
    {
      name: 'welcome',
      route: '/pages/welcome/welcome',
      ready: (page) => waitForData(page, (d) => d.venue || d.error, '欢迎页视觉加载'),
    },
    {
      name: 'discover',
      route: '/pages/discover/discover',
      ready: (page) => waitForData(page, (d) => d.loading === false || d.venue || d.error, '发现页视觉加载'),
    },
    {
      name: 'event-detail',
      route: `/pages/detail/detail?id=${EVENT_ID}`,
      ready: (page) => waitForData(page, (d) => d.ev && d.venue, '活动详情视觉加载'),
    },
    {
      name: 'register-confirm',
      route: `/pages/register/register?id=${EVENT_ID}`,
      ready: (page) => waitForData(page, (d) => d.ev && d.venue, '报名确认视觉加载'),
    },
    {
      name: 'register-success',
      route: `/pages/success/success?id=${EVENT_ID}`,
      ready: (page) => waitForData(page, (d) => d.ev && d.venue, '报名成功视觉加载'),
    },
    {
      name: 'profile',
      route: '/pages/profile/profile',
      // Redesign: profile no longer exposes heartProfileChecked (Heart-Lobby UI removed).
      ready: (page) => waitForData(
        page,
        (d) => d.loggedIn === true && d.statsLoading === false,
        '个人中心视觉加载',
      ),
    },
    {
      name: 'heart-deck',
      route: '/pages/heart/heart',
      // Wait for a fully-populated front card (not just loading=false) so the
      // snapshot never races an empty `current`; settle for the photo to paint.
      ready: (page) => waitForData(page, (d) => d.loading === false && d.needsProfile === false && d.current && d.current.displayName, '心动 Lobby 视觉加载').then(() => sleep(800)),
    },
    {
      name: 'my-heart-profile',
      route: '/pages/my-heart/my-heart',
      ready: (page) => waitForMine(
        page,
        (d) => d.loading === false && d.tab === 'profile' && d.hasProfile === true,
        '我的心动资料视觉加载',
      ),
    },
    {
      name: 'my-heart-results',
      route: '/pages/my-heart/my-heart?tab=results',
      ready: (page) => waitForMine(
        page,
        (d) => d.loading === false && d.tab === 'results' && d.stats && d.stats.matchCount === 1,
        '我的心动结果视觉加载',
      ),
    },
    {
      name: 'admin-heart',
      route: '/pages/admin-heart/admin-heart',
      ready: (page) => waitForData(
        page,
        (d) => d.totalMatches === 1 && (d.matchPairs || []).length === 1,
        '管理员心动视觉加载',
      ),
    },
    {
      name: 'heart-discover',
      route: '/pages/heart-discover/heart-discover',
      ready: (page) => waitForData(page, (d) => d.loading === false, '心动发现网格视觉加载'),
    },
    {
      name: 'candidate-matched',
      route: `/pages/candidate/candidate?id=${HEART.mutualTargetId}&matched=1`,
      ready: (page) => waitForData(page, (d) => d.c && d.c.displayName, '已 Match 资料视觉加载'),
    },
    {
      name: 'admin-heart-profile',
      route: `/pages/admin-heart-profile/admin-heart-profile?id=${HEART.mutualTargetId}`,
      ready: (page) => waitForData(page, (d) => d.c && d.c.displayName, '管理员资料详情视觉加载'),
    },
  ];

  for (const spec of specs) {
    process.stdout.write(`\n  capture ${spec.name}... `);
    const page = await relaunch(miniProgram, spec.route);
    await spec.ready(page);
    await sleep(500);
    const result = await captureVisualSnapshot(miniProgram, spec.name, visual);
    results.push(result);
    process.stdout.write(`${result.status}`);
  }

  await resetData(miniProgram, envId, { userRole: 'user' });
  process.stdout.write('\n  capture heart-public-deck-no-profile... ');
  const publicHeart = await relaunch(miniProgram, '/pages/heart/heart');
  await waitForData(
    publicHeart,
    (d) => d.loading === false && d.needsProfile === false && d.current,
    '无心动资料公开 deck 视觉加载',
  );
  await sleep(500);
  const publicDeckResult = await captureVisualSnapshot(miniProgram, 'heart-public-deck-no-profile', visual);
  results.push(publicDeckResult);
  process.stdout.write(`${publicDeckResult.status}`);

  console.log(`\n  ${summarizeVisualResults(results, visual)}`);
}

// design 套件:小程序当前渲染 vs 设计基线(design-baselines/,由 design-render.js 从设计稿生成)。
// 这是"设计一致性"测试(实现是否还原设计稿),区别于 visual 套件的"回归"自比。
//
// TODO(设计基线扩展 / 新 feature):
//   后续会对小程序引入设计稿里已有、当前小程序还缺的 feature——「心动介绍屏」(heart-intro)与
//   「心动资料创建向导」(heart-create-wizard,设计稿见 .design-ref/project/screens/heart-profile-edit.jsx)。
//   这两个 feature 落地后,需要把它们的屏幕也纳入设计基线对比:
//     1) 在 tests/e2e/design-render.js 的 SCREENS 里新增这些屏(从设计稿渲染出 design-baselines/*.png);
//     2) 在下面的 specs 里加对应的小程序路由 + ready 等待,把它们纳入本套件。
//   同时按 Workflow 屏幕映射表逐屏补齐其余可对照的屏(welcome / discover / profile / event-detail /
//   register / heart-* / admin-* 等,共约 20 屏),让设计基线覆盖全量而不止 my-events 这一张 MVP。
async function testDesignSnapshots(miniProgram, envId) {
  const ctx = prepareDesignRun();

  // seed 分 4 组:同组复用一次 resetData(adminMatch 组额外补一次 like 造互相心动);
  // specs 按组顺序排列,把重置降到 4 次。resetData 仅认 currentProfile/incomingLike/pastEvents/userRole。
  const SEED_GROUPS = {
    base: { currentProfile: true },
    past: { currentProfile: true, pastEvents: true },
    adminMatch: { currentProfile: true, incomingLike: true, userRole: 'admin' },
    admin: { userRole: 'admin' },
  };
  const NEEDS_MUTUAL = new Set(['adminMatch']);

  const specs = [
    // ── base 组 ──
    { seedGroup: 'base', name: 'welcome', route: '/pages/welcome/welcome', ready: (p) => waitForData(p, (d) => d.venue || d.error, 'welcome') },
    { seedGroup: 'base', name: 'discover', route: '/pages/discover/discover', ready: (p) => waitForData(p, (d) => d.loading === false || d.venue || d.error, 'discover') },
    { seedGroup: 'base', name: 'event-detail', method: 'ssim', route: `/pages/detail/detail?id=${EVENT_ID}`, ready: (p) => waitForData(p, (d) => d.ev && d.venue, 'event-detail') },
    { seedGroup: 'base', name: 'event-detail-unregistered', method: 'ssim', route: `/pages/detail/detail?id=${EVENT_ID}`, ready: (p) => waitForData(p, (d) => d.ev && d.venue, 'event-detail-unregistered') },
    { seedGroup: 'base', name: 'event-register', route: `/pages/register/register?id=${EVENT_ID}`, ready: (p) => waitForData(p, (d) => d.ev && d.venue, 'event-register') },
    { seedGroup: 'base', name: 'register-success', route: `/pages/success/success?id=${EVENT_ID}`, ready: (p) => waitForData(p, (d) => d.ev && d.venue, 'register-success') },
    { seedGroup: 'base', name: 'my-events-incoming', route: '/pages/my-events/my-events?view=upcoming', ready: (p) => waitForData(p, (d) => d.loading === false, 'my-events-incoming') },
    { seedGroup: 'base', name: 'heart-discover-grid', route: '/pages/heart-discover/heart-discover', ready: (p) => waitForData(p, (d) => d.loading === false, 'heart-discover-grid') },
    { seedGroup: 'base', name: 'heart-my-profile', route: '/pages/my-heart/my-heart', ready: (p) => waitForMine(p, (d) => d.loading === false && d.tab === 'profile' && d.hasProfile === true, 'heart-my-profile') },
    { seedGroup: 'base', name: 'heart-edit-profile', method: 'ssim', route: '/pages/heart-edit/heart-edit', ready: (p) => waitForData(p, (d) => d.form && d.form.displayName, 'heart-edit-profile') },
    // ── past 组 ──
    { seedGroup: 'past', name: 'my-events-past', route: '/pages/my-events/my-events?view=past', ready: (p) => waitForData(p, (d) => d.view === 'past' && d.loading === false, 'my-events-past') },
    { seedGroup: 'past', name: 'user-profile', route: '/pages/profile/profile', ready: (p) => waitForData(p, (d) => d.loggedIn === true && d.statsLoading === false, 'user-profile') },
    // ── adminMatch 组(resetData 后补 like 造互相心动)──
    { seedGroup: 'adminMatch', name: 'heart-lobby-swipe', route: '/pages/heart/heart', ready: (p) => waitForData(p, (d) => d.loading === false && d.needsProfile === false && d.current && d.current.displayName, 'heart-lobby-swipe').then(() => sleep(800)) },
    { seedGroup: 'adminMatch', name: 'heart-candidate-profile', method: 'ssim', route: `/pages/candidate/candidate?id=${HEART.mutualTargetId}`, ready: (p) => waitForData(p, (d) => d.c && d.c.displayName, 'heart-candidate-profile') },
    { seedGroup: 'adminMatch', name: 'heart-my-results', route: '/pages/my-heart/my-heart?tab=results', ready: (p) => waitForMine(p, (d) => d.loading === false && d.tab === 'results' && d.stats && d.stats.matchCount === 1, 'heart-my-results') },
    { seedGroup: 'adminMatch', name: 'admin-heart-lobby', route: '/pages/admin-heart/admin-heart', ready: (p) => waitForData(p, (d) => d.totalMatches === 1 && (d.matchPairs || []).length === 1, 'admin-heart-lobby') },
    { seedGroup: 'adminMatch', name: 'admin-heart-profile', method: 'ssim', route: `/pages/admin-heart-profile/admin-heart-profile?id=${HEART.mutualTargetId}`, ready: (p) => waitForData(p, (d) => d.c && d.c.displayName, 'admin-heart-profile') },
    // ── admin 组 ──
    { seedGroup: 'admin', name: 'admin-workbench', route: '/pages/admin/admin', ready: (p) => waitForData(p, (d) => d.venue || (d.events || []).length > 0, 'admin-workbench') },
    { seedGroup: 'admin', name: 'admin-event-list', route: '/pages/admin-events/admin-events', ready: (p) => waitForData(p, (d) => d.loading === false || (d.events || []).length > 0, 'admin-event-list') },
    { seedGroup: 'admin', name: 'admin-edit-event', method: 'ssim', route: `/pages/admin-edit/admin-edit?id=${EVENT_ID}`, ready: (p) => waitForData(p, (d) => d.form && d.form.title, 'admin-edit-event') },
    // 注:heart-intro 设计基线已生成,但小程序的介绍屏内联在心动 tab 的 needsProfile 态、无独立路由,
    //     故暂不在此对照(待 heart-intro/heart-wizard 新 feature 落地后补 spec)。
  ];

  const results = [];
  let activeGroup = null;
  for (const spec of specs) {
    if (spec.seedGroup !== activeGroup) {
      await resetData(miniProgram, envId, SEED_GROUPS[spec.seedGroup]);
      if (NEEDS_MUTUAL.has(spec.seedGroup)) {
        const liked = await callCloudRaw(miniProgram, 'like', { action: 'like', targetProfileId: HEART.mutualTargetId });
        assert.strictEqual(liked && liked.code, 0, '设计快照准备互相心动失败');
      }
      activeGroup = spec.seedGroup;
    }
    process.stdout.write(`\n  design ${spec.name}... `);
    // 单屏失败不中断:部分屏因两端数据(活动/人物)不一致或页面缺失会天然对不齐,逐屏记录。
    try {
      const page = await relaunch(miniProgram, spec.route);
      await spec.ready(page);
      await sleep(500);
      const result = await captureDesignSnapshot(miniProgram, spec.name, ctx, spec);
      results.push(result);
      process.stdout.write(`${result.status} ${result.metric}`);
    } catch (e) {
      results.push({ name: spec.name, status: 'failed', metric: String((e && e.message) || e).slice(0, 100) });
      process.stdout.write(`FAILED ${String((e && e.message) || e).slice(0, 100)}`);
    }
  }

  const matched = results.filter((r) => r.status === 'matched');
  console.log(`\n  design snapshots: ${matched.length}/${results.length} matched`);
  const failed = results.filter((r) => r.status !== 'matched');
  if (failed.length) {
    console.log('  未通过(逐屏):');
    failed.forEach((r) => console.log(`    - ${r.name}: ${r.metric}`));
  }
}

async function installNotchedDisplayProfile(miniProgram) {
  const system = await miniProgram.systemInfo();
  const width = system.windowWidth || system.screenWidth || 390;
  const height = system.windowHeight || system.screenHeight || 844;
  const screenHeight = system.screenHeight || height;
  const statusBarHeight = Math.max(44, system.statusBarHeight || 0);
  const capsuleWidth = Math.min(96, Math.max(88, Math.round(width * 0.24)));
  const realSafeBottom = system.safeArea && system.screenHeight
    ? Math.max(0, system.screenHeight - system.safeArea.bottom)
    : 0;
  const safeArea = Object.assign({}, system.safeArea || {}, {
    left: 0,
    right: width,
    top: statusBarHeight,
    bottom: screenHeight - realSafeBottom,
    width,
    height: screenHeight - realSafeBottom - statusBarHeight,
  });
  const menuButtonRect = {
    left: width - capsuleWidth - 8,
    right: width - 8,
    top: statusBarHeight + 3,
    bottom: statusBarHeight + 35,
    width: capsuleWidth,
    height: 32,
  };
  const profile = {
    systemInfo: Object.assign({}, system, {
      windowWidth: width,
      windowHeight: height,
      screenWidth: system.screenWidth || width,
      screenHeight,
      statusBarHeight,
      safeArea,
    }),
    windowWidth: width,
    windowHeight: height,
    screenHeight,
    statusBarHeight,
    menuButtonRect,
    menuRightInset: Math.max(22, width - menuButtonRect.left + 8),
    safeAreaBottomInset: realSafeBottom,
  };

  await miniProgram.mockWxMethod('getWindowInfo', profile.systemInfo);
  await miniProgram.mockWxMethod('getSystemInfoSync', profile.systemInfo);
  await miniProgram.mockWxMethod('getMenuButtonBoundingClientRect', profile.menuButtonRect);

  await miniProgram.evaluate((metrics) => {
    const app = getApp();
    if (!app || !app.globalData) return false;
    Object.assign(app.globalData, {
      statusBarHeight: metrics.statusBarHeight,
      menuButtonRect: metrics.menuButtonRect,
      menuRightInset: metrics.menuRightInset,
      safeAreaBottomInset: metrics.safeAreaBottomInset,
    });
    return true;
  }, profile);

  return profile;
}

async function assertPageAvoidsSystemChrome(page, display, pageName) {
  const viewport = {
    width: display.windowWidth,
    height: display.windowHeight,
  };
  const topZones = [
    {
      name: '状态栏/灵动岛',
      rect: { left: 0, top: 0, right: viewport.width, bottom: display.statusBarHeight },
    },
    {
      name: '微信右上角胶囊',
      rect: expandRect(display.menuButtonRect, 4),
    },
  ];
  const topRects = await collectVisibleRects(page, SYSTEM_CHROME_SAFE_SELECTORS, viewport);

  for (const item of topRects) {
    for (const zone of topZones) {
      assert(
        !rectsOverlap(item.rect, zone.rect),
        `${pageName} 的 ${item.label} 被${zone.name}遮挡：${JSON.stringify(item.rect)} vs ${JSON.stringify(zone.rect)}`,
      );
    }
  }

  if (display.safeAreaBottomInset > 0) {
    const bottomZone = {
      left: 0,
      top: viewport.height - display.safeAreaBottomInset,
      right: viewport.width,
      bottom: viewport.height,
    };
    const bottomRects = await collectVisibleRects(page, [
      '.fl-tabbar__item',
      '.fl-cta-bar .fl-cta',
      '.fl-cta-bar__registered',
      '.fl-mine-handle',
    ], viewport, []);
    for (const item of bottomRects) {
      assert(
        !rectsOverlap(item.rect, bottomZone),
        `${pageName} 的 ${item.label} 被底部安全区遮挡：${JSON.stringify(item.rect)} vs ${JSON.stringify(bottomZone)}`,
      );
    }
  }
}

const SYSTEM_CHROME_SAFE_SELECTORS = [
  '[data-testid]',
  'text',
  'image',
  'input',
  'textarea',
  'button',
  'fl-icon',
  '.fl-topbar__logo',
  '.fl-topbar__icon-btn',
  '.fl-topbar__plaque',
  '.fl-back-pill',
  '.fl-cta',
  '.fl-pill-btn',
  '.fl-fav-btn',
  '.fl-event-card',
  '.fl-tabbar__item',
  '.fl-mine-handle',
  '.fl-mine-sheet__grab',
  '.fl-mine-sheet__title',
  '.fl-mine-sheet__close',
  '.fl-welcome__art',
  '.fl-welcome__copy',
  '.fl-welcome__cta',
  '.fl-welcome__primary',
  '.fl-welcome__secondary',
  '.fl-welcome__alt',
  '.fl-confirm__art',
  '.fl-confirm__copy',
  '.fl-confirm__cta',
  '.fl-confirm__stamp',
];

async function collectVisibleRects(page, selectors, viewport, ignoredTestIds) {
  const ignored = new Set(ignoredTestIds || []);
  const items = [];
  const seen = new Set();

  for (const selector of selectors) {
    const elements = await page.$$(selector);
    for (const el of elements) {
      const testId = await safeAttribute(el, 'data-testid');
      if (testId && ignored.has(testId)) continue;

      const [offset, size, cls] = await Promise.all([
        el.offset().catch(() => null),
        el.size().catch(() => null),
        safeAttribute(el, 'class'),
      ]);
      if (!offset || !size || size.width <= 1 || size.height <= 1) continue;

      const rect = {
        left: offset.left,
        top: offset.top,
        right: offset.left + size.width,
        bottom: offset.top + size.height,
        width: size.width,
        height: size.height,
      };
      if (!isRectInViewport(rect, viewport)) continue;
      if (isFullViewportContainer(rect, viewport)) continue;

      const key = [selector, testId || '', cls || '', rect.left, rect.top, rect.right, rect.bottom].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        label: testId ? `[data-testid="${testId}"]` : `${selector}${cls ? `.${String(cls).split(/\s+/).filter(Boolean).join('.')}` : ''}`,
        rect,
      });
    }
  }

  return items;
}

async function safeAttribute(el, name) {
  try {
    return await el.attribute(name);
  } catch (e) {
    return '';
  }
}

function expandRect(rect, gap) {
  return {
    left: rect.left - gap,
    top: rect.top - gap,
    right: rect.right + gap,
    bottom: rect.bottom + gap,
  };
}

function rectsOverlap(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function isRectInViewport(rect, viewport) {
  return rect.right > 0 && rect.left < viewport.width && rect.bottom > 0 && rect.top < viewport.height;
}

function isFullViewportContainer(rect, viewport) {
  return rect.left <= 1
    && rect.top <= 1
    && rect.right >= viewport.width - 1
    && rect.bottom >= viewport.height - 1;
}

main().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});
