// 约会邀约(heart-date-invites.feature)步骤:入口 / 发出 / 回应 / 约成 /
// 过期派生 / 邀请列表 / 报名页邀请同行。领域模型见 docs/adr/0004。
// 邀约种子经 e2eTestHelper.seedInvite 直写(不经 api 网关);服务端断言读 snapshot。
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
  helper,
  autoConfirmModals,
} = require('../harness');
const { gotoScreen } = require('./common.steps');
const { waitForSelector } = require('./support');
const { HEART } = require('../fixtures');

const MY_PROFILE_ID = 'e2e-heart-current';
const MUTUAL_OPENID = 'e2e-openid-mutual';
const LIKE_OPENID = 'e2e-openid-like';
const TWO_EVENTS = ['heart-film-0603', 'heart-wine-0606'];

function bareRoute(route) {
  return String(route || '').replace(/^\//, '').split('?')[0];
}

// 当前页面上的 date-overlay 组件(home / candidate / heart-invites 都各挂一份,
// 共享同一 store;取当前页的实例即可读到一致状态)。
async function dateOverlayEl(world) {
  const current = await world.miniProgram.currentPage();
  const el = await waitForSelector(current, '#date-overlay', 'date-overlay 组件');
  return el;
}

async function waitOverlay(world, pred, label) {
  const el = await dateOverlayEl(world);
  await waitForData(el, pred, label, 12000);
  return el;
}

async function matchTakeoverEl(world) {
  const home = await waitForRoute(world.miniProgram, '/pages/home/home', 10000);
  return waitForSelector(home, '#match-takeover', 'match-takeover 组件');
}

// 建立与 Daisy 的互相 Match(种子来赞 + 我方点赞),供需要真实互赞关系的场景
// (报名页的 myMatches 列表、发出邀约的服务端校验)。
async function ensureMutualWithDaisy(world) {
  world.mergeSeed({ currentProfile: true, incomingLike: true });
  await world.ensureSeeded();
  await autoConfirmModals(world.miniProgram);
  const liked = await callCloudRaw(world.miniProgram, 'like', { action: 'like', targetProfileId: HEART.mutualTargetId });
  assert.strictEqual(liked && liked.code, 0, '创建互相心动失败');
}

async function seedInvite(world, payload) {
  // harness.helper 对 code!==0 直接抛错,成功时返回的就是 data 本身。
  const r = await helper(world.miniProgram, world.envId, 'seedInvite', payload);
  assert(r && r.inviteId, 'seedInvite 未返回 inviteId: ' + JSON.stringify(r));
  return r.inviteId;
}

async function openMutualCandidate(world) {
  const page = await relaunch(world.miniProgram, `/pages/candidate/candidate?id=${HEART.mutualTargetId}&matched=1`);
  await waitForData(page, (d) => d.relation === 'matched' && d.c && d.c.displayName, '已 Match 资料页');
  world.page = page;
  return page;
}

async function latestInvite(world) {
  const snap = await snapshot(world.miniProgram, world.envId);
  const invites = snap.invites || [];
  assert(invites.length, '数据库中没有邀约文档');
  world.vars.snap = null; // 邀约在变,别让别的步骤用旧快照
  return { snap, invite: invites[invites.length - 1], invites };
}

// ───────────────────────── Given:关系与邀约种子 ─────────────────────────

Given(/^我与对方已互为 Match 且未有邀约$/, async (world) => {
  await ensureMutualWithDaisy(world);
});

Given(/^我已向对方发出 2 场候选的邀约且对方尚未回应$/, async (world) => {
  await ensureMutualWithDaisy(world);
  world.vars.seededInviteId = await seedInvite(world, { direction: 'sent', eventIds: TWO_EVENTS });
});

Given(/^"Daisy 戴茜" 已向我发出 2 场候选的邀约并留言 "([^"]*)"$/, async (world, message) => {
  await ensureMutualWithDaisy(world);
  world.vars.inviteMessage = message;
  world.vars.seededInviteId = await seedInvite(world, { direction: 'received', eventIds: TWO_EVENTS, message });
});

