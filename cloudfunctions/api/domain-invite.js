// invite domain — 约会邀约:向已 Match 的对象发 1–3 场候选活动的提议,对方确认
// 任一场即约成(双方自动报名 + 各发抵扣券 + 出镜各选一次)。领域模型见 ADR 0004:
//   · 一条文档一个生命周期:pending → confirmed | declined | withdrawn | replaced;
//   · 没有过期字段——候选活动全部过期即按日期派生失效(读取时经 serverToday 判定,
//     不落成字段);部分过期则剩余场次仍可确认,confirm 再校验一次;
//   · 同一对人同时只允许一条仍有效的 pending,与方向无关;
//   · 换提议(counter)保留历史:原邀约置 replaced,反向新建并以 counterOf 指回;
//   · 出镜与券额按 profileId 各存(camera 字段),金额是服务端配置,客户端只消费;
//   · 无站外推送:回应结果靠客户端启动时拉取 listMine 送达,confirmedSeenAt
//     驱动发出方的约成弹出。
//
// 关系主体沿用 ADR 0002:fromProfileId / toProfileId 挂 heartProfiles 文档 _id;
// 行里仍写 _openid / toOpenid,只供数据库读规则与身份比对,不参与关系判定。
const { db, _ } = require('./lib-db');
const { ok, fail } = require('./lib-respond');
const { myProfile, profilesByIds, publicProfile, withPhotoUrls } = require('./lib-heart');
const { currentlyLikes } = require('./lib-relations');
const { COLLECTIONS, INVITE_STATUS } = require('./lib-schema');
const { serverToday } = require('./lib-now');

const invites = () => db.collection(COLLECTIONS.INVITES);
const events = () => db.collection(COLLECTIONS.EVENTS);
const heartProfiles = () => db.collection(COLLECTIONS.HEART_PROFILES);

// 抵扣券金额(元)——服务端配置(决议 7/8),客户端只消费 setCamera/listMine 的返回值。
const VOUCHER_AMOUNT = { base: 68, onCamera: 108 };
const MAX_CANDIDATES = 3;
const MESSAGE_MAX_LEN = 140;
const INVITE_SCAN_LIMIT = 200;

// 候选场次是否仍可赴约:已发布且活动日不早于「今天」(活动日当天仍算未过期,
// 与 ADR 0003 的日期派生一致;存量 status='completed' 视同日期已过)。
function isLiveEvent(ev, today) {
  return !!(ev && ev.status === 'published' && ev.date && ev.date >= today);
}

function liveEventIdsOf(invite, evById, today) {
  return (invite.eventIds || []).filter((id) => isLiveEvent(evById[id], today));
}

// pending 的派生有效性:候选全部过期 = 失效(不弹出、不计数、不阻塞新邀约)。
function isLivePending(invite, evById, today) {
  return invite.status === INVITE_STATUS.PENDING && liveEventIdsOf(invite, evById, today).length > 0;
}

async function eventsByIds(ids) {
  const unique = [];
  const seen = {};
  (ids || []).forEach((id) => {
    if (!id || seen[id]) return;
    seen[id] = true;
    unique.push(id);
  });
  if (!unique.length) return {};
  const r = await events().where({ _id: _.in(unique) }).limit(unique.length).get();
  const byId = {};
  (r.data || []).forEach((doc) => { byId[doc._id] = doc; });
  return byId;
}

// 同一对人之间仍有效的 pending(方向无关)。派生失效的 pending 不算数。
// excludeId:排除某一条(create 的写入后复查排除自己;counter 排除被置换的原条)。
async function findLivePendingBetween(profileIdA, profileIdB, today, excludeId) {
  const [forward, backward] = await Promise.all([
    invites().where({ fromProfileId: profileIdA, toProfileId: profileIdB, status: INVITE_STATUS.PENDING }).limit(INVITE_SCAN_LIMIT).get(),
    invites().where({ fromProfileId: profileIdB, toProfileId: profileIdA, status: INVITE_STATUS.PENDING }).limit(INVITE_SCAN_LIMIT).get(),
  ]);
  const rows = [...(forward.data || []), ...(backward.data || [])]
    .filter((row) => !excludeId || row._id !== excludeId);
  if (!rows.length) return null;
  const evById = await eventsByIds(rows.reduce((acc, row) => acc.concat(row.eventIds || []), []));
  return rows.find((row) => isLivePending(row, evById, today)) || null;
}

