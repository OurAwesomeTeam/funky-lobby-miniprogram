// 约会邀约(domain-invite)状态机的单元测试。
// 经 lib-db 的数据访问 seam 注入内存假数据库(tests/unit/helpers/fake-db.js),
// 测试打的是模块 interface:domain-invite 的 actions。
// 领域模型见 docs/adr/0004-date-invite-domain-model.md:
//   pending → confirmed / declined / withdrawn / replaced;无过期字段(候选全部
//   过期即派生失效);一对人唯一 pending;camera/券额按人各存;confirmedSeenAt
//   驱动发出方的启动弹出。服务端「今天」经 settings/testTime 固定(lib-now)。
const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const libDb = require(path.join(ROOT, 'cloudfunctions/api/lib-db.js'));
const libNow = require(path.join(ROOT, 'cloudfunctions/api/lib-now.js'));
const inviteDomain = require(path.join(ROOT, 'cloudfunctions/api/domain-invite.js'));
const { createFakeDb, createFakeCloud } = require('./helpers/fake-db.js');

let passed = 0;

async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

function profile(id, openid, name) {
  return {
    _id: id, _openid: openid, displayName: name, gender: 'female',
    seekingGenders: ['male'], visible: true, status: 'published',
    photos: ['/images/p-' + id + '.png'],
  };
}

function eventDoc(id, date, extra) {
  return Object.assign({
    _id: id, title: 'Event ' + id, date, weekday: '周三', shortDate: date.slice(5),
    startTime: '19:00', endTime: '22:00', status: 'published',
    capacity: 30, going: 24,
  }, extra || {});
}

// 标准场景:pa(a) ↔ pb(b) 互为 match;pa → pc 单向赞(非 match)。
// 「今天」= 2026-06-01(settings/testTime,经 lib-now 读取)。
function seedDb(extra) {
  return createFakeDb(Object.assign({
    settings: [{ _id: 'testTime', now: '2026-06-01' }],
    heartProfiles: [
      profile('pa', 'a', 'Kai'),
      profile('pb', 'b', 'Daisy'),
      profile('pc', 'c', 'Luna'),
    ],
    attitudes: [
      { _openid: 'a', toOpenid: 'b', fromProfileId: 'pa', toProfileId: 'pb', attitude: 'like', createdAt: '2026-05-20T00:00:00Z' },
      { _openid: 'b', toOpenid: 'a', fromProfileId: 'pb', toProfileId: 'pa', attitude: 'like', createdAt: '2026-05-21T00:00:00Z' },
      { _openid: 'a', toOpenid: 'c', fromProfileId: 'pa', toProfileId: 'pc', attitude: 'like', createdAt: '2026-05-22T00:00:00Z' },
    ],
    events: [
      eventDoc('ev-future-a', '2026-06-03'),
      eventDoc('ev-future-b', '2026-06-06'),
      eventDoc('ev-past', '2026-05-27', { status: 'completed' }),
      eventDoc('ev-draft', '2026-07-01', { status: 'draft' }),
    ],
    registrations: [],
    invites: [],
  }, extra || {}));
}

function useDb(db) {
  libDb.setDatabase(db);
  libDb.setCloud(createFakeCloud());
  libNow._resetCache(); // serverToday 有 60s 进程缓存,换库后必须失效
  return db;
}

function inviteRow(db, id) {
  return db.__store.invites.find((d) => d._id === id);
}

const act = inviteDomain.actions;

// ── create ──

async function testCreateRequiresMatch() {
  useDb(seedDb());
  const r = await act.create({ targetProfileId: 'pc', eventIds: ['ev-future-a'] }, { OPENID: 'a' });
  assert.strictEqual(r.code, 403, '非 match 对象应拒绝,实际 ' + JSON.stringify(r));
  const r2 = await act.create({ targetProfileId: 'pb', eventIds: ['ev-future-a'] }, { OPENID: 'c' });
  assert.strictEqual(r2.code, 403);
}

