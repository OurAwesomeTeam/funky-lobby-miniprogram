// App 级约会邀约 store —— 与 heart-match-store 同一模式(工厂 + getShared 单例 +
// subscribe/snapshot)。领域模型见 docs/adr/0004-date-invite-domain-model.md。
//
// 职责:
//   · 启动检查(决议 10,拉取式无订阅):launchCheck 每次小程序启动执行一次,
//     从 listMine 里挑可弹项——收到方的待回应(含 snoozed) → respond;发出方的
//     已确认且未看过(confirmedSeenAt 空) → done。单条直开浮层,多条改开邀请
//     列表页,婉拒不弹。
//   · date-overlay 四态(pick/sent/respond/done)的状态机与服务端动作转发;
//     浮层组件只订阅 snapshot 渲染,自身不持业务状态。
//   · 邀约列表与计数的共享缓存(个人中心 Invites 统计、邀请列表页、candidate
//     底栏的「邀请约会/查看约会」判定共用一次拉取)。
//
// 所有日期判断读注入的 todayStr(生产缺省 utils/myEvents.todayStr,感知
// config.TEST_NOW —— e2e 固定时间纪律);服务端已按 serverToday 派生过期,
// 客户端只对候选选择列表再过滤一次。
const myEvents = require('./myEvents.js');

function noop() {}

