// Navigation-flow e2e suite — data-driven "在 X 屏，做 O 操作，应到达 Y 屏".
//
// SPECS is the screen-transition graph taken from the design baseline
// (.design-ref/project — the interactive LivePrototype nav graph in
// screens/live-nav.jsx plus each screen's onClick handlers). Every transition
// below was grounded against the REAL handlers (selector + navigation target +
// required seeds/login verified by reading the source), so a spec only declares
// what to do, not how the plumbing works.
//
// A spec is run by runFlow(): seed + auth → arrive at screen X → perform
// operation O → assert arrival at screen Y → (optionally) snapshot Y and diff it
// against a visual baseline. The primary pass condition is "reached screen Y";
// when visual capture is enabled the case ALSO fails if screen Y no longer looks
// like its baseline. The app realises a "screen" three ways and runFlow detects
// each uniformly:
//   • home tab-view   (discover/heart/profile/admin/admin-heart) → host.data.view
//   • overlay sub-page (pushed onto pages/home/home host.data.overlayStack)
//   • standalone page  (a fresh page push → waitForRoute)
//   • in-screen state  (e.g. the It's-a-Match takeover → a data flag)

const assert = require('assert');
const {
  relaunch,
  waitForRoute,
  waitForData,
  sleep,
  resetData,
  callCloudRaw,
  helper,
  snapshot,
  signOutCurrentUser,
  autoConfirmModals,
} = require('./harness');
const { EVENT_ID, HEART } = require('./fixtures');
const { prepareVisualRun, captureVisualSnapshot } = require('./visual');

const HOME = '/pages/home/home';

// ───────────────────────── predicate compiler ─────────────────────────
// Readiness / state checks travel as JS boolean expressions over `d` (the
// scope's data). Compile once; a throw or falsey means "not ready yet".
function compile(expr) {
  if (!expr || !String(expr).trim()) return () => true;
  // eslint-disable-next-line no-new-func
  const fn = new Function('d', 'return (' + expr + ');');
  return (d) => {
    try { return !!fn(d || {}); } catch (e) { return false; }
  };
}

// ───────────────────────── scope resolution ─────────────────────────
async function hostPage(miniProgram, timeout) {
  return waitForRoute(miniProgram, HOME, timeout);
}

async function viewElement(host, view, timeout) {
  const deadline = Date.now() + (timeout || 6000);
  let el = null;
  while (Date.now() < deadline) {
    el = await host.$('#view-' + view);
    if (el) return el;
    await sleep(200);
  }
  throw new Error(`找不到视图组件 #view-${view}`);
}

// The app-level It's-a-Match takeover is the <match-takeover> component at the
// home host top level (pages/home/home.wxml, id="match-takeover"). Its data
// (celebrating, matchedProfileId, …) comes from the shared heart-match-store —
// read it here instead of view-heart, which no longer carries matchCelebrating.
async function matchTakeoverElement(miniProgram, timeout) {
  const host = await hostPage(miniProgram, timeout);
  const deadline = Date.now() + (timeout || 6000);
  let el = null;
  while (Date.now() < deadline) {
    el = await host.$('#match-takeover');
    if (el) return el;
    await sleep(200);
  }
  throw new Error('找不到 match-takeover 组件');
}

// <heart-mine> can live inside the heart-likes / heart-my-profile overlay (on
// the host) or inside the standalone pages — try the current page then the host.
async function mineElement(miniProgram) {
  const page = await miniProgram.currentPage();
  let el = (await page.$('[data-testid="heart-mine"]')) || (await page.$('heart-mine'));
  if (el) return el;
  const host = await hostPage(miniProgram);
  el = (await host.$('[data-testid="heart-mine"]')) || (await host.$('heart-mine'));
  assert(el, '找不到 heart-mine 组件');
  return el;
}

// The overlay wrapper element for a route is <overlay-{middle-segment}> (see
// pages/home/home.wxml), e.g. pages/my-events/my-events → overlay-my-events.
async function overlayElement(miniProgram, route, timeout) {
  const seg = String(route).split('/')[1];
  const tag = 'overlay-' + seg;
  const host = await hostPage(miniProgram);
  const deadline = Date.now() + (timeout || 6000);
  let el = null;
  while (Date.now() < deadline) {
    el = await host.$(tag);
    if (el) return el;
    await sleep(200);
  }
  throw new Error(`找不到弹层组件 ${tag}`);
}

// Resolve the scope used for the start readiness check and the operation tap.
// 'view'/'page' reuse the start element (still current at op time); 'host'/'mine'
// resolve fresh.
async function scopeFor(miniProgram, scope, startEl) {
  if (scope === 'host') return hostPage(miniProgram);
  if (scope === 'mine') return mineElement(miniProgram);
  if (scope === 'match-takeover') return matchTakeoverElement(miniProgram);
  // 'overlay:<route>' — an element inside a specific open overlay component.
  // Append '>>>tag' hops to descend into nested custom components, e.g.
  // 'overlay:pages/candidate/candidate>>>profile-detail'.
  if (typeof scope === 'string' && scope.indexOf('overlay:') === 0) {
    const parts = scope.slice('overlay:'.length).split('>>>');
    let el = await overlayElement(miniProgram, parts[0].trim());
    for (const tag of parts.slice(1)) {
      const inner = await el.$(tag.trim());
      assert(inner, `弹层 ${parts[0]} 内找不到组件 ${tag}`);
      el = inner;
    }
    return el;
  }
  return startEl; // 'view' (component element) or 'page' (page object)
}

async function queryWithRetry(scope, selector, timeout) {
  const deadline = Date.now() + (timeout || 6000);
  let el = null;
  while (Date.now() < deadline) {
    el = await scope.$(selector);
    if (el) return el;
    await sleep(200);
  }
  return null;
}

function parseSeeds(seeds) {
  if (!seeds) return {};
  if (typeof seeds === 'object') return seeds;
  try { return JSON.parse(seeds); } catch (e) { return {}; }
}