Given(/^"Daisy 戴茜" 向我发出的邀约包含一场已过期与一场未过期活动$/, async (world) => {
  await ensureMutualWithDaisy(world);
  world.vars.seededInviteId = await seedInvite(world, {
    direction: 'received',
    eventIds: ['heart-film-0527', 'heart-film-0603'],
  });
});

Given(/^"Daisy 戴茜" 向我发出的邀约的候选活动全部已过期$/, async (world) => {
  await ensureMutualWithDaisy(world);
  world.vars.seededInviteId = await seedInvite(world, {
    direction: 'received',
    eventIds: ['heart-film-0527', 'heart-wine-0530'],
  });
});

Given(/^我发出的邀约已被对方确认且我尚未查看确认结果$/, async (world) => {
  await ensureMutualWithDaisy(world);
  world.vars.seededInviteId = await seedInvite(world, {
    direction: 'sent', eventIds: TWO_EVENTS, status: 'confirmed',
  });
});

Given(/^我有两条待回应的收到邀约$/, async (world) => {
  await ensureMutualWithDaisy(world);
  await seedInvite(world, { direction: 'received', eventIds: TWO_EVENTS });
  await seedInvite(world, { direction: 'received', eventIds: ['heart-rave-0607'], otherOpenid: LIKE_OPENID });
});

Given(/^我有一条发出等待回应的邀约与一条收到待回应的邀约$/, async (world) => {
  await ensureMutualWithDaisy(world);
  await seedInvite(world, { direction: 'sent', eventIds: TWO_EVENTS });
  await seedInvite(world, { direction: 'received', eventIds: ['heart-rave-0607'], otherOpenid: LIKE_OPENID, message: '这场我想去很久了' });
});

// ───────────────────────── 入口 ─────────────────────────

When(/^我点击弹层的 "去约会"$/, async (world) => {
  const takeover = await matchTakeoverEl(world);
  await tap(takeover, '[data-testid="match-takeover-date-button"]');
  await sleep(600);
});

Then(/^应打开约会邀约浮层的选场次界面$/, async (world) => {
  await waitOverlay(world, (d) => d.open === true && d.stage === 'pick', '邀约浮层 pick 态');
});

Then(/^候选活动列表应为全部未过期的非草稿活动$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const expected = (snap.events || [])
    .filter((ev) => ev.status === 'published')
    .map((ev) => ev._id)
    .sort();
  const el = await waitOverlay(world, (d) => (d.pickCards || []).length > 0, '候选列表加载');
  const data = await el.data();
  const actual = (data.pickCards || []).map((c) => c.id).sort();
  assert.deepStrictEqual(actual, expected, '候选列表应与未过期非草稿活动一致');
});

defineStep(/^我打开该对象的资料页$/, async (world) => {
  await openMutualCandidate(world);
});

defineStep(/^我重新打开该对象的资料页$/, async (world) => {
  await openMutualCandidate(world);
});

When(/^我点击 "邀请约会"$/, async (world) => {
  await tap(world.page, '[data-testid="candidate-date-pill"]');
  await sleep(600);
});

When(/^我点击 "查看约会"$/, async (world) => {
  await tap(world.page, '[data-testid="candidate-date-pill"]');
  await sleep(600);
});

// ───────────────────────── 发出邀约 ─────────────────────────

async function tapPickCards(world, count) {
  const el = await waitOverlay(world, (d) => (d.pickCards || []).length >= count, '候选列表加载');
  const cards = await el.$$('[data-testid="date-pick-card"]');
  assert(cards.length >= count, `候选卡不足 ${count} 张,实际 ${cards.length}`);
  for (let i = 0; i < count; i += 1) {
    await cards[i].tap();
    await sleep(250);
  }
}

When(/^我选中 (\d+) 场候选活动$/, async (world, n) => {
  await tapPickCards(world, Number(n));
});

When(/^我依次点选 (\d+) 场候选活动$/, async (world, n) => {
  await tapPickCards(world, Number(n));
});

