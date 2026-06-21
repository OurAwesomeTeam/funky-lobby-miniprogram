// heart 域步骤:介绍/创建向导、划卡、Match、平铺浏览、候选页、子导航、点赞页、
// 我的资料、编辑资料。移植自旧 run.js 的 8 个 heart 用例并补齐规格新场景。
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
const { HEART, CURRENT_PROFILE } = require('../fixtures');
const { zodiacFromBirthDate } = require('../../../utils/heart-profile');
const { gotoScreen, assertArrivedAt } = require('./common.steps');
const {
  waitForSelector,
  waitForOverlay,
  waitForSnapshot,
  tapLeavingPage,
  waitForDetailSelector,
  detailTap,
  mineEl,
  waitForMine,
  mineTap,
  hasLikeAttitude,
  hasBlockAttitude,
  profileOpenid,
  parseTitleList,
} = require('./support');

// ───────────────────────── 划卡牌组工具(移植自 run.js) ─────────────────────────

async function heartViewEl(world) {
  const host = await waitForRoute(world.miniProgram, '/pages/home/home', 10000);
  return waitForSelector(host, '#view-heart', '心动视图');
}

// App 级 "It's a Match!" 庆祝层由 home 顶层的 <match-takeover> 组件渲染(状态来自
// 共享 heart-match-store),不再在 view-heart 的 data 里。庆祝态读组件的 `celebrating`,
// 元素查 match-takeover-* testid。所有 heart 用例都经 home?view=heart 落到 home,
// 组件常驻 DOM(不被 wx:if 包裹),故 host.$('#match-takeover') 必能命中。
async function matchTakeoverEl(world) {
  const host = await waitForRoute(world.miniProgram, '/pages/home/home', 10000);
  return waitForSelector(host, '#match-takeover', 'Match 庆祝层组件(match-takeover)');
}

async function readHeartDeckIds(miniProgram) {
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

async function collapseDeckToCurrent(miniProgram) {
  const collapsed = await miniProgram.evaluate(() => {
    const pages = getCurrentPages();
    const page = pages[pages.length - 1];
    const heart = page && page.selectComponent && page.selectComponent('#view-heart');
    const state = heart && heart._session && heart._session.getDebugState
      ? heart._session.getDebugState()
      : null;
    if (!heart || !state) return null;
    const deck = state.deck || [];
    const currentId = heart.data && heart.data.current && (heart.data.current.id || heart.data.current._id);
    const idx = deck.findIndex((item) => String(item.id || item._id) === String(currentId));
    const current = idx >= 0 ? deck[idx] : deck[state.idx || 0];
    if (!current) return null;
    state.deck = [current];
    state.idx = 0;
    heart.setData({ next: null, empty: false, needsProfile: false });
    if (!wx.__e2eToastWrapped) {
      wx.__e2eToastWrapped = true;
      wx.__e2eOriginalShowToast = wx.showToast;
      wx.showToast = function (opts) {
        wx.__e2eToastLog = wx.__e2eToastLog || [];
        wx.__e2eToastLog.push(opts || {});
        if (wx.__e2eOriginalShowToast) return wx.__e2eOriginalShowToast.call(wx, opts);
        return undefined;
      };
    }
    wx.__e2eToastLog = [];
    return {
      currentId: current.id || current._id,
      deckIds: state.deck.map((item) => item.id || item._id),
    };
  });
  assert(collapsed && collapsed.currentId, '没有把牌组收窄到当前候选人');
  assert.strictEqual(collapsed.deckIds.length, 1, '牌组应只剩一个候选人');
  return collapsed;
}

// 把牌组定位到指定候选(经组件的 _session 调试缝,与旧 run.js 同一手法)。
async function positionDeckTo(miniProgram, targetId) {
  const positioned = await miniProgram.evaluate((id) => {
    const pages = getCurrentPages();
    const host = pages[pages.length - 1];
    const heart = host && host.selectComponent && host.selectComponent('#view-heart');
    const state = heart && heart._session && heart._session.getDebugState
      ? heart._session.getDebugState()
      : null;
    const deck = (state && state.deck) || [];
    const idx = deck.findIndex((item) => String(item.id || item._id) === String(id));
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
  }, targetId);
  assert(positioned && positioned.currentId === targetId, `没有把牌组定位到 ${targetId}`);
  return positioned;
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

// 合成触摸:组件 handler 读 e.touches[0].clientX/clientY。
function touchPoint(x, y) {
  return { identifier: 0, clientX: Math.round(x), clientY: Math.round(y), pageX: Math.round(x), pageY: Math.round(y) };
}

async function cardCenter(view) {
  const card = await waitForSelector(view, '[data-testid="heart-current-card"]', '当前候选卡');
  const [offset, size] = await Promise.all([card.offset(), card.size()]);
  return {
    card,
    cx: offset.left + size.width / 2,
    cy: offset.top + size.height / 2,
    rect: { left: offset.left, top: offset.top, width: size.width, height: size.height },
  };
}

async function dragCard(view, dx, { release = true } = {}) {
  const { card, cx, cy } = await cardCenter(view);
  await card.touchstart({ touches: [touchPoint(cx, cy)], changedTouches: [touchPoint(cx, cy)] });
  // 两段 move:先越过 activate 阈值,再到目标位移,贴近真实手势
  await card.touchmove({ touches: [touchPoint(cx + dx / 2, cy)], changedTouches: [touchPoint(cx + dx / 2, cy)] });
  await sleep(80);
  await card.touchmove({ touches: [touchPoint(cx + dx, cy)], changedTouches: [touchPoint(cx + dx, cy)] });
  await sleep(150);
  if (release) {
    await card.touchend({ touches: [], changedTouches: [touchPoint(cx + dx, cy)] });
    await sleep(900);
  }
  return { cx, cy, card };
}

// ───────────────────────── 介绍与创建向导 ─────────────────────────

Then(/^我应看到“心动 Lobby 介绍页”，含玩法步骤（点赞 \/ 互相 \/ 开始）$/, async (world) => {
  const view = await heartViewEl(world);
  await waitForData(view, (d) => d.loading === false && d.needsProfile === true, '介绍页(needsProfile)');
  const steps = await view.$$('.fl-hintro__step');
  assert.strictEqual(steps.length, 3, `玩法步骤应为 3 步,实际 ${steps.length}`);
  const texts = [];
  for (const s of steps) texts.push((await s.text()).replace(/\s+/g, ' '));
  assert(texts[0].indexOf('点赞') !== -1, `第一步应是点赞: ${texts[0]}`);
  assert(texts[1].indexOf('互相') !== -1, `第二步应是互相: ${texts[1]}`);
  world.page = view;
});

Then(/^介绍页不应显示底部子导航$/, async (world) => {
  const view = await heartViewEl(world);
  await waitForData(view, (d) => d.loading === false && d.needsProfile === true, '介绍页(needsProfile)');
  // 阳性对照:先确认介绍页的"创建资料"按钮在位,避免"整块都没渲染"被误判为通过。
  await waitForSelector(view, '[data-testid="heart-create-profile-button"]', '创建资料按钮');
  assert.strictEqual(await view.$('heart-subnav'), null, '介绍页(无资料)不应渲染心动子导航');
  assert.strictEqual(
    await view.$('[data-testid="heart-subnav-swipe"]'),
    null,
    '介绍页不应渲染子导航「划卡」选项',
  );
});

When(/^我点击进入创建$/, async (world) => {
  const view = await heartViewEl(world);
  await tap(view, '[data-testid="heart-create-profile-button"]');
});

Then(/^我应进入“创建资料”向导$/, async (world) => {
  const overlay = await waitForOverlay(world.miniProgram, 'pages/heart-wizard/heart-wizard', 'overlay-heart-wizard', '创建资料向导弹层');
  await waitForData(overlay, (d) => d.step === 0, '向导第 1 步');
  world.page = overlay;
});

async function openWizard(world) {
  if (world.seed.currentProfile === undefined) world.mergeSeed({ currentProfile: false, userRole: 'user' });
  await world.ensureSeeded();
  await autoConfirmModals(world.miniProgram);
  const page = await relaunch(world.miniProgram, '/pages/heart-wizard/heart-wizard');
  await waitForData(page, (d) => d.step !== undefined, '向导加载');
  world.page = page;
  world.vars.currentScreen = '创建资料向导';
  return page;
}

// 规格步骤号 N(1..8) → 状态机索引 N-1(0..7;其中 2=照片 在规格大纲中未列出)。
defineStep(/^我在创建向导的第 "(\d+)"（"[^"]*"）$/, async (world, n) => {
  const page = await openWizard(world);
  const idx = Number(n) - 1;
  if (idx > 0) {
    await page.callMethod('goStep', idx);
    await waitForData(page, (d) => d.step === idx, `向导跳到第 ${n} 步`);
  }
  world.vars.wizardStep = idx;
});

Given(/^我在创建向导第 1 步“账号绑定”$/, async (world) => {
  await openWizard(world);
  world.vars.wizardStep = 0;
});

When(/^我在未完成该步必填项时点击“下一步”$/, async (world) => {
  const page = world.page;
  const btn = await waitForSelector(page, '[data-testid="heart-wizard-next"], [data-testid="heart-wizard-create"]', '下一步按钮');
  await btn.tap();
  await sleep(500);
});

Then(/^我应被拦下并看到必填错误提示$/, async (world) => {
  const data = await waitForData(world.page, (d) => d.stepError === true, '必填错误提示');
  assert.strictEqual(data.step, world.vars.wizardStep, '校验失败时不应推进步骤');
});

// 各必填步骤的"完成"操作(表单经 setData 填入;第 1 步走真实验证码交互流)。
// 注:最后一个必填步(idx 7)的"下一步"=「完成注册」,会提交创建 → 需要全部必填齐备,
// 所以该步的"完成本步必填"实际等价于补全所有必填(规格语义:完成后才能进入后续步骤)。
const WIZARD_FILL = {
  0: async (world) => verifyWizardPhone(world),
  2: async (world) => world.page.setData({ 'form.birthDate': '1996-04-20' }),
  3: async (world) => world.page.setData({ 'form.gender': 'male', 'form.seekingGenders': ['female'] }),
  4: async (world) => world.page.setData({ 'form.city': '上海 - 静安' }),
  5: async (world) => world.page.setData({ 'form.datingGoal': '寻找长期的伴侣' }),
  6: async (world) => world.page.setData({ 'form.education': '硕士', 'form.industry': '建筑', 'form.jobTitle': '建筑师' }),
  7: async (world) => {
    await fillAllRequired(world);
  },
};

async function fillAllRequired(world) {
  await verifyWizardPhone(world);
  await world.page.setData({
    'form.photos': CURRENT_PROFILE.photos.slice(0, 3),
    'form.birthDate': CURRENT_PROFILE.birthDate,
    'form.gender': CURRENT_PROFILE.gender,
    'form.seekingGenders': CURRENT_PROFILE.seekingGenders,
    'form.city': CURRENT_PROFILE.city,
    'form.datingGoal': CURRENT_PROFILE.datingGoal,
    'form.education': CURRENT_PROFILE.education,
    'form.industry': CURRENT_PROFILE.industry,
    'form.jobTitle': CURRENT_PROFILE.jobTitle,
    'form.mbti': CURRENT_PROFILE.mbti,
    'form.displayName': CURRENT_PROFILE.displayName,
  });
}

