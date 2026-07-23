// admin 域步骤:活动管理工作台 / 按状态筛选列表 / 心动 Lobby 管理。
const assert = require('assert');
const { Given, When, Then } = require('../gherkin/registry');
const {
  relaunch,
  waitForRoute,
  waitForData,
  snapshot,
  sleep,
  callCloudRaw,
} = require('../harness');
const { HEART } = require('../fixtures');
const { gotoScreen } = require('./common.steps');
const { waitForSelector, waitForOverlay, parseTitleList } = require('./support');

Then(/^工作台头部应显示 "Command Desk" 与今日日期标签$/, async (world) => {
  const view = adminScope(world);
  const display = await waitForSelector(view, '.fl-admin-hero__display', 'Command Desk 大标题');
  assert.strictEqual((await display.text()).trim(), 'Command Desk');
  const data = await waitForData(view, (d) => !!d.dateLabel, '日期标签');
  // 形如「MON · 06.01」;「今天」读 config.TEST_NOW(e2e 固定 2026-06-01 → 周一)。
  assert(/^[A-Z]{3} · \d{2}\.\d{2}$/.test(data.dateLabel), `日期标签格式异常: ${data.dateLabel}`);
});

Then(/^hero 下方应有全宽的「新建活动」按钮$/, async (world) => {
  const view = adminScope(world);
  const cta = await waitForSelector(view, '[data-testid="admin-create-event"]', '全宽新建活动按钮');
  const text = (await cta.text()).replace(/\s+/g, '');
  assert(text.indexOf('新建活动') !== -1, `按钮文案应含「新建活动」,实际「${text}」`);
});

Then(/^焦点卡应显示日期最近的未过期已发布活动 "([^"]*)" 及其容量进度$/, async (world, title) => {
  const view = adminScope(world);
  const data = await waitForData(view, (d) => !!d.next, 'Up Next 焦点卡数据');
  assert.strictEqual(data.next.title, title, `焦点卡应为「${title}」,实际「${data.next.title}」`);
  const expectedPct = data.next.capacity
    ? Math.min(100, Math.round(((data.next.going || 0) / data.next.capacity) * 100))
    : 0;
  assert.strictEqual(data.nextPct, expectedPct, '容量进度百分比与数据不一致');
  const card = await waitForSelector(view, '[data-testid="admin-spotlight"]', 'Up Next 焦点卡');
  const text = (await card.text()).replace(/\s+/g, ' ');
  assert(text.indexOf(title) !== -1, `焦点卡文本应含「${title}」`);
  assert(text.indexOf('已报名') !== -1, '焦点卡应含容量行「已报名」');
});

const METRIC_FIELDS = {
  Published: 'publishedCount',
  Drafts: 'draftCount',
  Completed: 'completedCount',
  'Sign Ups': 'totalReg',
};
const FILTER_ZH = { published: '已发布', draft: '草稿', completed: '已结束' };

function adminScope(world) {
  assert(world.page, '尚未进入管理工作台(背景里应有 我在“活动管理工作台”)');
  return world.page;
}

// ───────────────────────── 工作台指标 ─────────────────────────

Then(/^我应看到 "(Published|Drafts|Completed|Sign Ups) (?:已发布|草稿|已结束|总报名) = (\d+)"$/, async (world, label, num) => {
  const field = METRIC_FIELDS[label];
  const expected = Number(num);
  await waitForData(adminScope(world), (d) => d[field] === expected, `指标 ${label} 应为 ${expected}`);
});

Then(/^"已发布" 计入未来的非草稿活动（(\d+) 个）$/, async (world, n) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const published = (snap.events || []).filter((ev) => ev.status === 'published');
  assert.strictEqual(published.length, Number(n));
  const data = await adminScope(world).data();
  assert.strictEqual(data.publishedCount, Number(n), '工作台已发布指标与数据推导不一致');
});

Then(/^"已结束" 计入过去活动（(\d+) 个：(.+)）$/, async (world, n, titlesText) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const completed = (snap.events || []).filter((ev) => ev.status === 'completed');
  assert.strictEqual(completed.length, Number(n));
  const titles = completed.map((ev) => ev.title);
  for (const t of parseTitleList(titlesText)) assert(titles.includes(t), `已结束集合缺少「${t}」`);
  const data = await adminScope(world).data();
  assert.strictEqual(data.completedCount, Number(n), '工作台已结束指标与数据推导不一致');
});