async function testCreateWritesPendingDoc() {
  const db = useDb(seedDb());
  const r = await act.create({ targetProfileId: 'pb', eventIds: ['ev-future-a', 'ev-future-b'], message: '都可以，看你时间' }, { OPENID: 'a' });
  assert.strictEqual(r.code, 0, JSON.stringify(r));
  const row = db.__store.invites[0];
  assert(row, '应写入 invites 文档');
  // 双键:openid 供读规则/watch,fromProfileId/toProfileId 供关系判定(ADR 0002)。
  assert.strictEqual(row._openid, 'a');
  assert.strictEqual(row.toOpenid, 'b');
  assert.strictEqual(row.fromProfileId, 'pa');
  assert.strictEqual(row.toProfileId, 'pb');
  assert.deepStrictEqual(row.eventIds, ['ev-future-a', 'ev-future-b']);
  assert.strictEqual(row.message, '都可以，看你时间');
  assert.strictEqual(row.status, 'pending');
  assert.strictEqual(row.counterOf, null);
  assert.strictEqual(row.confirmedSeenAt, null);
  // 返回创建后的邀约视图(含对方与场次详情),客户端直接渲染"已发送"界面。
  assert(r.data && r.data.invite, '应返回邀约视图');
  assert.strictEqual(r.data.invite.status, 'pending');
  assert.strictEqual(r.data.invite.other.displayName, 'Daisy');
  assert.strictEqual(r.data.invite.events.length, 2);
}

async function testCreateValidatesEventIds() {
  useDb(seedDb());
  const none = await act.create({ targetProfileId: 'pb', eventIds: [] }, { OPENID: 'a' });
  assert.strictEqual(none.code, 400, '空候选应拒绝');
  const four = await act.create({ targetProfileId: 'pb', eventIds: ['ev-future-a', 'ev-future-b', 'ev-past', 'ev-draft'] }, { OPENID: 'a' });
  assert.strictEqual(four.code, 400, '超过 3 场应拒绝');
  const past = await act.create({ targetProfileId: 'pb', eventIds: ['ev-past'] }, { OPENID: 'a' });
  assert.strictEqual(past.code, 409, '已过期场次应拒绝(服务端日期闸门)');
  const draft = await act.create({ targetProfileId: 'pb', eventIds: ['ev-draft'] }, { OPENID: 'a' });
  assert.strictEqual(draft.code, 409, '草稿场次应拒绝');
  const missing = await act.create({ targetProfileId: 'pb', eventIds: ['ev-nope'] }, { OPENID: 'a' });
  assert.strictEqual(missing.code, 409, '不存在的场次应拒绝');
}

async function testCreateUniquePendingPerPair() {
  useDb(seedDb());
  const first = await act.create({ targetProfileId: 'pb', eventIds: ['ev-future-a'] }, { OPENID: 'a' });
  assert.strictEqual(first.code, 0);
  const again = await act.create({ targetProfileId: 'pb', eventIds: ['ev-future-b'] }, { OPENID: 'a' });
  assert.strictEqual(again.code, 409, '同一对人已有 pending 应拒绝');
  // 反方向同样受限:唯一 pending 是"一对人"约束,与方向无关。
  const reverse = await act.create({ targetProfileId: 'pa', eventIds: ['ev-future-b'] }, { OPENID: 'b' });
  assert.strictEqual(reverse.code, 409, '对方向我也应拒绝');
}

async function testExpiredPendingDoesNotBlockCreate() {
  // 已有 pending 但候选全部过期 → 按日期派生已失效,不应阻塞新邀约(无过期字段,ADR 0004)。
  useDb(seedDb({
    invites: [{
      _id: 'inv-stale', _openid: 'a', toOpenid: 'b', fromProfileId: 'pa', toProfileId: 'pb',
      eventIds: ['ev-past'], message: '', status: 'pending', counterOf: null,
      snoozedAt: null, confirmedEventId: null, confirmedBy: null, camera: {},
      confirmedSeenAt: null, createdAt: '2026-05-01T00:00:00Z',
    }],
  }));
  const r = await act.create({ targetProfileId: 'pb', eventIds: ['ev-future-a'] }, { OPENID: 'a' });
  assert.strictEqual(r.code, 0, '全过期 pending 不应阻塞新邀约: ' + JSON.stringify(r));
}