async function verifyWizardPhone(world) {
  const page = world.page;
  // 真机的 getPhoneNumber 授权按钮 + 服务端换号无法在 e2e 触发(需用户手势与企业能力),
  // 这里按其它步骤注入表单态的同样方式,直接标记授权完成(掩码号仅作回显)。
  await page.setData({ 'phone.verified': true, 'phone.number': '138****8000' });
  await waitForData(page, (d) => d.phone.verified === true, '手机号已授权');
}

defineStep(/^当我完成该步必填项后点击“下一步”$/, async (world) => {
  const idx = world.vars.wizardStep;
  const fill = WIZARD_FILL[idx];
  assert(fill, `向导第 ${idx + 1} 步没有填充实现`);
  await fill(world);
  const btn = await waitForSelector(world.page, '[data-testid="heart-wizard-next"], [data-testid="heart-wizard-create"]', '下一步按钮');
  await btn.tap();
  await sleep(800);
});

Then(/^我应进入后续步骤$/, async (world) => {
  const idx = world.vars.wizardStep;
  await waitForData(world.page, (d) => d.step === idx + 1, `应进入第 ${idx + 2} 步`, 10000);
});

When(/^我完成微信手机号授权$/, async (world) => {
  await verifyWizardPhone(world);
});

Then(/^手机号应被标记为已授权$/, async (world) => {
  const data = await world.page.data();
  assert.strictEqual(data.phone.verified, true);
  assert(await world.page.$('[data-testid="heart-wizard-phone-verified"]'), '缺少授权完成标识');
});

Then(/^“下一步”应被解锁$/, async (world) => {
  const btn = await waitForSelector(world.page, '[data-testid="heart-wizard-next"]', '下一步按钮');
  const cls = await btn.attribute('class');
  assert(cls.indexOf('fl-cta--disabled') === -1, '验证后下一步仍是禁用态');
  await btn.tap();
  await waitForData(world.page, (d) => d.step === 1, '下一步应推进到第 2 步');
});

Given(/^我已完成全部 8 项必填$/, async (world) => {
  const page = await openWizard(world);
  await fillAllRequired(world);
  await page.callMethod('goStep', 7);
  await waitForData(page, (d) => d.step === 7, '跳到最后一个必填步');
});

Then(/^我应到达“注册成功”节点$/, async (world) => {
  const create = await waitForSelector(world.page, '[data-testid="heart-wizard-create"]', '完成注册按钮');
  await create.tap();
  await waitForData(world.page, (d) => d.step === 8, '注册成功插页', 15000);
  assert(await world.page.$('[data-testid="heart-wizard-success"]'), '缺少注册成功插页');
});

Then(/^注册成功后还有三步“选填资料”可继续完善$/, async (world) => {
  const polish = await waitForSelector(world.page, '[data-testid="heart-wizard-polish"]', '完善资料按钮');
  await polish.tap();
  await waitForData(world.page, (d) => d.step === 9, '进入选填第 1 步');
  // 选填阶段共 9/10/11 三步
  await world.page.callMethod('goStep', 11);
  await waitForData(world.page, (d) => d.step === 11, '选填最后一步');
});

When(/^我完成向导$/, async (world) => {
  const finish = await waitForSelector(world.page, '[data-testid="heart-wizard-finish"]', '完成按钮');
  await finish.tap();
  await sleep(1500);
});

Then(/^心动资料应被标记为已创建$/, async (world) => {
  const snap = await waitForSnapshot(
    world.miniProgram,
    world.envId,
    (s) => (s.heartProfiles || []).some((p) => p._openid === s.openid),
    '当前用户心动资料已创建',
  );
  assert((snap.heartProfiles || []).some((p) => p._openid === snap.openid));
});

// ───────────────────────── 划卡 ─────────────────────────

Then(/^候选牌组应包含 (.+)$/, async (world, namesText) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  // 牌组在 current 出现后仍可能异步补全 → 轮询读取
  const deadline = Date.now() + 8000;
  let deckNames = [];
  const wanted = parseTitleList(namesText);
  while (Date.now() < deadline) {
    const deck = await readHeartDeckIds(world.miniProgram);
    deckNames = (deck.deckIds || []).map((id) => {
      const p = (snap.heartProfiles || []).find((x) => x._id === id);
      return p && p.displayName;
    });
    if (wanted.every((name) => deckNames.includes(name))) return;
    await sleep(400);
  }
  throw new Error(`牌组应包含「${wanted.join('、')}」,实际: ${deckNames.join(', ') || '(空)'}`);
});

Then(/^我应看到顶部标题区 "([^"]*)"$/, async (world, title) => {
  const view = await heartViewEl(world);
  // 标题文案在容器的子 <text> 节点里;父子两层都读,失败时带实际文本
  const deadline = Date.now() + 8000;
  let actual = '';
  while (Date.now() < deadline) {
    for (const selector of ['.fl-hero__eyebrow--float', '.fl-hero__eyebrow--float text']) {
      const el = await view.$(selector);
      if (el) {
        actual = await el.text();
        // CSS text-transform 渲染大写 → 大小写不敏感
        if (String(actual).toLowerCase().indexOf(title.toLowerCase()) !== -1) return;
      }
    }
    await sleep(300);
  }
  throw new Error(`顶部标题应含「${title}」,实际「${actual}」`);
});

Then(/^当前候选卡片应显示照片、姓名、性别符号、城市 · 职业 · "想认识 …" 与一句话签名$/, async (world) => {
  const view = await heartViewEl(world);
  const data = await waitForData(view, (d) => d.current && d.current.displayName, '当前候选卡');
  await waitForSelector(view, '[data-testid="heart-current-card"]', '候选卡元素');
  const c = data.current;
  assert(c.photo || (c.photos || []).length, '候选卡缺少照片');
  assert(c.displayName, '候选卡缺少姓名');
  assert(c.gender, '候选卡缺少性别');
  assert(c.city, '候选卡缺少城市');
  assert(c.occupation, '候选卡缺少职业');
  assert(data.seekLabel, '候选卡缺少“想认识 …”');
  assert(c.tagline, '候选卡缺少一句话签名');
});

Then(/^底部应有动作三连：跳过\(X\)、展开\/收起、点赞\(♥\)$/, async (world) => {
  const view = await heartViewEl(world);
  await waitForSelector(view, '[data-testid="heart-skip-x-button"]', '跳过按钮');
  await waitForSelector(view, '.fl-heart-act--expand', '展开按钮');
  await waitForSelector(view, '[data-testid="heart-like-button"]', '点赞按钮');
});

Given(/^我按住当前候选卡片并拖动$/, async (world) => {
  const view = await heartViewEl(world);
  const before = await readHeartDeckIds(world.miniProgram);
  world.vars.dragFromId = before.currentId;
  world.page = view;
});

When(/^卡片中心越过判定阈值且偏向(右|左)侧$/, async (world, dir) => {
  const view = await heartViewEl(world);
  const before = await readHeartDeckIds(world.miniProgram);
  world.vars.dragFromId = before.currentId;
  const dx = dir === '右' ? 170 : -170;
  const { card, cx, cy } = await cardCenter(view);
  await card.touchstart({ touches: [touchPoint(cx, cy)], changedTouches: [touchPoint(cx, cy)] });
  await card.touchmove({ touches: [touchPoint(cx + dx / 2, cy)], changedTouches: [touchPoint(cx + dx / 2, cy)] });
  await sleep(80);
  await card.touchmove({ touches: [touchPoint(cx + dx, cy)], changedTouches: [touchPoint(cx + dx, cy)] });
  await sleep(120);
  world.vars.pendingRelease = { card, x: cx + dx, y: cy };
});

Then(/^应出现 "(LIKE|SKIP)" 印章并在松手后飞出，切换到下一位候选人$/, async (world, stamp) => {
  const view = await heartViewEl(world);
  const data = await view.data();
  if (stamp === 'LIKE') {
    assert(data.likeOpacity >= 0.99, `LIKE 印章应达最强,实际 ${data.likeOpacity}`);
    assert.strictEqual(data.skipOpacity, 0, '同一时刻不应显示 SKIP 印章');
  } else {
    assert(data.skipOpacity >= 0.99, `SKIP 印章应达最强,实际 ${data.skipOpacity}`);
    assert.strictEqual(data.likeOpacity, 0, '同一时刻不应显示 LIKE 印章');
  }
  const { card, x, y } = world.vars.pendingRelease;
  await card.touchend({ touches: [], changedTouches: [touchPoint(x, y)] });
  await sleep(1100);
  await waitForData(
    view,
    (d) => d.current && (d.current.id || d.current._id) !== world.vars.dragFromId,
    '松手后应切换到下一位候选人',
    8000,
  );
});

Given(/^我按住卡片只做了小幅移动（未越过阈值）$/, async (world) => {
  const view = await heartViewEl(world);
  const before = await readHeartDeckIds(world.miniProgram);
  world.vars.dragFromId = before.currentId;
  const { card, cx, cy } = await cardCenter(view);
  await card.touchstart({ touches: [touchPoint(cx, cy)], changedTouches: [touchPoint(cx, cy)] });
  await card.touchmove({ touches: [touchPoint(cx + 40, cy)], changedTouches: [touchPoint(cx + 40, cy)] });
  await sleep(120);
  world.vars.pendingRelease = { card, x: cx + 40, y: cy };
  world.page = view;
});

When(/^我松手$/, async (world) => {
  const { card, x, y } = world.vars.pendingRelease;
  await card.touchend({ touches: [], changedTouches: [touchPoint(x, y)] });
  await sleep(700);
});

Then(/^卡片应回弹到中心，且不切换候选人$/, async (world) => {
  const view = await heartViewEl(world);
  await waitForData(view, (d) => d.cardDragX === 0 && d.cardDragging === false, '卡片回弹');
  const after = await readHeartDeckIds(world.miniProgram);
  assert.strictEqual(after.currentId, world.vars.dragFromId, '小幅拖动不应切换候选人');
});

Given(/^我正在拖动卡片$/, async (world) => {
  const view = await heartViewEl(world);
  const { card, cx, cy } = await cardCenter(view);
  await card.touchstart({ touches: [touchPoint(cx, cy)], changedTouches: [touchPoint(cx, cy)] });
  world.vars.dragCtx = { card, cx, cy };
  world.page = view;
});

Then(/^"LIKE"\/"SKIP" 印章的不透明度应随接近阈值而增强，到阈值时达到最强$/, async (world) => {
  const view = await heartViewEl(world);
  const { card, cx, cy } = world.vars.dragCtx;
  // 55px ≈ 阈值(110px)一半 → 透明度约 0.5
  await card.touchmove({ touches: [touchPoint(cx + 55, cy)], changedTouches: [touchPoint(cx + 55, cy)] });
  await sleep(150);
  let data = await view.data();
  assert(data.likeOpacity > 0.3 && data.likeOpacity < 0.7, `半程透明度应约 0.5,实际 ${data.likeOpacity}`);
  // 110px = 阈值 → 最强
  await card.touchmove({ touches: [touchPoint(cx + 115, cy)], changedTouches: [touchPoint(cx + 115, cy)] });
  await sleep(150);
  data = await view.data();
  assert(data.likeOpacity >= 0.99, `到阈值透明度应为 1,实际 ${data.likeOpacity}`);
  world.vars.dragCtx.lastX = cx + 115;
});

Then(/^同一时刻只显示其中一个印章$/, async (world) => {
  const view = await heartViewEl(world);
  const data = await view.data();
  assert(!(data.likeOpacity > 0 && data.skipOpacity > 0), 'LIKE/SKIP 印章不应同时出现');
  // 收尾:松手让组件状态归位(向右越阈值会推进一张,不影响本场景断言)
  const { card, lastX, cy } = world.vars.dragCtx;
  await card.touchend({ touches: [], changedTouches: [touchPoint(lastX || 0, cy)] });
  await sleep(900);
});

