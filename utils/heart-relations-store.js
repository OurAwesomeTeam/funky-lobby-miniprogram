// 心动关系域(收到点赞 / 我的 Match / 赞过谁)客户端数据 seam,与活动域
// events-store 同一模式:工厂接收可注入 adapter(api / liveQuery / getOpenid),
// 生产代码经 getSharedHeartRelationsStore() 取共享单例,单测注入假实现。
// 消费方(heart-mine 结果视图)经 subscribe 收变更通知,可见时先用 snapshot
// 缓存同步渲染,store 后台重拉(stale-while-revalidate)。
//
// 行为约定:
// - 三个接口各自 catch 到默认值(与抽取前 heart-mine 的行为一致,结果视图
//   没有错误横幅);matchCount 一律由 matches 长度派生,不采用 receivedCount
//   响应里的同名字段,保证数字与列表一致。
// - attitudes 订阅只监听"指向我的来赞"(toOpenid == 我):自定义读规则可证明
//   覆盖,与 heart-lobby-session 的被动 Match 推送同一条件。对方点赞/回赞/
//   取消都会触发重拉;本人的动作不经订阅,由动作方调 removeLiked/removeMatch
//   就地改缓存,下一次 activate 重拉校正。openid 未就绪时跳过订阅,下一次
//   activate/load 再试。
// - 按 openid 隔离:load 时发现身份变了,先清空上一个身份的缓存再拉,在途
//   请求的结果按代(generation)作废。
function createHeartRelationsStore(adapter) {
  adapter = adapter || {};
  const api = adapter.api || {};
  const liveQuery = adapter.liveQuery || {};
  const getOpenid = adapter.getOpenid || (() => null);
  const watchRefreshMs = adapter.watchRefreshMs || 350;

  const EMPTY_STATS = { receivedLikeCount: 0, matchCount: 0 };

  const state = {
    loaded: false,
    loading: false,
    reloadAfterCurrentLoad: false,
    generation: 0,
    openid: null,
    stats: Object.assign({}, EMPTY_STATS),
    matches: [],
    liked: [],
    activeCount: 0,
    unsubscribeWatch: null,
    watchOpenid: null,
    subscribers: [],
  };

  function snapshot() {
    return {
      loaded: state.loaded,
      stats: state.stats,
      matches: state.matches,
      liked: state.liked,
    };
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    state.subscribers.push(fn);
    return () => {
      const index = state.subscribers.indexOf(fn);
      if (index !== -1) state.subscribers.splice(index, 1);
    };
  }

  function notify() {
    const snap = snapshot();
    state.subscribers.slice().forEach((fn) => fn(snap));
  }

  function clearLists() {
    state.loaded = false;
    state.stats = Object.assign({}, EMPTY_STATS);
    state.matches = [];
    state.liked = [];
  }

  function profileKey(item) {
    return String((item && (item.profileId || item.id || item._id)) || '');
  }

  function load() {
    const openid = getOpenid();
    if (state.openid !== openid) {
      // 身份变化:上一个身份的缓存立刻作废并通知消费方清屏,在途请求按代丢弃。
      // 首次 load 把 openid 从 null 同步到真实值不算变化(没有旧缓存可作废)。
      state.generation += 1;
      state.openid = openid;
      if (state.loaded) {
        clearLists();
        notify();
      }
      // watch 跟随身份:订阅时的 openid 与当前不一致(含此前缺 openid 没订上)
      // 则重订;正常首次加载时 activate 已用同一 openid 订好,不重复。
      if (state.activeCount > 0 && state.watchOpenid !== openid) {
        stopWatch();
        startWatch();
      }
    }
    if (state.loading) {
      state.reloadAfterCurrentLoad = true;
      return Promise.resolve(false);
    }
    state.loading = true;
    const generation = state.generation;
    const receivedCount = api.heartReceivedCount || (() => Promise.resolve(EMPTY_STATS));
    const myMatches = api.myMatches || (() => Promise.resolve([]));
    const myLikes = api.myLikes || (() => Promise.resolve([]));
    return Promise.all([
      Promise.resolve(receivedCount()).catch(() => Object.assign({}, EMPTY_STATS)),
      Promise.resolve(myMatches()).catch(() => []),
      Promise.resolve(myLikes()).catch(() => []),
    ]).then(([stats, matches, liked]) => {
      if (generation !== state.generation) return false;
      state.matches = matches || [];
      state.liked = liked || [];
      state.stats = Object.assign({}, EMPTY_STATS, stats || {}, { matchCount: state.matches.length });
      state.loaded = true;
      notify();
      return true;
    }).then((result) => {
      state.loading = false;
      if (state.reloadAfterCurrentLoad) {
        state.reloadAfterCurrentLoad = false;
        if (state.activeCount > 0) load();
      }
      return result;
    });
  }

  // 本人动作的就地缓存更新:取消点赞(撤回未回应的赞)/取消配对,所有订阅方
  // 立即重渲染,不等下一次网络往返。服务端为准的校正发生在下一次 load。
  function removeLiked(profileId) {
    const key = String(profileId || '');
    if (!key) return;
    const next = state.liked.filter((item) => profileKey(item) !== key);
    if (next.length === state.liked.length) return;
    state.liked = next;
    notify();
  }

  function removeMatch(profileId) {
    const key = String(profileId || '');
    if (!key) return;
    const next = state.matches.filter((item) => profileKey(item) !== key);
    if (next.length === state.matches.length) return;
    state.matches = next;
    state.stats = Object.assign({}, state.stats, { matchCount: next.length });
    notify();
  }

  // 订阅经 live-query seam:channel 共享、重试/退避、失败隔离都在那一层,
  // 这里只负责"推送即重拉"。
  function startWatch() {
    if (state.unsubscribeWatch) return;
    const openid = getOpenid();
    if (!openid) return;
    const subscribeLive = liveQuery.subscribe || (() => null);
    state.watchOpenid = openid;
    state.unsubscribeWatch = subscribeLive({
      collection: 'attitudes',
      where: { toOpenid: openid, attitude: 'like' },
      debounceMs: watchRefreshMs,
      onData: () => {
        if (state.activeCount > 0) load();
      },
    }) || null;
  }

  function stopWatch() {
    if (typeof state.unsubscribeWatch === 'function') state.unsubscribeWatch();
    state.unsubscribeWatch = null;
    state.watchOpenid = null;
  }

  // 消费方可见时 activate、隐藏时 deactivate,引用计数维持 watch 的生命周期。
  // 每次 activate 都触发一次重拉(stale-while-revalidate 的 revalidate 半边)。
  function activate() {
    state.activeCount += 1;
    startWatch();
    load();
  }

  function deactivate() {
    if (state.activeCount > 0) state.activeCount -= 1;
    if (!state.activeCount) stopWatch();
  }

  // 删除心动资料(服务端连带清关系)后清空缓存,不让下一次打开闪现旧列表。
  function reset() {
    state.generation += 1;
    clearLists();
    state.reloadAfterCurrentLoad = false;
    notify();
  }

  function getDebugState() {
    return state;
  }

  return {
    snapshot, subscribe, load, removeLiked, removeMatch,
    activate, deactivate, reset, getDebugState,
  };
}

let sharedStore = null;

function getSharedHeartRelationsStore() {
  if (!sharedStore) {
    sharedStore = createHeartRelationsStore({
      api: require('./api.js'),
      liveQuery: require('./live-query.js'),
      getOpenid: () => require('./session.js').openid(),
    });
  }
  return sharedStore;
}

module.exports = { createHeartRelationsStore, getSharedHeartRelationsStore };