// ── withdraw / decline / snooze ──

async function makePending(db) {
  const r = await act.create({ targetProfileId: 'pb', eventIds: ['ev-future-a', 'ev-future-b'], message: 'hi' }, { OPENID: 'a' });
  assert.strictEqual(r.code, 0, JSON.stringify(r));
  return r.data.invite.id;
}

async function testWithdrawOnlySenderPending() {
  const db = useDb(seedDb());
  const id = await makePending(db);
  const notSender = await act.withdraw({ inviteId: id }, { OPENID: 'b' });
  assert.strictEqual(notSender.code, 403, '收到方不能撤回');
  const ok1 = await act.withdraw({ inviteId: id }, { OPENID: 'a' });
  assert.strictEqual(ok1.code, 0);
  assert.strictEqual(inviteRow(db, id).status, 'withdrawn');
  const again = await act.withdraw({ inviteId: id }, { OPENID: 'a' });
  assert.strictEqual(again.code, 409, '非 pending 不能再撤回');
  // 撤回后同一对人可再发新邀约
  const fresh = await act.create({ targetProfileId: 'pb', eventIds: ['ev-future-a'] }, { OPENID: 'a' });
  assert.strictEqual(fresh.code, 0);
}

async function testDeclineOnlyRecipient() {
  const db = useDb(seedDb());
  const id = await makePending(db);
  const notRecipient = await act.decline({ inviteId: id }, { OPENID: 'a' });
  assert.strictEqual(notRecipient.code, 403, '发出方不能婉拒');
  const ok1 = await act.decline({ inviteId: id }, { OPENID: 'b' });
  assert.strictEqual(ok1.code, 0);
  assert.strictEqual(inviteRow(db, id).status, 'declined');
}

async function testSnoozeMarksTimestampKeepsPending() {
  const db = useDb(seedDb());
  const id = await makePending(db);
  const r = await act.snooze({ inviteId: id }, { OPENID: 'b' });
  assert.strictEqual(r.code, 0);
  const row = inviteRow(db, id);
  assert(row.snoozedAt, 'snoozedAt 应写入');
  assert.strictEqual(row.status, 'pending', 'snooze 不是生命周期状态');
}

// ── confirm ──

async function testConfirmSealsAndAutoRegistersBoth() {
  const db = useDb(seedDb());
  const id = await makePending(db);
  const wrongParty = await act.confirm({ inviteId: id, eventId: 'ev-future-a' }, { OPENID: 'a' });
  assert.strictEqual(wrongParty.code, 403, '发出方不能替收到方确认');
  const outside = await act.confirm({ inviteId: id, eventId: 'ev-draft' }, { OPENID: 'b' });
  assert.strictEqual(outside.code, 400, '候选之外的场次不能确认');
  const r = await act.confirm({ inviteId: id, eventId: 'ev-future-a' }, { OPENID: 'b' });
  assert.strictEqual(r.code, 0, JSON.stringify(r));
  const row = inviteRow(db, id);
  assert.strictEqual(row.status, 'confirmed');
  assert.strictEqual(row.confirmedEventId, 'ev-future-a');
  assert.strictEqual(row.confirmedBy, 'pb', 'confirmedBy 挂资料 _id');
  assert.strictEqual(row.confirmedSeenAt, null, '发出方尚未查看');
  // 双方自动报名
  const regs = db.__store.registrations.filter((x) => x.eventId === 'ev-future-a' && x.status === 'active');
  const openids = regs.map((x) => x._openid).sort();
  assert.deepStrictEqual(openids, ['a', 'b'], '双方都应有 active 报名');
  const ev = db.__store.events.find((x) => x._id === 'ev-future-a');
  assert.strictEqual(ev.going, 26, 'going 应 +2');
  // 券:约成即发,金额待各自的出镜选择(camera 按人各存)
  assert(row.camera && row.camera.pa && row.camera.pb, '双方券记录应初始化');
  assert.strictEqual(row.camera.pa.onCamera, null);
  assert.strictEqual(row.camera.pa.voucherAmount, null);
}