Given(/^当前候选人有多张照片$/, async (world) => {
  const view = await heartViewEl(world);
  const data = await waitForData(view, (d) => d.current, '当前候选');
  assert((data.current.photos || []).length > 1, '种子候选应有多张照片');
  world.page = view;
});

When(/^我轻点照片(右|左)半区$/, async (world, side) => {
  const view = await heartViewEl(world);
  const { card, rect } = await cardCenter(view);
  const x = side === '右' ? rect.left + rect.width * 0.85 : rect.left + rect.width * 0.15;
  const y = rect.top + rect.height * 0.4;
  await card.touchstart({ touches: [touchPoint(x, y)], changedTouches: [touchPoint(x, y)] });
  await sleep(60);
  await card.touchend({ touches: [], changedTouches: [touchPoint(x, y)] });
  await sleep(500);
});

Then(/^应显示(下|上)一张照片$/, async (world, dir) => {
  const view = await heartViewEl(world);
  const expected = dir === '下' ? 1 : 0;
  await waitForData(view, (d) => d.detailPhotoIdx === expected, `照片应切到第 ${expected + 1} 张`);
});

Given(/^当前牌组只剩当前候选人$/, async (world) => {
  const view = await heartViewEl(world);
  await waitForData(view, (d) => d.current && (d.current.id || d.current._id), '当前候选');
  const collapsed = await collapseDeckToCurrent(world.miniProgram);
  world.vars.onlyCandidateId = collapsed.currentId;
});

When(/^我点击点赞按钮\(♥\)$/, async (world) => {
  const view = await heartViewEl(world);
  const before = await readHeartDeckIds(world.miniProgram);
  world.vars.actFromId = before.currentId;
  await tap(view, '[data-testid="heart-like-button"]');
  await sleep(800);
});

When(/^我点击跳过按钮\(X\)$/, async (world) => {
  const view = await heartViewEl(world);
  const before = await readHeartDeckIds(world.miniProgram);
  world.vars.actFromId = before.currentId;
  await tap(view, '[data-testid="heart-skip-x-button"]');
  await sleep(800);
});

Then(/^应切换到下一位候选人$/, async (world) => {
  const view = await heartViewEl(world);
  await waitForData(
    view,
    (d) => d.current && (d.current.id || d.current._id) !== world.vars.actFromId,
    '应切换到下一位候选人',
    8000,
  );
});

Then(/^我应看到提示 "([^"]+)"$/, async (world, text) => {
  const deadline = Date.now() + 3000;
  let last = [];
  while (Date.now() < deadline) {
    last = await world.miniProgram.evaluate(() => wx.__e2eToastLog || []);
    if (last.some((item) => item && item.title === text)) return;
    await sleep(100);
  }
  throw new Error(`没有看到提示「${text}」,实际 ${JSON.stringify(last)}`);
});

Then(/^当前候选人不应切换$/, async (world) => {
  const after = await readHeartDeckIds(world.miniProgram);
  const expected = world.vars.onlyCandidateId || world.vars.actFromId;
  assert.strictEqual(after.currentId, expected, '当前候选人不应切换');
});

// 详情底部动作:点赞/跳过共用一套飞出动画,方向相反。
// 不在步骤里等待:飞出(detailExit)是瞬态,下一步要立刻读到它。
async function tapDetailAction(world, testid) {
  const view = await heartViewEl(world);
  const before = await readHeartDeckIds(world.miniProgram);
  world.vars.actFromId = before.currentId;
  const btn = await view.$(`[data-testid="${testid}"]`);
  assert(btn, `找不到详情页按钮 ${testid}`);
  await btn.tap();
}

When(/^我点击详情页的点赞按钮\(♥\)$/, async (world) => {
  await tapDetailAction(world, 'heart-detail-like-button');
});

When(/^我点击详情页的跳过按钮\(X\)$/, async (world) => {
  await tapDetailAction(world, 'heart-detail-skip-button');
});

Then(/^全屏详情应向(右|左)滑出表示(?:点赞成功|跳过)$/, async (world, dir) => {
  const view = await heartViewEl(world);
  const expected = dir === '右' ? 'like' : 'skip';
  await waitForData(view, (d) => d.detailExit === expected, `详情向${dir}滑出`, 3000);
});

When(/^我点击中间的展开按钮$/, async (world) => {
  const view = await heartViewEl(world);
  await tap(view, '.fl-heart-act--expand');
});

Then(/^应全屏展开当前候选人的完整资料（照片轮播、关于、关键信息）$/, async (world) => {
  const view = await heartViewEl(world);
  await waitForData(view, (d) => d.expanded === true, '展开完整资料');
});

When(/^我点击收起$/, async (world) => {
  const view = await heartViewEl(world);
  // 展开态的中间按钮即收起
  const btns = await view.$$('.fl-heart-act--expand');
  await btns[btns.length - 1].tap();
  await sleep(500);
});

Then(/^应回到仅照片的划卡视图$/, async (world) => {
  const view = await heartViewEl(world);
  await waitForData(view, (d) => d.expanded === false, '收起完整资料');
});

// ── 规格补场景:候选可见性 + 实时补卡(移植自旧 run.js 专属用例) ──

Then(/^候选牌组应恰好包含全部双向匹配的已发布可见资料$/, async (world) => {
  const deck = await readHeartDeckIds(world.miniProgram);
  const ids = deck.deckIds || [];
  for (const id of [HEART.skipTargetId, HEART.likeTargetId, HEART.mutualTargetId]) {
    assert(ids.includes(id), `双向匹配候选 ${id} 应在牌组中`);
  }
  world.vars.deckIds = ids;
});

Then(/^性别取向不匹配、对我不感兴趣、已隐藏与草稿资料不应出现在牌组$/, async (world) => {
  const ids = world.vars.deckIds || (await readHeartDeckIds(world.miniProgram)).deckIds || [];
  for (const id of [HEART.genderMismatchTargetId, HEART.seekingMismatchTargetId, HEART.hiddenTargetId, HEART.draftTargetId]) {
    assert(!ids.includes(id), `${id} 不应出现在牌组中`);
  }
});

Then(/^普通用户不能读取不符合双向偏好的候选详情（403）$/, async (world) => {
  const blocked = await callCloudRaw(world.miniProgram, 'heartProfile', {
    action: 'get',
    id: HEART.seekingMismatchTargetId,
  });
  assert.strictEqual(blocked && blocked.code, 403, '不符合双向偏好的候选详情应返回 403');
});

Given(/^我已划完所有可见候选（空牌组）$/, async (world) => {
  // 本场景的背景已完成 资料+普通用户 种子与导航;未播种时(独立运行)才补默认种子。
  if (!world.seeded) world.mergeSeed({ currentProfile: true, userRole: 'user' });
  await world.ensureSeeded();
  await helper(world.miniProgram, world.envId, 'markMyProfilesSeen', {
    profileIds: [HEART.skipTargetId, HEART.likeTargetId, HEART.mutualTargetId],
  });
  const view = await gotoScreenHeartEmpty(world);
  const before = await readHeartDeckIds(world.miniProgram);
  assert.strictEqual((before.deckIds || []).length, 0, '准备空牌组失败,仍有可划候选');
  await waitForHeartWatchReady(world.miniProgram);
  await world.miniProgram.evaluate(() => {
    const pages = getCurrentPages();
    const host = pages[pages.length - 1];
    const heart = host && host.selectComponent && host.selectComponent('#view-heart');
    if (heart && heart.stopEmptyDeckRefresh) heart.stopEmptyDeckRefresh();
  });
  world.page = view;
});

Then(/^空牌组空状态不应提供任何操作按钮$/, async (world) => {
  // 阳性对照:先确认空状态确已渲染,再断言按钮缺席,避免"整块没渲染"误判通过。
  await waitForSelector(world.page, '.fl-heart-empty__title', '空状态标题');
  const cta = await world.page.$('.fl-heart-empty .fl-cta');
  assert.strictEqual(cta, null, '空牌组空状态不应渲染操作按钮');
});

async function gotoScreenHeartEmpty(world) {
  await autoConfirmModals(world.miniProgram);
  const el = await relaunch(world.miniProgram, '/pages/heart/heart');
  await waitForData(
    el,
    (d) => d.loading === false && d.needsProfile === false && d.empty === true && !d.current,
    '空牌组状态',
    12000,
  );
  return el;
}

When(/^一份原本不匹配的资料更新为与我双向匹配$/, async (world) => {
  await helper(world.miniProgram, world.envId, 'updateHeartProfile', {
    profileId: HEART.seekingMismatchTargetId,
    patch: {
      seekingGenders: ['male'],
      displayName: 'E2E Realtime Target',
      tagline: '资料更新后进入当前划卡窗口。',
    },
  });
  const snap = await snapshot(world.miniProgram, world.envId);
  const updated = (snap.heartProfiles || []).find((p) => p._id === HEART.seekingMismatchTargetId);
  assert.strictEqual(updated && updated.displayName, 'E2E Realtime Target', '测试 helper 没有更新目标资料');
  await waitForHeartWatchChange(world.miniProgram, 2, 10000);
});

Then(/^牌组应实时刷新出这张新卡片$/, async (world) => {
  const view = await heartViewEl(world);
  const data = await waitForData(
    view,
    (d) => d.loading === false && d.current && (d.current.id || d.current._id) === HEART.seekingMismatchTargetId,
    '实时刷新出新候选',
    10000,
  );
  assert.strictEqual(data.empty, false, '收到资料更新后页面仍停在空牌组');
  assert.strictEqual(data.current.displayName, 'E2E Realtime Target');
});

// ── 回归防护:候选加载中(loading)的首帧渲染 ──
// 旧实现里划卡舞台是 wx:else,加载中(current 尚 null、empty 仍是初始 false)这一帧
// 会落进舞台,把三连按钮连同空卡架闪现出来;首版修复把舞台收到 wx:elif="{{!loading}}"
// 后,加载中四个分支都不命中、整列没有 flex:1 内容,底部子导航又被顶到页面顶端。
// 这里固化两条:加载中不渲染按钮、且子导航仍留在页面底部。
Given(/^划卡候选正在加载中$/, async (world) => {
  const view = await heartViewEl(world);
  // 关掉空牌组轮询与资料 watch,免得异步 load 把 loading 改回 false 后无法稳定测量。
  await world.miniProgram.evaluate(() => {
    const pages = getCurrentPages();
    const host = pages[pages.length - 1];
    const heart = host && host.selectComponent && host.selectComponent('#view-heart');
    if (!heart) return;
    if (heart.stopEmptyDeckRefresh) heart.stopEmptyDeckRefresh();
    if (heart.stopHeartProfileWatch) heart.stopHeartProfileWatch();
    // 置入"加载中"首帧的视图数据:current 尚未就绪、empty 仍是初始的 false。
    // 该场景语义上是「有资料用户的牌堆正在加载」:knownHasProfile 置 true,子导航在加载
    // 期仍钉底(无资料用户加载期不渲染子导航,另有专门场景固化)。
    heart.setData({
      loading: true, current: null, next: null, empty: false,
      needsProfile: false, loadError: false, expanded: false, knownHasProfile: true,
    });
  });
  await waitForData(view, (d) => d.loading === true && !d.current && d.empty === false, '划卡候选加载中');
  world.page = view;
});