Then(/^应只有前 (\d+) 场处于选中态$/, async (world, n) => {
  const limit = Number(n);
  const el = await dateOverlayEl(world);
  const data = await el.data();
  const onFlags = (data.pickCards || []).map((c) => c.on);
  const selected = onFlags.filter(Boolean).length;
  assert.strictEqual(selected, limit, `选中数应为 ${limit},实际 ${selected}`);
  for (let i = 0; i < limit; i += 1) assert(onFlags[i], `第 ${i + 1} 张(先点的)应保持选中`);
});

When(/^我选择留言 "([^"]*)"$/, async (world, message) => {
  const el = await dateOverlayEl(world);
  const chips = await el.$$('[data-testid="date-msg-chip"]');
  for (const chip of chips) {
    if ((await chip.text()).trim() === message) {
      await chip.tap();
      await sleep(250);
      world.vars.inviteMessage = message;
      return;
    }
  }
  throw new Error(`没有留言候选「${message}」`);
});

When(/^我点击发送邀约按钮$/, async (world) => {
  const el = await dateOverlayEl(world);
  await tap(el, '[data-testid="date-send-button"]');
  await sleep(1200);
});

Then(/^浮层应切换到 "已发送" 界面$/, async (world) => {
  await waitOverlay(world, (d) => d.open === true && d.stage === 'sent', '邀约浮层 sent 态');
});

Then(/^应打开 "已发送" 界面$/, async (world) => {
  await waitOverlay(world, (d) => d.open === true && d.stage === 'sent', '邀约浮层 sent 态');
});

Then(/^"已发送" 界面应列出 (\d+) 场候选与我的留言$/, async (world, n) => {
  const el = await waitOverlay(world, (d) => (d.sentCards || []).length === Number(n), `已发送界面应列出 ${n} 场候选`);
  const data = await el.data();
  assert.strictEqual(data.sentQuote, world.vars.inviteMessage || data.sentQuote, '留言应随已发送界面展示');
  assert(data.sentQuote, '已发送界面缺少留言');
});

Then(/^服务端应存在一条我发给 TA 的 pending 邀约$/, async (world) => {
  const { snap, invites } = await latestInvite(world);
  const mine = invites.filter((iv) => iv._openid === snap.openid && iv.status === 'pending');
  assert(mine.length >= 1, '应有我发出的 pending 邀约');
  const row = mine[mine.length - 1];
  assert.strictEqual(row.fromProfileId, MY_PROFILE_ID, '关系主体应挂我的资料 _id');
});

Then(/^发送邀约按钮应为禁用态并提示 "([^"]*)"$/, async (world, textWanted) => {
  const el = await dateOverlayEl(world);
  const btn = await waitForSelector(el, '[data-testid="date-send-button"]', '发送邀约按钮');
  assert.strictEqual((await btn.text()).trim(), textWanted);
  const cls = await btn.attribute('class');
  assert(cls.indexOf('fl-date-btn--disabled') !== -1, '发送按钮应为禁用态');
});

When(/^我点击 "撤回邀约"$/, async (world) => {
  const el = await dateOverlayEl(world);
  await tap(el, '[data-testid="date-withdraw-button"]');
  await sleep(1200);
});

Then(/^[该原]邀约状态应变为 "(withdrawn|declined|replaced)"$/, async (world, status) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const id = world.vars.seededInviteId;
  const row = (snap.invites || []).find((iv) => iv._id === id);
  assert(row, '找不到种子邀约文档');
  assert.strictEqual(row.status, status);
});

// ───────────────────────── 启动检查与回应 ─────────────────────────

When(/^我重新打开小程序$/, async (world) => {
  await world.ensureSeeded();
  // 等价于冷启动:重跑 app.bootstrap()(重置启动检查标记),再重新进入 home。
  await world.miniProgram.evaluate(() => new Promise((resolve) => {
    const app = getApp();
    if (!app || !app.bootstrap) { resolve(null); return; }
    Promise.resolve(app.bootstrap()).then(resolve).catch(resolve);
  }));
  await gotoScreen(world, '发现');
});

Then(/^应自动弹出 "收到邀约" 回应界面$/, async (world) => {
  await waitOverlay(world, (d) => d.open === true && d.stage === 'respond', '回应界面自动弹出');
});