Then(/^"草稿" 计入被标记草稿的活动（(\d+) 个：(.+)）$/, async (world, n, titlesText) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const drafts = (snap.events || []).filter((ev) => ev.status === 'draft');
  assert.strictEqual(drafts.length, Number(n));
  const titles = drafts.map((ev) => ev.title);
  for (const t of parseTitleList(titlesText)) assert(titles.includes(t), `草稿集合缺少「${t}」`);
  const data = await adminScope(world).data();
  assert.strictEqual(data.draftCount, Number(n), '工作台草稿指标与数据推导不一致');
});

When(/^我点击指标 "(Published|Drafts|Completed)"$/, async (world, label) => {
  const filter = { Published: 'published', Drafts: 'draft', Completed: 'completed' }[label];
  const el = await waitForSelector(adminScope(world), `.fl-metric--tap[data-filter="${filter}"]`, `指标 ${label}`);
  await el.tap();
  await sleep(600);
  world.vars.expectedFilter = filter;
});

Then(/^我应进入“按状态筛选”的活动列表，筛选条件为 "([^"]*)"$/, async (world, filter) => {
  const overlay = await waitForOverlay(
    world.miniProgram,
    'pages/admin-events/admin-events',
    'overlay-admin-events',
    '按状态筛选活动列表弹层',
  );
  await waitForData(
    overlay,
    (d) => d.meta && d.meta.zh === FILTER_ZH[filter],
    `筛选列表应为「${FILTER_ZH[filter]}」`,
  );
  world.page = overlay;
});

// ───────────────────────── 消息中心 ─────────────────────────

Then(/^我应看到“最近动态”消息列表及未读计数$/, async (world) => {
  const view = adminScope(world);
  const data = await waitForData(view, (d) => (d.messages || []).length > 0, '最近动态消息列表');
  assert(typeof data.unread === 'number', '未读计数缺失');
  await waitForSelector(view, '.fl-msg-row', '消息行');
});

When(/^我点击某条消息的删除按钮$/, async (world) => {
  const view = adminScope(world);
  const data = await view.data();
  world.vars.msgBefore = (data.messages || []).length;
  world.vars.unreadBefore = data.unread;
  const del = await waitForSelector(view, '.fl-msg-row__delete', '消息删除按钮');
  await del.tap();
  await sleep(400);
});

Then(/^该消息应从列表移除$/, async (world) => {
  await waitForData(
    adminScope(world),
    (d) => (d.messages || []).length === world.vars.msgBefore - 1,
    '消息应减少一条',
  );
});

Then(/^未读计数应相应更新$/, async (world) => {
  const data = await adminScope(world).data();
  const expected = (data.messages || []).filter((m) => m.unread).length;
  assert.strictEqual(data.unread, expected, '未读计数与列表未读消息数不一致');
});

When(/^列表被清空$/, async (world) => {
  const view = adminScope(world);
  for (let i = 0; i < 30; i += 1) {
    const data = await view.data();
    if (!(data.messages || []).length) return;
    const del = await view.$('.fl-msg-row__delete');
    assert(del, '仍有消息但找不到删除按钮');
    await del.tap();
    await sleep(300);
  }
  throw new Error('清空消息列表超过最大尝试次数');
});

Then(/^应显示空状态 "([^"]*)"$/, async (world, text) => {
  const el = await waitForSelector(adminScope(world), '.fl-msg-empty', '消息空状态');
  assert.strictEqual((await el.text()).trim(), text);
});

// ───────────────────────── 工作台活动列表 ─────────────────────────

Then(/^“活动列表”应按日期升序列出全部 (\d+) 个活动$/, async (world, n) => {
  const view = adminScope(world);
  const data = await waitForData(view, (d) => (d.events || []).length === Number(n), `活动列表应有 ${n} 行`);
  const dates = (data.events || []).map((it) => it.ev.date);
  const sorted = dates.slice().sort();
  assert.deepStrictEqual(dates, sorted, `活动列表应按日期升序: ${dates.join(', ')}`);
});

Then(/^每行右侧应显示由日期推导的状态标签（Published \/ Draft \/ Completed）$/, async (world) => {
  const data = await adminScope(world).data();
  const TAG_BY_STATUS = { published: 'Published', draft: 'Draft', completed: 'Completed' };
  for (const item of data.events || []) {
    const expected = TAG_BY_STATUS[item.st];
    assert(expected, `未知活动状态 ${item.st}`);
    assert.strictEqual(item.tag, expected, `「${item.ev.title}」状态标签应为 ${expected},实际 ${item.tag}`);
  }
});