// 事务内复核状态后落写:动作的前置检查(读文档、验身份)在事务外,检查与写入
// 之间的窗口里状态可能被并发动作改写(并发确认/撤回/换提议),所以终态写入一律
// 经此收拢——事务体内重读文档、状态仍是 expected 才更新;真实 SDK 另有事务的
// 写冲突检测,同一文档的并发事务只有一个能提交。
async function transitionStatus(inviteId, expectedStatus, patch) {
  try {
    await db.runTransaction(async (t) => {
      const cur = await t.collection(COLLECTIONS.INVITES).doc(inviteId).get();
      if (!cur.data || cur.data.status !== expectedStatus) throw 'status_changed';
      await t.collection(COLLECTIONS.INVITES).doc(inviteId).update({ data: patch });
    });
    return null;
  } catch (err) {
    const reason = typeof err === 'string' ? err : (err && err.message);
    if (reason === 'status_changed') return fail(409, 'not_pending');
    throw err;
  }
}

function otherSnap(p) {
  if (!p) return { profileId: '', displayName: '', photo: '', gender: '' };
  const pub = publicProfile(p);
  return {
    profileId: pub._id,
    displayName: pub.displayName,
    gender: pub.gender || '',
    photo: (pub.photos && pub.photos[0]) || '',
  };
}

function eventView(id, evById, today) {
  const ev = evById[id];
  if (!ev) return { id, title: '', date: '', weekday: '', shortDate: '', startTime: '', endTime: '', expired: true };
  return {
    id,
    title: ev.title || '',
    date: ev.date || '',
    weekday: ev.weekday || '',
    shortDate: ev.shortDate || '',
    startTime: ev.startTime || '',
    endTime: ev.endTime || '',
    expired: !isLiveEvent(ev, today),
  };
}

// 邀约视图:客户端渲染列表行 / 已发送 / 回应 / 约成界面所需的一切,一次给全,
// 避免客户端按场次与资料逐个回查(N+1)。
async function buildViews(rows, meProfileId, today) {
  const otherIds = rows.map((row) => (row.fromProfileId === meProfileId ? row.toProfileId : row.fromProfileId));
  const byId = await profilesByIds(otherIds);
  const others = otherIds.map((id) => byId[id]).filter(Boolean);
  await withPhotoUrls(others);
  const evById = await eventsByIds(rows.reduce((acc, row) => acc.concat(row.eventIds || []), []));
  return rows.map((row) => {
    const otherId = row.fromProfileId === meProfileId ? row.toProfileId : row.fromProfileId;
    return {
      id: row._id,
      direction: row.fromProfileId === meProfileId ? 'sent' : 'received',
      status: row.status,
      message: row.message || '',
      eventIds: row.eventIds || [],
      liveEventIds: liveEventIdsOf(row, evById, today),
      counterOf: row.counterOf || null,
      snoozedAt: row.snoozedAt || null,
      confirmedEventId: row.confirmedEventId || null,
      confirmedBy: row.confirmedBy || null,
      confirmedSeenAt: row.confirmedSeenAt || null,
      camera: row.camera || {},
      createdAt: row.createdAt || null,
      other: otherSnap(byId[otherId]),
      events: (row.eventIds || []).map((id) => eventView(id, evById, today)),
      // 券额配置随视图下发,客户端只渲染,不写死金额(决议 7/8)。
      voucherAmounts: { base: VOUCHER_AMOUNT.base, onCamera: VOUCHER_AMOUNT.onCamera },
    };
  });
}

async function viewOf(row, meProfileId, today) {
  const views = await buildViews([row], meProfileId, today);
  return views[0];
}