Then(/^应自动弹出 "约会已确定" 界面$/, async (world) => {
  await waitOverlay(world, (d) => d.open === true && d.stage === 'done', '约成界面自动弹出');
});

Then(/^不应自动弹出任何邀约界面$/, async (world) => {
  await sleep(2500); // 给启动检查足够时间;应保持不弹
  const el = await dateOverlayEl(world);
  const data = await el.data();
  assert.strictEqual(data.open, false, '不应弹出邀约界面');
});

Then(/^不应自动弹出回应界面$/, async (world) => {
  // 多条可弹项:改开邀请列表(下一步断言),此处只验证没有直接弹层。
  const home = await waitForRoute(world.miniProgram, '/pages/home/home', 10000);
  const el = await waitForSelector(home, '#date-overlay', 'date-overlay 组件');
  const data = await el.data();
  assert.strictEqual(data.open, false, '多条可弹项不应连环弹出回应界面');
});

Then(/^回应界面应列出 TA 提议的 (\d+) 场候选与 TA 的留言$/, async (world, n) => {
  const el = await waitOverlay(world, (d) => (d.respondCards || []).length === Number(n), `回应界面应列出 ${n} 场候选`);
  const data = await el.data();
  assert.strictEqual(data.respondQuote, world.vars.inviteMessage, 'TA 的留言应展示');
});

Then(/^回应界面应只列出未过期的那 (\d+) 场候选$/, async (world, n) => {
  const el = await waitOverlay(world, (d) => (d.respondCards || []).length === Number(n), '回应界面候选数');
  const data = await el.data();
  const snap = await snapshot(world.miniProgram, world.envId);
  const today = '2026-06-01'; // 与 config.TEST_NOW / settings.testTime 一致
  for (const card of data.respondCards) {
    const ev = (snap.events || []).find((x) => x._id === card.id);
    assert(ev && ev.date >= today, `候选「${card.id}」应未过期`);
  }
});

When(/^我在回应界面选中第一场候选$/, async (world) => {
  const el = await waitOverlay(world, (d) => (d.respondCards || []).length > 0, '回应候选加载');
  const cards = await el.$$('[data-testid="date-respond-card"]');
  await cards[0].tap();
  await sleep(300);
  const data = await el.data();
  world.vars.confirmEventId = data.respondCards[0].id;
});

When(/^我点击 "确认赴约"$/, async (world) => {
  const el = await dateOverlayEl(world);
  await tap(el, '[data-testid="date-confirm-button"]');
  await sleep(1500);
});

Then(/^应进入 "约会已确定" 界面$/, async (world) => {
  await waitOverlay(world, (d) => d.open === true && d.stage === 'done', '约成界面');
});

Then(/^该邀约状态应变为 "confirmed" 且记录确认场次$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const row = (snap.invites || []).find((iv) => iv._id === world.vars.seededInviteId);
  assert(row, '找不到种子邀约文档');
  assert.strictEqual(row.status, 'confirmed');
  assert.strictEqual(row.confirmedEventId, world.vars.confirmEventId, '应记录确认场次');
  assert.strictEqual(row.confirmedBy, MY_PROFILE_ID, 'confirmedBy 应是收到方(我)的资料 _id');
});

Then(/^双方应自动报名确认的场次$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const eventId = world.vars.confirmEventId;
  const active = (snap.registrations || []).filter((r) => r.eventId === eventId && r.status === 'active');
  const openids = active.map((r) => r._openid);
  assert(openids.indexOf(snap.openid) !== -1, '我应被自动报名');
  assert(openids.indexOf(MUTUAL_OPENID) !== -1, '对方应被自动报名');
});

Then(/^双方应各有一张待定金额的专属抵扣券$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const row = (snap.invites || []).find((iv) => iv._id === world.vars.seededInviteId);
  const camera = row.camera || {};
  const keys = Object.keys(camera);
  assert.strictEqual(keys.length, 2, '券记录应按双方各存一份');
  keys.forEach((k) => {
    assert.strictEqual(camera[k].onCamera, null, '出镜未选,金额待定');
    assert.strictEqual(camera[k].voucherAmount, null);
  });
});