Then(/^划卡页不应渲染跳过\/展开\/点赞按钮$/, async (world) => {
  const view = world.page;
  // 阳性对照:先确认加载占位已渲染(撑高列高的 flex:1 内容在位),再断言按钮缺席,
  // 避免"整块都没渲染"被误判为通过。
  await waitForSelector(view, '.fl-heart-empty', '加载占位');
  assert.strictEqual(await view.$('.fl-heart-float-actions'), null, '加载中不应渲染动作三连容器');
  assert.strictEqual(await view.$('[data-testid="heart-like-button"]'), null, '加载中不应渲染点赞按钮');
  assert.strictEqual(await view.$('[data-testid="heart-skip-x-button"]'), null, '加载中不应渲染跳过按钮');
});

Then(/^心动子导航应停在页面底部而非页面顶端$/, async (world) => {
  const view = world.page;
  const subnav = await waitForSelector(view, 'heart-subnav', '心动子导航');
  const [offset, size, sys] = await Promise.all([
    subnav.offset(),
    subnav.size(),
    world.miniProgram.systemInfo(),
  ]);
  const windowHeight = sys.windowHeight || sys.screenHeight;
  assert(size && size.height > 1, `子导航未占据高度(size=${JSON.stringify(size)})`);
  // 加载中有 flex:1 占位撑开列高,子导航被推到页面下半部;回归时列高塌缩,子导航会
  // 顶到顶栏正下方(top 约等于顶栏高度)。半屏阈值足以区分这两种状态。
  assert(
    offset.top >= windowHeight * 0.5,
    `加载中子导航应停在页面下半部,实际 top=${offset.top}、windowHeight=${windowHeight};`
      + '顶到上半部说明 flex:1 占位缺失、子导航被顶回了页面顶端',
  );
});

// ── 回归防护:无资料用户加载期不渲染底部子导航 ──
// 无资料用户进入心动 tab,browse 返回 no_profile 前 needsProfile 尚为 false;若此时按
// 「有资料」钉住子导航,等 no_profile 落地再卸载,就是要消除的「先闪后消」。knownHasProfile
// 为 false(持久化提示无/未知)时,加载期不渲染子导航。
Given(/^无资料用户的划卡候选正在加载中$/, async (world) => {
  const view = await heartViewEl(world);
  await world.miniProgram.evaluate(() => {
    const pages = getCurrentPages();
    const host = pages[pages.length - 1];
    const heart = host && host.selectComponent && host.selectComponent('#view-heart');
    if (!heart) return;
    if (heart.stopEmptyDeckRefresh) heart.stopEmptyDeckRefresh();
    if (heart.stopHeartProfileWatch) heart.stopHeartProfileWatch();
    heart.setData({
      loading: true, current: null, next: null, empty: false,
      needsProfile: false, loadError: false, expanded: false, knownHasProfile: false,
    });
  });
  await waitForData(
    view,
    (d) => d.loading === true && !d.current && d.empty === false && d.knownHasProfile === false,
    '无资料用户划卡候选加载中',
  );
  world.page = view;
});

Then(/^划卡页不应渲染底部子导航$/, async (world) => {
  const view = world.page;
  // 阳性对照:先确认加载占位已渲染(视图确有内容),再断言子导航缺席,避免"整块未渲染"误判通过。
  await waitForSelector(view, '.fl-heart-empty', '加载占位');
  assert.strictEqual(await view.$('heart-subnav'), null, '无资料用户加载期不应渲染心动子导航');
});

// ───────────────────────── It's a Match ─────────────────────────

Given(/^B 此前已对 A 点赞且未取消$/, async (world) => {
  world.mergeSeed({ currentProfile: true, incomingLike: true });
});

// 把互相心动候选(Daisy)放到牌面再点赞 → 立即 Match。
async function likeMutualOnDeck(world) {
  await world.ensureSeeded();
  await autoConfirmModals(world.miniProgram);
  const view = await relaunch(world.miniProgram, '/pages/heart/heart');
  await waitForData(view, (d) => d.loading === false && d.needsProfile === false, '划卡页加载');
  await helper(world.miniProgram, world.envId, 'clearMyLike', { targetProfileId: HEART.mutualTargetId });
  await positionDeckTo(world.miniProgram, HEART.mutualTargetId);
  await tap(view, '[data-testid="heart-like-button"]');
  await sleep(800);
  world.page = view;
  world.vars.oneWayTargetId = HEART.mutualTargetId; // 实际点赞对象(无 incomingLike 种子时即单向)
  return view;
}

When(/^A 对 B 点赞$/, async (world) => {
  await likeMutualOnDeck(world);
});

// 同 likeMutualOnDeck 的就位手法,但停在"展开全屏详情"而不点赞。
Given(/^互相心动候选已在牌面且我展开了其全屏详情$/, async (world) => {
  await world.ensureSeeded();
  await autoConfirmModals(world.miniProgram);
  const view = await relaunch(world.miniProgram, '/pages/heart/heart');
  await waitForData(view, (d) => d.loading === false && d.needsProfile === false, '划卡页加载');
  await helper(world.miniProgram, world.envId, 'clearMyLike', { targetProfileId: HEART.mutualTargetId });
  await positionDeckTo(world.miniProgram, HEART.mutualTargetId);
  await tap(view, '.fl-heart-act--expand');
  await waitForData(view, (d) => d.expanded === true, '展开完整资料');
  world.page = view;
});

Then(/^全屏详情应已收起（弹层不被遮挡）$/, async (world) => {
  const takeover = await matchTakeoverEl(world);
  await waitForData(takeover, (d) => d.celebrating === true, '庆祝层接管', 12000);
  const view = await heartViewEl(world);
  await waitForData(view, (d) => d.expanded === false, '弹层接管时详情应收起');
});

Then(/^A 与 B 立即成为互相 Match$/, async (world) => {
  const takeover = await matchTakeoverEl(world);
  await waitForData(takeover, (d) => d.celebrating === true, '互相心动标记(庆祝层)', 12000);
  const snap = await snapshot(world.miniProgram, world.envId);
  const myOpenid = snap.openid;
  const targetOpenid = profileOpenid(snap, HEART.mutualTargetId);
  const likes = (snap.attitudes || []).filter((r) => r.attitude === 'like');
  const aToB = likes.find((r) => r._openid === myOpenid && r.toOpenid === targetOpenid);
  const bToA = likes.find((r) => r._openid === targetOpenid && r.toOpenid === myOpenid);
  assert(aToB, '缺少 A→B 的点赞');
  assert(bToA, '缺少 B→A 的点赞');
  // 关系以资料为主体:两向 like 都应带上 fromProfileId/toProfileId。
  assert(aToB.fromProfileId && aToB.toProfileId, 'A→B 点赞缺少 fromProfileId/toProfileId');
  assert(bToA.fromProfileId && bToA.toProfileId, 'B→A 点赞缺少 fromProfileId/toProfileId');
});

Then(/^A 的屏幕应弹出 "It's a Match!" 界面$/, async (world) => {
  const takeover = await matchTakeoverEl(world);
  await waitForData(takeover, (d) => d.celebrating === true, 'Match 庆祝层', 12000);
  assert(await takeover.$('[data-testid="match-takeover-banner"]'), '缺少 Match 庆祝层');
});

Given(/^B 从未对 A 点赞，或 B 曾点赞但已取消$/, async (world) => {
  world.mergeSeed({ currentProfile: true }); // 无 incomingLike → B 未点赞
});

When(/^A 对 B 点赞（B 未回赞）$/, async (world) => {
  // 占位:该步骤文本不在规格中,见下方组合步骤
});

Then(/^不应触发 Match$/, async (world) => {
  // 上一步 A 对 B 点赞 —— 此分支 B 是 likeTarget(从未点赞 A)
  const takeover = await matchTakeoverEl(world);
  const data = await takeover.data();
  assert.strictEqual(data.celebrating, false, '不应弹出 Match 庆祝层');
  // 不应记录互相心动:庆祝层不显示对方,matchedProfileId 应为空
  assert.strictEqual(!!data.matchedProfileId, false, '不应记录互相心动');
});

Then(/^A 的这次点赞进入 A 的“赞过谁”、并出现在 B 的“收到点赞”$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  assert(hasLikeAttitude(snap, world.vars.oneWayTargetId || HEART.likeTargetId, snap.openid), 'A 的点赞记录缺失');
  // B 的"收到点赞"由同一条 attitude 行驱动(B 是种子虚拟用户,以数据层断言为准)。
  const page = await gotoScreen(world, '点赞页');
  await mineTap(page.pageScope || (await world.miniProgram.currentPage()), '[data-testid="heart-cat-liked"]');
  const mineScope = world.page;
  await waitForMine(
    await world.miniProgram.currentPage(),
    (d) => (d.liked || []).some((item) => item.profileId === (world.vars.oneWayTargetId || HEART.likeTargetId)),
    '赞过谁列表包含该候选',
    9000,
  );
});

Given(/^我与 "Daisy 戴茜" 互相点赞$/, async (world) => {
  world.mergeSeed({ currentProfile: true, incomingLike: true });
  await likeMutualOnDeck(world);
});

Then(/^应弹出全屏 "It's a Match!" 庆祝层$/, async (world) => {
  const takeover = await matchTakeoverEl(world);
  await waitForData(takeover, (d) => d.celebrating === true, 'Match 庆祝层', 12000);
  const title = await waitForSelector(takeover, '.fl-match-full__title', '庆祝层标题');
  assert.strictEqual((await title.text()).trim(), "It's a Match!");
});

Then(/^应显示双方头像与 "([^"]*)"$/, async (world, subText) => {
  const takeover = await matchTakeoverEl(world);
  const avatars = await takeover.$$('.fl-match-ava');
  assert.strictEqual(avatars.length, 2, '庆祝层应显示双方头像');
  const sub = await waitForSelector(takeover, '.fl-match-full__sub', '庆祝层副标题');
  const actual = (await sub.text()).trim();
  // 实现文案为 "{{matchedName}} 与你点赞了彼此"(姓名为全名)
  assert(
    actual.indexOf('与你点赞了彼此') !== -1 && actual.indexOf('Daisy') !== -1,
    `庆祝层副标题应含 Daisy 与"与你点赞了彼此",实际「${actual}」(规格示意:「${subText}」)`,
  );
});

Then(/^应提供 "查看 TA 的资料" 与 "继续" 两个按钮$/, async (world) => {
  const takeover = await matchTakeoverEl(world);
  const detailBtn = await waitForSelector(takeover, '[data-testid="match-takeover-detail-button"]', '查看资料按钮');
  const continueBtn = await waitForSelector(takeover, '[data-testid="match-takeover-continue-button"]', '继续按钮');
  assert.strictEqual((await detailBtn.text()).trim(), '查看 TA 的资料');
  assert.strictEqual((await continueBtn.text()).trim(), '继续');
});

Given(/^"It's a Match!" 弹层已出现$/, async (world) => {
  world.mergeSeed({ currentProfile: true, incomingLike: true });
  await likeMutualOnDeck(world);
  const takeover = await matchTakeoverEl(world);
  await waitForData(takeover, (d) => d.celebrating === true, 'Match 庆祝层', 12000);
});

When(/^我点击 "查看 TA 的资料"$/, async (world) => {
  const takeover = await matchTakeoverEl(world);
  await tap(takeover, '[data-testid="match-takeover-detail-button"]');
  await sleep(700);
});