function createDateInviteStore(adapter) {
  adapter = adapter || {};
  const api = adapter.api || {};
  const openInviteList = adapter.openInviteList || noop;
  const todayStr = adapter.todayStr || (() => myEvents.todayStr());

  const state = {
    open: false,
    stage: '',              // pick | sent | respond | done
    invite: null,           // 服务端邀约视图(sent/respond/done 态)
    target: null,           // pick 态的对象 { profileId, displayName, photo }
    counterOfId: null,      // pick 态若是「换我提议」,指向被替换的原邀约
    pickEvents: [],         // pick 态的候选活动(未过期非草稿,日期升序)
    sent: [],
    received: [],
    counts: { sentPending: 0, receivedPending: 0 },
    meProfileId: null,
    mePhoto: '',
    busy: false,
    error: '',
    launchChecked: false,
    subscribers: [],
  };

  function snapshot() {
    return {
      open: state.open,
      stage: state.stage,
      invite: state.invite,
      target: state.target,
      pickEvents: state.pickEvents,
      counts: state.counts,
      sent: state.sent,
      received: state.received,
      meProfileId: state.meProfileId,
      mePhoto: state.mePhoto,
      busy: state.busy,
      error: state.error,
    };
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    state.subscribers.push(fn);
    return () => {
      const i = state.subscribers.indexOf(fn);
      if (i !== -1) state.subscribers.splice(i, 1);
    };
  }

  function notify() {
    const snap = snapshot();
    state.subscribers.slice().forEach((fn) => fn(snap));
  }

  function ensureMeProfile() {
    if (state.meProfileId) return Promise.resolve();
    const myHeartProfile = api.myHeartProfile || (() => Promise.resolve(null));
    return Promise.resolve(myHeartProfile()).then((p) => {
      if (!p) return;
      state.meProfileId = p.id || p._id || null;
      if (p.photo) state.mePhoto = p.photo;
      if (state.open) notify();
    }).catch(() => {});
  }

  function refresh() {
    const list = api.listDateInvites || (() => Promise.resolve(null));
    return Promise.resolve(list()).then((data) => {
      if (!data) return null;
      state.sent = data.sent || [];
      state.received = data.received || [];
      state.counts = data.counts || { sentPending: 0, receivedPending: 0 };
      // 浮层打开期间,把同 id 的最新视图合并进正在渲染的邀约:候选场次的过期
      // 标记等派生状态由服务端给出,不合并会让 respond/sent 界面按旧视图渲染
      // (已结束的场次仍显示为可选)。只换数据不换 stage:界面切换始终由用户
      // 动作或启动检查驱动,刷新不抢走当前界面。
      if (state.open && state.invite) {
        const freshView = [...state.sent, ...state.received].find((v) => v.id === state.invite.id);
        if (freshView) state.invite = freshView;
      }
      notify();
      return data;
    }).catch(() => null);
  }

  // 可弹项(决议 10 的两类):收到方待回应(pending,含 snoozed 标记)→ respond;
  // 发出方已确认且未看过 → done。服务端列表已剔除派生失效的 pending。
  function poppables() {
    const respond = state.received.filter((v) => v.status === 'pending');
    const done = state.sent.filter((v) => v.status === 'confirmed' && !v.confirmedSeenAt);
    return { respond, done, total: respond.length + done.length };
  }

  // 每次小程序启动检查一次(app.bootstrap 经 resetLaunchCheck 重置)。
  function launchCheck() {
    if (state.launchChecked) return Promise.resolve(false);
    state.launchChecked = true;
    ensureMeProfile();
    return refresh().then(() => {
      const found = poppables();
      if (!found.total) return false;
      if (found.total === 1) {
        openForInvite(found.respond[0] || found.done[0]);
        return true;
      }
      openInviteList(found.respond.length ? 'received' : 'sent');
      return false;
    });
  }

  function resetLaunchCheck() {
    state.launchChecked = false;
  }

  // 可打开的界面只有三种:待回应(respond)/ 等待回应(sent)/ 约成(done)。
  // declined / withdrawn / replaced 是终态,列表行只读(决议 10:婉拒的结果以
  // 列表 badge 呈现),不对应任何浮层界面。
  function stageFor(view) {
    if (!view) return '';
    if (view.status === 'confirmed') return 'done';
    if (view.status !== 'pending') return '';
    return view.direction === 'received' ? 'respond' : 'sent';
  }

  function openForInvite(view) {
    if (!view || !stageFor(view)) return;
    state.open = true;
    state.stage = stageFor(view);
    state.invite = view;
    state.target = view.other || null;
    state.counterOfId = null;
    state.error = '';
    ensureMeProfile();
    // 发出方看到约成页即算「已看过」:立即标记,下次启动不再自动弹出。
    if (state.stage === 'done' && view.direction === 'sent' && !view.confirmedSeenAt) {
      state.invite = Object.assign({}, view, { confirmedSeenAt: new Date().toISOString() });
      const mark = api.markDateInviteSeen || (() => Promise.resolve());
      Promise.resolve(mark(view.id)).catch(() => {});
    }
    notify();
  }

  function loadPickEvents() {
    const list = api.listEvents || (() => Promise.resolve([]));
    return Promise.resolve(list()).then((events) => {
      const today = todayStr();
      // 与服务端 isLiveEvent 同一判定:已发布且活动日不早于「今天」。遗留的
      // status='completed' 且日期未到的文档视同日期已过(ADR 0003 第 4 条),
      // 列进候选只会在发送时被服务端 409 拒绝。
      state.pickEvents = (events || [])
        .filter((e) => e && e.status === 'published' && e.date && e.date >= today)
        .sort((a, b) => (a.date < b.date ? -1 : 1));
      notify();
    }).catch(() => {});
  }

  function openPick(target) {
    state.open = true;
    state.stage = 'pick';
    state.target = target || null;
    state.invite = null;
    state.counterOfId = null;
    state.pickEvents = [];
    state.error = '';
    ensureMeProfile();
    notify();
    return loadPickEvents();
  }

  // respond 态的「换我提议」:转 pick,发送时走 counter(原邀约置 replaced)。
  function counterStart() {
    if (!state.invite) return;
    state.counterOfId = state.invite.id;
    state.target = state.invite.other || null;
    state.stage = 'pick';
    state.invite = null;
    state.pickEvents = [];
    state.error = '';
    notify();
    loadPickEvents();
  }

  function runAction(fn) {
    if (state.busy) return Promise.resolve(null);
    state.busy = true;
    state.error = '';
    notify();
    return Promise.resolve(fn()).then((result) => {
      state.busy = false;
      notify();
      refresh();
      return result;
    }).catch((e) => {
      state.busy = false;
      // 优先取服务端错误码(cloud.callFn 抛出的错误带 msg:full/event_ended/
      // not_pending 等),组件据此给出可读提示;失败后也重拉列表,让界面反映
      // 服务端的真实状态(例如场次刚过期、邀约已被对方处理)。
      state.error = (e && (e.msg || e.message)) || 'action_failed';
      notify();
      refresh();
      return null;
    });
  }

  function send(eventIds, message) {
    const counterOfId = state.counterOfId;
    return runAction(() => {
      if (counterOfId) {
        const counter = api.counterDateInvite || (() => Promise.reject(new Error('unavailable')));
        return counter(counterOfId, eventIds, message);
      }
      const create = api.createDateInvite || (() => Promise.reject(new Error('unavailable')));
      const targetId = state.target && state.target.profileId;
      return create(targetId, eventIds, message);
    }).then((r) => {
      if (!r || !r.invite) {
        // 发送被拒(常见:候选在打开期间过期/下架 → event_not_available):
        // 重拉候选列表,让失效场次从选择界面消失,用户能换一场重试。
        if (!r && state.open && state.stage === 'pick') loadPickEvents();
        return r;
      }
      state.invite = r.invite;
      state.stage = 'sent';
      state.counterOfId = null;
      notify();
      return r;
    });
  }

  function confirm(eventId) {
    const invite = state.invite;
    if (!invite) return Promise.resolve(null);
    return runAction(() => (api.confirmDateInvite || noop)(invite.id, eventId)).then((r) => {
      if (!r || !r.invite) return r;
      state.invite = r.invite;
      state.stage = 'done';
      notify();
      return r;
    });
  }

  function setCamera(onCamera) {
    const invite = state.invite;
    if (!invite) return Promise.resolve(null);
    return runAction(() => (api.setDateInviteCamera || noop)(invite.id, onCamera)).then((r) => {
      if (!r || !r.camera) return r;
      const camera = Object.assign({}, state.invite && state.invite.camera);
      if (state.meProfileId) camera[state.meProfileId] = r.camera;
      state.invite = Object.assign({}, state.invite, { camera });
      notify();
      return r;
    });
  }

  function closeAfter(fn) {
    const invite = state.invite;
    if (!invite) return Promise.resolve(null);
    return runAction(() => fn(invite.id)).then((r) => {
      if (r !== null) close();
      return r;
    });
  }

  function withdraw() { return closeAfter((id) => (api.withdrawDateInvite || noop)(id)); }
  function decline() { return closeAfter((id) => (api.declineDateInvite || noop)(id)); }
  function snooze() { return closeAfter((id) => (api.snoozeDateInvite || noop)(id)); }

  function close() {
    state.open = false;
    state.stage = '';
    state.invite = null;
    state.target = null;
    state.counterOfId = null;
    state.pickEvents = [];
    state.error = '';
    notify();
  }

  // 与某人之间进行中的邀约(candidate 底栏「邀请约会/查看约会」判定):
  // 待回应优先于已约成;列表已按创建时间降序,取第一条即最新。
  function inviteWith(profileId) {
    const id = String(profileId || '');
    if (!id) return null;
    const all = [...state.sent, ...state.received].filter((v) => v.other && String(v.other.profileId) === id);
    return all.find((v) => v.status === 'pending') || all.find((v) => v.status === 'confirmed') || null;
  }

  // 逐用例复位(e2e 复位缝,经 date-overlay 组件引用触达;与 heart-match-store
  // 的 reset 同一用途):清空浮层与列表状态,并允许下一次启动检查。
  function reset() {
    state.sent = [];
    state.received = [];
    state.counts = { sentPending: 0, receivedPending: 0 };
    state.meProfileId = null;
    state.mePhoto = '';
    state.busy = false;
    state.launchChecked = false;
    close();
  }

  function getDebugState() {
    return state;
  }

  return {
    snapshot,
    subscribe,
    refresh,
    launchCheck,
    resetLaunchCheck,
    reset,
    openPick,
    openForInvite,
    counterStart,
    send,
    confirm,
    setCamera,
    withdraw,
    decline,
    snooze,
    close,
    inviteWith,
    getDebugState,
  };
}

let sharedStore = null;

function getSharedDateInviteStore() {
  if (!sharedStore) {
    sharedStore = createDateInviteStore({
      api: require('./api.js'),
      openInviteList: (kind) => {
        require('./overlay-router.js').open('/pages/heart-invites/heart-invites?kind=' + kind);
      },
    });
  }
  return sharedStore;
}

module.exports = { createDateInviteStore, getSharedDateInviteStore };