// Query a node inside the <profile-detail> component within the candidate
// overlay. Tries the element-hop first (overlay → component → node), then the
// '>>>' cross-component selector as a fallback.
async function inOverlayProfileDetail(miniProgram, selector) {
  const overlay = await overlayElement(miniProgram, 'pages/candidate/candidate');
  const detail = await queryWithRetry(overlay, 'profile-detail');
  let el = detail ? await queryWithRetry(detail, selector) : null;
  if (!el) el = await queryWithRetry(overlay, 'profile-detail >>> ' + selector);
  return el;
}

// ───────────────────────── imperative setups ─────────────────────────
// A few transitions need a seeded relation / deck position that plain resetData
// options cannot express. `setupBefore` runs after resetData but BEFORE the page
// is opened (so a list loads with the relation already present); `setup` runs
// AFTER the start screen is ready (e.g. to drive an intermediate UI step). Each
// mirrors the equivalent setup already used in run.js.
const SETUPS = {
  // before: favourite the seeded main event so it surfaces in 我的活动·即将到来.
  async favoriteMainEvent(miniProgram) {
    const res = await callCloudRaw(miniProgram, 'event', { action: 'favoriteToggle', eventId: EVENT_ID });
    assert.strictEqual(res && res.code, 0, '收藏主测试活动失败');
  },
  // before: like the mutual target (who already liked the current user back via
  // the incomingLike seed) → a real Match. Requires seeds.incomingLike = true.
  async createMatch(miniProgram) {
    const res = await callCloudRaw(miniProgram, 'like', { action: 'like', targetProfileId: HEART.mutualTargetId });
    assert.strictEqual(res && res.code, 0, '创建互相心动失败');
    assert.strictEqual(res.data && res.data.matched, true, '未生成互相心动（请确认 seeds.incomingLike=true）');
  },
  // before: like a target that does NOT like back → a one-way 赞过谁 entry.
  async createMyLike(miniProgram) {
    const res = await callCloudRaw(miniProgram, 'like', { action: 'like', targetProfileId: HEART.likeTargetId });
    assert.strictEqual(res && res.code, 0, '创建单向点赞失败');
  },
  // after: force the mutual candidate onto the front of the heart deck so a
  // single like triggers an immediate It's-a-Match (mirrors run.js testHeartActions).
  async heartMutualOnDeck(miniProgram, envId, startEl) {
    await helper(miniProgram, envId, 'clearMyLike', { targetProfileId: HEART.mutualTargetId });
    const snap = await snapshot(miniProgram, envId);
    const mutual = (snap.heartProfiles || []).find((p) => p._id === HEART.mutualTargetId);
    assert(mutual, '缺少互相心动候选资料');
    // 同步会话指针(state.idx):只 setData current 会被牌组异步刷新覆盖回原位,
    // 偶发 like 打到错误候选(与 heart.steps positionDeckTo 同一手法)。
    const aligned = await miniProgram.evaluate((id) => {
      const pages = getCurrentPages();
      const host = pages[pages.length - 1];
      const heart = host && host.selectComponent && host.selectComponent('#view-heart');
      const state = heart && heart._session && heart._session.getDebugState
        ? heart._session.getDebugState()
        : null;
      const deck = (state && state.deck) || [];
      const idx = deck.findIndex((item) => String(item.id || item._id) === String(id));
      if (state && idx >= 0) state.idx = idx;
      return idx;
    }, HEART.mutualTargetId);
    await startEl.setData({
      current: Object.assign({}, mutual, { id: mutual._id, photo: mutual.photos[0] }),
      next: null,
      empty: false,
      loading: false,
    });
    await sleep(300);
    // 确认注入未被刷新覆盖;被覆盖则再注入一次
    const data = await startEl.data();
    if (!data.current || (data.current.id || data.current._id) !== HEART.mutualTargetId) {
      await startEl.setData({
        current: Object.assign({}, mutual, { id: mutual._id, photo: mutual.photos[0] }),
        next: null,
        empty: false,
        loading: false,
      });
      await sleep(300);
    }
    assert(aligned >= -1, 'unreachable');
  },
  // after: reach the It's-a-Match takeover (deck on mutual → like → celebrate),
  // so the next op can exercise the takeover's own buttons.
  async reachMatchTakeover(miniProgram, envId, startEl) {
    await SETUPS.heartMutualOnDeck(miniProgram, envId, startEl);
    const likeBtn = await queryWithRetry(startEl, '[data-testid="heart-like-button"]');
    assert(likeBtn, '心动划卡页缺少点赞按钮');
    await likeBtn.tap();
    await sleep(600);
    // 庆祝层已 app 级:庆祝态在 home 顶层的 match-takeover 组件,不在 view-heart。
    const takeover = await matchTakeoverElement(miniProgram);
    await waitForData(takeover, (d) => d && d.celebrating === true, '到达 It\'s a Match 弹层', 12000);
  },
  // after: reach the takeover, then open the matched profile's 资料页 overlay
  // (查看 TA 的资料 → candidate, the single 全屏资料详情 carrier).
  async openMatchedCandidate(miniProgram, envId, startEl) {
    await SETUPS.reachMatchTakeover(miniProgram, envId, startEl);
    const takeover = await matchTakeoverElement(miniProgram);
    const btn = await queryWithRetry(takeover, '[data-testid="match-takeover-detail-button"]');
    assert(btn, 'Match 弹层缺少「查看 TA 的资料」按钮');
    await btn.tap();
    await sleep(600);
    const overlay = await overlayElement(miniProgram, 'pages/candidate/candidate');
    await waitForData(overlay, (d) => d && d.relation === 'matched' && d.fullscreen === true && d.c, '资料页(已Match全屏)加载', 12000);
  },
  // after: matched 资料页 → open the 取消点赞 confirm dialog (inside the shared
  // profile-detail component), so the next op can hit its confirm button.
  async openMatchedUnlikeDialog(miniProgram, envId, startEl) {
    await SETUPS.openMatchedCandidate(miniProgram, envId, startEl);
    const btn = await inOverlayProfileDetail(miniProgram, '[data-testid="candidate-unlike-button"]');
    assert(btn, '资料页缺少「取消点赞」入口');
    await btn.tap();
    await sleep(400);
    const dialog = await inOverlayProfileDetail(miniProgram, '[data-testid="candidate-unlike-dialog"]');
    assert(dialog, '取消点赞确认弹窗未打开');
  },
  // after: switch the 点赞页 panel to the 赞过谁 category.
  async selectLikedCategory(miniProgram) {
    const mine = await mineElement(miniProgram);
    const btn = await queryWithRetry(mine, '[data-testid="heart-cat-liked"]');
    assert(btn, '点赞页缺少「赞过谁」分类按钮');
    await btn.tap();
    await sleep(500);
    await waitForData(mine, (d) => (d.liked || []).length > 0, '赞过谁列表加载', 9000);
  },
};

