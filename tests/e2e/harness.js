const assert = require('assert');
const automator = require('miniprogram-automator');
const { findCliPath } = require('./project');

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

async function relaunch(miniProgram, pagePath) {
  const page = await miniProgram.reLaunch(pagePath);
  await waitForPage(page);
  return page;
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

async function callCloud(miniProgram, name, data) {
  const res = await miniProgram.evaluate(({ functionName, payload }) => new Promise((resolve) => {
    wx.cloud.callFunction({
      name: functionName,
      data: payload,
      success: (r) => resolve({ ok: true, result: r.result }),
      fail: (e) => resolve({ ok: false, error: e }),
    });
  }), { functionName: name, payload: data || {} });

  if (!res || !res.ok) {
    throw new Error(`云函数 ${name} 调用失败：${JSON.stringify(res && res.error)}`);
  }
  if (!res.result || res.result.code !== 0) {
    throw new Error(`云函数 ${name} 返回失败：${JSON.stringify(res.result)}`);
  }
  return res.result.data;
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
  waitForPage,
  tap,
  textOf,
  classOf,
  dataOf,
  resetData,
  snapshot,
  helper,
  autoConfirmModals,
  dumpState,
  sleep,
};