async function testConfirmRejectsExpiredCandidate() {
  // 部分过期:直写一条含过期与未过期候选的 pending。
  const db = useDb(seedDb({
    invites: [{
      _id: 'inv-mixed', _openid: 'a', toOpenid: 'b', fromProfileId: 'pa', toProfileId: 'pb',
      eventIds: ['ev-past', 'ev-future-a'], message: '', status: 'pending', counterOf: null,
      snoozedAt: null, confirmedEventId: null, confirmedBy: null, camera: {},
      confirmedSeenAt: null, createdAt: '2026-05-01T00:00:00Z',
    }],
  }));
  const expired = await act.confirm({ inviteId: 'inv-mixed', eventId: 'ev-past' }, { OPENID: 'b' });
  assert.strictEqual(expired.code, 409, '已过期场次不能确认(服务端校验)');
  assert.strictEqual(inviteRow(db, 'inv-mixed').status, 'pending', '状态不应改变');
  const okRest = await act.confirm({ inviteId: 'inv-mixed', eventId: 'ev-future-a' }, { OPENID: 'b' });
  assert.strictEqual(okRest.code, 0, '剩余未过期场次仍可确认');
}

async function testConfirmDedupesExistingRegistration() {
  const db = useDb(seedDb({
    registrations: [{
      _id: 'reg-a', _openid: 'a', eventId: 'ev-future-a', status: 'active',
      userSnapshot: {}, formData: {}, createdAt: '2026-05-30T00:00:00Z',
    }],
  }));
  const id = await makePending(db);
  const r = await act.confirm({ inviteId: id, eventId: 'ev-future-a' }, { OPENID: 'b' });
  assert.strictEqual(r.code, 0);
  const regs = db.__store.registrations.filter((x) => x.eventId === 'ev-future-a' && x.status === 'active');
  assert.strictEqual(regs.length, 2, '已报名的发出方不应重复报名');
  const ev = db.__store.events.find((x) => x._id === 'ev-future-a');
  assert.strictEqual(ev.going, 25, '只有新报名的一方计入 going(+1)');
}

// ── counter(换提议) ──

async function testCounterReplacesAndCreatesReverse() {
  const db = useDb(seedDb());
  const id = await makePending(db);
  const r = await act.counter({ inviteId: id, eventIds: ['ev-future-b'], message: '换个时间' }, { OPENID: 'b' });
  assert.strictEqual(r.code, 0, JSON.stringify(r));
  assert.strictEqual(inviteRow(db, id).status, 'replaced', '原邀约置 replaced(终态,保留历史)');
  const fresh = db.__store.invites.find((x) => x.counterOf === id);
  assert(fresh, '应新建反向邀约并指回原条');
  assert.strictEqual(fresh.status, 'pending');
  assert.strictEqual(fresh.fromProfileId, 'pb');
  assert.strictEqual(fresh.toProfileId, 'pa');
  assert.deepStrictEqual(fresh.eventIds, ['ev-future-b']);
  assert.strictEqual(fresh.message, '换个时间');
}

// ── setCamera / markConfirmedSeen ──

async function confirmedInvite(db) {
  const id = await makePending(db);
  const r = await act.confirm({ inviteId: id, eventId: 'ev-future-a' }, { OPENID: 'b' });
  assert.strictEqual(r.code, 0);
  return id;
}

async function testSetCameraPerPersonOnce() {
  const db = useDb(seedDb());
  const id = await confirmedInvite(db);
  const stranger = await act.setCamera({ inviteId: id, onCamera: true }, { OPENID: 'c' });
  assert.strictEqual(stranger.code, 403, '非当事人不能设置出镜');
  const mine = await act.setCamera({ inviteId: id, onCamera: true }, { OPENID: 'b' });
  assert.strictEqual(mine.code, 0, JSON.stringify(mine));
  assert.strictEqual(mine.data.camera.onCamera, true);
  assert.strictEqual(mine.data.camera.voucherAmount, 108, '出镜升级额是服务端配置');
  const row = inviteRow(db, id);
  assert.strictEqual(row.camera.pb.onCamera, true);
  assert.strictEqual(row.camera.pb.voucherAmount, 108);
  assert.strictEqual(row.camera.pa.onCamera, null, '不代对方选择');
  const twice = await act.setCamera({ inviteId: id, onCamera: false }, { OPENID: 'b' });
  assert.strictEqual(twice.code, 409, '每人各选一次,不可改选');
  const theirs = await act.setCamera({ inviteId: id, onCamera: false }, { OPENID: 'a' });
  assert.strictEqual(theirs.code, 0);
  assert.strictEqual(theirs.data.camera.voucherAmount, 68, '不出镜是基础额');
  assert.strictEqual(inviteRow(db, id).camera.pb.voucherAmount, 108, '双方金额各自独立');
}

