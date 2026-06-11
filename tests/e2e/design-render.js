// 设计基线生成器 —— 用 Playwright 渲染 .design-ref 设计稿的各屏幕,输出为权威基线
// tests/e2e/design-baselines/<name>.png。与小程序无关,是"设计意图"的截图。
//
// 关键对齐(与小程序 e2e 截图可比):
//  - 设备 390×844,deviceScaleFactor=3(实测小程序模拟器 pixelRatio=3),再降采样到
//    780×1688(= @2x),模拟小程序"@3x 渲染→截图输出"的管线,使两侧渲染 DPI 一致。
//  - 纯内容渲染(去掉 .design-ref 的 iOS 设备外框),并注入底部安全区,让 TabBar 与小程序对齐。
//  - 本地子集思源黑体(确定性,不依赖网络),与小程序 jsDelivr 用同一字体子集(同字形)。
//  - 默认 Tweak 不在本脚本里硬编码,而是直接读取设计稿自己的权威默认值
//    (.design-ref/project/app.jsx 的 TWEAK_DEFAULTS),整套写到 <html> 上 —— 见 buildTweakDoc()。
//
// 用法: node tests/e2e/design-render.js [screen-name]   (省略则渲染全部)

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const Jimp = require('jimp');

const DREF = path.resolve(__dirname, '../../.design-ref/project');
const OUT = path.join(__dirname, 'design-baselines');
const DEVICE = { width: 390, height: 844, dpr: 3, safeBottom: 34 };

// 设计稿的「默认 Tweak」是唯一权威源:.design-ref/project/app.jsx 里的 TWEAK_DEFAULTS
// (一个 /*EDITMODE-*/ 块,设计工具会原地改它)。基线必须等于原型的默认态,所以这里直接
// 读它、把整套 Tweak 都写到 <html> 上,而不是在渲染器里另维护一份会漂移的子集。
// (历史 bug:这里曾只写 palette/font 等 4 个属性,漏了 data-cover-size="fullbleed",
//  导致封面回退到 152px 默认值,卡片比真实设计矮一大截。)
function readTweakDefaults() {
  const appJsx = fs.readFileSync(path.join(DREF, 'app.jsx'), 'utf8');
  const m = appJsx.match(/EDITMODE-BEGIN\*\/([\s\S]*?)\/\*EDITMODE-END/);
  if (!m) throw new Error('design-render: 在 app.jsx 里找不到 TWEAK_DEFAULTS(EDITMODE 块)');
  return JSON.parse(m[1]);
}

// 与 app.jsx 的 useEffect 同一套 tweak→documentElement 映射,确保基线 = 活的原型默认态。
function buildTweakDoc(t) {
  const attrs = {
    'data-density': t.density,
    'data-palette': t.palette,
    'data-display-font': t.displayFont,
    'data-zh-font': t.zhFont,
    'data-cover-size': t.coverSize,
    'data-card-style': t.cardStyle,
    'data-floatfx': t.floatFx || 'lift',
    'data-passfill': t.passFill || 'wine',
    'data-text-shadow': t.textShadow ? 'on' : 'off',
  };
  const vars = {
    '--fl-fullbleed-grad-start': `${t.gradientStart}%`,
    '--fl-fullbleed-grad-strength': String(t.gradientStrength / 100),
  };
  return {
    attrs: Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' '),
    style: Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';'),
  };
}

const TWEAK_DOC = buildTweakDoc(readTweakDefaults());

