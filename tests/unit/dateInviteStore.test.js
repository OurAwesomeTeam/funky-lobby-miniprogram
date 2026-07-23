// App 级约会邀约 store 的单元测试(utils/date-invite-store.js)。
// 与 heart-match-store 同一模式:工厂注入假 adapter,测试打 store 的公开接口。
// 关键行为:启动检查的弹出决策(决议 10:单条直开 overlay、多条开邀请列表、
// 婉拒不弹)、pick/sent/respond/done 四态流转、出镜选择只记在自己名下。
const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const { createDateInviteStore } = require(path.join(ROOT, 'utils/date-invite-store.js'));

let passed = 0;

async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

function view(over) {
  return Object.assign({
    id: 'inv-1',
    direction: 'received',
    status: 'pending',
    message: '',
    eventIds: ['ev-a'],
    liveEventIds: ['ev-a'],
    counterOf: null,
    snoozedAt: null,
    confirmedEventId: null,
    confirmedBy: null,
    confirmedSeenAt: null,
    camera: {},
    createdAt: '2026-06-01T00:00:00Z',
    other: { profileId: 'pb', displayName: 'Daisy', photo: '/d.png' },
    events: [{ id: 'ev-a', title: 'A', date: '2026-06-03', expired: false }],
  }, over || {});
}

function makeStore(overrides) {
  const calls = { list: 0, markSeen: [], openList: [], create: [], counter: [], confirm: [], camera: [], withdraw: [], decline: [], snooze: [] };
  const data = { sent: [], received: [], counts: { sentPending: 0, receivedPending: 0 } };
  const api = Object.assign({
    listDateInvites: () => { calls.list += 1; return Promise.resolve(data); },
    myHeartProfile: () => Promise.resolve({ id: 'pa', photo: '/me.png' }),
    listEvents: () => Promise.resolve([]),
    createDateInvite: (targetProfileId, eventIds, message) => {
      calls.create.push({ targetProfileId, eventIds, message });
      return Promise.resolve({ invite: view({ direction: 'sent', eventIds, message }) });
    },
    counterDateInvite: (inviteId, eventIds, message) => {
      calls.counter.push({ inviteId, eventIds, message });
      return Promise.resolve({ invite: view({ id: 'inv-2', direction: 'sent', eventIds, message, counterOf: inviteId }) });
    },
    // 动作类假实现同时更新列表数据:与服务端一致——动作提交后 listMine 拉回的
    // 就是新状态(store 在动作成功路径上会 refresh 并把同 id 视图合并回浮层)。
    confirmDateInvite: (inviteId, eventId) => {
      calls.confirm.push({ inviteId, eventId });
      const confirmed = view({
        status: 'confirmed', confirmedEventId: eventId, confirmedBy: 'pa',
        camera: { pa: { onCamera: null, voucherAmount: null }, pb: { onCamera: null, voucherAmount: null } },
      });
      data.received = data.received.map((v) => (v.id === inviteId ? confirmed : v));
      return Promise.resolve({ invite: confirmed });
    },
    setDateInviteCamera: (inviteId, onCamera) => {
      calls.camera.push({ inviteId, onCamera });
      const entry = { onCamera, voucherAmount: onCamera ? 108 : 68 };
      [...data.sent, ...data.received].forEach((v) => {
        if (v.id === inviteId) v.camera = Object.assign({}, v.camera, { pa: entry });
      });
      return Promise.resolve({ camera: entry });
    },
    markDateInviteSeen: (inviteId) => { calls.markSeen.push(inviteId); return Promise.resolve({}); },
    withdrawDateInvite: (id) => { calls.withdraw.push(id); return Promise.resolve({}); },
    declineDateInvite: (id) => { calls.decline.push(id); return Promise.resolve({}); },
    snoozeDateInvite: (id) => { calls.snooze.push(id); return Promise.resolve({}); },
  }, (overrides && overrides.api) || {});
  const store = createDateInviteStore({
    api,
    openInviteList: (kind) => calls.openList.push(kind),
    todayStr: () => '2026-06-01', // 单测环境没有 config.TEST_NOW,注入固定「今天」
  });
  return { store, calls, data };
}

function tick() { return new Promise((resolve) => setTimeout(resolve, 0)); }