async function testMarkConfirmedSeenOnlySender() {
  const db = useDb(seedDb());
  const id = await confirmedInvite(db);
  const notSender = await act.markConfirmedSeen({ inviteId: id }, { OPENID: 'b' });
  assert.strictEqual(notSender.code, 403, '只有发出方需要标记已看过');
  const r = await act.markConfirmedSeen({ inviteId: id }, { OPENID: 'a' });
  assert.strictEqual(r.code, 0);
  assert(inviteRow(db, id).confirmedSeenAt, 'confirmedSeenAt 应写入');
}

// ── listMine ──

async function testListMineDirectionsAndEnrichment() {
  const db = useDb(seedDb());
  await makePending(db); // a → b
  const forSender = await act.listMine({}, { OPENID: 'a' });
  assert.strictEqual(forSender.code, 0);
  assert.strictEqual(forSender.data.sent.length, 1);
  assert.strictEqual(forSender.data.received.length, 0);
  const sent = forSender.data.sent[0];
  assert.strictEqual(sent.other.displayName, 'Daisy');
  assert(sent.other.photo, '对方头像应随视图返回');
  assert.strictEqual(sent.events.length, 2, '场次详情应随视图返回');
  assert.strictEqual(sent.events[0].title, 'Event ev-future-a');
  // 券额是服务端配置,随视图下发,客户端不写死(决议 7/8)。
  assert.deepStrictEqual(sent.voucherAmounts, { base: 68, onCamera: 108 });
  const forRecipient = await act.listMine({}, { OPENID: 'b' });
  assert.strictEqual(forRecipient.data.received.length, 1);
  assert.strictEqual(forRecipient.data.received[0].other.displayName, 'Kai');
  assert.strictEqual(forRecipient.data.counts.receivedPending, 1);
  assert.strictEqual(forRecipient.data.counts.sentPending, 0);
}

async function testListMineDerivesExpiry() {
  useDb(seedDb({
    invites: [
      // 全过期 → 派生失效:不进列表、不计数
      {
        _id: 'inv-dead', _openid: 'b', toOpenid: 'a', fromProfileId: 'pb', toProfileId: 'pa',
        eventIds: ['ev-past'], message: '', status: 'pending', counterOf: null,
        snoozedAt: null, confirmedEventId: null, confirmedBy: null, camera: {},
        confirmedSeenAt: null, createdAt: '2026-05-01T00:00:00Z',
      },
      // 部分过期 → 仍待回应,liveEventIds 只含未过期场次
      {
        _id: 'inv-half', _openid: 'b', toOpenid: 'a', fromProfileId: 'pb', toProfileId: 'pa',
        eventIds: ['ev-past', 'ev-future-b'], message: '', status: 'pending', counterOf: null,
        snoozedAt: null, confirmedEventId: null, confirmedBy: null, camera: {},
        confirmedSeenAt: null, createdAt: '2026-05-02T00:00:00Z',
      },
    ],
  }));
  const r = await act.listMine({}, { OPENID: 'a' });
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.data.received.length, 1, '全过期邀约不应出现在列表');
  const half = r.data.received[0];
  assert.strictEqual(half.id, 'inv-half');
  assert.deepStrictEqual(half.liveEventIds, ['ev-future-b'], '只剩未过期场次可确认');
  assert.strictEqual(r.data.counts.receivedPending, 1, '全过期不计入待回应');
}