// 取邀约文档 + 当前用户资料,并做在场校验。返回 { doc, me } 或 fail 响应。
async function loadInviteForMe(inviteId, OPENID) {
  if (!inviteId) return fail(400, 'missing_inviteId');
  const me = await myProfile(OPENID);
  if (!me) return fail(409, 'no_profile');
  const res = await invites().doc(inviteId).get().catch(() => null);
  const doc = res && res.data;
  if (!doc) return fail(404, 'invite_not_found');
  return { doc, me };
}

function validateCandidates(eventIds) {
  if (!Array.isArray(eventIds) || eventIds.length < 1 || eventIds.length > MAX_CANDIDATES) {
    return fail(400, 'invalid_event_ids');
  }
  return null;
}

// 候选场次必须全部存在且未过期非草稿——发出一个注定不可赴约的候选没有意义。
async function requireLiveCandidates(eventIds, today) {
  const evById = await eventsByIds(eventIds);
  for (const id of eventIds) {
    if (!isLiveEvent(evById[id], today)) return fail(409, 'event_not_available');
  }
  return null;
}

function newInviteDoc(me, to, eventIds, message, counterOf) {
  return {
    _openid: me._openid,
    toOpenid: to._openid,
    fromProfileId: me._id,
    toProfileId: to._id,
    eventIds: eventIds.slice(),
    message: String(message || '').trim().slice(0, MESSAGE_MAX_LEN),
    status: INVITE_STATUS.PENDING,
    counterOf: counterOf || null,
    snoozedAt: null,
    confirmedEventId: null,
    confirmedBy: null,
    confirmedAt: null,
    confirmedSeenAt: null,
    camera: {},
    createdAt: db.serverDate(),
    updatedAt: db.serverDate(),
  };
}

// ── actions ──

async function create(event, ctx) {
  const targetProfileId = event.targetProfileId;
  if (!targetProfileId) return fail(400, 'missing_targetProfileId');
  const invalid = validateCandidates(event.eventIds);
  if (invalid) return invalid;

  const me = await myProfile(ctx.OPENID);
  if (!me) return fail(409, 'no_profile');
  const toDoc = await heartProfiles().doc(targetProfileId).get().catch(() => null);
  const to = toDoc && toDoc.data;
  if (!to) return fail(404, 'target_not_found');

  // 只有互为 match 的双方可以互发邀约。互赞判定沿用 lib-relations 的唯一实现。
  const [iLike, likesMe] = await Promise.all([
    currentlyLikes(me._id, to._id),
    currentlyLikes(to._id, me._id),
  ]);
  if (!iLike || !likesMe) return fail(403, 'not_matched');

  const today = await serverToday();
  const notLive = await requireLiveCandidates(event.eventIds, today);
  if (notLive) return notLive;

  if (await findLivePendingBetween(me._id, to._id, today)) return fail(409, 'pending_exists');

  const doc = newInviteDoc(me, to, event.eventIds, event.message, null);
  const added = await invites().add({ data: doc });
  // 写入后复查(先查后写的并发窗口):双方几乎同时发起时,两次前置检查都可能
  // 在对方落库前通过。落库后再查一次,发现同对人的其它有效 pending 即让位——
  // 删掉自己刚写入的文档并返回 409。极端同时的两侧可能双双让位(都删、都 409),
  // 重试即可;必须始终成立的约束是「同一对人至多一条有效 pending」(ADR 0004)。
  const rival = await findLivePendingBetween(me._id, to._id, today, added._id);
  if (rival) {
    await invites().doc(added._id).remove().catch(() => {});
    return fail(409, 'pending_exists');
  }
  const row = Object.assign({ _id: added._id }, doc);
  return ok({ invite: await viewOf(row, me._id, today) });
}

