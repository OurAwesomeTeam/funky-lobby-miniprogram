// 心动模块首屏数据预取:小程序启动、openid 就绪后立刻并行拉取划卡与点赞两个
// tab 的首屏数据,写入它们各自既有的 stale-while-revalidate 缓存——划卡候选写
// heart-browse-cache,点赞关系(收到点赞 / 我的 Match / 赞过谁)写共享的
// heart-relations-store。用户随后切到心动模块时,各自的加载路径先用缓存同步
// 渲染、再后台刷新,不必等首次进入才发起第一次网络往返。
//
// 只读、尽力而为:任一项失败都静默(各 tab 自身的加载路径仍会照常重试),不抛错、
// 不阻塞启动。这里只做一次性的数据拉取与写缓存,不建立 realtime watch——watch 仍
// 由用户真正激活视图时各自的 session / store 按引用计数建立。
//
// 工厂可注入 adapter(api / browseCache / relationsStore / getOpenid)供单测,
// 生产经 prefetchHeartData() 取共享实现。
const DEFAULT_DECK_LIMIT = 30; // 与 heart-lobby-session 的 deck 上限一致

function createHeartPrefetch(adapter) {
  adapter = adapter || {};
  const api = adapter.api || require('./api.js');
  const browseCache = adapter.browseCache || require('./heart-browse-cache.js');
  const relationsStore = adapter.relationsStore
    || require('./heart-relations-store.js').getSharedHeartRelationsStore();
  const getOpenid = adapter.getOpenid || (() => require('./session.js').openid());
  const deckLimit = adapter.deckLimit || DEFAULT_DECK_LIMIT;

  // 划卡候选:拉一份写入共享候选缓存,session.load() 首次进入即命中、同步渲染。
  // 写缓存时按当前 openid 取键(与 heart-lobby-session.load 一致)。
  function prefetchDeck() {
    const browse = api.browseHeartProfiles || (() => Promise.resolve([]));
    return Promise.resolve(browse(deckLimit))
      .then((list) => { browseCache.write(getOpenid(), list || []); })
      .catch(() => {});
  }

  // 点赞关系:经共享 store 的标准入口 load() 填充 snapshot,heart-mine 可见时
  // attached 即用 snapshot 同步渲染。load() 内部各接口已自带回退,不会 reject。
  function prefetchRelations() {
    const load = relationsStore.load || (() => Promise.resolve(false));
    return Promise.resolve(load()).catch(() => {});
  }

  // openid 未就绪时整体跳过:两份缓存都按 openid 隔离,身份未定时拉了也写不进
  // 正确的键。app 在 whoami 解析出 openid 后才调用,正常不会命中这一支。
  function prefetch() {
    if (!getOpenid()) return Promise.resolve(false);
    return Promise.all([prefetchDeck(), prefetchRelations()]).then(() => true);
  }

  return { prefetch };
}

let shared = null;

function prefetchHeartData() {
  if (!shared) shared = createHeartPrefetch();
  return shared.prefetch();
}

module.exports = { createHeartPrefetch, prefetchHeartData };