async function testListMineIncludesConfirmedAndDeclined() {
  const db = useDb(seedDb());
  const id = await confirmedInvite(db); // a → b, confirmed
  const forSender = await act.listMine({}, { OPENID: 'a' });
  const sent = forSender.data.sent.find((x) => x.id === id);
  assert(sent, '约成的邀约仍在发出列表(查看约会入口)');
  assert.strictEqual(sent.status, 'confirmed');
  assert.strictEqual(sent.confirmedEventId, 'ev-future-a');
  assert.strictEqual(forSender.data.counts.sentPending, 0, '约成不算等待回应');

  // 被婉拒的邀约在发出侧以 badge 呈现(决议 10:婉拒不弹,列表呈现)
  const id2 = (await act.create({ targetProfileId: 'pb', eventIds: ['ev-future-b'] }, { OPENID: 'a' })).data.invite.id;
  await act.decline({ inviteId: id2 }, { OPENID: 'b' });
  const after = await act.listMine({}, { OPENID: 'a' });
  const declined = after.data.sent.find((x) => x.id === id2);
  assert(declined && declined.status === 'declined', '被婉拒的邀约应在发出列表可见');
  const forRecipient = await act.listMine({}, { OPENID: 'b' });
  assert(!forRecipient.data.received.some((x) => x.id === id2), '自己婉拒过的邀约不再出现在收到列表');
}

// ── 并发防护(审查修复):检查与写入之间的状态变化必须被察觉 ──

// 模拟「事务开始前一瞬状态被改写」:包一层 runTransaction,先改状态再跑事务体。
function mutateBeforeTransaction(db, mutate) {
  const orig = db.runTransaction;
  db.runTransaction = async (fn) => {
    mutate();
    return orig(fn);
  };
}

async function testConfirmRechecksStatusInTransaction() {
  const db = useDb(seedDb());
  const id = await makePending(db);
  // 并发撤回抢先落库:confirm 的事务体必须复核状态,拒绝已撤回的邀约。
  mutateBeforeTransaction(db, () => {
    const row = inviteRow(db, id);
    row.status = 'withdrawn';
  });
  const r = await act.confirm({ inviteId: id, eventId: 'ev-future-a' }, { OPENID: 'b' });
  assert.strictEqual(r.code, 409, '事务内应复核状态并拒绝: ' + JSON.stringify(r));
  assert.strictEqual(inviteRow(db, id).status, 'withdrawn', '状态不应被改写回 confirmed');
  const regs = db.__store.registrations.filter((x) => x.eventId === 'ev-future-a' && x.status === 'active');
  assert.strictEqual(regs.length, 0, '不应产生报名记录');
  const ev = db.__store.events.find((x) => x._id === 'ev-future-a');
  assert.strictEqual(ev.going, 24, 'going 不应变化');
}

async function testWithdrawRechecksStatusInTransaction() {
  const db = useDb(seedDb());
  const id = await makePending(db);
  // 并发确认抢先落库:withdraw 不得把 confirmed 改写回 withdrawn。
  mutateBeforeTransaction(db, () => {
    const row = inviteRow(db, id);
    row.status = 'confirmed';
  });
  const r = await act.withdraw({ inviteId: id }, { OPENID: 'a' });
  assert.strictEqual(r.code, 409, '并发确认后撤回应被拒绝');
  assert.strictEqual(inviteRow(db, id).status, 'confirmed', '状态应保持 confirmed');
}