// 屏幕清单(MVP 先含 my-events;后续按 Workflow 调研的映射逐步补全)。
// 每屏:name=基线标识;deps=要加载的 jsx(common 必加);setup=渲染前的数据准备;
// render=React.createElement(...) 表达式。
const SCREENS = [
  {
    name: 'my-events-incoming',
    // Default FL_EVENTS fixture. "即将到来" shows the user's registered upcoming
    // events — here just funky-open-night (the fixture's registered upcoming event),
    // matching the e2e seed's registration state (funky upcoming + screenplay past).
    // deps include discover.jsx for FL_EventCard (the empty-list version hid this).
    deps: ['screens/common.jsx', 'screens/discover.jsx', 'screens/my-events.jsx'],
    setup: '',
    render: "React.createElement(window.FL_MyEventsScreen, { when: 'incoming', coverDate: 'bar' })",
  },
  // ── 全量映射屏(setup 注释 = 用 data.js 默认数据;render 组件名/props 由 design-render 渲染时验证)──
  { name: 'welcome', deps: ['screens/common.jsx', 'screens/live-nav.jsx'], setup: '', render: 'React.createElement(WelcomeScreen)' },
  { name: 'discover', deps: ['screens/common.jsx', 'screens/discover.jsx'], setup: '', render: "React.createElement(window.FL_DiscoverScreen, { coverDate: 'bar' })" },
  { name: 'event-detail', deps: ['screens/common.jsx', 'screens/detail.jsx'], setup: '', render: 'React.createElement(window.FL_DetailScreen, { event: window.FL_EVENTS[0] })' },
  { name: 'event-detail-unregistered', deps: ['screens/common.jsx', 'screens/detail.jsx'], setup: '', render: 'React.createElement(window.FL_DetailScreen, { event: window.FL_EVENTS[3] })' },
  { name: 'event-register', deps: ['screens/common.jsx', 'screens/register.jsx'], setup: '', render: 'React.createElement(window.FL_RegisterScreen, { event: window.FL_EVENTS[3] })' },
  { name: 'register-success', deps: ['screens/common.jsx', 'screens/live-nav.jsx'], setup: '', render: 'React.createElement(RegisterSuccessScreen, { event: window.FL_EVENTS[3] })' },
  { name: 'my-events-past', deps: ['screens/common.jsx', 'screens/discover.jsx', 'screens/my-events.jsx'], setup: '', render: "React.createElement(window.FL_MyEventsScreen, { coverDate: 'bar', when: 'past' })" },
  { name: 'heart-intro', deps: ['screens/common.jsx', 'screens/heart-profile-edit.jsx'], setup: '', render: 'React.createElement(window.FL_HeartIntroScreen)' },
  { name: 'heart-lobby-swipe', deps: ['screens/common.jsx', 'screens/heart-lobby.jsx', 'screens/heart-candidate.jsx'], setup: '', render: 'React.createElement(window.FL_HeartLobbyScreen, { candidateIndex: 0, swipeThreshold: 110 })' },
  // "It's a Match" takeover — same screen with forceMatch (default FL_HEART_STATS
  // has matchCount>0 + FL_HEART_DAISY/FL_HEART_ME, so the modal renders).
  { name: 'heart-its-a-match', deps: ['screens/common.jsx', 'screens/heart-lobby.jsx', 'screens/heart-candidate.jsx'], setup: '', render: 'React.createElement(window.FL_HeartLobbyScreen, { candidateIndex: 0, swipeThreshold: 110, forceMatch: true })' },
  { name: 'heart-discover-grid', deps: ['screens/common.jsx', 'screens/heart-discover.jsx'], setup: '', render: 'React.createElement(window.FL_HeartDiscoverScreen)' },
  // 全屏形态复用 heart-lobby.jsx 导出的 HeartDetailPhotos/labelSeeking。
  { name: 'heart-candidate-profile', deps: ['screens/common.jsx', 'screens/heart-lobby.jsx', 'screens/heart-candidate.jsx'], setup: '', render: 'React.createElement(window.FL_HeartCandidateScreen, { candidate: window.FL_HEART_CANDIDATES[0], matched: false })' },
  { name: 'heart-my-profile', deps: ['screens/common.jsx', 'screens/heart-candidate.jsx', 'screens/heart-profile.jsx'], setup: '', render: "React.createElement(window.FL_HeartProfileScreen, { tab: 'profile' })" },
  { name: 'heart-my-results', deps: ['screens/common.jsx', 'screens/heart-profile.jsx'], setup: '', render: "React.createElement(window.FL_HeartProfileScreen, { tab: 'results' })" },
  { name: 'heart-edit-profile', deps: ['screens/common.jsx', 'screens/heart-profile-edit.jsx'], setup: '', render: 'React.createElement(window.FL_HeartProfileEditScreen)' },
  { name: 'user-profile', deps: ['screens/common.jsx', 'screens/profile.jsx'], setup: '', render: 'React.createElement(window.FL_ProfileScreen)' },
  { name: 'admin-workbench', deps: ['screens/common.jsx', 'screens/admin.jsx'], setup: '', render: 'React.createElement(window.FL_AdminScreen)' },
  { name: 'admin-event-list', deps: ['screens/common.jsx', 'screens/admin-events.jsx'], setup: '', render: "React.createElement(window.FL_AdminEventListScreen, { filter: 'published' })" },
  { name: 'admin-edit-event', deps: ['screens/common.jsx', 'screens/admin-edit.jsx'], setup: '', render: 'React.createElement(window.FL_AdminEditScreen, { event: window.FL_EVENTS[3] })' },
  { name: 'admin-heart-lobby', deps: ['screens/common.jsx', 'screens/admin-heart.jsx', 'screens/heart-candidate.jsx'], setup: '', render: 'React.createElement(window.FL_AdminHeartScreen)' },
  // 详情正文复用普通资料页的全屏形态(heart-lobby.jsx 的 HeartDetailPhotos/labelSeeking +
  // heart-candidate.jsx 的 FL_CandidateInfoSections)。渲染 h-yuyu:与 heart-candidate-profile
  // 同一首图(heart_portrait_1.jpg),对得上 e2e 种子 Daisy 的照片;h-kai 是另一张人像,整幅
  // 照片版式下 ssim 过不了。
  { name: 'admin-heart-profile', deps: ['screens/common.jsx', 'screens/heart-lobby.jsx', 'screens/heart-candidate.jsx', 'screens/admin-heart.jsx'], setup: '', render: "React.createElement(window.FL_AdminHeartProfileScreen, { profileId: 'h-yuyu' })" },
  // TODO(新 feature 设计基线):小程序后续会引入设计稿里已有、当前还缺的两个屏——
  //   「心动介绍屏」FL_HeartIntroScreen 与「心动资料创建向导」FL_HeartCreateWizard
  //   (设计稿见 .design-ref/project/screens/heart-profile-edit.jsx)。这两个 feature 落地后,
  //   在此追加它们的屏(deps + setup + render),生成 design-baselines/*.png,
  //   并在 tests/e2e/run.js 的 testDesignSnapshots specs 里加对照的小程序路由。
  //   其余可对照屏(welcome/discover/profile/event-detail/register/heart-*/admin-* 约 20 屏)按
  //   屏幕映射表逐步补全,让设计基线从这张 MVP 扩到全量。
];

