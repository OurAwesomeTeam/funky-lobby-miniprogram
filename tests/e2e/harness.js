const assert = require('assert');
const automator = require('miniprogram-automator');
const { findCliPath } = require('./project');
// Same legacy-name → gateway-domain table the client uses, so tests that call a
// business function by its old name (e.g. 'heartProfile') are routed to `api`.
const { DOMAIN_OF } = require('../../utils/contract.js');

patchAutomatorVersionCheck();

async function launch(projectPath, extra) {
  const options = {
    cliPath: findCliPath(),
    projectPath,
  };
  if (process.env.WECHAT_DEVTOOLS_PORT) {
    options.port = Number(process.env.WECHAT_DEVTOOLS_PORT);
  }
  Object.assign(options, extra || {});
  return automator.launch(options);
}

// 各 spec 进程按 globalSetup 留下的 wsEndpoint 复连同一个 DevTools 实例。
// connect() 内部也会走 checkVersion(),本模块加载时的 prototype 补丁同样覆盖它。
async function connect(wsEndpoint) {
  return automator.connect({ wsEndpoint });
}

function patchAutomatorVersionCheck() {
  try {
    const MiniProgram = require('miniprogram-automator/out/MiniProgram').default;
    const cmpVersion = require('licia/cmpVersion');
    MiniProgram.prototype.checkVersion = async function checkVersion() {
      const info = await this.send('Tool.getInfo');
      const sdkVersion = info && info.SDKVersion;
      if (!sdkVersion || sdkVersion === 'dev') return;
      if (cmpVersion(sdkVersion, '2.7.3') < 0) {
        throw new Error(`基础库版本需不小于 2.7.3，当前版本 ${sdkVersion}`);
      }
    };
  } catch (e) {
    // Keep tests runnable if automator changes its internal file layout.
  }
}

// The 5 former tab pages are now views inside one host page (pages/home/home).
// Tests still relaunch them by their old route for readability; we map those to
// the host with the matching ?view= and hand back the view's component element,
// whose data()/setData()/callMethod()/$()/$$() stand in for the old page object
// (mirroring how the suite already reads the <heart-mine> component element).
const TAB_VIEWS = ['discover', 'heart', 'profile', 'admin', 'admin-heart'];

function tabViewOf(pagePath) {
  const m = /^pages\/([^/]+)\//.exec(normalizeRoute(pagePath));
  const name = m && m[1];
  return TAB_VIEWS.indexOf(name) !== -1 ? name : null;
}

async function relaunch(miniProgram, pagePath) {
  const view = tabViewOf(pagePath);
  const targetUrl = view ? `/pages/home/home?view=${view}` : pagePath;
  const result = await miniProgram.evaluate(function relaunchInApp(url) {
    function nav(method) {
      return new Promise(function resolveLaunch(resolve) {
        wx[method]({
          url: url,
          success: function success() { resolve({ ok: true, method: method }); },
          fail: function fail(error) { resolve({ ok: false, method: method, error: error }); },
        });
      });
    }
    return nav('redirectTo').then(function afterRedirect(res) {
      if (res.ok) return res;
      return nav('reLaunch');
    });
  }, targetUrl);
  if (!result || !result.ok) {
    // 长会话退化时应用内 redirectTo/reLaunch 会 "reLaunch:fail timeout" ——
    // 退回 DevTools 驱动的 miniProgram.reLaunch(走自动化协议,不依赖页面侧 JS 调度)。
    try {
      await miniProgram.reLaunch(targetUrl);
    } catch (e) {
      throw new Error(`页面跳转失败：${targetUrl} ${JSON.stringify(result && result.error)}（DevTools 级重试也失败: ${e && e.message}）`);
    }
  }
  const page = await waitForRoute(miniProgram, view ? '/pages/home/home' : pagePath);
  await waitForPage(page);
  if (view) return waitForViewElement(page, view);
  return page;
}

async function waitForViewElement(page, view, timeout) {
  const deadline = Date.now() + (timeout || 5000);
  let el = null;
  while (Date.now() < deadline) {
    el = await page.$('#view-' + view);
    if (el) return el;
    await sleep(200);
  }
  throw new Error(`找不到视图组件 #view-${view}`);
}