async function testCreateYieldsOnConcurrentDuplicate() {
  const db = useDb(seedDb());
  // 模拟双方同时发起:我方 add 落库的同一瞬间,对方的 pending 也已写入
  // (先查后写的窗口内)。写入后复查必须发现冲突、删除自己的文档并返回 409。
  const origCollection = db.collection.bind(db);
  let injected = false;
  db.collection = (name) => {
    const col = origCollection(name);
    if (name !== 'invites') return col;
    const origAdd = col.add;
    col.add = async (payload) => {
      const result = await origAdd(payload);
      if (!injected) {
        injected = true;
        db.__store.invites.push({
          _id: 'inv-rival', _openid: 'b', toOpenid: 'a', fromProfileId: 'pb', toProfileId: 'pa',
          eventIds: ['ev-future-b'], message: '', status: 'pending', counterOf: null,
          snoozedAt: null, confirmedEventId: null, confirmedBy: null, camera: {},
          confirmedSeenAt: null, createdAt: '2026-06-01T00:00:01Z',
        });
      }
      return result;
    };
    return col;
  };
  const r = await act.create({ targetProfileId: 'pb', eventIds: ['ev-future-a'] }, { OPENID: 'a' });
  assert.strictEqual(r.code, 409, '写入后复查发现冲突应让位: ' + JSON.stringify(r));
  const pendings = db.__store.invites.filter((iv) => iv.status === 'pending');
  assert.strictEqual(pendings.length, 1, '同一对人最终只剩一条 pending');
  assert.strictEqual(pendings[0]._id, 'inv-rival', '让位方应删除自己的文档');
}

async function testCounterGuards() {
  // 原邀约候选已全部过期:counter 应拒绝(派生失效的邀约不可再置换)。
  const db = useDb(seedDb({
    invites: [{
      _id: 'inv-stale', _openid: 'a', toOpenid: 'b', fromProfileId: 'pa', toProfileId: 'pb',
      eventIds: ['ev-past'], message: '', status: 'pending', counterOf: null,
      snoozedAt: null, confirmedEventId: null, confirmedBy: null, camera: {},
      confirmedSeenAt: null, createdAt: '2026-05-01T00:00:00Z',
    }],
  }));
  const expired = await act.counter({ inviteId: 'inv-stale', eventIds: ['ev-future-a'] }, { OPENID: 'b' });
  assert.strictEqual(expired.code, 409, '派生失效的邀约不可换提议');
  assert.strictEqual(inviteRow(db, 'inv-stale').status, 'pending', '原邀约不应被置换');

  // 这对人之间已另有一条有效 pending:counter 不得再造一条。
  const db2 = useDb(seedDb({
    invites: [
      {
        _id: 'inv-old', _openid: 'a', toOpenid: 'b', fromProfileId: 'pa', toProfileId: 'pb',
        eventIds: ['ev-future-a'], message: '', status: 'pending', counterOf: null,
        snoozedAt: null, confirmedEventId: null, confirmedBy: null, camera: {},
        confirmedSeenAt: null, createdAt: '2026-05-01T00:00:00Z',
      },
      {
        _id: 'inv-new', _openid: 'a', toOpenid: 'b', fromProfileId: 'pa', toProfileId: 'pb',
        eventIds: ['ev-future-b'], message: '', status: 'pending', counterOf: null,
        snoozedAt: null, confirmedEventId: null, confirmedBy: null, camera: {},
        confirmedSeenAt: null, createdAt: '2026-06-01T00:00:00Z',
      },
    ],
  }));
  const dup = await act.counter({ inviteId: 'inv-old', eventIds: ['ev-future-b'] }, { OPENID: 'b' });
  assert.strictEqual(dup.code, 409, '已有其它有效 pending 时不得反向新建');
  assert.strictEqual(inviteRow(db2, 'inv-old').status, 'pending', '原邀约不应被置换');
}

async function testCounterRechecksStatusInTransaction() {
  const db = useDb(seedDb());
  const id = await makePending(db);
  mutateBeforeTransaction(db, () => {
    const row = inviteRow(db, id);
    row.status = 'withdrawn';
  });
  const r = await act.counter({ inviteId: id, eventIds: ['ev-future-b'] }, { OPENID: 'b' });
  assert.strictEqual(r.code, 409, '事务内应复核状态');
  assert.strictEqual(inviteRow(db, id).status, 'withdrawn');
  assert(!db.__store.invites.some((iv) => iv.counterOf === id), '不应新建反向邀约');
}