function harnessHtml(screen) {
  const deps = screen.deps.map((d) => `<script type="text/babel" src="${d}"></script>`).join('\n  ');
  return `<!doctype html>
<html lang="zh-cn" ${TWEAK_DOC.attrs} style="${TWEAK_DOC.style}">
<head>
  <meta charset="utf-8" />
  <link rel="stylesheet" href="styles.css" />
  <script src="https://unpkg.com/react@18.3.1/umd/react.development.js"></script>
  <script src="https://unpkg.com/react-dom@18.3.1/umd/react-dom.development.js"></script>
  <script src="https://unpkg.com/@babel/standalone@7.29.0/babel.min.js"></script>
  <script src="data.js"></script>
  <style>
    html, body { margin: 0; padding: 0; background: #fff; }
    #screen { width: ${DEVICE.width}px; height: ${DEVICE.height}px; overflow: hidden; position: relative; }
    #root { height: 100%; }
    /* 本地确定性中文字体(与小程序 jsDelivr 同一子集字形) */
    @font-face { font-family: 'NotoSCSubset'; src: url('fonts/NotoSansSC-subset.woff') format('woff'); font-weight: 400; font-display: block; }
    html[data-zh-font="noto"] { --fl-font-zh: 'NotoSCSubset', sans-serif; --fl-font-zh-body: 'NotoSCSubset', sans-serif; }
    /* 模拟设备底部安全区,让 TabBar 与小程序 env(safe-area-inset-bottom) 对齐 */
    .fl-tabbar { padding-bottom: ${14 + DEVICE.safeBottom}px !important; }
  </style>
</head>
<body>
  <div id="screen"><div id="root"></div></div>
  ${deps}
  <script type="text/babel">
    ${screen.setup || ''}
    ReactDOM.createRoot(document.getElementById('root')).render(${screen.render});
  </script>
</body>
</html>`;
}

async function renderScreen(browser, screen) {
  const harness = path.join(DREF, `_design-render-${screen.name}.html`);
  fs.writeFileSync(harness, harnessHtml(screen));
  try {
    const ctx = await browser.newContext({
      viewport: { width: DEVICE.width, height: DEVICE.height },
      deviceScaleFactor: DEVICE.dpr,
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('file://' + harness, { waitUntil: 'networkidle', timeout: 60000 });
    try {
      await page.waitForSelector('.screen', { timeout: 30000 });
    } catch (e) {
      if (errors.length) console.log(`   [${screen.name} 渲染错误] ${String(errors[0]).slice(0, 180)}`);
      throw e;
    }
    await page.evaluate(async () => {
      if (document.fonts) { try { await document.fonts.load("16px 'NotoSCSubset'"); } catch (e) {} await document.fonts.ready; }
    });
    await page.waitForTimeout(400);

    const rawPath = path.join(OUT, `${screen.name}.raw.png`);
    await page.locator('#screen').screenshot({ path: rawPath });
    // @3x(1170×2532)降采样到 780×1688,匹配小程序 screenshot 输出
    const img = await Jimp.read(rawPath);
    img.resize(DEVICE.width * 2, DEVICE.height * 2);
    await img.writeAsync(path.join(OUT, `${screen.name}.png`));
    fs.rmSync(rawPath, { force: true });
    await ctx.close();
    console.log(`✓ ${screen.name}  ${DEVICE.width * 2}×${DEVICE.height * 2}${errors.length ? '  (warn: ' + errors[0].slice(0, 80) + ')' : ''}`);
  } finally {
    fs.rmSync(harness, { force: true });
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const only = process.argv[2];
  const list = only ? SCREENS.filter((s) => s.name === only) : SCREENS;
  if (!list.length) { console.error('没有匹配的屏幕:', only); process.exit(1); }
  const browser = await chromium.launch({ args: ['--allow-file-access-from-files', '--font-render-hinting=none'] });
  const failed = [];
  for (const s of list) {
    try { await renderScreen(browser, s); }
    catch (e) { failed.push(s.name); console.log(`✗ ${s.name}  ${String((e && e.message) || e).slice(0, 110)}`); }
  }
  await browser.close();
  if (failed.length) console.log(`\n${failed.length}/${list.length} 屏渲染失败: ${failed.join(', ')}`);
  else console.log(`\n全部 ${list.length} 屏渲染成功`);
}

main().catch((e) => { console.error('design-render failed:', e); process.exit(1); });