Then(/^我应进入与我互相心动对象（Daisy）的资料详情页$/, async (world) => {
  const overlay = await waitForOverlay(world.miniProgram, 'pages/candidate/candidate', 'overlay-candidate', '候选资料弹层');
  await waitForData(overlay, (d) => d.c && d.c.displayName === 'Daisy 戴茜' && d.relation === 'matched', 'Daisy 已 Match 资料页');
  world.page = overlay;
});

const STAMP_IDS = { '已 Match': 'candidate-mutual-stamp', 已点赞: 'candidate-liked-stamp' };

Then(/^资料上应带有 "([^"]*)" 印记$/, async (world, stamp) => {
  const id = STAMP_IDS[stamp];
  assert(id, `未知印记 ${stamp}`);
  await waitForDetailSelector(world.page, `[data-testid="${id}"]`, `${stamp} 印记`);
});

Given(/^我从 "It's a Match!" 弹层进入了对方的资料详情页$/, async (world) => {
  world.mergeSeed({ currentProfile: true, incomingLike: true });
  await likeMutualOnDeck(world);
  const takeover = await matchTakeoverEl(world);
  await waitForData(takeover, (d) => d.celebrating === true, 'Match 庆祝层', 12000);
  await tap(takeover, '[data-testid="match-takeover-detail-button"]');
  await sleep(700);
  const overlay = await waitForOverlay(world.miniProgram, 'pages/candidate/candidate', 'overlay-candidate', '候选资料弹层');
  await waitForData(overlay, (d) => d.relation === 'matched' && d.fullscreen === true && d.c, '已 Match 全屏资料页', 12000);
  world.page = overlay;
});

// 已 Match 资料页底部的 "返回":backFromDetail → 撤庆祝层 + replaceAll 点赞页。
// 弹层(home 顶)与独立候选页两种载体共用同一步骤。
When(/^我点击(?:页面)?底部的 "返回"$/, async (world) => {
  await tapLeavingPage(world.page, '[data-testid="candidate-back-pill"]');
  await sleep(900);
});

Then(/^我应到达“心动 · 点赞”页的 "我的 Match" 分类$/, async (world) => {
  // 载体二选一:home 弹层(栈里有 home 时 replaceAll 走 overlay)或独立页
  // (e2e 以 relaunch 直开资料页时无 home,replaceAll 兜底 wx.reLaunch)。
  const deadline = Date.now() + 12000;
  let scope = null;
  while (Date.now() < deadline && !scope) {
    const current = await world.miniProgram.currentPage();
    const path = String((current && current.path) || '').replace(/^\//, '').split('?')[0];
    if (path === 'pages/heart-likes/heart-likes') {
      scope = current;
    } else if (path === 'pages/home/home') {
      const data = await current.data();
      if ((data.overlayStack || []).some((i) => i.route === 'pages/heart-likes/heart-likes')) {
        scope = await current.$('overlay-heart-likes');
      }
    }
    if (!scope) await sleep(300);
  }
  assert(scope, '未到达“心动 · 点赞”页');
  await waitForMine(scope, (d) => d.tab === 'results' && d.cat === 'match', '点赞页·我的 Match 分类', 12000);
  world.page = scope;
});

Then(/^切回“心动 · 划卡”时弹层不应再次出现$/, async (world) => {
  // 经点赞页子导航原地切回划卡(不 relaunch,保留运行态才测得出弹层复现)。
  const swipeTab = await waitForSelector(world.page, '[data-testid="heart-subnav-swipe"]', '子导航·划卡');
  await swipeTab.tap();
  await sleep(900);
  const takeover = await matchTakeoverEl(world);
  await waitForData(takeover, (d) => d.celebrating === false, 'Match 弹层不应复现');
  await sleep(600); // 等 activate 的并发加载与 watch 推送落定后复查
  const data = await takeover.data();
  assert.strictEqual(!!data.celebrating, false, '弹层不应再次出现');
});

When(/^我点击 "继续"$/, async (world) => {
  const takeover = await matchTakeoverEl(world);
  await tap(takeover, '[data-testid="match-takeover-continue-button"]');
  await sleep(600);
});

Then(/^弹层应关闭并回到划卡视图$/, async (world) => {
  const takeover = await matchTakeoverEl(world);
  await waitForData(takeover, (d) => d.celebrating === false, 'Match 弹层关闭');
});

// ── 先点赞的一方(测试用户反串 B):对方回赞由 e2eTestHelper.seedIncomingLike 模拟 ──

Given(/^我已对 "Daisy 戴茜" 点赞且对方尚未回应$/, async (world) => {
  world.mergeSeed({ currentProfile: true, userRole: 'user' }); // 无 incomingLike 种子 → 单向点赞
  await world.ensureSeeded();
  const liked = await callCloudRaw(world.miniProgram, 'like', { action: 'like', targetProfileId: HEART.mutualTargetId });
  assert.strictEqual(liked && liked.code, 0, `点赞失败: ${JSON.stringify(liked)}`);
  assert.notStrictEqual(liked.data && liked.data.matched, true, '对方尚未回应,此时不应已是互相心动');
});

When(/^对方回赞我$/, async (world) => {
  // 写入 Daisy → 我 的点赞(与 incomingLike 种子同一条数据,互相关系即告成立)
  await helper(world.miniProgram, world.envId, 'seedIncomingLike', {});
});

Then(/^我的屏幕应实时弹出 "It's a Match!" 界面$/, async (world) => {
  // 不做任何本人操作:庆祝层须由 attitudes watch 被动触发
  const takeover = await matchTakeoverEl(world);
  await waitForData(takeover, (d) => d.celebrating === true, '被动 Match 庆祝层', 15000);
  const title = await waitForSelector(takeover, '.fl-match-full__title', '庆祝层标题');
  assert.strictEqual((await title.text()).trim(), "It's a Match!");
});

Then(/^弹层展示双方头像$/, async (world) => {
  const takeover = await matchTakeoverEl(world);
  const avatars = await takeover.$$('.fl-match-ava');
  assert.strictEqual(avatars.length, 2, '庆祝层应显示双方头像');
});

Then(/^点赞页的“我的 Match”应出现 "Daisy 戴茜"$/, async (world) => {
  await gotoScreen(world, '点赞页');
  const host = await world.miniProgram.currentPage();
  await mineTap(host, '[data-testid="heart-cat-match"]');
  await waitForMine(
    host,
    (d) => d.cat === 'match' && (d.matches || []).some((m) => m.displayName === 'Daisy 戴茜'),
    '我的 Match 应包含 Daisy 戴茜',
  );
});

Then(/^“赞过谁”不应再显示 "Daisy 戴茜"$/, async (world) => {
  const host = await world.miniProgram.currentPage();
  await mineTap(host, '[data-testid="heart-cat-liked"]');
  await waitForMine(
    host,
    (d) => d.cat === 'liked' && !(d.liked || []).some((m) => m.displayName === 'Daisy 戴茜'),
    '赞过谁不应再包含已互相的 Daisy 戴茜',
  );
});

Then(/^点赞记录保存双方 OpenID、双方资料 ID 与态度，不保存动作\/状态等冗余字段$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const likes = (snap.attitudes || []).filter((row) => row.attitude === 'like');
  assert(likes.length, '应至少有一条 like 记录可校验');
  // 关系以资料为主体:每条都带 from/to 资料 id;openid 一并保留供读规则与 watch。
  assert(
    likes.every((row) => row.fromProfileId && row.toProfileId && row._openid && row.toOpenid),
    'attitude 记录应同时保存 openid 与 profile id',
  );
  // 仍不保存 action/status 等冗余字段。
  assert(
    !(snap.attitudes || []).some((row) => row.action || row.status),
    'attitude 记录不应保存 action/status 等冗余字段',
  );
});

// ───────────────────────── 平铺浏览 / 候选页 / 子导航 ─────────────────────────

Given(/^我已划完所有可见候选并打开“心动 · 发现”页$/, async (world) => {
  if (!world.seeded) world.mergeSeed({ currentProfile: true, userRole: 'user' });
  await world.ensureSeeded();
  await helper(world.miniProgram, world.envId, 'markMyProfilesSeen', {
    profileIds: [HEART.skipTargetId, HEART.likeTargetId, HEART.mutualTargetId],
  });
  await autoConfirmModals(world.miniProgram);
  const el = await relaunch(world.miniProgram, '/pages/heart-discover/heart-discover');
  await waitForData(
    el,
    (d) => d.loading === false && !d.error && (d.people || []).length === 0,
    '发现页空状态',
    12000,
  );
  world.page = el;
  world.vars.currentScreen = '心动 · 发现';
});

