// 步骤实现共享的等待/查询工具(从旧 run.js 原样移植,行为不变)。
const assert = require('assert');
const { waitForRoute, waitForData, snapshot, sleep, tap } = require('../harness');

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

async function eventIdsOnPage(page) {
  const rows = await page.$$('[data-testid="my-event-row"]');
  const ids = [];
  for (const row of rows) {
    ids.push(await row.attribute('data-event-id'));
  }
  return ids;
}

// 点击会销毁当前页面的按钮(navigateBack 等):page destroyed 不算失败。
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

// 候选资料内容(照片轮播、分区、危险区及其确认弹窗)在共享 <profile-detail>
// 组件里。automator 选择器不穿透自定义组件:先定位组件元素再在其中查询,
// '>>>' 跨组件选择器兜底。scope 可以是独立候选页(Page)或 home 弹层元素。
async function detailEl(scope) {
  return waitForSelector(scope, 'profile-detail', '候选资料 profile-detail 组件');
}

async function waitForDetailSelector(scope, selector, label, timeout) {
  const detail = await detailEl(scope);
  const deadline = Date.now() + (timeout || 8000);
  let el = null;
  while (Date.now() < deadline) {
    el = (await detail.$(selector)) || (await scope.$('profile-detail >>> ' + selector));
    if (el) return el;
    await sleep(300);
  }
  throw new Error(`${label || selector} 等待超时`);
}

// 在 profile-detail 内点击;点击若导致页面销毁(navigateBack 等)不算失败,
// 契约同 tapLeavingPage。
async function detailTap(scope, selector, label) {
  const el = await waitForDetailSelector(scope, selector, label);
  try {
    await el.tap();
  } catch (e) {
    if (String((e && e.message) || e).indexOf('page destroyed') === -1) throw e;
  }
  await sleep(300);
}

// heart-mine 共享面板(点赞页/我的资料页内容)定位与读取。
async function mineEl(page) {
  const el = (await page.$('[data-testid="heart-mine"]')) || (await page.$('heart-mine'));
  assert(el, '找不到 heart-mine 组件');
  return el;
}

async function mineData(page) {
  return (await mineEl(page)).data();
}

async function waitForMine(page, predicate, label, timeout) {
  const deadline = Date.now() + (timeout || 8000);
  let last = null;
  while (Date.now() < deadline) {
    last = await mineData(page);
    if (predicate(last)) return last;
    await sleep(300);
  }
  throw new Error(`${label || 'heart-mine 面板'} 等待超时：${JSON.stringify(last)}`);
}

async function mineTap(page, selector) {
  const host = await mineEl(page);
  const el = (await host.$(selector)) || (await page.$(selector));
  assert(el, `找不到元素：${selector}`);
  await el.tap();
  await sleep(400);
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

// 解析 Gherkin 步骤里的列举:支持 "A"、"B"(引号式)与 A、B / A / B(分隔符式)。
function parseTitleList(text) {
  const quoted = [...String(text).matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  if (quoted.length) return quoted;
  return String(text).split(/[、,，/]/).map((s) => s.trim()).filter(Boolean);
}

module.exports = {
  waitForSelector,
  waitForText,
  waitForOverlay,
  waitForSnapshot,
  eventIdsOnPage,
  tapLeavingPage,
  detailEl,
  waitForDetailSelector,
  detailTap,
  mineEl,
  mineData,
  waitForMine,
  mineTap,
  hasProfileRow,
  profileOpenid,
  hasLikeAttitude,
  hasBlockAttitude,
  parseTitleList,
};