When(/^我点击某个活动行$/, async (world) => {
  const view = adminScope(world);
  const data = await view.data();
  const first = (data.events || [])[0];
  assert(first, '工作台活动列表为空');
  world.vars.editTarget = { id: first.ev.id, title: first.ev.title };
  const row = await waitForSelector(view, '.fl-admin-row', '活动行');
  await row.tap();
  await sleep(700);
});

Then(/^我应进入该活动的“活动编辑”页$/, async (world) => {
  const target = world.vars.editTarget;
  assert(target, '缺少前置"点击活动行"步骤');
  // 工作台(宿主视图)→ 弹层;筛选列表(独立页)→ 路由。两种形态都接受。
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const current = await world.miniProgram.currentPage();
    const path = String(current.path || '').replace(/^\//, '').split('?')[0];
    if (path === 'pages/admin-edit/admin-edit') {
      await waitForData(current, (d) => d.form && d.form.title === target.title, '编辑页表单加载');
      world.page = current;
      return;
    }
    if (path === 'pages/home/home') {
      const data = await current.data();
      if ((data.overlayStack || []).some((o) => o.route === 'pages/admin-edit/admin-edit')) {
        const overlay = await current.$('overlay-admin-edit');
        if (overlay) {
          await waitForData(overlay, (d) => d.form && d.form.title === target.title, '编辑页表单加载');
          world.page = overlay;
          return;
        }
      }
    }
    await sleep(300);
  }
  throw new Error('未到达活动编辑页');
});

// ───────────────────────── 按状态筛选列表 ─────────────────────────

async function openFilterList(world, filter) {
  await world.ensureSeeded();
  const page = await relaunch(world.miniProgram, `/pages/admin-events/admin-events?filter=${filter}`);
  await waitForData(page, (d) => d.loading === false, '筛选列表加载');
  world.page = page;
  world.vars.currentScreen = '按状态筛选列表';
  return page;
}

When(/^我打开筛选为 "([^"]*)" 的活动列表$/, async (world, filter) => {
  await openFilterList(world, filter);
});

Then(/^标题区应显示 "([^"]*)"$/, async (world, title) => {
  const data = await world.page.data();
  assert.strictEqual(`${data.meta.zh}的活动`, title);
});

Then(/^列表应恰好包含 (\d+) 个活动$/, async (world, n) => {
  await waitForData(world.page, (d) => (d.rows || []).length === Number(n), `列表应有 ${n} 个活动`);
});

Then(/^汇总条应显示该状态活动数与累计报名人数$/, async (world) => {
  const data = await world.page.data();
  const el = await waitForSelector(world.page, '.fl-admin-list-summary', '汇总条');
  const text = (await el.text()).replace(/\s+/g, '');
  assert(text.indexOf(String((data.rows || []).length)) !== -1, '汇总条缺少活动数');
  assert(text.indexOf('人累计报名') !== -1, '汇总条缺少累计报名文案');
  assert(text.indexOf(String(data.totalReg)) !== -1, '汇总条缺少累计报名人数');
});

Given(/^某状态下没有任何活动$/, async (world) => {
  // 基础种子(非 designFixture)只有 1 个已发布活动 → 草稿状态为空。
  world.mergeSeed({ designFixture: false });
  world.vars.emptyFilter = 'draft';
});

When(/^我打开该状态的筛选列表$/, async (world) => {
  await openFilterList(world, world.vars.emptyFilter);
});

When(/^我点击列表中的某个活动行$/, async (world) => {
  if (!world.page || world.vars.currentScreen !== '按状态筛选列表') {
    await openFilterList(world, 'published');
  }
  const data = await waitForData(world.page, (d) => (d.rows || []).length > 0, '筛选列表行');
  const first = (data.rows || [])[0];
  world.vars.editTarget = { id: first.ev.id, title: first.ev.title };
  const row = await waitForSelector(world.page, '.fl-admin-row', '活动行');
  await row.tap();
  await sleep(700);
});

// ───────────────────────── 心动 Lobby 管理 ─────────────────────────

function heartAdminScope(world) {
  assert(world.page, '尚未进入心动管理页(背景里应有 我在“心动的 Lobby 管理”页)');
  return world.page;
}

Then(/^我应看到 "Profiles 用户资料" 指标且数量与云端资料总数一致$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const total = (snap.heartProfiles || []).length;
  await waitForData(heartAdminScope(world), (d) => (d.profiles || []).length === total,
    `Profiles 指标应等于云端资料总数 ${total}`);
});