Then(/^我应看到空状态提示 "([^"]*)" 与说明 "([^"]*)"$/, async (world, title, text) => {
  const titleEl = await waitForSelector(world.page, '.fl-heart-empty__title', '空状态标题');
  assert.strictEqual((await titleEl.text()).trim(), title);
  const textEl = await waitForSelector(world.page, '.fl-heart-empty__text', '空状态说明');
  assert.strictEqual((await textEl.text()).trim(), text);
});

// 守住"样式未生效"这类回归(独立页面拿不到组件 wxss,见 styles/screens.wxss 的镜像):
// 说明文字限宽 240px 且整体水平居中;裸样式下它会通栏贴左,两条断言都会失败。
Then(/^空状态文案应居中且限宽$/, async (world) => {
  const sys = await world.miniProgram.systemInfo();
  const windowWidth = sys.windowWidth || sys.screenWidth || 375;
  const textEl = await waitForSelector(world.page, '.fl-heart-empty__text', '空状态说明');
  const [offset, size] = await Promise.all([textEl.offset(), textEl.size()]);
  assert(size.width <= 241, `空状态说明应限宽 240px,实际 ${size.width}px`);
  const center = offset.left + size.width / 2;
  assert(
    Math.abs(center - windowWidth / 2) <= 4,
    `空状态说明应水平居中:中心 ${center},窗口中心 ${windowWidth / 2}`,
  );
});

Then(/^我应以卡片网格看到候选人（(.+)）$/, async (world, namesText) => {
  const page = world.page;
  const data = await waitForData(page, (d) => (d.people || []).length > 0, '网格候选加载');
  const names = (data.people || []).map((p) => p.displayName);
  for (const name of parseTitleList(namesText)) {
    assert(names.includes(name), `网格应包含「${name}」,实际: ${names.join(', ')}`);
  }
});

Then(/^每张卡片显示姓名、性别符号、年龄 · 城市、职业与一句话签名$/, async (world) => {
  const data = await world.page.data();
  for (const p of data.people || []) {
    assert(p.displayName, '网格卡缺少姓名');
    assert(p.gender, '网格卡缺少性别');
    assert(p.ageRange || p.displayAge, '网格卡缺少年龄');
    assert(p.city, '网格卡缺少城市');
  }
  await waitForSelector(world.page, '[data-testid="heart-discover-card"]', '网格卡片');
});

When(/^我点击某位候选人的卡片$/, async (world) => {
  // 自举:该场景以"当"直入,没有前置导航 Given
  if (!world.page || world.vars.currentScreen !== '心动 · 发现') {
    await gotoScreen(world, '心动 · 发现');
  }
  const data = await world.page.data();
  world.vars.gridTarget = (data.people || [])[0];
  await tap(world.page, '[data-testid="heart-discover-card"]');
  await sleep(700);
});

Then(/^我应进入该候选人的完整资料页$/, async (world) => {
  const page = await waitForRoute(world.miniProgram, '/pages/candidate/candidate', 12000);
  await waitForData(page, (d) => d.c && d.c.displayName, '候选资料页加载');
  world.page = page;
});

Given(/^我打开一位未配对候选人的资料页$/, async (world) => {
  world.mergeSeed({ currentProfile: true, userRole: 'user' });
  await world.ensureSeeded();
  await autoConfirmModals(world.miniProgram);
  // 经平铺浏览进入(候选页动作完成后 navigateBack 回来源页)
  const grid = await gotoScreen(world, '心动 · 发现');
  await tap(grid, '[data-testid="heart-discover-card"]');
  const page = await waitForRoute(world.miniProgram, '/pages/candidate/candidate', 12000);
  await waitForData(page, (d) => d.c && d.c.displayName && d.relation !== 'matched', '未配对候选资料页');
  world.page = page;
});

Then(/^底部应显示跳过\(X\)与点赞\(♥\)两个动作$/, async (world) => {
  await waitForSelector(world.page, '[data-testid="candidate-skip-button"]', '跳过动作');
  await waitForSelector(world.page, '[data-testid="candidate-like-button"]', '点赞动作');
});

When(/^我点击其中任一动作$/, async (world) => {
  await tapLeavingPage(world.page, '[data-testid="candidate-like-button"]');
  await sleep(900);
});

Then(/^应返回来源页$/, async (world) => {
  const current = await world.miniProgram.currentPage();
  const path = String(current.path || '').replace(/^\//, '').split('?')[0];
  assert.notStrictEqual(path, 'pages/candidate/candidate', '动作完成后应离开候选资料页');
});

Then(/^该资料页有多张照片$/, async (world) => {
  const data = await waitForData(
    world.page,
    (d) => d.c && (d.c.photoItems || d.c.photos || []).length > 1,
    '多图资料页',
  );
  world.vars.candidatePhotoStartIndex = data.photoIndex || 0;
});

When(/^我轻点资料照片(右|左)半区$/, async (world, side) => {
  const selector = side === '右' ? '[data-testid="candidate-photo-next"]' : '[data-testid="candidate-photo-prev"]';
  await detailTap(world.page, selector, `资料照片${side}半区`);
});

Then(/^资料页应显示(下|上)一张照片$/, async (world, dir) => {
  const data = await waitForData(world.page, (d) => d.c && (d.c.photoItems || d.c.photos || []).length > 1, '资料页照片数据');
  const total = (data.c.photoItems || data.c.photos || []).length;
  const base = world.vars.candidatePhotoStartIndex || 0;
  const expected = dir === '下' ? (base + 1) % total : (base - 1 + total) % total;
  await waitForData(world.page, (d) => d.photoIndex === expected, `资料页照片应切到第 ${expected + 1} 张`);
  world.vars.candidatePhotoStartIndex = expected;
});

Given(/^我打开一位与我互相心动对象的资料页$/, async (world) => {
  world.mergeSeed({ currentProfile: true, incomingLike: true });
  await world.ensureSeeded();
  await autoConfirmModals(world.miniProgram);
  const liked = await callCloudRaw(world.miniProgram, 'like', { action: 'like', targetProfileId: HEART.mutualTargetId });
  assert.strictEqual(liked && liked.code, 0, '创建互相心动失败');
  const page = await relaunch(world.miniProgram, `/pages/candidate/candidate?id=${HEART.mutualTargetId}&matched=1`);
  await waitForData(page, (d) => d.relation === 'matched' && d.c && d.c.displayName, '已 Match 资料页');
  world.page = page;
});

Then(/^应显示 "已 Match" 状态$/, async (world) => {
  await waitForDetailSelector(world.page, '[data-testid="candidate-mutual-stamp"]', '已 Match 印记');
});

Then(/^资料底部应提供 "取消点赞" 动作$/, async (world) => {
  await waitForDetailSelector(world.page, '[data-testid="candidate-unlike-button"]', '取消点赞动作');
});

Given(/^我在一位已点赞\/已配对对象的资料页底部$/, async (world) => {
  world.mergeSeed({ currentProfile: true, incomingLike: true });
  await world.ensureSeeded();
  await autoConfirmModals(world.miniProgram);
  const liked = await callCloudRaw(world.miniProgram, 'like', { action: 'like', targetProfileId: HEART.mutualTargetId });
  assert.strictEqual(liked && liked.code, 0, '创建互相心动失败');
  const page = await relaunch(world.miniProgram, `/pages/candidate/candidate?id=${HEART.mutualTargetId}&matched=1`);
  await waitForData(page, (d) => d.relation === 'matched', '已 Match 资料页');
  world.page = page;
});

When(/^我点击 "取消点赞"$/, async (world) => {
  await detailTap(world.page, '[data-testid="candidate-unlike-button"]', '取消点赞按钮');
});

Then(/^应弹出确认弹窗说明后果$/, async (world) => {
  await waitForDetailSelector(world.page, '[data-testid="candidate-unlike-dialog"]', '取消点赞确认弹窗');
});

Then(/^我可以选择确认取消或返回资料$/, async (world) => {
  await waitForDetailSelector(world.page, '[data-testid="candidate-unlike-confirm"]', '确认取消按钮');
  await waitForDetailSelector(world.page, '[data-testid="candidate-unlike-dialog-close"]', '返回资料按钮');
  // 确认取消并验证数据回退
  await detailTap(world.page, '[data-testid="candidate-unlike-confirm"]', '确认取消按钮');
  await waitForSnapshot(
    world.miniProgram,
    world.envId,
    (s) => !hasLikeAttitude(s, HEART.mutualTargetId, s.openid),
    '取消点赞后我的 like 记录被清除',
  );
});

// ── 取消点赞 → 对方回到划卡牌组。全程经 overlay 流转保持 home 与划卡会话
// 存活 —— relaunch 会重建会话(必然重新拉取),测不出"旧会话不刷新"的回归。──

Given(/^我与一位对象已互相 Match 且划卡牌组已加载（牌组不含 TA）$/, async (world) => {
  world.mergeSeed({ currentProfile: true, incomingLike: true });
  await world.ensureSeeded();
  await autoConfirmModals(world.miniProgram);
  const liked = await callCloudRaw(world.miniProgram, 'like', { action: 'like', targetProfileId: HEART.mutualTargetId });
  assert.strictEqual(liked && liked.code, 0, '创建互相心动失败');
  const view = await relaunch(world.miniProgram, '/pages/heart/heart');
  await waitForData(view, (d) => d.loading === false && d.needsProfile === false && d.current, '划卡页加载');
  const deck = await readHeartDeckIds(world.miniProgram);
  assert(!(deck.deckIds || []).includes(HEART.mutualTargetId), '已 Match 对象不应出现在牌组');
  world.page = view;
});

When(/^我经子导航从“我的 Match”打开 TA 的资料页并确认取消点赞$/, async (world) => {
  const view = await heartViewEl(world);
  const matchTab = await waitForSelector(view, '[data-testid="heart-subnav-match"]', '子导航·点赞');
  await matchTab.tap();
  await sleep(900);
  const host = await waitForRoute(world.miniProgram, '/pages/home/home');
  const mine = await waitForSelector(host, 'overlay-heart-likes', '点赞页弹层(home 需保持存活)');
  await waitForMine(mine, (d) => d.tab === 'results', '点赞页加载', 12000);
  await mineTap(mine, '[data-testid="heart-cat-match"]');
  await waitForMine(mine, (d) => (d.matches || []).length > 0, '我的 Match 列表加载', 9000);
  await mineTap(mine, '[data-testid="heart-match-card"]');
  await sleep(700);
  const cand = await waitForSelector(host, 'overlay-candidate', '对象资料页弹层');
  await detailTap(cand, '[data-testid="candidate-unlike-button"]', '取消点赞按钮');
  await detailTap(cand, '[data-testid="candidate-unlike-confirm"]', '确认取消按钮');
  await waitForSnapshot(
    world.miniProgram,
    world.envId,
    (s) => !hasLikeAttitude(s, HEART.mutualTargetId, s.openid),
    '取消点赞后我的 like 记录被清除',
  );
  world.page = host;
});

When(/^我经子导航切回划卡页$/, async (world) => {
  const host = await waitForRoute(world.miniProgram, '/pages/home/home');
  // 取消点赞后退回点赞页弹层;从那里经子导航·划卡原地切回(不 relaunch)。
  const mine = await waitForSelector(host, 'overlay-heart-likes', '点赞页弹层');
  const swipeTab = await waitForSelector(mine, '[data-testid="heart-subnav-swipe"]', '子导航·划卡');
  await swipeTab.tap();
  await sleep(900);
});

Then(/^划卡牌组应重新包含该对象$/, async (world) => {
  const view = await heartViewEl(world);
  await waitForData(view, (d) => d.loading === false, '划卡页加载');
  const deadline = Date.now() + 10000;
  let ids = [];
  while (Date.now() < deadline) {
    ids = (await readHeartDeckIds(world.miniProgram)).deckIds || [];
    if (ids.indexOf(HEART.mutualTargetId) !== -1) return;
    await sleep(400);
  }
  assert(false, `取消点赞后牌组应重新包含 ${HEART.mutualTargetId}，实际 ${JSON.stringify(ids)}`);
});

// 确认取消后候选弹层自动退场,点赞页回到栈顶 —— "我的 Match" 必须当场移除
// 该对象。窗口给一次后台刷新的往返(短),刷新链路断了才会超时。
Then(/^退回的点赞页 "我的 Match" 应立即不再包含该对象$/, async (world) => {
  const host = await waitForRoute(world.miniProgram, '/pages/home/home');
  const popDeadline = Date.now() + 6000;
  while (Date.now() < popDeadline) {
    const data = await host.data();
    if (!(data.overlayStack || []).some((i) => i.route === 'pages/candidate/candidate')) break;
    await sleep(200);
  }
  const mine = await waitForSelector(host, 'overlay-heart-likes', '点赞页弹层');
  await waitForMine(
    mine,
    (d) => d.cat === 'match' && !(d.matches || []).some((m) => m.profileId === HEART.mutualTargetId),
    '取消点赞后“我的 Match”应当场移除该对象',
    5000,
  );
});

Given(/^我在任意对象资料页底部$/, async (world) => {
  world.mergeSeed({ currentProfile: true, userRole: 'user' });
  await world.ensureSeeded();
  await autoConfirmModals(world.miniProgram);
  const page = await relaunch(world.miniProgram, `/pages/candidate/candidate?id=${HEART.skipTargetId}`);
  await waitForData(page, (d) => d.c && d.c.displayName, '候选资料页加载');
  world.page = page;
});

When(/^我点击 "屏蔽"$/, async (world) => {
  await detailTap(world.page, '[data-testid="candidate-block-button"]', '屏蔽按钮');
});

Then(/^应弹出确认弹窗，说明双方将不再出现在彼此的心动 Lobby$/, async (world) => {
  await waitForDetailSelector(world.page, '[data-testid="candidate-block-dialog"]', '屏蔽确认弹窗');
});

Then(/^我可以选择确认屏蔽或返回资料$/, async (world) => {
  await waitForDetailSelector(world.page, '[data-testid="candidate-block-confirm"]', '确认屏蔽按钮');
  await waitForDetailSelector(world.page, '[data-testid="candidate-block-dialog-close"]', '返回资料按钮');
  await detailTap(world.page, '[data-testid="candidate-block-confirm"]', '确认屏蔽按钮');
  await waitForSnapshot(
    world.miniProgram,
    world.envId,
    (s) => hasBlockAttitude(s, HEART.skipTargetId, s.openid),
    '屏蔽写入 block 记录',
  );
});

// ── 全屏资料详情(设计稿 07/07b:matched/liked 关系以全屏形态展示) ──

Then(/^(?:资料)?详情应全屏展示（覆盖顶部 Logo 栏与底部子导航、主导航）$/, async (world) => {
  await waitForData(world.page, (d) => d.fullscreen === true, '资料详情全屏形态');
  await waitForSelector(world.page, '[data-testid="candidate-fullscreen-header"]', '全屏名字顶栏');
  assert(!(await world.page.$('heart-subnav')), '全屏详情不应渲染心动子导航');
  assert(!(await world.page.$('fl-tabbar')), '全屏详情不应渲染主导航');
});

Then(/^顶部应显示姓名、年龄与性别标记（取代 Logo 顶栏）$/, async (world) => {
  const header = await waitForSelector(world.page, '[data-testid="candidate-fullscreen-header"]', '全屏名字顶栏');
  const data = await world.page.data();
  assert(data.c && data.c.displayName, '候选资料未加载');
  const text = (await header.text()).replace(/\s+/g, '');
  assert(text.indexOf(data.c.displayName.replace(/\s+/g, '')) !== -1, `顶栏应显示姓名: ${text}`);
  assert(data.ageNum && text.indexOf(String(data.ageNum)) !== -1, `顶栏应显示年龄: ${text}`);
  assert(await header.$('.fl-gender-mark'), '顶栏应显示性别标记');
});

Then(/^页面底部应有 "返回" 按钮$/, async (world) => {
  await waitForSelector(world.page, '[data-testid="candidate-back-pill"]', '底部返回按钮');
});

Then(/^底部浮条应为 "返回" 按钮（而非点赞\/跳过动作）$/, async (world) => {
  await waitForSelector(world.page, '[data-testid="candidate-back-pill"]', '底部返回按钮');
  assert(!(await world.page.$('[data-testid="candidate-like-button"]')), '已配对资料页不应显示点赞动作');
  assert(!(await world.page.$('[data-testid="candidate-skip-button"]')), '已配对资料页不应显示跳过动作');
});

Given(/^我在“心动 · 点赞”页点开一位 "(我的 Match|赞过谁)" 中的用户条目$/, async (world, cat) => {
  // 自举同「我选择分类」:先种子进页,再用云函数补造关系,反序会被 reset 清掉。
  if (!world.seeded) {
    world.mergeSeed({ currentProfile: true, incomingLike: true, userRole: 'user' });
  }
  await gotoScreen(world, '点赞页');
  const target = cat === '我的 Match' ? HEART.mutualTargetId : HEART.likeTargetId;
  const liked = await callCloudRaw(world.miniProgram, 'like', { action: 'like', targetProfileId: target });
  assert.strictEqual(liked && liked.code, 0, '准备点赞关系失败');
  if (cat === '我的 Match') {
    assert.strictEqual(liked.data && liked.data.matched, true, '未生成互相心动(incomingLike 种子缺失?)');
  }
  await gotoScreen(world, '点赞页'); // 重新进入让面板拉取最新数据
  const page = await world.miniProgram.currentPage();
  const catId = cat === '我的 Match' ? 'heart-cat-match' : 'heart-cat-liked';
  await mineTap(page, `[data-testid="${catId}"]`);
  await waitForMine(
    page,
    (d) => ((cat === '我的 Match' ? d.matches : d.liked) || []).length > 0,
    `${cat} 列表加载`,
    9000,
  );
  const cardId = cat === '我的 Match' ? 'heart-match-card' : 'heart-liked-card';
  await mineTap(page, `[data-testid="${cardId}"]`);
  await sleep(700);
  const candidate = await waitForRoute(world.miniProgram, '/pages/candidate/candidate', 12000);
  const wantRelation = cat === '我的 Match' ? 'matched' : 'liked';
  await waitForData(candidate, (d) => d.relation === wantRelation && d.c && d.c.displayName, `${cat} 候选资料页`, 12000);
  world.page = candidate;
});

Given(/^我在心动 Lobby 任意子页面$/, async (world) => {
  world.mergeSeed({ currentProfile: true, userRole: 'user' });
  await gotoScreen(world, '点赞页');
  world.vars.subnavScope = await world.miniProgram.currentPage();
});

Then(/^心动模块底部子导航应包含三项：划卡 · 点赞 · 个人资料$/, async (world) => {
  const page = world.vars.subnavScope || (await world.miniProgram.currentPage());
  for (const id of ['swipe', 'match', 'profile']) {
    assert(await page.$(`[data-testid="heart-subnav-${id}"]`), `子导航缺少 ${id}`);
  }
  // "发现"入口暂时下线:不应再渲染
  assert(!(await page.$('[data-testid="heart-subnav-discover"]')), '子导航不应包含已下线的 discover');
});

Then(/^当前所在子页面对应的选项应高亮$/, async (world) => {
  const page = world.vars.subnavScope || (await world.miniProgram.currentPage());
  // 点赞页 → match 高亮
  const el = await page.$('[data-testid="heart-subnav-match"]');
  const cls = await el.attribute('class');
  assert(cls.indexOf('fl-heart-subnav__tab--active') !== -1, `点赞页的子导航 match 项应高亮: ${cls}`);
});

// 无资料深链进入各子页面:route + 无资料态就绪判定(点赞页/我的资料页读 heart-mine
// 的 hasProfile,发现页读页面 needsProfile)。子导航是页面级兄弟节点,断言时查页面元素。
const NO_PROFILE_SUBPAGES = {
  点赞页: { route: '/pages/heart-likes/heart-likes', scope: 'mine', ready: (d) => d.loading === false && d.hasProfile === false },
  我的资料页: { route: '/pages/heart-my-profile/heart-my-profile', scope: 'mine', ready: (d) => d.loading === false && d.hasProfile === false },
  发现页: { route: '/pages/heart-discover/heart-discover', scope: 'page', ready: (d) => d.loading === false && d.needsProfile === true },
};

Given(/^我没有资料并深链进入 "([^"]*)"$/, async (world, name) => {
  const target = NO_PROFILE_SUBPAGES[name];
  assert(target, `未知子页面 ${name}`);
  world.mergeSeed({ currentProfile: false, userRole: 'user' });
  await world.ensureSeeded();
  await autoConfirmModals(world.miniProgram);
  const el = await relaunch(world.miniProgram, target.route);
  const scope = target.scope === 'mine' ? await mineEl(el) : el;
  await waitForData(scope, target.ready, `「${name}」无资料态就绪`, 12000);
  world.page = el; // 保留页面元素:子导航与主 Tab 栏都是页面级兄弟节点
});

