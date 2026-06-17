// App 级 "It's a Match!" 庆祝层 store —— 与 events-store / heart-relations-store
// 同一模式(工厂 + getShared 单例 + subscribe/snapshot + 引用计数 activate)。
// 庆祝层从此与心动划卡视图解耦:检测(attitudes watch + checkIncomingMatch)由
// 常驻的 home 激活、全程在后台跑;UI 由 home 顶层的 match-takeover 组件渲染,
// 所以用户在任何界面都能即时收到弹层。
//
// 唯一入口铁律:检测到一个 Match(本人点赞本地命中 / like 响应 matched /
// attitudes watch),无论来源都只调 enqueueOrShowMatch —— 已有层在显示则入队,
// 空闲则显示。showMatch 是底层渲染器,只被 enqueueOrShowMatch 与出队换人调用。
// 本 store 不含任何牌堆逻辑:dismiss/retract 只关闭/出队,绝不动划卡牌堆。
const DEFAULT_WATCH_REFRESH_MS = 350;
const DEFAULT_WATCH_RETRY_MS = 1000;

function noop() {}

function shortName(name) {
  return (name || '').split(' ')[0];
}

function profileKey(profile) {
  return String((profile && (profile.profileId || profile.id || profile._id)) || '');
}

function createHeartMatchStore(adapter) {
  adapter = adapter || {};
  const api = adapter.api || {};
  const liveQuery = adapter.liveQuery || {};
  const getOpenid = adapter.getOpenid || (() => null);
  const heartProfileEvents = adapter.heartProfileEvents || { currentVersion: () => 0 };
  const watchRefreshMs = adapter.watchRefreshMs || DEFAULT_WATCH_REFRESH_MS;
  const watchRetryMs = adapter.watchRetryMs || DEFAULT_WATCH_RETRY_MS;
  const setTimeoutFn = adapter.setTimeout || setTimeout;
  const clearTimeoutFn = adapter.clearTimeout || clearTimeout;

  const state = {
    celebrating: false,
    matchedProfile: null,        // 当前显示的对方资料 { profileId, displayName, photo, ... }
    matchQueue: [],              // 同时发生、当下显示不了的 Match 排队
    knownMatchIds: null,         // 防重复发现:已呈现(显示或入队)过的 profileId
    matchBaselineBuilt: false,   // 与 knownMatchIds 是否存在解耦(本地命中会先建 knownMatchIds)
    likedMeProfileIds: null,     // 本地"谁喜欢了我"名单(对方资料 id,来自 attitudes 快照),供乐观判定
    meProfileId: null,           // 自己当前资料 id(过滤指向旧资料的残留来赞),按资料版本失效
    mePhoto: '',                 // 自己照片(庆祝层左框),首次取回后缓存
    mePhotoVersion: undefined,   // mePhoto / meProfileId 对应的 heart 资料版本
    activeCount: 0,
    watcher: null,
    watchRetryTimer: null,
    watchOpenid: null,
    subscribers: [],
  };

  function snapshot() {
    const m = state.matchedProfile;
    return {
      celebrating: state.celebrating,
      matchedName: shortName(m && m.displayName),
      matchedPhoto: (m && m.photo) || '',
      matchedProfileId: profileKey(m),
      mePhoto: state.mePhoto || '',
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

  // 自己当前资料(身份只认 OpenID,无产品登录层)。取 _id(过滤指向旧资料的残留
  // 来赞)与照片(庆祝层左框)。首次异步取回、缓存,按资料版本失效;取回后若正庆祝
  // 再 notify 一次填上左框。
  function ensureMeProfile() {
    const version = heartProfileEvents.currentVersion();
    if (state.mePhotoVersion !== version) {
      state.mePhoto = '';
      state.meProfileId = null;
      state.mePhotoVersion = version;
    }
    if (state.meProfileId || state.mePhoto) return;
    const myHeartProfile = api.myHeartProfile || (() => Promise.resolve(null));
    Promise.resolve(myHeartProfile()).then((p) => {
      if (!p || state.mePhotoVersion !== version) return;
      state.meProfileId = p.id || p._id || null;
      if (p.photo) state.mePhoto = p.photo;
      if (state.celebrating) notify();
    }).catch(() => {});
  }

  // ── 底层渲染器:把一个 Match 推上台 ──（只被 enqueueOrShowMatch 与出队换人调用）
  function showMatch(profile) {
    if (!profile) return false;
    state.matchedProfile = profile;
    state.celebrating = true;
    const id = profileKey(profile);
    if (id) {
      state.knownMatchIds = state.knownMatchIds || {};
      state.knownMatchIds[id] = true;
    }
    ensureMeProfile();
    notify();
    return true;
  }

  // ── 处理 Match 的唯一入口 ──
  function enqueueOrShowMatch(profile) {
    if (!profile) return false;
    // 凡决定要呈现(显示或入队)的 Match 都登记 knownMatchIds,否则后续
    // checkIncomingMatch 会把"已入队还没显示"的当 fresh 再入队一次。
    const id = profileKey(profile);
    if (id) {
      state.knownMatchIds = state.knownMatchIds || {};
      state.knownMatchIds[id] = true;
    }
    if (state.celebrating) {
      state.matchQueue.push(profile);
      return false;
    }
    return showMatch(profile);
  }

  // 出队"显示下一个":队列消费,空闲时才显示。
  function promoteQueued() {
    if (state.celebrating) return false;
    if (!state.matchQueue.length) return false;
    return showMatch(state.matchQueue.shift());
  }

  // 关闭当前庆祝层(不碰任何牌堆)。
  function dismiss() {
    if (!state.celebrating && !state.matchedProfile) return;
    state.celebrating = false;
    state.matchedProfile = null;
    notify();
  }

  // "继续":队列非空则原位换上下一个,否则关闭。
  function continueOrShowNext() {
    if (state.matchQueue.length) {
      showMatch(state.matchQueue.shift());
      return;
    }
    dismiss();
  }

  // 乐观误判收尾(对方在本人点击前一瞬撤回喜欢):从名单剔除该资料;正显示
  // 这张则关闭(队列非空则续弹),还在队列里则剔除。不碰牌堆。
  function retract(profileId) {
    const id = String(profileId || '');
    if (id && state.likedMeProfileIds) state.likedMeProfileIds.delete(id);
    if (state.celebrating && profileKey(state.matchedProfile) === id) {
      state.celebrating = false;
      state.matchedProfile = null;
      if (!promoteQueued()) notify();
      return;
    }
    state.matchQueue = state.matchQueue.filter((p) => profileKey(p) !== id);
  }

  // ── 被动 Match 检测:互相列表出现新成员即弹 ──
  function checkIncomingMatch() {
    if (state.activeCount <= 0) return Promise.resolve(false);
    const myMatches = api.myMatches || (() => Promise.resolve([]));
    return Promise.resolve(myMatches()).then((matches) => {
      const list = Array.isArray(matches) ? matches : [];
      state.knownMatchIds = state.knownMatchIds || {};
      // 基线判定与 knownMatchIds 是否存在解耦:本地命中会先建 knownMatchIds。
      if (!state.matchBaselineBuilt) {
        state.matchBaselineBuilt = true;
        list.forEach((m) => { state.knownMatchIds[profileKey(m)] = true; });
      }
      const fresh = list.filter((m) => !state.knownMatchIds[profileKey(m)]);
      list.forEach((m) => { state.knownMatchIds[profileKey(m)] = true; });
      if (!fresh.length) return false;
      fresh.forEach((m) => enqueueOrShowMatch(m));
      return true;
    }).catch(() => false);
  }

  // ── attitudes watch:维护"谁喜欢了我"名单 + 促发 Match 核对 ──
  // 名单按"赞我的对方资料 id"(fromProfileId)建,与划卡候选卡的 profileId 同源。
  // watch 按 toOpenid==我 订阅,个别历史残留行可能指向我的旧资料,故再按
  // toProfileId==我当前资料 过滤;我的资料 id 未就绪时先不过滤(残留行经删除级联/
  // 重建已基本不存在,见 lib-relations.js)。
  function captureLikedMe(snap) {
    const docs = (snap && snap.data) || [];
    const me = state.meProfileId;
    state.likedMeProfileIds = new Set(
      docs
        .filter((d) => d && d.fromProfileId && (!me || d.toProfileId === me))
        .map((d) => String(d.fromProfileId))
    );
  }

  function hasLikedMe(profileId) {
    return !!(profileId && state.likedMeProfileIds && state.likedMeProfileIds.has(String(profileId)));
  }

  function scheduleWatchRetry() {
    if (state.activeCount <= 0 || state.watchRetryTimer) return;
    state.watchRetryTimer = setTimeoutFn(() => {
      state.watchRetryTimer = null;
      if (state.activeCount > 0) startWatch();
    }, watchRetryMs);
  }

  function startWatch() {
    if (state.watcher || state.watchRetryTimer) return;
    // 自定义读规则要求查询条件可被规则证明覆盖:只监听"指向我的来赞"
    // (toOpenid==我)。openid 未就绪时延后重试。
    const openid = getOpenid();
    if (!openid) {
      scheduleWatchRetry();
      return;
    }
    const subscribeLive = liveQuery.subscribe || (() => null);
    state.watchOpenid = openid;
    state.watcher = subscribeLive({
      collection: 'attitudes',
      where: { toOpenid: openid, attitude: 'like' },
      debounceMs: watchRefreshMs,
      // 首帧就绪也核对一次:对方回赞若恰好落在 watch 刚建立的首帧快照里,之后
      // 不再有增量变更,只靠 onData 会漏弹;onReady 兜住这一帧。基线已先于 watch
      // 建好(见 buildBaselineAndWatch),所以这次核对一定在空基线之后、回赞算 fresh。
      onReady: () => { checkIncomingMatch(); },
      onChange: (snap) => { captureLikedMe(snap); },
      onData: (snap) => { captureLikedMe(snap); checkIncomingMatch(); },
    }) || null;
    if (!state.watcher) scheduleWatchRetry();
  }

  function stopWatch() {
    if (state.watcher) { try { state.watcher(); } catch (e) {} }
    state.watcher = null;
    state.watchOpenid = null;
    state.likedMeProfileIds = null;
    if (state.watchRetryTimer) {
      clearTimeoutFn(state.watchRetryTimer);
      state.watchRetryTimer = null;
    }
  }

  // 先建基线(反映"进入此刻"已有的旧 Match,不补弹),基线落定后再订阅 watch:
  // 保证 watch 首帧及之后才出现的新 Match 一定在空基线之后被判为 fresh,不会被
  // 首帧快照抢先吞进基线。(旧实现 startWatch 与 checkIncomingMatch 并发,watch
  // 首帧若延迟带回赞、走 markReady 不核对,被动弹层会漏。)
  function buildBaselineAndWatch() {
    Promise.resolve(checkIncomingMatch()).then(() => {
      if (state.activeCount > 0) startWatch();
    });
  }

  // 消费方(home)可见时 activate、隐藏时 deactivate,引用计数维持 watch 生命周期。
  function activate() {
    state.activeCount += 1;
    ensureMeProfile();
    buildBaselineAndWatch();
    promoteQueued();
  }

  function deactivate() {
    if (state.activeCount > 0) state.activeCount -= 1;
    if (!state.activeCount) stopWatch();
  }

  // 退出登录:清空,换身份不串档。
  function reset() {
    state.celebrating = false;
    state.matchedProfile = null;
    state.matchQueue = [];
    state.knownMatchIds = null;
    state.matchBaselineBuilt = false;
    state.mePhoto = '';
    state.meProfileId = null;
    state.mePhotoVersion = undefined;
    stopWatch();
    if (state.activeCount > 0) buildBaselineAndWatch();
    notify();
  }

  function getDebugState() {
    return state;
  }

  return {
    snapshot,
    subscribe,
    enqueueOrShowMatch,
    promoteQueued,
    continueOrShowNext,
    dismiss,
    retract,
    checkIncomingMatch,
    hasLikedMe,
    activate,
    deactivate,
    reset,
    getDebugState,
  };
}

let sharedStore = null;

function getSharedHeartMatchStore() {
  if (!sharedStore) {
    sharedStore = createHeartMatchStore({
      api: require('./api.js'),
      liveQuery: require('./live-query.js'),
      getOpenid: () => require('./session.js').openid(),
      heartProfileEvents: require('./heart-profile-events.js'),
    });
  }
  return sharedStore;
}

module.exports = { createHeartMatchStore, getSharedHeartMatchStore };