Then(/^我应看到 "Likes 今日心动" 与 "Matches 互相心动" 指标$/, async (world) => {
  const view = heartAdminScope(world);
  const metrics = await view.$$('.fl-metric');
  const texts = [];
  // CSS text-transform 渲染大写 → 大小写不敏感
  for (const m of metrics) texts.push((await m.text()).replace(/\s+/g, ' ').toLowerCase());
  assert(texts.some((t) => t.indexOf('likes') !== -1 && t.indexOf('今日心动') !== -1), `缺少 Likes 指标: ${texts.join(' | ')}`);
  assert(texts.some((t) => t.indexOf('matches') !== -1 && t.indexOf('互相心动') !== -1), `缺少 Matches 指标: ${texts.join(' | ')}`);
});

Then(/^我应看到当前隐藏资料数提醒，且数量与实际隐藏资料数一致$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const hidden = (snap.heartProfiles || []).filter((p) => p.visible === false).length;
  assert(hidden > 0, '种子应包含至少一份隐藏资料');
  const view = heartAdminScope(world);
  await waitForData(view, (d) => d.hiddenCount === hidden, `hiddenCount 应为 ${hidden}`);
  const banner = await waitForSelector(view, '.fl-admin-heart-row--hidden', '隐藏资料行');
  assert(banner, '缺少隐藏资料行');
});

Then(/^隐藏的资料行应显示遮罩与 "Hidden" 标识及隐藏原因$/, async (world) => {
  const view = heartAdminScope(world);
  const row = await waitForSelector(view, '.fl-admin-heart-row--hidden', '隐藏资料行');
  const text = (await row.text()).replace(/\s+/g, ' ');
  // CSS text-transform 渲染大写 → 大小写不敏感
  assert(text.toLowerCase().indexOf('hidden') !== -1, `隐藏行应显示 Hidden 标识: ${text}`);
  const snap = await snapshot(world.miniProgram, world.envId);
  const hiddenProfile = (snap.heartProfiles || []).find((p) => p.visible === false && p.flag);
  assert(hiddenProfile, '种子隐藏资料应带隐藏原因(flag)');
  assert(text.indexOf(hiddenProfile.flag) !== -1, `隐藏行应显示原因「${hiddenProfile.flag}」: ${text}`);
});

Given(/^我点击某条资料行$/, async (world) => {
  const view = heartAdminScope(world);
  await waitForData(view, (d) => (d.profiles || []).length > 0, '资料列表加载');
  const row = await waitForSelector(view, `[data-id="${HEART.skipTargetId}"]`, '资料行');
  world.vars.profileId = HEART.skipTargetId;
  await row.tap();
  await sleep(700);
});

Then(/^我应进入该资料的详情页$/, async (world) => {
  const overlay = await waitForOverlay(
    world.miniProgram,
    'pages/admin-heart-profile/admin-heart-profile',
    'overlay-admin-heart-profile',
    '资料详情弹层',
  );
  await waitForData(overlay, (d) => d.c && d.c.displayName, '资料详情加载');
  world.vars.profileOverlay = overlay;
});

Then(/^可见性开关只存在于详情页，不能在列表行内联切换$/, async (world) => {
  const overlay = world.vars.profileOverlay;
  assert(overlay, '缺少前置"进入资料详情"步骤');
  assert(await overlay.$('[data-testid="admin-heart-profile-toggle"]'), '详情页缺少可见性开关');
  const view = heartAdminScope(world);
  const rows = await view.$$('.fl-admin-heart-row');
  for (const row of rows) {
    assert.strictEqual(await row.$('[data-testid="admin-heart-profile-toggle"]'), null, '列表行不应内联可见性开关');
  }
});

Given(/^我在一份当前“可见”的资料详情页$/, async (world) => {
  await world.ensureSeeded();
  const page = await relaunch(
    world.miniProgram,
    `/pages/admin-heart-profile/admin-heart-profile?id=${HEART.skipTargetId}`,
  );
  await waitForData(page, (d) => d.c && d.c.displayName && d.c.visible === true, '可见资料详情加载');
  world.page = page;
  world.vars.profileId = HEART.skipTargetId;
  world.vars.currentScreen = '资料详情';
});