async function waitForRoute(miniProgram, pagePath, timeout) {
  const expected = normalizeRoute(pagePath);
  const deadline = Date.now() + (timeout || 10000);
  let current = null;
  while (Date.now() < deadline) {
    current = await miniProgram.currentPage();
    if (normalizeRoute(current.path) === expected) return current;
    await sleep(300);
  }
  throw new Error(`页面跳转等待超时：期望 ${expected}，实际 ${current && current.path}`);
}

function normalizeRoute(pagePath) {
  return String(pagePath || '').replace(/^\//, '').split('?')[0];
}

async function waitForPage(page) {
  if (page.waitFor) await page.waitFor(800);
  else await sleep(800);
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function tap(page, selector) {
  const el = await page.$(selector);
  assert(el, `找不到元素：${selector}`);
  await el.tap();
  await waitForPage(page);
}

async function triggerTap(page, selector) {
  const el = await page.$(selector);
  assert(el, `找不到元素：${selector}`);
  await el.trigger('tap');
  await waitForPage(page);
}

async function textOf(page, selector) {
  const el = await page.$(selector);
  assert(el, `找不到元素：${selector}`);
  return el.text();
}

async function classOf(page, selector) {
  const el = await page.$(selector);
  assert(el, `找不到元素：${selector}`);
  return el.attribute('class');
}

async function dataOf(page) {
  return page.data();
}

async function waitForData(page, predicate, label, timeout) {
  const deadline = Date.now() + (timeout || 8000);
  let lastData = null;
  while (Date.now() < deadline) {
    lastData = await page.data();
    if (predicate(lastData)) return lastData;
    await sleep(300);
  }
  throw new Error(`${label || '页面数据'} 等待超时：${JSON.stringify(lastData)}`);
}

async function callCloudRaw(miniProgram, name, data) {
  let functionName = name;
  let payload = data || {};
  const domain = DOMAIN_OF[name];
  if (domain) {
    functionName = 'api';
    payload = Object.assign({ domain }, payload);
  }
  const res = await miniProgram.evaluate((input) => new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const timer = setTimeout(() => finish({
      ok: false,
      error: { errMsg: `cloud function timeout: ${input.functionName}` },
    }), input.timeoutMs);
    wx.cloud.callFunction({
      name: input.functionName,
      data: input.payload,
      success: (r) => {
        clearTimeout(timer);
        finish({ ok: true, result: r.result });
      },
      fail: (e) => {
        clearTimeout(timer);
        finish({ ok: false, error: e });
      },
    });
  }), { functionName, payload, timeoutMs: 20000 });

  if (!res || !res.ok) {
    throw new Error(`云函数 ${name} 调用失败：${JSON.stringify(res && res.error)}`);
  }
  return res.result;
}

async function callCloud(miniProgram, name, data) {
  const result = await callCloudRaw(miniProgram, name, data);
  if (!result || result.code !== 0) {
    throw new Error(`云函数 ${name} 返回失败：${JSON.stringify(result)}`);
  }
  return result.data;
}