async function testLaunchCheckPopsSingleRespond() {
  const { store, data } = makeStore();
  data.received = [view()];
  data.counts = { sentPending: 0, receivedPending: 1 };
  await store.launchCheck();
  let snap = store.snapshot();
  assert.strictEqual(snap.open, true);
  assert.strictEqual(snap.stage, 'respond');
  assert.strictEqual(snap.invite.id, 'inv-1');
  // 同一次启动内不重复检查
  store.close();
  await store.launchCheck();
  assert.strictEqual(store.snapshot().open, false, '同一次启动不重弹');
  // 下一次启动(resetLaunchCheck)再弹 —— snooze 的语义:下次打开小程序时重新弹出
  store.resetLaunchCheck();
  await store.launchCheck();
  snap = store.snapshot();
  assert.strictEqual(snap.open, true);
  assert.strictEqual(snap.stage, 'respond');
}

async function testLaunchCheckPopsSenderDoneAndMarksSeen() {
  const { store, calls, data } = makeStore();
  data.sent = [view({
    direction: 'sent', status: 'confirmed', confirmedEventId: 'ev-a', confirmedBy: 'pb',
    camera: { pa: { onCamera: null, voucherAmount: null }, pb: { onCamera: null, voucherAmount: null } },
  })];
  await store.launchCheck();
  await tick();
  const snap = store.snapshot();
  assert.strictEqual(snap.open, true);
  assert.strictEqual(snap.stage, 'done');
  assert.deepStrictEqual(calls.markSeen, ['inv-1'], '发出方看到约成页即标记已看过');
  assert(snap.invite.confirmedSeenAt, '本地视图同步置位,避免重复弹');
}

async function testLaunchCheckMultipleOpensList() {
  const { store, calls, data } = makeStore();
  data.received = [view(), view({ id: 'inv-9', other: { profileId: 'pc', displayName: 'Luna', photo: '' } })];
  data.counts = { sentPending: 0, receivedPending: 2 };
  await store.launchCheck();
  assert.strictEqual(store.snapshot().open, false, '多条可弹项不连环弹');
  assert.deepStrictEqual(calls.openList, ['received'], '应打开收到邀请列表');
}

async function testLaunchCheckNothingToPop() {
  const { store, calls, data } = makeStore();
  data.sent = [
    view({ direction: 'sent', status: 'declined' }),
    view({ id: 'inv-3', direction: 'sent', status: 'confirmed', confirmedSeenAt: '2026-06-01T01:00:00Z' }),
  ];
  await store.launchCheck();
  assert.strictEqual(store.snapshot().open, false, '婉拒与已看过的约成都不弹');
  assert.deepStrictEqual(calls.openList, []);
}

async function testOpenPickLoadsLiveCandidates() {
  const { store } = makeStore({
    api: {
      listEvents: () => Promise.resolve([
        { id: 'e-past', date: '2026-05-27', status: 'completed', title: 'past' },
        { id: 'e-b', date: '2026-06-06', status: 'published', title: 'b' },
        { id: 'e-a', date: '2026-06-03', status: 'published', title: 'a' },
        { id: 'e-draft', date: '2026-07-01', status: 'draft', title: 'draft' },
        // 遗留数据:旧「手动标记结束」时代提前结束、日期却未到的文档,读取时
        // 视同日期已过(ADR 0003 第 4 条)——与服务端 isLiveEvent 同一判定。
        { id: 'e-legacy', date: '2026-06-10', status: 'completed', title: 'legacy' },
      ]),
    },
  });
  store.openPick({ profileId: 'pb', displayName: 'Daisy', photo: '/d.png' });
  await tick();
  const snap = store.snapshot();
  assert.strictEqual(snap.open, true);
  assert.strictEqual(snap.stage, 'pick');
  assert.strictEqual(snap.target.displayName, 'Daisy');
  assert.deepStrictEqual(snap.pickEvents.map((e) => e.id), ['e-a', 'e-b'], '候选=已发布且未过期,按日期升序');
}