async function listMine(event, ctx) {
  const me = await myProfile(ctx.OPENID);
  if (!me) return ok({ sent: [], received: [], counts: { sentPending: 0, receivedPending: 0 } });
  const today = await serverToday();
  const [outgoing, incoming] = await Promise.all([
    invites().where({ fromProfileId: me._id }).limit(INVITE_SCAN_LIMIT).get(),
    invites().where({ toProfileId: me._id }).limit(INVITE_SCAN_LIMIT).get(),
  ]);
  const evById = await eventsByIds(
    [...(outgoing.data || []), ...(incoming.data || [])].reduce((acc, row) => acc.concat(row.eventIds || []), []),
  );
  // 列表口径:pending 只列仍有效的(全过期 = 派生失效,静默消失);confirmed 双侧
  // 保留(「查看约会」入口);declined 只在发出侧呈现(决议 10:婉拒不弹,列表呈现),
  // 收到侧是自己婉拒过的,不再出现;withdrawn / replaced 是历史,不列。
  const visibleSent = (outgoing.data || []).filter((row) => (
    isLivePending(row, evById, today)
    || row.status === INVITE_STATUS.CONFIRMED
    || row.status === INVITE_STATUS.DECLINED
  ));
  const visibleReceived = (incoming.data || []).filter((row) => (
    isLivePending(row, evById, today) || row.status === INVITE_STATUS.CONFIRMED
  ));
  const byCreatedDesc = (a, b) => {
    const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tb - ta;
  };
  visibleSent.sort(byCreatedDesc);
  visibleReceived.sort(byCreatedDesc);
  const views = await buildViews([...visibleSent, ...visibleReceived], me._id, today);
  const sent = views.slice(0, visibleSent.length);
  const received = views.slice(visibleSent.length);
  return ok({
    sent,
    received,
    counts: {
      sentPending: sent.filter((v) => v.status === INVITE_STATUS.PENDING).length,
      receivedPending: received.filter((v) => v.status === INVITE_STATUS.PENDING).length,
    },
  });
}

async function withdraw(event, ctx) {
  const loaded = await loadInviteForMe(event.inviteId, ctx.OPENID);
  if (loaded.code) return loaded;
  const { doc, me } = loaded;
  if (doc.fromProfileId !== me._id) return fail(403, 'forbidden');
  if (doc.status !== INVITE_STATUS.PENDING) return fail(409, 'not_pending');
  const denied = await transitionStatus(doc._id, INVITE_STATUS.PENDING, {
    status: INVITE_STATUS.WITHDRAWN, updatedAt: db.serverDate(),
  });
  if (denied) return denied;
  return ok({ inviteId: doc._id });
}

async function decline(event, ctx) {
  const loaded = await loadInviteForMe(event.inviteId, ctx.OPENID);
  if (loaded.code) return loaded;
  const { doc, me } = loaded;
  if (doc.toProfileId !== me._id) return fail(403, 'forbidden');
  if (doc.status !== INVITE_STATUS.PENDING) return fail(409, 'not_pending');
  const denied = await transitionStatus(doc._id, INVITE_STATUS.PENDING, {
    status: INVITE_STATUS.DECLINED, updatedAt: db.serverDate(),
  });
  if (denied) return denied;
  return ok({ inviteId: doc._id });
}

async function snooze(event, ctx) {
  const loaded = await loadInviteForMe(event.inviteId, ctx.OPENID);
  if (loaded.code) return loaded;
  const { doc, me } = loaded;
  if (doc.toProfileId !== me._id) return fail(403, 'forbidden');
  if (doc.status !== INVITE_STATUS.PENDING) return fail(409, 'not_pending');
  const denied = await transitionStatus(doc._id, INVITE_STATUS.PENDING, {
    snoozedAt: db.serverDate(), updatedAt: db.serverDate(),
  });
  if (denied) return denied;
  return ok({ inviteId: doc._id });
}