async function resetData(miniProgram, envId, options) {
  const data = await callCloud(miniProgram, 'e2eTestHelper', Object.assign({
    action: 'reset',
    envId,
  }, options || {}));

  await miniProgram.evaluate(() => new Promise((resolve) => {
    try { wx.clearStorageSync(); } catch (e) {}
    // App 级 "It's a Match!" 庆祝层 store 是常驻单例:relaunch 不重建运行环境,生产代码也没有
    // 复位它的调用方(旧架构的 matchCelebrating 在 view-heart 上,relaunch 即归零)。逐用例
    // reset,免得上一条残留的 celebrating 漏进下一条的 celebrating===false 断言、残留的已知
    // Match 名单让被动弹层判定不再触发。经常驻 home 顶层的 match-takeover 触达单例;不在 home
    // 时跳过——会残留庆祝态的上一条用例必停在 home(庆祝层 app 级、只盖在 home 上)。
    try {
      const home = getCurrentPages().filter((p) => p && p.route === 'pages/home/home').pop();
      const takeover = home && home.selectComponent && home.selectComponent('#match-takeover');
      if (takeover && takeover._matchStore && takeover._matchStore.reset) takeover._matchStore.reset();
      // 约会邀约 store 同为常驻单例:逐用例复位浮层/列表状态与启动检查标记。
      // date-overlay 挂在多个宿主上(home / candidate / heart-invites),上一条
      // 用例可能停在独立路由(栈里没有 home),所以遍历页面栈找任一实例触达。
      const pages = getCurrentPages();
      for (let i = pages.length - 1; i >= 0; i -= 1) {
        const page = pages[i];
        const dateOverlay = page && page.selectComponent && page.selectComponent('#date-overlay');
        if (dateOverlay && dateOverlay._inviteStore && dateOverlay._inviteStore.reset) {
          dateOverlay._inviteStore.reset();
          break;
        }
      }
    } catch (e) {}
    const app = getApp();
    if (!app || !app.bootstrap) {
      resolve(null);
      return;
    }
    Promise.resolve(app.bootstrap()).then(resolve).catch(resolve);
  }));

  return data;
}

async function snapshot(miniProgram, envId) {
  return callCloud(miniProgram, 'e2eTestHelper', { action: 'snapshot', envId });
}

async function helper(miniProgram, envId, action, payload) {
  return callCloud(miniProgram, 'e2eTestHelper', Object.assign({ action, envId }, payload || {}));
}

async function autoConfirmModals(miniProgram) {
  await miniProgram.evaluate(() => {
    wx.showModal = (opts) => {
      const result = { confirm: true, cancel: false };
      if (opts && opts.success) opts.success(result);
      if (opts && opts.complete) opts.complete(result);
    };
    return true;
  });
}

async function dumpState(miniProgram) {
  const pages = await miniProgram.evaluate(() => {
    const stack = getCurrentPages();
    return stack.map((p) => ({ route: p.route, data: p.data }));
  }).catch((e) => ({ error: e && e.message }));
  return JSON.stringify(pages, null, 2);
}

// Element geometry: combine offset() (position) + size() into one rect.
async function rectOf(el) {
  const [offset, size] = await Promise.all([el.offset(), el.size()]);
  return {
    left: offset.left,
    top: offset.top,
    width: size.width,
    height: size.height,
    right: offset.left + size.width,
    bottom: offset.top + size.height,
  };
}