// ───────────────────────── 出镜选择 ─────────────────────────

Then(/^完成按钮应为禁用态并提示 "([^"]*)"$/, async (world, textWanted) => {
  const el = await dateOverlayEl(world);
  const btn = await waitForSelector(el, '[data-testid="date-done-finish"]', '完成按钮');
  assert.strictEqual((await btn.text()).trim(), textWanted);
  const cls = await btn.attribute('class');
  assert(cls.indexOf('fl-date-btn--disabled') !== -1, '完成按钮应为禁用态');
});

When(/^我选择 "愿意出镜"$/, async (world) => {
  const el = await dateOverlayEl(world);
  await tap(el, '[data-testid="date-camera-on"]');
  await sleep(1200);
});

When(/^我选择 "不出镜"$/, async (world) => {
  const el = await dateOverlayEl(world);
  await tap(el, '[data-testid="date-camera-off"]');
  await sleep(1200);
});

Then(/^完成按钮应变为可点击$/, async (world) => {
  const el = await waitOverlay(world, (d) => d.cameraOn !== null, '出镜已选');
  const btn = await waitForSelector(el, '[data-testid="date-done-finish"]', '完成按钮');
  assert.strictEqual((await btn.text()).trim(), '完成');
  const cls = await btn.attribute('class');
  assert(cls.indexOf('fl-date-btn--disabled') === -1, '完成按钮不应再禁用');
});

Then(/^我的出镜选择与券额应只记录在我的名下$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const row = (snap.invites || []).find((iv) => iv._id === world.vars.seededInviteId);
  const mine = (row.camera || {})[MY_PROFILE_ID];
  assert(mine && mine.onCamera === true, '我的出镜选择应已记录');
  assert(mine.voucherAmount > 0, '我的券额应已敲定');
  const otherKeys = Object.keys(row.camera).filter((k) => k !== MY_PROFILE_ID);
  otherKeys.forEach((k) => {
    assert.strictEqual(row.camera[k].onCamera, null, '不代对方选择');
  });
});

Then(/^券卡文案不应提及 "卡包"$/, async (world) => {
  const el = await dateOverlayEl(world);
  const voucher = await waitForSelector(el, '[data-testid="date-voucher"]', '抵扣券卡');
  const text = await voucher.text();
  assert(text.indexOf('卡包') === -1, `券卡文案不应提及卡包,实际「${text}」`);
});

When(/^我点击完成按钮$/, async (world) => {
  const el = await dateOverlayEl(world);
  await tap(el, '[data-testid="date-done-finish"]');
  await sleep(800);
});

Then(/^该邀约应记录我已查看确认结果$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const row = (snap.invites || []).find((iv) => iv._id === world.vars.seededInviteId);
  assert(row && row.confirmedSeenAt, 'confirmedSeenAt 应已写入');
});

// ───────────────────────── 婉拒 / 稍后回应 / 换我提议 ─────────────────────────

When(/^我点击 "婉拒"$/, async (world) => {
  // 先等回应界面渲染完成再点(与确认链路的守卫一致,避免按钮未挂载时空点)。
  const el = await waitOverlay(world, (d) => d.open === true && d.stage === 'respond', '回应界面就绪');
  await tap(el, '[data-testid="date-decline-button"]');
  await sleep(1200);
});

When(/^我点击 "稍后回应"$/, async (world) => {
  const el = await waitOverlay(world, (d) => d.open === true && d.stage === 'respond', '回应界面就绪');
  await tap(el, '[data-testid="date-snooze-button"]');
  await sleep(1200);
});

Then(/^回应界面应关闭且服务端记录 snoozedAt$/, async (world) => {
  await waitOverlay(world, (d) => d.open === false, '回应界面关闭');
  const snap = await snapshot(world.miniProgram, world.envId);
  const row = (snap.invites || []).find((iv) => iv._id === world.vars.seededInviteId);
  assert(row && row.snoozedAt, 'snoozedAt 应已写入');
  assert.strictEqual(row.status, 'pending', 'snooze 不改变生命周期状态');
});