async function confirm(event, ctx) {
  const loaded = await loadInviteForMe(event.inviteId, ctx.OPENID);
  if (loaded.code) return loaded;
  const { doc, me } = loaded;
  if (doc.toProfileId !== me._id) return fail(403, 'forbidden');
  if (doc.status !== INVITE_STATUS.PENDING) return fail(409, 'not_pending');
  const eventId = event.eventId;
  if (!eventId || (doc.eventIds || []).indexOf(eventId) === -1) return fail(400, 'invalid_event');

  const today = await serverToday();
  const parties = await profilesByIds([doc.fromProfileId, doc.toProfileId]);
  const partyRows = [
    { profileId: doc.fromProfileId, openid: doc._openid },
    { profileId: doc.toProfileId, openid: doc.toOpenid },
  ];
  // 已报名者去重(决议 11):只为还没报名的一方补报名。
  const regs = db.collection(COLLECTIONS.REGISTRATIONS);
  const existing = await Promise.all(partyRows.map((p) => (
    regs.where({ _openid: p.openid, eventId, status: 'active' }).count()
  )));
  const toRegister = partyRows.filter((p, i) => existing[i].total === 0);

  try {
    await db.runTransaction(async (t) => {
      // 复核邀约仍是 pending:前置检查在事务外,并发的撤回/婉拒/另一次确认可能
      // 已抢先落库;不复核就落写会重复报名、覆盖 camera(见单测的并发用例)。
      const invDoc = await t.collection(COLLECTIONS.INVITES).doc(doc._id).get();
      if (!invDoc.data || invDoc.data.status !== INVITE_STATUS.PENDING) throw 'status_changed';
      const evDoc = await t.collection(COLLECTIONS.EVENTS).doc(eventId).get();
      const ev = evDoc.data;
      // 确认时再校验一次场次可赴约(部分过期的邀约剩余场次仍可确认,ADR 0004)。
      if (!isLiveEvent(ev, today)) throw 'event_ended';
      const cap = ev.capacity || 0;
      const going = ev.going || 0;
      if (cap > 0 && going + toRegister.length > cap) throw 'full';
      if (toRegister.length) {
        await t.collection(COLLECTIONS.EVENTS).doc(eventId).update({ data: { going: _.inc(toRegister.length) } });
        for (const p of toRegister) {
          const profile = parties[p.profileId];
          await t.collection(COLLECTIONS.REGISTRATIONS).add({
            data: {
              _openid: p.openid,
              eventId,
              status: 'active',
              userSnapshot: { nickName: (profile && profile.displayName) || '' },
              formData: {},
              createdAt: db.serverDate(),
            },
          });
        }
      }
      // 券按人各发:约成即有记录,金额待各自的出镜选择(setCamera)敲定。
      const camera = {};
      camera[doc.fromProfileId] = { onCamera: null, voucherAmount: null };
      camera[doc.toProfileId] = { onCamera: null, voucherAmount: null };
      await t.collection(COLLECTIONS.INVITES).doc(doc._id).update({
        data: {
          status: INVITE_STATUS.CONFIRMED,
          confirmedEventId: eventId,
          confirmedBy: me._id,
          confirmedAt: db.serverDate(),
          camera,
          updatedAt: db.serverDate(),
        },
      });
    });
  } catch (err) {
    const reason = typeof err === 'string' ? err : (err && err.message);
    if (reason === 'status_changed') return fail(409, 'not_pending');
    if (reason === 'event_ended') return fail(409, 'event_ended');
    if (reason === 'full') return fail(409, 'full');
    throw err;
  }

  const fresh = await invites().doc(doc._id).get();
  return ok({ invite: await viewOf(fresh.data, me._id, today) });
}