async function testOpenForInviteIgnoresTerminalStatuses() {
  const { store } = makeStore();
  // 已婉拒/已撤回/已置换是终态:列表行只读,不应打开任何浮层界面
  // (决议 10:婉拒的结果以列表 badge 呈现)。
  store.openForInvite(view({ direction: 'sent', status: 'declined' }));
  assert.strictEqual(store.snapshot().open, false, 'declined 不应打开浮层');
  store.openForInvite(view({ direction: 'sent', status: 'withdrawn' }));
  assert.strictEqual(store.snapshot().open, false, 'withdrawn 不应打开浮层');
  store.openForInvite(view({ direction: 'sent', status: 'replaced' }));
  assert.strictEqual(store.snapshot().open, false, 'replaced 不应打开浮层');
}

async function testActionFailureExposesServerCode() {
  const { store, calls, data } = makeStore({
    api: {
      confirmDateInvite: () => Promise.reject(Object.assign(new Error('confirm 失败'), { msg: 'event_ended' })),
    },
  });
  data.received = [view()];
  await store.launchCheck();
  const listCallsBefore = calls.list;
  const r = await store.confirm('ev-a');
  assert.strictEqual(r, null, '失败应返回 null');
  const snap = store.snapshot();
  assert.strictEqual(snap.error, 'event_ended', '错误应优先取服务端错误码(e.msg)');
  assert.strictEqual(snap.open, true, '失败后浮层保持打开');
  await tick();
  assert.strictEqual(calls.list, listCallsBefore + 1, '失败后应重拉列表(反映服务端真实状态)');
}

async function testRefreshMergesOpenInviteView() {
  // 浮层打开期间 refresh 拉回同 id 的新视图(如某候选场次刚过期),必须合并进
  // state.invite,否则 respond 界面按旧视图渲染,已结束的场次仍显示为可选。
  const { store, data } = makeStore();
  data.received = [view()];
  await store.launchCheck();
  assert.strictEqual(store.snapshot().stage, 'respond');
  data.received = [view({
    events: [{ id: 'ev-a', title: 'A', date: '2026-06-03', expired: true }],
    liveEventIds: [],
  })];
  await store.refresh();
  const inv = store.snapshot().invite;
  assert.strictEqual(inv.events[0].expired, true, '打开中的邀约视图应合并服务端最新状态');
  assert.deepStrictEqual(inv.liveEventIds, []);
}

async function testSendCreatesThenSentStage() {
  const { store, calls } = makeStore();
  store.openPick({ profileId: 'pb', displayName: 'Daisy', photo: '' });
  await store.send(['ev-a', 'ev-b'], '都可以');
  assert.deepStrictEqual(calls.create, [{ targetProfileId: 'pb', eventIds: ['ev-a', 'ev-b'], message: '都可以' }]);
  const snap = store.snapshot();
  assert.strictEqual(snap.stage, 'sent');
  assert.strictEqual(snap.invite.direction, 'sent');
}

async function testCounterFlow() {
  const { store, calls, data } = makeStore();
  data.received = [view()];
  data.counts = { sentPending: 0, receivedPending: 1 };
  await store.launchCheck();
  store.counterStart();
  let snap = store.snapshot();
  assert.strictEqual(snap.stage, 'pick');
  assert.strictEqual(snap.target.profileId, 'pb', '反向提议的对象是原发出方');
  await store.send(['ev-b'], '换个时间');
  assert.deepStrictEqual(calls.counter, [{ inviteId: 'inv-1', eventIds: ['ev-b'], message: '换个时间' }]);
  assert.deepStrictEqual(calls.create, [], '换提议不走 create');
  snap = store.snapshot();
  assert.strictEqual(snap.stage, 'sent');
  assert.strictEqual(snap.invite.counterOf, 'inv-1');
}

async function testConfirmMovesToDone() {
  const { store, calls, data } = makeStore();
  data.received = [view()];
  await store.launchCheck();
  await store.confirm('ev-a');
  assert.deepStrictEqual(calls.confirm, [{ inviteId: 'inv-1', eventId: 'ev-a' }]);
  const snap = store.snapshot();
  assert.strictEqual(snap.stage, 'done');
  assert.strictEqual(snap.invite.status, 'confirmed');
}