// 可见性控件是可见性操作卡里的带文案大按钮(2026-07 设计更新):先按页面数据断言当前状态,再点击。
async function tapVisibilityToggle(world, expectVisible) {
  await waitForData(
    world.page,
    (d) => d.c && d.c.visible === expectVisible,
    `开关当前状态应为${expectVisible ? '开(可见)' : '关(隐藏)'}`,
  );
  const btn = await waitForSelector(world.page, '[data-testid="admin-heart-profile-toggle"]', '可见性开关');
  await btn.tap();
  await sleep(900);
}

When(/^我把可见性开关切到关$/, async (world) => {
  await tapVisibilityToggle(world, true);
});

When(/^我把可见性开关切到开$/, async (world) => {
  await tapVisibilityToggle(world, false);
});

Then(/^该资料应变为隐藏，并从划卡牌组中被跳过$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const profile = (snap.heartProfiles || []).find((p) => p._id === world.vars.profileId);
  assert(profile, '云端找不到目标资料');
  assert.strictEqual(profile.visible, false, '资料应已隐藏');
  // 划卡牌组排除 visible:false 的规则由「心动候选可见性」场景独立验证(heart-swipe 域)。
});

Then(/^该资料应恢复可见$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const profile = (snap.heartProfiles || []).find((p) => p._id === world.vars.profileId);
  assert.strictEqual(profile.visible, true, '资料应已恢复可见');
});

Then(/^列表与详情的状态应同步更新$/, async (world) => {
  await waitForData(world.page, (d) => d.c && d.c.visible === true, '详情页可见状态同步');
  const view = await gotoScreen(world, '心动的 Lobby 管理');
  await waitForData(
    view,
    (d) => {
      const row = (d.profiles || []).find((p) => p.id === world.vars.profileId);
      return row && row.visible === true;
    },
    '列表行可见状态同步',
  );
});

Given(/^一份资料因某原因被隐藏并带有隐藏原因$/, async (world) => {
  await world.ensureSeeded();
  const snap = await snapshot(world.miniProgram, world.envId);
  const hidden = (snap.heartProfiles || []).find((p) => p._id === HEART.hiddenTargetId);
  assert(hidden && hidden.visible === false && hidden.flag, '种子应包含带隐藏原因的隐藏资料');
  const page = await relaunch(
    world.miniProgram,
    `/pages/admin-heart-profile/admin-heart-profile?id=${HEART.hiddenTargetId}`,
  );
  await waitForData(page, (d) => d.c && d.c.displayName && d.c.visible === false, '隐藏资料详情加载');
  world.page = page;
  world.vars.profileId = HEART.hiddenTargetId;
});

When(/^我把它重新公开$/, async (world) => {
  await tapVisibilityToggle(world, false);
});

Then(/^它的隐藏原因应被清除$/, async (world) => {
  const snap = await snapshot(world.miniProgram, world.envId);
  const profile = (snap.heartProfiles || []).find((p) => p._id === world.vars.profileId);
  assert.strictEqual(profile.visible, true, '资料应已公开');
  assert(!profile.flag, `公开后隐藏原因应被清除,实际 flag=${JSON.stringify(profile.flag)}`);
});

Given(/^已存在一对互相心动（当前用户与 Daisy 戴茜）$/, async (world) => {
  await world.reseed({ currentProfile: true, incomingLike: true, userRole: 'admin' });
  const liked = await callCloudRaw(world.miniProgram, 'like', { action: 'like', targetProfileId: HEART.mutualTargetId });
  assert.strictEqual(liked && liked.code, 0, '发起喜欢失败');
  assert.strictEqual(liked.data && liked.data.matched, true, '未生成互相心动');
  await gotoScreen(world, '心动的 Lobby 管理');
});

Then(/^我应看到“最近互相”配对列表，每条显示双方头像、姓名与配对时间$/, async (world) => {
  const view = heartAdminScope(world);
  const data = await waitForData(view, (d) => (d.matchPairs || []).length >= 1, '互相心动明细加载');
  const rows = await view.$$('.fl-admin-match-pair');
  assert.strictEqual(rows.length, (data.matchPairs || []).length, '明细行数与数据不一致');
  const first = data.matchPairs[0];
  assert(first.a && first.a.photo && first.b && first.b.photo, '配对双方应有头像');
  const rowText = (await rows[0].text()).replace(/\s+/g, ' ');
  assert(rowText.indexOf(HEART.currentName) !== -1, '明细行缺少当前用户昵称');
  assert(rowText.indexOf('Daisy 戴茜') !== -1, '明细行缺少对方昵称');
  assert(first.when, '配对时间缺失');
});