When(/^我点击 "换我提议"$/, async (world) => {
  const el = await waitOverlay(world, (d) => d.open === true && d.stage === 'respond', '回应界面就绪');
  await tap(el, '[data-testid="date-counter-button"]');
  await sleep(800);
});

Then(/^浮层应切换到选场次界面$/, async (world) => {
  await waitOverlay(world, (d) => d.open === true && d.stage === 'pick', '选场次界面');
});

Then(/^应新建一条我发给 TA 的 pending 邀约且其 counterOf 指回原邀约$/, async (world) => {
  const { snap, invites } = await latestInvite(world);
  const fresh = invites.find((iv) => iv.counterOf === world.vars.seededInviteId);
  assert(fresh, '应有 counterOf 指回原邀约的新邀约');
  assert.strictEqual(fresh.status, 'pending');
  assert.strictEqual(fresh._openid, snap.openid, '新邀约应由我发出');
});

// ───────────────────────── 邀请列表与个人中心 ─────────────────────────

async function invitesPageEl(world) {
  const deadline = Date.now() + 12000;
  let lastPath = '';
  while (Date.now() < deadline) {
    const current = await world.miniProgram.currentPage();
    lastPath = bareRoute(current && current.path);
    if (lastPath === 'pages/heart-invites/heart-invites') return current;
    if (lastPath === 'pages/home/home') {
      const data = await current.data();
      if ((data.overlayStack || []).some((o) => o.route === 'pages/heart-invites/heart-invites')) {
        const el = await current.$('overlay-heart-invites');
        if (el) return el;
      }
    }
    await sleep(300);
  }
  throw new Error(`未到达邀请列表页,当前路由 ${lastPath}`);
}

Then(/^应打开 "收到邀请" 列表页且列出 (\d+) 条邀请$/, async (world, n) => {
  const el = await invitesPageEl(world);
  await waitForData(el, (d) => d.kind === 'received' && (d.invites || []).length === Number(n), `收到邀请列表应有 ${n} 条`);
});

When(/^我进入个人中心$/, async (world) => {
  await gotoScreen(world, '个人中心');
});

Then(/^Invites 统计组应显示发出邀请 (\d+)、收到邀请 (\d+)$/, async (world, sent, received) => {
  await waitForData(
    world.page,
    (d) => d.inviteCounts && d.inviteCounts.sent === Number(sent) && d.inviteCounts.received === Number(received),
    `Invites 统计应为 发出 ${sent} / 收到 ${received}`,
  );
});

Then(/^个人中心的收到邀请计数应为 (\d+)$/, async (world, n) => {
  const page = await gotoScreen(world, '个人中心');
  await waitForData(page, (d) => d.inviteCounts && d.inviteCounts.received === Number(n), `收到邀请计数应为 ${n}`);
});

When(/^我点击 "收到邀请" 统计格$/, async (world) => {
  await tap(world.page, '[data-testid="profile-invites-received"]');
  await sleep(900);
});

Then(/^应打开 "收到邀请" 列表页$/, async (world) => {
  const el = await invitesPageEl(world);
  await waitForData(el, (d) => d.kind === 'received', '收到邀请列表页');
  world.vars.invitesPage = el;
});

Then(/^列表行应显示对方、候选场次与留言$/, async (world) => {
  const el = world.vars.invitesPage || await invitesPageEl(world);
  const data = await waitForData(el, (d) => (d.invites || []).length > 0, '邀请列表加载');
  const row = data.invites[0];
  assert(row.name, '列表行缺少对方姓名');
  assert(row.acts && row.acts.length > 0, '列表行缺少候选场次');
  assert(row.message, '列表行缺少留言');
});

When(/^我点击该邀请行$/, async (world) => {
  const el = world.vars.invitesPage || await invitesPageEl(world);
  const row = await waitForSelector(el, '[data-testid="invite-row"]', '邀请行');
  await row.tap();
  await sleep(800);
});