async function testSetCameraRecordsMineOnly() {
  const { store, calls, data } = makeStore();
  data.received = [view()];
  await store.launchCheck();
  await store.confirm('ev-a');
  await tick(); // 等 meProfileId 取回
  await store.setCamera(true);
  assert.deepStrictEqual(calls.camera, [{ inviteId: 'inv-1', onCamera: true }]);
  const snap = store.snapshot();
  assert.strictEqual(snap.meProfileId, 'pa');
  assert.strictEqual(snap.invite.camera.pa.onCamera, true);
  assert.strictEqual(snap.invite.camera.pa.voucherAmount, 108);
  assert.strictEqual(snap.invite.camera.pb.onCamera, null, '不代对方选择');
}

async function testTerminalActionsCallApiAndClose() {
  const { store, calls, data } = makeStore();
  data.received = [view()];
  await store.launchCheck();
  await store.snooze();
  assert.deepStrictEqual(calls.snooze, ['inv-1']);
  assert.strictEqual(store.snapshot().open, false);

  store.resetLaunchCheck();
  await store.launchCheck();
  await store.decline();
  assert.deepStrictEqual(calls.decline, ['inv-1']);
  assert.strictEqual(store.snapshot().open, false);

  // 发出方撤回
  data.received = [];
  data.sent = [view({ direction: 'sent' })];
  store.openForInvite(data.sent[0]);
  assert.strictEqual(store.snapshot().stage, 'sent');
  await store.withdraw();
  assert.deepStrictEqual(calls.withdraw, ['inv-1']);
  assert.strictEqual(store.snapshot().open, false);
}

async function testRefreshExposesCountsAndInviteLookup() {
  const { store, data } = makeStore();
  data.sent = [view({ direction: 'sent' })];
  data.received = [];
  data.counts = { sentPending: 1, receivedPending: 0 };
  await store.refresh();
  const snap = store.snapshot();
  assert.strictEqual(snap.counts.sentPending, 1);
  assert.strictEqual(snap.counts.receivedPending, 0);
  const found = store.inviteWith('pb');
  assert(found && found.id === 'inv-1', '按对方资料 id 找到进行中的邀约');
  assert.strictEqual(store.inviteWith('nobody'), null);

  // e2e 逐用例复位缝:reset 清空浮层与列表状态,并允许下一次启动检查。
  store.openForInvite(data.sent[0]);
  store.reset();
  const after = store.snapshot();
  assert.strictEqual(after.open, false);
  assert.strictEqual(after.counts.sentPending, 0);
  assert.strictEqual(store.inviteWith('pb'), null);
  await store.launchCheck(); // reset 后允许再次检查(不抛错即可)
}

(async () => {
  await test('启动检查:单条收到 pending 直开 respond,一次启动只检查一次', testLaunchCheckPopsSingleRespond);
  await test('启动检查:发出方约成未看过 → 开 done 并即时标记已看过', testLaunchCheckPopsSenderDoneAndMarksSeen);
  await test('启动检查:多条可弹项改开邀请列表,不连环弹', testLaunchCheckMultipleOpensList);
  await test('启动检查:婉拒与已看过的约成不弹', testLaunchCheckNothingToPop);
  await test('openPick 只列已发布且未过期的候选并按日期升序', testOpenPickLoadsLiveCandidates);
  await test('openForInvite 对终态(declined/withdrawn/replaced)不打开浮层', testOpenForInviteIgnoresTerminalStatuses);
  await test('动作失败暴露服务端错误码、浮层保持打开且重拉列表', testActionFailureExposesServerCode);
  await test('refresh 把同 id 的新视图合并进打开中的邀约', testRefreshMergesOpenInviteView);
  await test('send 经 create 进入 sent 态', testSendCreatesThenSentStage);
  await test('换我提议:counterStart 转 pick,send 走 counter', testCounterFlow);
  await test('confirm 进入 done 态', testConfirmMovesToDone);
  await test('setCamera 只记在自己名下(金额来自服务端返回)', testSetCameraRecordsMineOnly);
  await test('snooze/decline/withdraw 调对应接口并关闭浮层', testTerminalActionsCallApiAndClose);
  await test('refresh 暴露计数,inviteWith 按对方查进行中的邀约', testRefreshExposesCountsAndInviteLookup);
  console.log('\ndateInviteStore: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