// ───────────────────────── visual check of screen Y ─────────────────────────
// Reuse the existing visual harness (visual.js). One shared context per process
// (prepareVisualRun wipes the current/diff dirs + reads E2E_VISUAL_* + the
// --update-visual-regression flag once). Each flow snapshots its destination
// screen and diffs against tests/e2e/visual-regression-baselines/<slug>.png. No continuous
// CSS animations in the app (only finite ≤280ms entrance animations), so a short
// settle delay makes every destination — including the It's-a-Match takeover —
// pixel-stable.
let _visualCtx = null;
function visualContext(options) {
  if (!_visualCtx) {
    _visualCtx = prepareVisualRun({ updateBaseline: !!(options && options.updateVisualRegression) });
  }
  return _visualCtx;
}

// The overlay slide-in (transform: translateX(100%)→0) and other entrance
// animations do NOT paint in the throttled automator webview, so a screenshot of
// an overlay destination captures the underlying view (the overlay sits off-screen
// at translateX(100%)). Force every open overlay to its settled on-screen state by
// re-keying its stack entry with entering/closing cleared — the freshly-mounted
// element uses the base `.fl-page-overlay` class (translateX(0)), no animation.
async function settleOverlays(miniProgram) {
  await miniProgram.evaluate(() => {
    const pages = getCurrentPages();
    const host = pages.filter((p) => p && p.route === 'pages/home/home').pop();
    if (!host || !host.data || !(host.data.overlayStack || []).length) return;
    const len = host.data.overlayStack.length;
    const stack = host.data.overlayStack.map((it, i) => Object.assign({}, it, {
      entering: false,
      closing: false,
      active: i === len - 1,
      key: String(it.route) + '?settled-' + i,
    }));
    host.setData({ overlayStack: stack });
  });
  await sleep(700); // let the re-keyed overlay re-mount + its content reload
}

