// 活动域客户端数据 seam,与心动域 heart-lobby-session 同一模式:工厂接收可注入的
// adapter(api / auth / liveQuery),生产代码经 getSharedEventsStore() 取共享单例,
// 单测注入假实现。与划卡 session 的差异:活动数据有多个消费方(发现页、我的活动页、
// 个人主页统计),所以缓存放在这个共享 store 里,消费方经 subscribe 收变更通知,
// 各自从 snapshot 派生自己的视图。
//
// 行为约定:
// - 缓存 + stale-while-revalidate:消费方 activate 时先用 snapshot 里的缓存同步渲染,
//   store 同时在后台重拉;只有从未加载成功过(loaded=false)才需要显示 loading。
// - events 集合订阅(status=published,只为感知新增/变更的上架活动;遗留 completed
//   文档不会再变,无需监听)推送变化即重拉,订阅经 live-query seam,
//   重试/退避/失败隔离都收在那里;订阅只在有活跃消费方(引用计数>0)时保持。
// - favIds 由 favoriteEvents 文档派生:收藏列表里指向已删除活动的 id 本来就打不上
//   标记,省掉一次 favoriteList 调用。
// - 收藏切换走 markFavorite 就地改缓存并通知所有消费方,不等下一次网络往返。
function errorText(e) {
  return (e && (e.msg || e.errMsg || e.message)) || '加载失败';
}

function eventKey(e) {
  return String((e && (e.id !== undefined ? e.id : e._id)) || '');
}

function createEventsStore(adapter) {
  adapter = adapter || {};
  const api = adapter.api || {};
  // ADR 0001: identity is the OpenID and always present, so "my events" /
  // favorites always load. The auth seam is kept only so unit tests can simulate
  // an anonymous adapter; production (getSharedEventsStore) injects none and so
  // defaults to logged-in.
  const auth = adapter.auth || { isLoggedIn: () => true };
  const liveQuery = adapter.liveQuery || {};

  const state = {
    loaded: false,
    loading: false,
    reloadAfterCurrentLoad: false,
    loadError: false,
    loadErrorMsg: '',
    events: [],
    mine: [],
    favEvents: [],
    favIds: [],
    venue: null,
    // reset()(退出登录)使在途请求的结果作废:load 开始时记下代,结果回来时
    // 代已变就丢弃,避免上一个身份的数据写回缓存。
    generation: 0,
    activeCount: 0,
    unsubscribeWatch: null,
    subscribers: [],
  };

  function snapshot() {
    return {
      loaded: state.loaded,
      loadError: state.loadError,
      loadErrorMsg: state.loadErrorMsg,
      events: state.events,
      mine: state.mine,
      favEvents: state.favEvents,
      favIds: state.favIds,
      venue: state.venue,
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

  function load() {
    if (state.loading) {
      state.reloadAfterCurrentLoad = true;
      return Promise.resolve(false);
    }
    state.loading = true;
    const generation = state.generation;
    const loggedIn = !!(auth.isLoggedIn && auth.isLoggedIn());
    const listEvents = api.listEvents || (() => Promise.resolve([]));
    const listMyEvents = (loggedIn && api.listMyEvents) || (() => Promise.resolve([]));
    const listFavoriteEvents = (loggedIn && api.listFavoriteEvents) || (() => Promise.resolve([]));
    const getVenueSettings = api.getVenueSettings || (() => Promise.resolve(null));
    return Promise.all([
      // 服务端返回全部非草稿(含遗留 completed,ADR 0003);过去/未来分桶由消费方按日期推导。
      Promise.resolve(listEvents()),
      Promise.resolve(listMyEvents()).catch(() => []),
      Promise.resolve(listFavoriteEvents()).catch(() => []),
      Promise.resolve(getVenueSettings()).catch(() => null),
    ]).then(([events, mine, favEvents, venue]) => {
      if (generation !== state.generation) return false;
      state.events = events || [];
      state.mine = mine || [];
      state.favEvents = favEvents || [];
      state.favIds = state.favEvents.map(eventKey);
      if (venue) state.venue = venue;
      state.loaded = true;
      state.loadError = false;
      state.loadErrorMsg = '';
      notify();
      return true;
    }).catch((error) => {
      if (generation !== state.generation) return false;
      // mine/favs/venue 单独 catch 过,走到这里只能是活动列表失败。
      state.loadError = true;
      state.loadErrorMsg = errorText(error);
      notify();
      return false;
    }).then((result) => {
      state.loading = false;
      if (state.reloadAfterCurrentLoad) {
        state.reloadAfterCurrentLoad = false;
        if (state.activeCount > 0) load();
      }
      return result;
    });
  }

  // 收藏切换的就地缓存更新:favIds/favEvents 同步改,所有订阅方立即重渲染;
  // 文档本体从 events/mine 缓存里复制(收藏动作必然发生在一张已渲染的卡上)。
  function markFavorite(id, isFav) {
    const key = String(id);
    if (!key) return;
    const has = state.favIds.indexOf(key) !== -1;
    if (!!isFav === has) return;
    if (isFav) {
      state.favIds = state.favIds.concat([key]);
      const doc = state.events.find((e) => eventKey(e) === key)
        || state.mine.find((e) => eventKey(e) === key);
      if (doc) state.favEvents = state.favEvents.concat([Object.assign({}, doc, { isFav: true })]);
    } else {
      state.favIds = state.favIds.filter((k) => k !== key);
      state.favEvents = state.favEvents.filter((e) => eventKey(e) !== key);
    }
    notify();
  }

  // 订阅经 live-query seam:channel 共享、重试/退避、失败隔离都在那一层,
  // 这里只负责"推送即重拉"。
  function startWatch() {
    if (state.unsubscribeWatch) return;
    const subscribeLive = liveQuery.subscribe || (() => null);
    state.unsubscribeWatch = subscribeLive({
      collection: 'events',
      where: { status: 'published' },
      onData: () => {
        if (state.activeCount > 0) load();
      },
    });
  }

  function stopWatch() {
    if (typeof state.unsubscribeWatch === 'function') state.unsubscribeWatch();
    state.unsubscribeWatch = null;
  }

  // 消费方可见时 activate、隐藏时 deactivate,引用计数维持 watch 的生命周期。
  // 每次 activate 都触发一次重拉(已有缓存时消费方先用缓存渲染,这次重拉即
  // stale-while-revalidate 的 revalidate 半边)。
  function activate() {
    state.activeCount += 1;
    startWatch();
    load();
  }

  function deactivate() {
    if (state.activeCount > 0) state.activeCount -= 1;
    if (!state.activeCount) stopWatch();
  }

  // 退出登录时清空缓存,下个身份不会看到上一个身份的报名/收藏。
  function reset() {
    state.generation += 1;
    state.loaded = false;
    state.loadError = false;
    state.loadErrorMsg = '';
    state.events = [];
    state.mine = [];
    state.favEvents = [];
    state.favIds = [];
    state.venue = null;
    state.reloadAfterCurrentLoad = false;
    notify();
  }

  function getDebugState() {
    return state;
  }

  return { snapshot, subscribe, load, markFavorite, activate, deactivate, reset, getDebugState };
}

let sharedStore = null;

function getSharedEventsStore() {
  if (!sharedStore) {
    sharedStore = createEventsStore({
      api: require('./api.js'),
      liveQuery: require('./live-query.js'),
    });
  }
  return sharedStore;
}

module.exports = { createEventsStore, getSharedEventsStore };