Then(/^应全屏打开 "收到邀约" 回应界面$/, async (world) => {
  // 列表页与 home 各挂一份 date-overlay,共享同一 store;取 home 的实例断言。
  const home = await waitForRoute(world.miniProgram, '/pages/home/home', 10000);
  const el = await waitForSelector(home, '#date-overlay', 'date-overlay 组件');
  await waitForData(el, (d) => d.open === true && d.stage === 'respond', '回应界面');
});

// ───────────────────────── 报名页邀请同行 ─────────────────────────

Then(/^应显示 "邀请同行" 多选块并列出我的 Match$/, async (world) => {
  await waitForSelector(world.page, '[data-testid="register-invite-block"]', '邀请同行块');
  await waitForData(world.page, (d) => (d.matches || []).length > 0, '邀请同行块应列出我的 Match');
});

async function inviteRowByName(world, name) {
  const rows = await world.page.$$('[data-testid="register-invite-row"]');
  for (const row of rows) {
    const nameEl = await row.$('.fl-invite__name');
    if (nameEl && (await nameEl.text()).trim() === name) return row;
  }
  throw new Error(`邀请同行块没有「${name}」`);
}

When(/^我选中同行对象 "([^"]*)"$/, async (world, name) => {
  await waitForData(world.page, (d) => (d.matches || []).length > 0, '邀请同行块加载');
  const row = await inviteRowByName(world, name);
  await row.tap();
  await sleep(400);
});

Then(/^主按钮应变为 "([^"]*)"$/, async (world, textWanted) => {
  const btn = await waitForSelector(world.page, '[data-testid="register-confirm-button"]', '主按钮');
  const deadline = Date.now() + 6000;
  let actual = '';
  while (Date.now() < deadline) {
    actual = (await btn.text()).replace(/\s+/g, ' ').trim();
    if (actual.indexOf(textWanted) !== -1) return;
    await sleep(300);
  }
  throw new Error(`主按钮应为「${textWanted}」,实际「${actual}」`);
});

Then(/^应出现 "仅发送邀请" 次按钮$/, async (world) => {
  await waitForSelector(world.page, '[data-testid="register-invite-only-button"]', '仅发送邀请按钮');
});

When(/^我点击 "仅发送邀请"$/, async (world) => {
  await tap(world.page, '[data-testid="register-invite-only-button"]');
  await sleep(1500);
});

When(/^我点击主按钮 "([^"]*)"$/, async (world, label) => {
  assert(label.indexOf('确认报名') !== -1, '主按钮文案应含确认报名');
  await tap(world.page, '[data-testid="register-confirm-button"]');
  await sleep(1500);
});

Then(/^我不应被报名该活动$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const event = world.vars.detailEvent;
  assert(event, '缺少报名页的活动上下文');
  assert(
    !(snap.registrations || []).some((r) => r.eventId === event._id && r._openid === snap.openid && r.status === 'active'),
    '仅发送邀请不应产生报名记录',
  );
});

Then(/^我应被报名该活动$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const event = world.vars.detailEvent;
  assert(
    (snap.registrations || []).some((r) => r.eventId === event._id && r._openid === snap.openid && r.status === 'active'),
    '确认报名应产生报名记录',
  );
});

Then(/^服务端应存在一条以该场活动为唯一候选的 pending 邀约$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const event = world.vars.detailEvent;
  const row = (snap.invites || []).find((iv) => (
    iv.status === 'pending' && iv._openid === snap.openid
    && Array.isArray(iv.eventIds) && iv.eventIds.length === 1 && iv.eventIds[0] === event._id
  ));
  assert(row, '应有以当前场次为唯一候选的 pending 邀约');
});

Then(/^"([^"]*)" 的邀请行应为禁用态$/, async (world, name) => {
  await waitForData(world.page, (d) => (d.matches || []).length > 0, '邀请同行块加载');
  const row = await inviteRowByName(world, name);
  const cls = await row.attribute('class');
  assert(cls.indexOf('fl-invite__row--disabled') !== -1, `「${name}」的行应为禁用态`);
  const badge = await row.$('.fl-invite__badge');
  assert.strictEqual((await badge.text()).trim(), '已有邀约');
});