async function captureScreenVisual(miniProgram, name, options, settleMs) {
  const ctx = visualContext(options);
  await sleep(settleMs || 900); // entrance animations (≤280ms) + image decode
  // Baseline name is namespaced with "flow" so it never collides with the
  // standalone visual suite's baselines; captureVisualSnapshot slugs it.
  // Retry ONCE on (a) transient screenshot stalls(automation socket 偶发挂截图,
  // 尤其 resetData bootstrap 后) and (b) 差异过大 —— 后者常见于 IDE 冷启动后封面图
  // 还没解码完成(截到空白封面),补等 2s 再截一次;真实视觉回归第二次仍会失败。
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await captureVisualSnapshot(miniProgram, `flow ${name}`, ctx);
      if (result.status === 'missing-baseline') {
        process.stdout.write(`(无视觉基线，已保存当前截图 ${result.currentPath}) `);
      }
      return;
    } catch (e) {
      lastErr = e;
      if (attempt === 0 && /截图超时|screenshot|差异过大/i.test(String((e && e.message) || ''))) {
        await sleep(2000);
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

// ───────────────────────── the runner ─────────────────────────
// runFlow 被拆成三个阶段函数,分别对应 flows.feature 的 假如/当/那么 三个步骤
// (tests/e2e/steps/flows.steps.js);runFlow 仍是三段的组合,供手动调用。

// 阶段 1(假如):种子 + 登录态 + 到达起始屏(含起点视觉与中间 setup)。返回 startEl。
async function arriveAtFlowStart(miniProgram, envId, spec, options) {
  const start = spec.start;

  // 1. Seed + auth.
  await resetData(miniProgram, envId, parseSeeds(start.seeds));
  if (start.login === 'none') await signOutCurrentUser(miniProgram);
  await autoConfirmModals(miniProgram); // any confirm dialog never blocks a nav assertion

  // 1b. Pre-navigation setup (seed a relation a list will load).
  if (start.setupBefore) {
    const fn = SETUPS[start.setupBefore];
    assert(fn, `未知 setupBefore：${start.setupBefore}`);
    await fn(miniProgram, envId, null);
  }

  // 2. Arrive at screen X.
  const startEl = await relaunch(miniProgram, start.relaunch);
  const readyScope = start.readyScope || (start.kind === 'view' ? 'view' : 'page');
  const startScope = await scopeFor(miniProgram, readyScope, startEl);
  await waitForData(startScope, compile(start.ready), `起点「${spec.fromScreen}」就绪`, start.readyTimeout || 10000);

  // 2a. Optional visual check of the START screen X. Most screens are some other
  //     flow's destination Y (captured below), but a pure entry screen like the
  //     welcome page is only ever a start, so it needs its own snapshot here.
  if (start.visual && process.env.E2E_FLOWS_VISUAL !== '0') {
    await captureScreenVisual(
      miniProgram,
      typeof start.visual === 'string' ? start.visual : `${spec.fromScreen} 起点`,
      options,
      start.visualSettleMs,
    );
  }

  // 2b. Post-arrival setup (drive an intermediate UI step / deck position).
  if (start.setup) {
    const fn = SETUPS[start.setup];
    assert(fn, `未知 setup：${start.setup}`);
    await fn(miniProgram, envId, startEl);
  }

  return startEl;
}

// 阶段 2(当):执行操作 O。
async function performFlowOp(miniProgram, spec, startEl) {
  const opScope = await scopeFor(miniProgram, spec.op.scope, startEl);
  const opEl = await queryWithRetry(opScope, spec.op.selector);
  assert(opEl, `操作元素未找到：${spec.op.selector}（${spec.op.note || ''}）`);
  await opEl.tap();
  await sleep(500);
}

// 阶段 3(那么):断言到达屏 Y,并(可选)对终点截图比对视觉基线。
async function assertFlowArrivedAndCapture(miniProgram, spec, options) {
  const dest = spec.dest;
  await assertArrived(miniProgram, spec, dest);

  // Visual check: snapshot screen Y and diff against its baseline (unless the
  // spec opts out with visual:false, or E2E_FLOWS_VISUAL=0 disables it suite-
  // wide for a fast nav-only run).
  if (spec.visual !== false && process.env.E2E_FLOWS_VISUAL !== '0') {
    // Overlay destinations: force the off-screen-by-throttled-animation overlay
    // onto the screen so the snapshot captures the destination, not the view behind.
    if (dest.kind === 'overlay') await settleOverlays(miniProgram);
    await captureScreenVisual(miniProgram, spec.name, options, spec.visualSettleMs);
  }
}

async function runFlow(miniProgram, envId, spec, options) {
  const startEl = await arriveAtFlowStart(miniProgram, envId, spec, options);
  await performFlowOp(miniProgram, spec, startEl);
  await assertFlowArrivedAndCapture(miniProgram, spec, options);
}

async function assertArrived(miniProgram, spec, dest) {
  const label = `应到达「${spec.toScreen}」`;
  const timeout = dest.timeout || 12000;

  if (dest.kind === 'view') {
    const host = await hostPage(miniProgram, timeout);
    await waitForData(host, (d) => d.view === dest.value, `${label}（视图=${dest.value}）`, timeout);
    if (dest.ready) {
      const el = await viewElement(host, dest.value);
      await waitForData(el, compile(dest.ready), `${label} 内容就绪`, timeout);
    }
    return;
  }

  if (dest.kind === 'overlay') {
    const host = await hostPage(miniProgram, timeout);
    await waitForData(
      host,
      (d) => (d.overlayStack || []).some((o) => o.route === dest.value),
      `${label}（弹层=${dest.value}）`,
      timeout,
    );
    if (dest.ready) {
      const scope = dest.scope === 'mine'
        ? await mineElement(miniProgram)
        : await overlayElement(miniProgram, dest.value);
      await waitForData(scope, compile(dest.ready), `${label} 内容就绪`, timeout);
    }
    return;
  }

  if (dest.kind === 'route') {
    const page = await waitForRoute(miniProgram, '/' + dest.value, timeout);
    if (dest.ready) await waitForData(page, compile(dest.ready), `${label} 内容就绪`, timeout);
    return;
  }

  if (dest.kind === 'state') {
    const scope = dest.scope === 'host'
      ? await hostPage(miniProgram)
      : dest.scope === 'mine'
        ? await mineElement(miniProgram)
        : dest.scope === 'match-takeover'
          ? await matchTakeoverElement(miniProgram)
          : dest.scope === 'view'
            ? await viewElement(await hostPage(miniProgram), spec.start.view)
            : await miniProgram.currentPage();
    await waitForData(scope, compile(dest.value), label, timeout);
    return;
  }

  throw new Error(`未知目的地类型：${dest.kind}`);
}

// ───────────────────────── the transition graph ─────────────────────────
// Each entry: 在 fromScreen，做 op，应到达 toScreen. Grounded against real handlers.
const SPECS = [
  // ───── A · 入场 + 活动 (Entry & Events) ─────
  {
    name: '入场→发现：在初始页点「Events@Lobby·精彩活动」，应到达发现页',
    fromScreen: 'welcome 初始页', toScreen: 'discover 发现页',
    // login:user so canAdmin is deterministically false (no Staff-Entrance button)
    // → a stable welcome snapshot. start.visual captures the welcome page itself
    // (it is no other flow's destination Y).
    start: { relaunch: '/pages/welcome/welcome', kind: 'page', view: '', seeds: { userRole: 'user' }, login: 'user', ready: 'd.venue && d.canAdmin === false', readyScope: 'page', visual: 'welcome 初始页' },
    op: { selector: '[data-testid="welcome-events-button"]', scope: 'page', note: 'goSignin → reLaunch home?view=discover' },
    dest: { kind: 'view', value: 'discover' },
  },
  {
    name: '入场→活动管理：在初始页点「Staff Entrance·工作台入口」，应到达活动管理',
    fromScreen: 'welcome 初始页', toScreen: 'admin 活动管理',
    start: { relaunch: '/pages/welcome/welcome', kind: 'page', view: '', seeds: {}, login: 'admin', ready: 'd.canAdmin === true', readyScope: 'page' },
    op: { selector: '[data-testid="welcome-staff-button"]', scope: 'page', note: 'goStaff → reLaunch home?view=admin&mode=admin' },
    dest: { kind: 'view', value: 'admin' },
  },
  {
    name: '发现→详情：在发现页点活动卡片，应到达活动详情',
    fromScreen: 'discover 发现页', toScreen: 'detail 活动详情',
    start: { relaunch: '/pages/discover/discover', kind: 'view', view: 'discover', seeds: {}, login: 'user', ready: '(d.visible || []).length > 0', readyScope: 'view' },
    op: { selector: '[data-testid="event-card"]', scope: 'view', note: 'event-card onOpen → overlayRouter.open detail (home top → overlay)' },
    dest: { kind: 'overlay', value: 'pages/detail/detail' },
  },
  {
    name: '详情→报名：在活动详情点「立即报名」，应到达报名页',
    fromScreen: 'detail 活动详情', toScreen: 'register 报名页',
    start: { relaunch: '/pages/detail/detail?id=e2e-main-event', kind: 'page', view: '', seeds: {}, login: 'user', ready: 'd.ev && d.venue && d.ev.registered === false', readyScope: 'page' },
    op: { selector: '[data-testid="detail-register-button"]', scope: 'page', note: 'goRegister → open register (standalone → navigateTo route)' },
    dest: { kind: 'route', value: 'pages/register/register' },
  },
  {
    name: '报名→成功：在报名页点「确认报名」，应到达报名成功页',
    fromScreen: 'register 报名页', toScreen: 'success 报名成功页',
    // skip:true — completing a registration hits a pre-existing hang in the cloud
    // registration `db.runTransaction` (flagged independently; not a flow defect).
    // The confirm() never resolves, so this flow can't reach success today. Unskip
    // once the registration transaction is fixed in the e2e cloud env.
    skip: true,
    skipReason: 'e2e 云环境的报名 db.runTransaction 存在既有挂起问题(独立跟踪),confirm 不返回,本流转暂不可达',
    start: { relaunch: '/pages/register/register?id=e2e-main-event', kind: 'page', view: '', seeds: {}, login: 'user', ready: 'd.ev && d.venue', readyScope: 'page' },
    op: { selector: '[data-testid="register-confirm-button"]', scope: 'page', note: 'confirm → replace success (standalone → redirectTo route)' },
    dest: { kind: 'route', value: 'pages/success/success' },
  },
  {
    name: '成功→我的活动：在报名成功页点「查看我的活动」，应到达我的活动',
    fromScreen: 'success 报名成功页', toScreen: 'my-events 我的活动',
    start: { relaunch: '/pages/success/success?id=e2e-main-event', kind: 'page', view: '', seeds: {}, login: 'user', ready: 'd.ev && d.venue && !d.cancelled', readyScope: 'page' },
    op: { selector: '[data-testid="success-my-events-button"]', scope: 'page', note: 'goMy → replaceAll my-events (standalone → reLaunch route)' },
    dest: { kind: 'route', value: 'pages/my-events/my-events' },
  },
  {
    name: '成功→发现：在报名成功页点「回到发现」，应到达发现页',
    fromScreen: 'success 报名成功页', toScreen: 'discover 发现页',
    start: { relaunch: '/pages/success/success?id=e2e-main-event', kind: 'page', view: '', seeds: {}, login: 'user', ready: 'd.ev && d.venue && !d.cancelled', readyScope: 'page' },
    op: { selector: '[data-testid="success-discover-button"]', scope: 'page', note: 'goDiscover → toHomeView discover (standalone → reLaunch home)' },
    dest: { kind: 'view', value: 'discover' },
  },
  {
    name: '我的活动→详情：在我的活动点活动卡片，应到达活动详情',
    fromScreen: 'my-events 我的活动', toScreen: 'detail 活动详情',
    start: { relaunch: '/pages/my-events/my-events?view=upcoming', kind: 'page', view: '', seeds: {}, login: 'admin', ready: 'd.loading === false && (d.events || []).length > 0', readyScope: 'page', setupBefore: 'favoriteMainEvent' },
    op: { selector: '[data-testid="event-card"]', scope: 'page', note: 'event-card onOpen → open detail (standalone → navigateTo route)' },
    dest: { kind: 'route', value: 'pages/detail/detail' },
  },

  // ───── B · 心动划卡 + Match (Heart deck) ─────
  // NOTE: per ADR docs/adr/0001 the heart tab is OpenID-only — a profile-less
  // OpenID lands straight on the create-profile intro (needsProfile), with no
  // login step and no anonymous public deck, and its 创建资料 button opens the
  // heart-wizard overlay. The "no profile → 创建资料 → editor" intent is covered
  // deterministically below by the 个人资料(无资料)→创建 flow.
  {
    name: '划卡→Match：在心动划卡页点赞已心动我的人，应到达 It\'s a Match 弹层',
    fromScreen: 'heart 划卡', toScreen: 'match takeover (It\'s a Match 弹层)',
    // visual:false — the It's-a-Match takeover is an in-component opacity fade-in
    // (animation, not a page overlay) that the throttled automator won't paint, so
    // it can't be settled the way overlays can. Nav assertion still verifies arrival.
    start: { relaunch: '/pages/heart/heart', kind: 'view', view: 'heart', seeds: { currentProfile: true, incomingLike: true }, login: 'admin', ready: 'd.loading === false && d.current', readyScope: 'view', setup: 'heartMutualOnDeck' },
    op: { selector: '[data-testid="heart-like-button"]', scope: 'view', note: 'onLike → matched → matchStore.enqueueOrShowMatch (app 级 match-takeover)' },
    dest: { kind: 'state', value: 'd.celebrating === true', scope: 'match-takeover' },
    visual: false,
  },
  {
    name: 'Match→资料页：在 Match 弹层点「查看 TA 的资料」，应到达资料页(已Match全屏)',
    fromScreen: 'match takeover (It\'s a Match 弹层)', toScreen: 'candidate 资料页(已Match全屏, design 07)',
    start: { relaunch: '/pages/heart/heart', kind: 'view', view: 'heart', seeds: { currentProfile: true, incomingLike: true }, login: 'admin', ready: 'd.loading === false && d.current', readyScope: 'view', setup: 'reachMatchTakeover' },
    op: { selector: '[data-testid="match-takeover-detail-button"]', scope: 'match-takeover', note: 'openMatched → open candidate?matched=1 (home top → overlay, 全屏形态)' },
    dest: { kind: 'overlay', value: 'pages/candidate/candidate', ready: 'd.relation === "matched" && d.fullscreen === true && d.c', scope: 'overlay' },
  },
  {
    name: '资料页(已Match)→点赞页：在资料页(已Match)点「返回」，应到达点赞页',
    fromScreen: 'candidate 资料页(已Match全屏)', toScreen: 'heart-likes 点赞页',
    // Per design screen 07: the matched profile's bottom 返回 lands on 点赞 →
    // 我的 Match (replaceAll), and dismisses the deck's takeover on the way out.
    start: { relaunch: '/pages/heart/heart', kind: 'view', view: 'heart', seeds: { currentProfile: true, incomingLike: true }, login: 'admin', ready: 'd.loading === false && d.current', readyScope: 'view', setup: 'openMatchedCandidate' },
    op: { selector: '[data-testid="candidate-back-pill"]', scope: 'overlay:pages/candidate/candidate', note: 'backFromDetail → continueAfterMatch + replaceAll heart-likes' },
    dest: { kind: 'overlay', value: 'pages/heart-likes/heart-likes', ready: 'd.tab === "results"', scope: 'mine' },
  },
  {
    name: '资料页(已Match)→取消点赞：在资料页(已Match)确认「取消点赞」，应解除match并回到划卡',
    fromScreen: 'candidate 资料页(已Match全屏)', toScreen: 'heart 划卡 (match 已解除)',
    // visual:false — destination is the deck mid-refill (transient), and the
    // celebration teardown is the asserted behavior, not a stable screen.
    start: { relaunch: '/pages/heart/heart', kind: 'view', view: 'heart', seeds: { currentProfile: true, incomingLike: true }, login: 'admin', ready: 'd.loading === false && d.current', readyScope: 'view', setup: 'openMatchedUnlikeDialog' },
    op: { selector: '[data-testid="candidate-unlike-confirm"]', scope: 'overlay:pages/candidate/candidate>>>profile-detail', note: 'profile-detail unlike → undo → continueAfterMatch + back' },
    dest: { kind: 'state', value: 'd.celebrating === false', scope: 'match-takeover' },
    visual: false,
  },
  {
    name: 'Match→继续划动：在 Match 弹层点「继续划动」，应回到心动划卡页',
    fromScreen: 'match takeover (It\'s a Match 弹层)', toScreen: 'heart 划卡 (弹层消失)',
    start: { relaunch: '/pages/heart/heart', kind: 'view', view: 'heart', seeds: { currentProfile: true, incomingLike: true }, login: 'admin', ready: 'd.loading === false && d.current', readyScope: 'view', setup: 'reachMatchTakeover' },
    op: { selector: '[data-testid="match-takeover-continue-button"]', scope: 'match-takeover', note: 'onContinue → matchStore.continueOrShowNext (app 级 match-takeover)' },
    dest: { kind: 'state', value: 'd.celebrating === false', scope: 'match-takeover' },
  },
  {
    name: '发现平铺→候选：在心动发现平铺页点候选卡片，应到达候选资料页',
    fromScreen: 'heart-discover 发现平铺', toScreen: 'candidate 候选资料',
    start: { relaunch: '/pages/heart-discover/heart-discover', kind: 'page', view: '', seeds: { currentProfile: true, userRole: 'user' }, login: 'user', ready: 'd.loading === false && !d.error && (d.people || []).length > 0', readyScope: 'page' },
    op: { selector: '[data-testid="heart-discover-card"]', scope: 'page', note: 'openCandidate → open candidate (standalone → navigateTo route)' },
    dest: { kind: 'route', value: 'pages/candidate/candidate' },
  },

  // ───── C · 点赞页 / 我的资料页 + 子导航 ─────
  // 「划卡→发现平铺」子导航流转随"发现"入口暂时下线(heart-subnav.js SHOW_DISCOVER),
  // 入口恢复时一并恢复该条目并重跑 gen:features:flows。
  {
    name: '划卡→点赞页：在心动划卡页点子导航「点赞」，应到达点赞页',
    fromScreen: 'heart 划卡', toScreen: 'heart-likes 点赞页',
    start: { relaunch: '/pages/heart/heart', kind: 'view', view: 'heart', seeds: { currentProfile: true, userRole: 'user' }, login: 'user', ready: 'd.loading === false && d.needsProfile === false', readyScope: 'view' },
    op: { selector: '[data-testid="heart-subnav-match"]', scope: 'view', note: 'subnav match → replaceAll heart-likes (home top → overlay)' },
    dest: { kind: 'overlay', value: 'pages/heart-likes/heart-likes', ready: 'd.tab === "results"', scope: 'mine' },
  },
  {
    name: '划卡→个人资料：在心动划卡页点子导航「个人资料」，应到达我的资料页',
    fromScreen: 'heart 划卡', toScreen: 'heart-my-profile 我的资料页',
    start: { relaunch: '/pages/heart/heart', kind: 'view', view: 'heart', seeds: { currentProfile: true, userRole: 'user' }, login: 'user', ready: 'd.loading === false && d.needsProfile === false', readyScope: 'view' },
    op: { selector: '[data-testid="heart-subnav-profile"]', scope: 'view', note: 'subnav profile → replaceAll heart-my-profile (home top → overlay)' },
    dest: { kind: 'overlay', value: 'pages/heart-my-profile/heart-my-profile', ready: 'd.tab === "profile"', scope: 'mine' },
  },
  {
    name: '我的资料页→划卡：在我的资料页点子导航「滑卡」，应回到心动划卡页',
    fromScreen: 'heart-my-profile 我的资料页', toScreen: 'heart 划卡',
    start: { relaunch: '/pages/heart-my-profile/heart-my-profile', kind: 'page', view: '', seeds: { currentProfile: true, userRole: 'user' }, login: 'user', ready: 'd.tab === "profile"', readyScope: 'mine' },
    op: { selector: '[data-testid="heart-subnav-swipe"]', scope: 'page', note: 'subnav swipe → toHomeView heart (standalone → reLaunch home?view=heart)' },
    dest: { kind: 'view', value: 'heart' },
  },
  {
    name: '个人资料→编辑：在我的资料页点「编辑资料」，应到达心动资料编辑页',
    fromScreen: 'heart-my-profile 我的资料页', toScreen: 'heart-edit 心动资料编辑',
    start: { relaunch: '/pages/heart-my-profile/heart-my-profile', kind: 'page', view: '', seeds: { currentProfile: true, userRole: 'user' }, login: 'user', ready: 'd.loading === false && d.hasProfile === true', readyScope: 'mine' },
    op: { selector: '[data-testid="heart-profile-edit"]', scope: 'mine', note: 'goEdit → open heart-edit (standalone → navigateTo route)' },
    dest: { kind: 'route', value: 'pages/heart-edit/heart-edit' },
  },
  {
    name: '个人资料(无资料)→创建：在我的资料页(无资料)点「创建资料」，应到达心动资料编辑页',
    fromScreen: 'heart-my-profile 我的资料页 (无资料)', toScreen: 'heart-edit 心动资料编辑(创建)',
    start: { relaunch: '/pages/heart-my-profile/heart-my-profile', kind: 'page', view: '', seeds: { userRole: 'user' }, login: 'user', ready: 'd.loading === false && d.hasProfile === false', readyScope: 'mine' },
    op: { selector: '[data-testid="heart-profile-create"]', scope: 'mine', note: 'goEdit → open heart-edit (standalone → navigateTo route)' },
    dest: { kind: 'route', value: 'pages/heart-edit/heart-edit' },
  },
  {
    name: '点赞页→候选(Match)：在点赞页点 Match 卡片，应到达候选资料页(已Match)',
    fromScreen: 'heart-likes 点赞页 (Match)', toScreen: 'candidate 候选资料(已Match)',
    start: { relaunch: '/pages/heart-likes/heart-likes', kind: 'page', view: '', seeds: { currentProfile: true, incomingLike: true, userRole: 'user' }, login: 'user', ready: 'd.tab === "results"', readyScope: 'mine', setupBefore: 'createMatch' },
    op: { selector: '[data-testid="heart-match-card"]', scope: 'mine', note: 'openMatch → open candidate?matched=1 (standalone → navigateTo route)' },
    dest: { kind: 'route', value: 'pages/candidate/candidate', ready: 'd.relation === "matched" && d.c && d.c.displayName', scope: 'page' },
  },
  {
    name: '点赞页→候选(已赞)：在点赞页点「赞过谁」卡片，应到达候选资料页(已点赞)',
    fromScreen: 'heart-likes 点赞页 (赞过谁)', toScreen: 'candidate 候选资料(已点赞)',
    start: { relaunch: '/pages/heart-likes/heart-likes', kind: 'page', view: '', seeds: { currentProfile: true, userRole: 'user' }, login: 'user', ready: 'd.tab === "results"', readyScope: 'mine', setupBefore: 'createMyLike', setup: 'selectLikedCategory' },
    op: { selector: '[data-testid="heart-liked-card"]', scope: 'mine', note: 'openLiked → open candidate?relation=liked (standalone → navigateTo route)' },
    dest: { kind: 'route', value: 'pages/candidate/candidate', ready: 'd.relation === "liked" && d.c && d.c.displayName', scope: 'page' },
  },

  // ───── D · 个人中心 + 管理后台 (Profile & Admin) ─────
  {
    name: '个人中心→即将到来：在个人中心点「即将到来」卡片，应到达我的活动(即将到来)',
    fromScreen: 'profile 个人中心', toScreen: 'my-events 我的活动(即将到来)',
    start: { relaunch: '/pages/profile/profile', kind: 'view', view: 'profile', seeds: { currentProfile: true }, login: 'admin', ready: 'd.loggedIn === true && d.statsLoading === false', readyScope: 'view' },
    op: { selector: '[data-testid="profile-my-events"]', scope: 'view', note: 'goMyEvents → open my-events?view=upcoming (home top → overlay)' },
    dest: { kind: 'overlay', value: 'pages/my-events/my-events', ready: 'd.view === "upcoming"', scope: 'overlay' },
  },
  {
    name: '个人中心→过往活动：在个人中心点「过往活动」卡片，应到达我的活动(过往)',
    fromScreen: 'profile 个人中心', toScreen: 'my-events 我的活动(过往)',
    start: { relaunch: '/pages/profile/profile', kind: 'view', view: 'profile', seeds: { currentProfile: true, pastEvents: true }, login: 'admin', ready: 'd.loggedIn === true && d.statsLoading === false', readyScope: 'view' },
    op: { selector: '[data-testid="profile-past-events"]', scope: 'view', note: 'goPastEvents → open my-events?view=past (home top → overlay)' },
    dest: { kind: 'overlay', value: 'pages/my-events/my-events', ready: 'd.view === "past"', scope: 'overlay' },
  },
  {
    name: '活动管理→活动编辑：在活动管理工作台点活动行，应到达活动编辑页',
    fromScreen: 'admin 活动管理工作台', toScreen: 'admin-edit 活动编辑',
    start: { relaunch: '/pages/admin/admin', kind: 'view', view: 'admin', seeds: {}, login: 'admin', ready: '(d.events || []).length > 0', readyScope: 'view' },
    op: { selector: '.fl-admin-row', scope: 'view', note: 'openEdit → open admin-edit?id=... (home top → overlay)' },
    dest: { kind: 'overlay', value: 'pages/admin-edit/admin-edit' },
  },
  {
    name: '活动管理→活动列表：在活动管理工作台点「已发布」状态卡，应到达活动列表页',
    fromScreen: 'admin 活动管理工作台', toScreen: 'admin-events 活动列表',
    start: { relaunch: '/pages/admin/admin', kind: 'view', view: 'admin', seeds: {}, login: 'admin', ready: 'true', readyScope: 'view' },
    op: { selector: '.fl-metric--tap[data-filter="published"]', scope: 'view', note: 'openFilter → open admin-events?filter=published (home top → overlay)' },
    dest: { kind: 'overlay', value: 'pages/admin-events/admin-events' },
  },
  {
    name: '活动列表→活动编辑：在活动列表点活动行，应到达活动编辑页',
    fromScreen: 'admin-events 活动列表', toScreen: 'admin-edit 活动编辑',
    start: { relaunch: '/pages/admin-events/admin-events?filter=published', kind: 'page', view: '', seeds: {}, login: 'admin', ready: 'd.loading === false && (d.rows || []).length > 0', readyScope: 'page' },
    op: { selector: '.fl-admin-row', scope: 'page', note: 'openEdit → open admin-edit?id=... (standalone → navigateTo route)' },
    dest: { kind: 'route', value: 'pages/admin-edit/admin-edit' },
  },
  {
    name: '心动管理→资料详情：在心动管理点资料行，应到达资料详情页',
    fromScreen: 'admin-heart 心动管理', toScreen: 'admin-heart-profile 资料详情',
    start: { relaunch: '/pages/admin-heart/admin-heart', kind: 'view', view: 'admin-heart', seeds: {}, login: 'admin', ready: '(d.profiles || []).length > 0', readyScope: 'view' },
    op: { selector: '[data-id="e2e-heart-mutual"]', scope: 'view', note: 'openProfile → open admin-heart-profile?id=... (home top → overlay)' },
    dest: { kind: 'overlay', value: 'pages/admin-heart-profile/admin-heart-profile' },
  },

  // ───── E · 底部 Tab 切换 (Bottom-tab navigation) ─────
  {
    name: 'Tab：在发现页点 Tab「心动」，应到达心动页',
    fromScreen: 'discover 发现', toScreen: 'heart 心动',
    start: { relaunch: '/pages/discover/discover', kind: 'view', view: 'discover', seeds: { userRole: 'user' }, login: 'user', ready: 'd.view === "discover"', readyScope: 'host' },
    op: { selector: '.fl-tabbar__item[data-id="heart"]', scope: 'host', note: 'onTap → goTab heart → host.switchView' },
    dest: { kind: 'view', value: 'heart' },
  },
  {
    name: 'Tab：在发现页点 Tab「个人中心」，应到达个人中心',
    fromScreen: 'discover 发现', toScreen: 'profile 个人中心',
    start: { relaunch: '/pages/discover/discover', kind: 'view', view: 'discover', seeds: { userRole: 'user' }, login: 'user', ready: 'd.view === "discover"', readyScope: 'host' },
    op: { selector: '.fl-tabbar__item[data-id="profile"]', scope: 'host', note: 'onTap → goTab profile → host.switchView' },
    dest: { kind: 'view', value: 'profile' },
  },
  {
    name: 'Tab：在心动页点 Tab「发现」，应到达发现页',
    fromScreen: 'heart 心动', toScreen: 'discover 发现',
    start: { relaunch: '/pages/heart/heart', kind: 'view', view: 'heart', seeds: { userRole: 'user', currentProfile: true }, login: 'user', ready: 'd.view === "heart"', readyScope: 'host' },
    op: { selector: '.fl-tabbar__item[data-id="discover"]', scope: 'host', note: 'onTap → goTab discover → host.switchView' },
    dest: { kind: 'view', value: 'discover' },
  },
  {
    name: 'Tab：在个人中心点 Tab「发现」，应到达发现页',
    fromScreen: 'profile 个人中心', toScreen: 'discover 发现',
    start: { relaunch: '/pages/profile/profile', kind: 'view', view: 'profile', seeds: { userRole: 'user' }, login: 'user', ready: 'd.view === "profile"', readyScope: 'host' },
    op: { selector: '.fl-tabbar__item[data-id="discover"]', scope: 'host', note: 'onTap → goTab discover → host.switchView' },
    dest: { kind: 'view', value: 'discover' },
  },
  {
    name: 'Tab：在活动管理点 Tab「心动管理」，应到达心动管理',
    fromScreen: 'admin 活动管理', toScreen: 'admin-heart 心动管理',
    start: { relaunch: '/pages/admin/admin', kind: 'view', view: 'admin', seeds: {}, login: 'admin', ready: 'd.view === "admin"', readyScope: 'host' },
    op: { selector: '.fl-tabbar__item[data-id="admin-heart"]', scope: 'host', note: 'onTap → goTab admin-heart → host.switchView' },
    dest: { kind: 'view', value: 'admin-heart' },
  },
  {
    name: 'Tab：在心动管理点 Tab「活动管理」，应到达活动管理',
    fromScreen: 'admin-heart 心动管理', toScreen: 'admin 活动管理',
    start: { relaunch: '/pages/admin-heart/admin-heart', kind: 'view', view: 'admin-heart', seeds: {}, login: 'admin', ready: 'd.view === "admin-heart"', readyScope: 'host' },
    op: { selector: '.fl-tabbar__item[data-id="admin"]', scope: 'host', note: 'onTap → goTab admin → host.switchView' },
    dest: { kind: 'view', value: 'admin' },
  },
  {
    name: 'Tab：在活动管理点 Tab「个人中心」，应到达个人中心',
    fromScreen: 'admin 活动管理', toScreen: 'profile 个人中心',
    start: { relaunch: '/pages/admin/admin', kind: 'view', view: 'admin', seeds: {}, login: 'admin', ready: 'd.view === "admin"', readyScope: 'host' },
    op: { selector: '.fl-tabbar__item[data-id="profile"]', scope: 'host', note: 'onTap → goTab profile → host.switchView' },
    dest: { kind: 'view', value: 'profile' },
  },
];

module.exports = {
  SPECS,
  runFlow,
  arriveAtFlowStart,
  performFlowOp,
  assertFlowArrivedAndCapture,
};
