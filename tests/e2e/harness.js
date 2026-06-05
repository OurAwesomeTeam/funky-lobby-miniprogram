const assert = require('assert');
const automator = require('miniprogram-automator');
const { findCliPath } = require('./project');
// Same legacy-name → gateway-domain table the client uses, so tests that call a
// business function by its old name (e.g. 'heartProfile') are routed to `api`.
const { DOMAIN_OF } = require('../../utils/contract.js');

patchAutomatorVersionCheck();

async function launch(projectPath) {
  const options = {
    cliPath: findCliPath(),
    projectPath,
  };
  if (process.env.WECHAT_DEVTOOLS_PORT) {
    options.port = Number(process.env.WECHAT_DEVTOOLS_PORT);
  }
  return automator.launch(options);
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
    throw new Error(`页面跳转失败：${targetUrl} ${JSON.stringify(result && result.error)}`);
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

module.exports = {
  launch,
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
};