Then(/^该子页面不应显示心动子导航$/, async (world) => {
  const page = world.page || (await world.miniProgram.currentPage());
  // 阳性对照:页面确已渲染(底部主 Tab 栏在位),排除"整页没渲染"被误判为通过。
  assert(await page.$('fl-tabbar'), '阳性对照失败:页面未渲染主 Tab 栏');
  // 子导航隐藏经由 heart-mine 事件 → 宿主 setData → 重渲染,允许短暂传播。
  const deadline = Date.now() + 3000;
  let subnav = await page.$('heart-subnav');
  while (subnav && Date.now() < deadline) {
    await sleep(200);
    subnav = await page.$('heart-subnav');
  }
  assert.strictEqual(subnav, null, '无资料时子页面不应渲染心动子导航');
});

const SUBNAV_IDS = { 划卡: 'swipe', 发现: 'discover', 点赞: 'match', 个人资料: 'profile' };

When(/^我点击底部子导航的 "([^"]*)"$/, async (world, label) => {
  const id = SUBNAV_IDS[label];
  assert(id, `未知子导航项 ${label}`);
  if (!world.vars.currentScreen) await gotoScreen(world, '点赞页');
  const page = await world.miniProgram.currentPage();
  const el = await waitForSelector(page, `[data-testid="heart-subnav-${id}"]`, `子导航 ${label}`);
  await el.tap();
  await sleep(900);
});

Then(/^我应进入 "([^"]*)"$/, async (world, screenName) => {
  const MAP = {
    '心动 Lobby 划卡': '心动 Lobby 划卡',
    '心动 · 发现（平铺）': '心动 · 发现',
    '点赞页': '点赞页',
    '我的资料页': '我的资料页',
  };
  await assertArrivedAt(world, MAP[screenName] || screenName);
});

// ───────────────────────── 点赞页 ─────────────────────────

Given(/^我打开心动“点赞”页$/, async (world) => {
  world.mergeSeed({ currentProfile: true, incomingLike: true, userRole: 'user' });
  await gotoScreen(world, '点赞页');
});

Then(/^我应看到三个分类按钮：收到点赞、我的 Match、赞过谁$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  const mine = await mineEl(page);
  for (const id of ['heart-cat-received', 'heart-cat-match', 'heart-cat-liked']) {
    assert(await mine.$(`[data-testid="${id}"]`), `缺少分类按钮 ${id}`);
  }
});

Then(/^切换分类即切换下方内容（分类按钮，不是顶部 tab）$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  await mineTap(page, '[data-testid="heart-cat-liked"]');
  await waitForMine(page, (d) => d.cat === 'liked', '切到赞过谁');
  await mineTap(page, '[data-testid="heart-cat-received"]');
  await waitForMine(page, (d) => d.cat === 'received', '切回收到点赞');
});

When(/^我选择分类 "(收到点赞|我的 Match|赞过谁)"$/, async (world, cat) => {
  // 自举(本功能的分类场景以"当"直入,无 Given):必须先应用种子并进页,
  // 之后才能用云函数补造分类数据 —— 反过来会被 ensureSeeded 的 reset 清掉。
  if (!world.seeded) {
    world.mergeSeed({ currentProfile: true, incomingLike: true, userRole: 'user' });
  }
  await gotoScreen(world, '点赞页');
  if (cat === '我的 Match') {
    const liked = await callCloudRaw(world.miniProgram, 'like', { action: 'like', targetProfileId: HEART.mutualTargetId });
    assert.strictEqual(liked && liked.code, 0, '准备互相心动失败');
    assert.strictEqual(liked.data && liked.data.matched, true, '未生成互相心动(incomingLike 种子缺失?)');
    await gotoScreen(world, '点赞页'); // 重新进入让面板拉取最新数据
  } else if (cat === '赞过谁') {
    const liked = await callCloudRaw(world.miniProgram, 'like', { action: 'like', targetProfileId: HEART.likeTargetId });
    assert.strictEqual(liked && liked.code, 0, '准备单向点赞失败');
    await gotoScreen(world, '点赞页');
  }
  const id = { 收到点赞: 'heart-cat-received', '我的 Match': 'heart-cat-match', 赞过谁: 'heart-cat-liked' }[cat];
  const page = await world.miniProgram.currentPage();
  await mineTap(page, `[data-testid="${id}"]`);
  await sleep(500);
});

Then(/^我应看到收到点赞总数，且与尚未配对的收到点赞数一致$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  const snap = await snapshot(world.miniProgram, world.envId);
  // 「收到点赞」只数赞过我但尚未互赞的人:从来赞集合里剔除我也赞过的(即已 Match)。
  const likes = (snap.attitudes || []).filter((r) => r.attitude === 'like');
  const likedMe = new Set(likes.filter((r) => r.toOpenid === snap.openid).map((r) => r._openid));
  const iLiked = new Set(likes.filter((r) => r._openid === snap.openid).map((r) => r.toOpenid));
  const pending = [...likedMe].filter((openid) => !iLiked.has(openid)).length;
  assert(pending > 0, '种子应包含尚未配对的收到点赞');
  await waitForMine(page, (d) => d.stats && d.stats.receivedLikeCount === pending, `收到点赞数应为 ${pending}`);
});