async function testSetCameraWritesOwnKeyOnly() {
  const db = useDb(seedDb());
  const id = await confirmedInvite(db);
  // 并发窗口:把 A 的提交注入到 B 的「读取返回之后、写入之前」——B 读到的旧
  // 文档里 A 还没选,B 落写时不得把 A 已锁定的选择覆盖回 null。做法上要求
  // setCamera 只写自己一侧的字段路径(camera.<me>),不携带对方键;整包回写
  // 的回归会让本用例失败(A 的条目被读到的旧值覆盖)。
  const origCollection = db.collection.bind(db);
  let injected = false;
  db.collection = (name) => {
    const col = origCollection(name);
    if (name !== 'invites') return col;
    const origDoc = col.doc;
    col.doc = (docId) => {
      const ref = origDoc(docId);
      const origGet = ref.get;
      ref.get = async () => {
        const res = await origGet();
        if (!injected && res.data && res.data.status === 'confirmed') {
          injected = true;
          inviteRow(db, id).camera.pa = { onCamera: false, voucherAmount: 68 }; // A 抢先提交
        }
        return res;
      };
      return ref;
    };
    return col;
  };
  const r = await act.setCamera({ inviteId: id, onCamera: true }, { OPENID: 'b' });
  assert.strictEqual(r.code, 0, JSON.stringify(r));
  assert(injected, '注入应发生在 setCamera 的读取之后');
  const row = inviteRow(db, id);
  assert.strictEqual(row.camera.pb.onCamera, true);
  assert.strictEqual(row.camera.pa.onCamera, false, '对方已锁定的选择不得被覆盖');
  assert.strictEqual(row.camera.pa.voucherAmount, 68, '对方券额不得被覆盖');
}

(async () => {
  await test('create 只允许互为 match 的双方', testCreateRequiresMatch);
  await test('create 写入 pending 文档(双键+候选+留言)并返回视图', testCreateWritesPendingDoc);
  await test('create 校验候选 1–3 场且未过期非草稿', testCreateValidatesEventIds);
  await test('一对人同时只允许一条 pending(与方向无关)', testCreateUniquePendingPerPair);
  await test('候选全部过期的 pending 派生失效,不阻塞新邀约', testExpiredPendingDoesNotBlockCreate);
  await test('withdraw 仅发出方、仅 pending,撤回后可再邀', testWithdrawOnlySenderPending);
  await test('decline 仅收到方', testDeclineOnlyRecipient);
  await test('snooze 记录 snoozedAt 且状态仍是 pending', testSnoozeMarksTimestampKeepsPending);
  await test('confirm 置 confirmed 并为双方自动报名(going+2,券记录初始化)', testConfirmSealsAndAutoRegistersBoth);
  await test('confirm 拒绝已过期场次,剩余场次仍可确认', testConfirmRejectsExpiredCandidate);
  await test('confirm 对已报名一方去重(going 只 +1)', testConfirmDedupesExistingRegistration);
  await test('counter 置 replaced 并反向新建(counterOf 指回)', testCounterReplacesAndCreatesReverse);
  await test('setCamera 按人各存、各选一次、金额随出镜(服务端配置)', testSetCameraPerPersonOnce);
  await test('markConfirmedSeen 仅发出方', testMarkConfirmedSeenOnlySender);
  await test('listMine 按方向分列并附对方与场次详情', testListMineDirectionsAndEnrichment);
  await test('listMine 按日期派生过期(全过期不列,部分过期给 liveEventIds)', testListMineDerivesExpiry);
  await test('listMine 保留 confirmed 与被婉拒的发出项', testListMineIncludesConfirmedAndDeclined);
  await test('confirm 在事务内复核状态(并发撤回不产生报名)', testConfirmRechecksStatusInTransaction);
  await test('withdraw 在事务内复核状态(不覆盖并发确认)', testWithdrawRechecksStatusInTransaction);
  await test('create 写入后复查冲突并让位(并发双发只剩一条)', testCreateYieldsOnConcurrentDuplicate);
  await test('counter 拒绝派生失效的原邀约与既有 pending', testCounterGuards);
  await test('counter 在事务内复核状态', testCounterRechecksStatusInTransaction);
  await test('setCamera 只写自己一侧,不覆盖对方已锁定的选择', testSetCameraWritesOwnKeyOnly);
  console.log('\ndomainInvite: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