// Assert a ROW (or column) of sibling elements lays out cleanly. Catches the
// class of visual bug that throws no error and logs no warning: a button/chip
// group that renders overlapping, unequal-width, misaligned, or jammed (e.g. a
// design <button> ported to a <view> losing default centering/sizing).
//
// `scope` is either a resolved element array, or an element/page to query with
// `selector` (use the component element that owns the markup so the query stays
// in scope — e.g. mineEl(page) for .fl-heart-cat__btn).
//
// opts: { direction:'horizontal'|'vertical', count, equalMain, equalCross,
//   alignedCross, noOverlap, minSize, tol, container, label }
async function assertRowLayout(scope, selector, opts) {
  if (Array.isArray(scope)) { opts = selector || {}; }
  else { opts = opts || {}; }
  const {
    direction = 'horizontal',
    count,
    equalMain = true,    // equal main-axis size (width if horizontal)
    equalCross = true,   // equal cross-axis size (height if horizontal)
    alignedCross = true, // shared cross-axis start (top if horizontal)
    noOverlap = true,
    minSize = 8,
    tol = 1.5,
    container,           // element/selector the items must fit inside
    centeredInner,       // selector for each item's content (e.g. 'text'): assert it sits centered in the item
    centerTol = 6,       // px tolerance for the content centering check
    label = Array.isArray(scope) ? 'row' : String(selector),
  } = opts;

  const els = Array.isArray(scope)
    ? scope.filter(Boolean)
    : await scope.$$(selector);
  assert(els.length > 0, `布局检查：未找到元素 ${label}`);
  if (count != null) {
    assert.strictEqual(els.length, count, `布局检查：${label} 数量应为 ${count}，实际 ${els.length}`);
  }

  const rects = await Promise.all(els.map(rectOf));
  rects.forEach((r, i) => {
    assert(r.width > minSize && r.height > minSize,
      `布局检查：${label}[${i}] 尺寸异常 ${JSON.stringify(r)}`);
  });

  const horiz = direction !== 'vertical';
  const mainStart = (r) => (horiz ? r.left : r.top);
  const mainEnd = (r) => (horiz ? r.right : r.bottom);
  const mainSize = (r) => (horiz ? r.width : r.height);
  const crossStart = (r) => (horiz ? r.top : r.left);
  const crossSize = (r) => (horiz ? r.height : r.width);
  const fmt = (a) => a.map((v) => v.toFixed(1)).join(', ');

  if (noOverlap) {
    const sorted = rects.slice().sort((a, b) => mainStart(a) - mainStart(b));
    for (let i = 1; i < sorted.length; i += 1) {
      assert(mainStart(sorted[i]) >= mainEnd(sorted[i - 1]) - tol,
        `布局检查：${label} 元素重叠（#${i} 起点 ${mainStart(sorted[i]).toFixed(1)} < #${i - 1} 终点 ${mainEnd(sorted[i - 1]).toFixed(1)}）`);
    }
  }
  if (equalMain) {
    const sizes = rects.map(mainSize);
    assert(Math.max(...sizes) - Math.min(...sizes) <= tol + 0.5,
      `布局检查：${label} ${horiz ? '宽度' : '高度'}不一致 [${fmt(sizes)}]`);
  }
  if (equalCross) {
    const sizes = rects.map(crossSize);
    assert(Math.max(...sizes) - Math.min(...sizes) <= tol + 0.5,
      `布局检查：${label} ${horiz ? '高度' : '宽度'}不一致 [${fmt(sizes)}]`);
  }
  if (alignedCross) {
    const starts = rects.map(crossStart);
    assert(Math.max(...starts) - Math.min(...starts) <= tol,
      `布局检查：${label} ${horiz ? '顶部' : '左边'}未对齐 [${fmt(starts)}]`);
  }
  if (container) {
    const cEl = typeof container === 'string'
      ? (Array.isArray(scope) ? null : await scope.$(container))
      : container;
    assert(cEl, `布局检查：未找到容器 ${container}`);
    const c = await rectOf(cEl);
    rects.forEach((r, i) => {
      assert(
        r.left >= c.left - tol && r.right <= c.right + tol
        && r.top >= c.top - tol && r.bottom <= c.bottom + tol,
        `布局检查：${label}[${i}] 溢出容器（item ${JSON.stringify(r)} vs container ${JSON.stringify(c)}）`,
      );
    });
  }
  // Content centering: catches "text jammed to a corner of an otherwise
  // correctly-sized box" — exactly the <button>→<view> bug, which the box-level
  // checks above CANNOT see (the box stays equal-width and non-overlapping).
  if (centeredInner) {
    for (let i = 0; i < els.length; i += 1) {
      const inner = await els[i].$(centeredInner);
      assert(inner, `布局检查：${label}[${i}] 找不到内部元素 ${centeredInner}（无法判断居中）`);
      const r = rects[i];
      const ir = await rectOf(inner);
      const dx = Math.abs((ir.left + ir.width / 2) - (r.left + r.width / 2));
      const dy = Math.abs((ir.top + ir.height / 2) - (r.top + r.height / 2));
      assert(dx <= centerTol && dy <= centerTol,
        `布局检查：${label}[${i}] 内容未居中（偏移 dx=${dx.toFixed(1)} dy=${dy.toFixed(1)} > ${centerTol}px）`);
    }
  }
  return rects;
}

module.exports = {
  launch,
  connect,
  relaunch,
  waitForRoute,
  waitForPage,
  tap,
  triggerTap,
  textOf,
  classOf,
  dataOf,
  waitForData,
  callCloudRaw,
  resetData,
  snapshot,
  helper,
  autoConfirmModals,
  dumpState,
  sleep,
  rectOf,
  assertRowLayout,
};