async function counter(event, ctx) {
  const loaded = await loadInviteForMe(event.inviteId, ctx.OPENID);
  if (loaded.code) return loaded;
  const { doc, me } = loaded;
  if (doc.toProfileId !== me._id) return fail(403, 'forbidden');
  if (doc.status !== INVITE_STATUS.PENDING) return fail(409, 'not_pending');
  const invalid = validateCandidates(event.eventIds);
  if (invalid) return invalid;
  const today = await serverToday();

  // 派生失效的原邀约不可置换:客户端缓存的 inviteId 可能指向候选已全部过期的
  // 旧条(回应界面早已不展示它);此时发出方可能已另发新邀约,置换会造出双 pending。
  const origEvById = await eventsByIds(doc.eventIds || []);
  if (!isLivePending(doc, origEvById, today)) return fail(409, 'invite_expired');

  const notLive = await requireLiveCandidates(event.eventIds, today);
  if (notLive) return notLive;

  // 唯一 pending 的复查(排除即将被置换的原条):这对人若已另有有效 pending,
  // 反向新建会违反「一对人至多一条有效 pending」。
  if (await findLivePendingBetween(doc.fromProfileId, doc.toProfileId, today, doc._id)) {
    return fail(409, 'pending_exists');
  }

  const otherDoc = await heartProfiles().doc(doc.fromProfileId).get().catch(() => null);
  const other = otherDoc && otherDoc.data;
  if (!other) return fail(404, 'target_not_found');

  // 换提议保留历史:原邀约置 replaced(终态),反向新建一条 pending 指回原条。
  // 两步落写放同一事务:置 replaced 后 add 失败会让邀约凭空消失(replaced 不进
  // 列表、终态不可再操作);事务内并复核原条仍是 pending(并发撤回/确认防护)。
  const fresh = newInviteDoc(me, other, event.eventIds, event.message, doc._id);
  let addedId = null;
  try {
    await db.runTransaction(async (t) => {
      const cur = await t.collection(COLLECTIONS.INVITES).doc(doc._id).get();
      if (!cur.data || cur.data.status !== INVITE_STATUS.PENDING) throw 'status_changed';
      await t.collection(COLLECTIONS.INVITES).doc(doc._id).update({
        data: { status: INVITE_STATUS.REPLACED, updatedAt: db.serverDate() },
      });
      const added = await t.collection(COLLECTIONS.INVITES).add({ data: fresh });
      addedId = added._id;
    });
  } catch (err) {
    const reason = typeof err === 'string' ? err : (err && err.message);
    if (reason === 'status_changed') return fail(409, 'not_pending');
    throw err;
  }
  return ok({ invite: await viewOf(Object.assign({ _id: addedId }, fresh), me._id, today) });
}

async function markConfirmedSeen(event, ctx) {
  const loaded = await loadInviteForMe(event.inviteId, ctx.OPENID);
  if (loaded.code) return loaded;
  const { doc, me } = loaded;
  if (doc.fromProfileId !== me._id) return fail(403, 'forbidden');
  if (doc.status !== INVITE_STATUS.CONFIRMED) return fail(409, 'not_confirmed');
  await invites().doc(doc._id).update({ data: { confirmedSeenAt: db.serverDate(), updatedAt: db.serverDate() } });
  return ok({ inviteId: doc._id });
}

async function setCamera(event, ctx) {
  if (typeof event.onCamera !== 'boolean') return fail(400, 'missing_onCamera');
  const loaded = await loadInviteForMe(event.inviteId, ctx.OPENID);
  if (loaded.code) return loaded;
  const { doc, me } = loaded;
  if (doc.fromProfileId !== me._id && doc.toProfileId !== me._id) return fail(403, 'forbidden');
  if (doc.status !== INVITE_STATUS.CONFIRMED) return fail(409, 'not_confirmed');
  const mine = (doc.camera || {})[me._id];
  // 出镜意愿每人各选一次(决议 8):选定即锁,金额随之敲定。
  if (mine && mine.onCamera !== null && mine.onCamera !== undefined) return fail(409, 'camera_already_set');
  const entry = {
    onCamera: event.onCamera,
    voucherAmount: event.onCamera ? VOUCHER_AMOUNT.onCamera : VOUCHER_AMOUNT.base,
  };
  // 只写自己一侧的字段路径:整包回写会把并发窗口里对方刚锁定的选择覆盖回旧值
  // (出镜各选一次、选定即锁,决议 8)。点路径更新只动 camera.<me>,不携带对方键。
  const patch = { updatedAt: db.serverDate() };
  patch['camera.' + me._id] = entry;
  await invites().doc(doc._id).update({ data: patch });
  return ok({ camera: entry });
}

module.exports = {
  actions: {
    create,
    listMine,
    withdraw,
    decline,
    confirm,
    counter,
    snooze,
    markConfirmedSeen,
    setCamera,
  },
};