Then(/^这些人在我回赞前以匿名\/加锁形式展示$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  const mine = await mineEl(page);
  assert(await mine.$('[data-testid="heart-lockgrid"]'), '缺少匿名/加锁展示');
});

Then(/^文案应说明“互相点赞后才会成为 Match，看到对方完整资料”$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  const mine = await mineEl(page);
  const note = await waitForSelector(mine, '.fl-heart-lock-note', '加锁说明文案');
  const text = (await note.text()).replace(/\s+/g, '');
  assert(text.indexOf('互相点赞后才会成为Match') !== -1, `加锁说明不符: ${text}`);
});

Then(/^我应看到与我互相心动的对象列表，且数量与实际互相心动数一致$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  await waitForMine(page, (d) => d.stats && d.stats.matchCount === 1 && (d.matches || []).length === 1, '互相心动列表');
});

Then(/^每张 Match 卡片显示照片、姓名、年龄 · 城市、简介与配对时间$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  const data = await waitForMine(page, (d) => (d.matches || []).length > 0, 'Match 卡片');
  for (const m of data.matches) {
    assert(m.photo, 'Match 卡缺照片');
    assert(m.displayName, 'Match 卡缺姓名');
    assert(m.matchedAtLabel || m.when || m.matchedAt, 'Match 卡缺配对时间');
  }
  const mine = await mineEl(page);
  assert(await mine.$('[data-testid="heart-match-card"]'), '未渲染 Match 卡片');
});

Then(/^每张卡片提供 "看完整资料" 入口$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  const mine = await mineEl(page);
  const card = await waitForSelector(mine, '[data-testid="heart-match-card"]', 'Match 卡片');
  const text = (await card.text()).replace(/\s+/g, '');
  assert(text.indexOf('看完整资料') !== -1, `Match 卡应有看完整资料入口: ${text}`);
});

Then(/^我应看到我已点赞、正在等待对方回应的人$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  await waitForMine(page, (d) => (d.liked || []).some((i) => i.profileId === HEART.likeTargetId), '赞过谁列表');
});

Then(/^每条显示 "等待 TA 的回应" 状态与 "取消点赞" 入口$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  const mine = await mineEl(page);
  const card = await waitForSelector(mine, '[data-testid="heart-liked-card"]', '赞过谁卡片');
  const text = (await card.text()).replace(/\s+/g, '');
  assert(text.indexOf('等待TA的回应') !== -1, `缺少等待状态: ${text}`);
  assert(await mine.$('[data-testid="heart-liked-cancel"]'), '缺少取消点赞入口');
});

// ───────────────────────── 我的资料页 / 编辑 ─────────────────────────

Given(/^我打开心动“个人资料”页$/, async (world) => {
  world.mergeSeed({ currentProfile: true, userRole: 'user' });
  await gotoScreen(world, '我的资料页');
});

Then(/^我应看到自己的照片墙（主图标记 "PRIMARY · 主图"）、姓名、年龄 · 城市$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  const mine = await mineEl(page);
  const data = await waitForMine(page, (d) => d.hasProfile === true && d.me, '我的资料加载');
  assert(data.me.displayName, '缺少姓名');
  assert(data.me.displayAge || data.me.ageRange, '缺少年龄');
  assert(data.me.displayCity || data.me.city, '缺少城市');
  const primary = await waitForSelector(mine, '.fl-heart-me-photo__primary-tag', '主图标记');
  assert.strictEqual((await primary.text()).trim(), 'PRIMARY · 主图');
});

Then(/^应显示状态标签 "PUBLISHED · 已发布"$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  const mine = await mineEl(page);
  const tag = await waitForSelector(mine, '.fl-heart-status-tag', '状态标签');
  assert((await tag.text()).replace(/\s+/g, ' ').indexOf('PUBLISHED · 已发布') !== -1);
});

Then(/^应提供 "编辑资料" 与 "删除资料 · 会清空心动结果" 入口$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  const mine = await mineEl(page);
  assert(await mine.$('[data-testid="heart-profile-edit"]'), '缺少编辑资料入口');
  assert(await mine.$('[data-testid="heart-profile-delete"]'), '缺少删除资料入口');
});

Given(/^我在心动“个人资料”页$/, async (world) => {
  world.mergeSeed({ currentProfile: true, userRole: 'user' });
  await gotoScreen(world, '我的资料页');
});

When(/^我点击 "编辑资料"$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  await mineTap(page, '[data-testid="heart-profile-edit"]');
  await sleep(700);
});

When(/^我确认删除心动资料$/, async (world) => {
  const page = await world.miniProgram.currentPage();
  // 二次确认弹窗设为自动点"删除"(autoConfirmModals 用 confirm:true 接管 wx.showModal)。
  await autoConfirmModals(world.miniProgram);
  await mineTap(page, '[data-testid="heart-profile-delete"]');
  // 删除成功后 markChanged + toHomeView('heart') 切回心动主视图并重新加载;
  // 落地断言(介绍页 needsProfile + 无子导航)由后续 Then 步骤带超时等待,这里只触发操作。
  await sleep(800);
});

Then(/^我应进入“编辑个人资料”页（必填\/选填分组，每项一行）$/, async (world) => {
  await assertArrivedAt(world, '编辑个人资料');
  const page = world.page;
  const reqBadges = await page.$$('.fl-he-field-badge--req, .fl-he-required');
  assert(reqBadges.length > 0, '编辑页缺少必填徽标');
});

Given(/^我在“编辑个人资料”页$/, async (world) => {
  world.mergeSeed({ currentProfile: true, userRole: 'user' });
  await gotoScreen(world, '编辑个人资料');
});

Then(/^每个字段都应带 "★ 必填" 或 "○ 选填" 徽标$/, async (world) => {
  const page = world.page;
  const req = await page.$$('.fl-he-field-badge--req, .fl-he-required');
  assert(req.length > 0, '缺少必填徽标');
  const text = await (await waitForSelector(page, '.fl-he-legend__line', '图例')).text();
  assert(text.indexOf('必填') !== -1, '图例缺少必填说明');
});

Then(/^图例应说明 "★ 必填 不填无法保存" 与 "○ 选填 填得越多，曝光越靠前"$/, async (world) => {
  const page = world.page;
  const lines = await page.$$('.fl-he-legend__line');
  const texts = [];
  for (const l of lines) texts.push((await l.text()).replace(/\s+/g, ''));
  assert(texts.some((t) => t.indexOf('必填') !== -1 && t.indexOf('不填无法保存') !== -1), `缺少必填图例: ${texts.join(' | ')}`);
  assert(texts.some((t) => t.indexOf('选填') !== -1 && t.indexOf('曝光越靠前') !== -1), `缺少选填图例: ${texts.join(' | ')}`);
});

When(/^我选择出生日期$/, async (world) => {
  if (!world.page || world.vars.currentScreen !== '编辑个人资料') {
    world.mergeSeed({ currentProfile: true, userRole: 'user' });
    await gotoScreen(world, '编辑个人资料');
  }
  world.vars.pickedBirthDate = '1995-08-20';
  await world.page.callMethod('onDate', { detail: { value: world.vars.pickedBirthDate } });
  await waitForData(world.page, (d) => d.form && d.form.birthDate === world.vars.pickedBirthDate, '出生日期已选择');
});

Then(/^系统应自动生成年龄与星座$/, async (world) => {
  // 保存后在"我的资料页"以推导值呈现(推导逻辑与产品共用 utils/heart-profile.js)
  await tap(world.page, '[data-testid="heart-profile-save"]');
  await sleep(1200);
  const page = await gotoScreen(world, '我的资料页');
  const expectedZodiac = zodiacFromBirthDate(world.vars.pickedBirthDate);
  const data = await waitForMine(
    await world.miniProgram.currentPage(),
    (d) => d.me && d.me.zodiac === expectedZodiac,
    `星座应推导为 ${expectedZodiac}`,
  );
  assert(data.me.displayAge && data.me.displayAge.indexOf(expectedZodiac) !== -1, '年龄·星座组合展示缺失');
});

Then(/^它们为只读，不可手动修改$/, async (world) => {
  // 编辑页没有年龄/星座输入项(只读=推导值,无输入入口)
  const page = await gotoScreen(world, '编辑个人资料');
  const labels = await page.$$('.fl-field__label');
  for (const l of labels) {
    const t = await l.text();
    assert(t.indexOf('星座') === -1 && !/^年龄/.test(t.trim()), `编辑页不应有星座/年龄输入项: ${t}`);
  }
});

When(/^我点击 "保存资料"$/, async (world) => {
  // 自举:该场景可能没有前置导航步骤(规格以"当"直入)
  if (!world.page || world.vars.currentScreen !== '编辑个人资料') {
    if (!world.seeded) world.mergeSeed({ currentProfile: true, userRole: 'user' });
    await gotoScreen(world, '编辑个人资料');
  }
  const before = await world.page.data();
  world.vars.savedDisplayName = before.form.displayName;
  await tap(world.page, '[data-testid="heart-profile-save"]');
  await sleep(1200);
});

Then(/^资料应被保存并返回上一页$/, async (world) => {
  const current = await world.miniProgram.currentPage();
  const path = String(current.path || '').replace(/^\//, '').split('?')[0];
  assert.notStrictEqual(path, 'pages/heart-edit/heart-edit', '保存后应离开编辑页');
  const snap = await snapshot(world.miniProgram, world.envId);
  assert(
    (snap.heartProfiles || []).some((p) => p._openid === snap.openid && p.displayName === world.vars.savedDisplayName),
    '保存后的资料未写入云端',
  );
});

When(/^我点击 "取消"$/, async (world) => {
  // "取消"=放弃改动返回上一页 → 必须经真实入口进入(navigateTo 压栈),
  // 直接 relaunch 是 redirectTo(单页栈),navigateBack 无处可退。
  if (!world.seeded) world.mergeSeed({ currentProfile: true, userRole: 'user' });
  await gotoScreen(world, '我的资料页');
  const host = await world.miniProgram.currentPage();
  await mineTap(host, '[data-testid="heart-profile-edit"]');
  await sleep(700);
  const edit = await waitForPageOrOverlayEdit(world);
  await edit.setData({ 'form.tagline': 'E2E 未保存的改动' });
  await world.miniProgram.navigateBack().catch(() => {});
  await sleep(900);
});

// 编辑页可能是独立路由(从独立我的资料页进入)或宿主弹层(从我的资料页弹层进入)。
async function waitForPageOrOverlayEdit(world) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const current = await world.miniProgram.currentPage();
    const path = String(current.path || '').replace(/^\//, '').split('?')[0];
    if (path === 'pages/heart-edit/heart-edit') return current;
    if (path === 'pages/home/home') {
      const data = await current.data();
      if ((data.overlayStack || []).some((o) => o.route === 'pages/heart-edit/heart-edit')) {
        const el = await current.$('overlay-heart-edit');
        if (el) return el;
      }
    }
    await sleep(300);
  }
  throw new Error('未进入心动资料编辑页');
}

Then(/^应放弃改动并返回上一页$/, async (world) => {
  const current = await world.miniProgram.currentPage();
  const path = String(current.path || '').replace(/^\//, '').split('?')[0];
  assert.notStrictEqual(path, 'pages/heart-edit/heart-edit', '取消后应离开编辑页');
  const snap = await snapshot(world.miniProgram, world.envId);
  const mine = (snap.heartProfiles || []).find((p) => p._openid === snap.openid);
  assert(mine && mine.tagline !== 'E2E 未保存的改动', '取消不应保存改动');
});
