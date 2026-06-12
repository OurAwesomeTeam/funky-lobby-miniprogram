// Live Query seam:客户端实时数据订阅的唯一入口。
// 按 collection+canonical(where) 共享 channel(引用计数):首个订阅启动引擎 watch,
// 末次退订关闭;重试/退避/失败隔离收在 channel 内,被安全规则拒绝的查询
// 不会进入紧循环,也不影响其他 channel(realtime 连接由 SDK 全局共享)。
const cloud = require('./cloud.js');

const DEFAULT_DEBOUNCE_MS = 350;
const RETRY_BACKOFF_MS = [5000, 15000, 60000];
const MAX_CONSECUTIVE_FAILURES = 5;

let engineFn = null;
let timers = { setTimeout, clearTimeout };
let channels = new Map();
let uniqueKeySeq = 0;
let subscriberSeq = 0;

function getEngine() {
  if (!engineFn) engineFn = require('./realtime.js').startCollectionWatch;
  return engineFn;
}

// 稳定序列化:键按字典序;遇到无法可靠序列化的值(函数/symbol/undefined/
// 非朴素对象,如 db command)抛错,由调用方退化为唯一键(不去重但仍受管)。
function canonical(value) {
  const t = typeof value;
  if (value === null) return 'null';
  if (t === 'number' || t === 'boolean') return JSON.stringify(value);
  if (t === 'string') return JSON.stringify(value);
  if (t === 'undefined' || t === 'function' || t === 'symbol') {
    throw new Error('non-serializable');
  }
  if (Array.isArray(value)) {
    return '[' + value.map(canonical).join(',') + ']';
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error('non-serializable');
  }
  return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}

function channelKey(collection, hasWhere, where) {
  if (!hasWhere) return collection + '|<none>';
  try {
    return collection + '|' + canonical(where);
  } catch (e) {
    uniqueKeySeq += 1;
    return collection + '|#' + uniqueKeySeq;
  }
}

function closeEngine(channel) {
  const engine = channel.engine;
  channel.engine = null;
  if (engine && engine.close) {
    try { engine.close(); } catch (e) {}
  }
}

function clearRetry(channel) {
  if (channel.retryTimer) {
    timers.clearTimeout(channel.retryTimer);
    channel.retryTimer = null;
  }
}

function notify(fn, snapshot) {
  if (typeof fn !== 'function') return;
  try { fn(snapshot); } catch (e) {}
}

function fanOutReady(channel) {
  channel.ready = true;
  channel.status = 'live';
  channel.subscribers.forEach((sub) => {
    if (sub.readyNotified) return;
    sub.readyNotified = true;
    notify(sub.onReady, channel.lastSnapshot);
  });
}

function failChannel(channel, err) {
  clearRetry(channel);
  closeEngine(channel);
  channel.status = 'failed';
  channel.subscribers.forEach((sub) => {
    if (sub.errorNotified) return;
    sub.errorNotified = true;
    notify(sub.onError, err);
  });
}

function handleEngineError(channel, err) {
  if (channel.closed || channel.status === 'failed') return;
  // 引擎内部的轮询退化被拒后会按固定间隔反复报错;先关引擎再决定重试,
  // 保证不存在不经退避的重试循环。
  closeEngine(channel);
  channel.consecutiveFailures += 1;
  if (channel.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES && !channel.everHadSnapshot) {
    failChannel(channel, err);
    return;
  }
  channel.status = 'retrying';
  clearRetry(channel);
  const idx = Math.min(channel.consecutiveFailures - 1, RETRY_BACKOFF_MS.length - 1);
  channel.retryTimer = timers.setTimeout(() => {
    channel.retryTimer = null;
    startEngineForChannel(channel);
  }, RETRY_BACKOFF_MS[idx]);
}

function startEngineForChannel(channel) {
  if (channel.closed || channel.subscribers.size === 0) return;
  channel.status = 'starting';
  const engineOptions = {
    collection: channel.collection,
    debounceMs: channel.debounceMs,
    onChange(snapshot) {
      channel.changeCount += 1;
      channel.consecutiveFailures = 0;
      channel.everHadSnapshot = true;
      channel.lastSnapshot = snapshot;
      channel.subscribers.forEach((sub) => notify(sub.onChange, snapshot));
    },
    onRefresh(snapshot) {
      if (snapshot) channel.lastSnapshot = snapshot;
      channel.subscribers.forEach((sub) => notify(sub.onData, snapshot));
    },
    onReady(snapshot) {
      if (snapshot) channel.lastSnapshot = snapshot;
      fanOutReady(channel);
    },
    onError(err) {
      handleEngineError(channel, err);
    },
  };
  if (channel.hasWhere) engineOptions.where = channel.where;
  const engine = getEngine()(engineOptions);
  if (!engine) {
    handleEngineError(channel, new Error('live-query: engine unavailable'));
    return;
  }
  channel.engine = engine;
  if (channel.status === 'starting' && channel.ready) channel.status = 'live';
}

function removeChannel(channel) {
  channel.closed = true;
  clearRetry(channel);
  closeEngine(channel);
  channels.delete(channel.key);
}

function subscribe(options) {
  options = options || {};
  const collection = options.collection;
  if (!collection || !cloud.available()) return function unsubscribe() {};

  const hasWhere = Object.prototype.hasOwnProperty.call(options, 'where');
  const key = channelKey(collection, hasWhere, options.where);
  let channel = channels.get(key);
  if (!channel) {
    channel = {
      key,
      collection,
      hasWhere,
      where: options.where,
      debounceMs: Object.prototype.hasOwnProperty.call(options, 'debounceMs')
        ? Math.max(0, Number(options.debounceMs) || 0)
        : DEFAULT_DEBOUNCE_MS,
      subscribers: new Map(),
      status: 'idle',
      ready: false,
      closed: false,
      engine: null,
      retryTimer: null,
      lastSnapshot: null,
      changeCount: 0,
      consecutiveFailures: 0,
      everHadSnapshot: false,
    };
    channels.set(key, channel);
  }

  subscriberSeq += 1;
  const sub = {
    id: subscriberSeq,
    onData: options.onData,
    onChange: options.onChange,
    onReady: options.onReady,
    onError: options.onError,
    readyNotified: false,
    errorNotified: false,
  };
  channel.subscribers.set(sub.id, sub);

  if (channel.status === 'idle') {
    startEngineForChannel(channel);
  } else if (channel.status === 'failed') {
    // 新订阅 = 用户主动回到页面,视为有意重试,从头退避。
    channel.consecutiveFailures = 0;
    channel.status = 'idle';
    startEngineForChannel(channel);
  } else if (channel.ready) {
    Promise.resolve().then(() => {
      if (channel.subscribers.get(sub.id) !== sub || sub.readyNotified) return;
      sub.readyNotified = true;
      notify(sub.onReady, channel.lastSnapshot);
    });
  }
  if (options.immediate && channel.lastSnapshot) {
    const replay = channel.lastSnapshot;
    Promise.resolve().then(() => {
      if (channel.subscribers.get(sub.id) !== sub) return;
      notify(sub.onData, replay);
    });
  }

  let unsubscribed = false;
  return function unsubscribe() {
    if (unsubscribed) return;
    unsubscribed = true;
    channel.subscribers.delete(sub.id);
    if (channel.subscribers.size === 0) removeChannel(channel);
  };
}

function getChannelState(query) {
  query = query || {};
  const hasWhere = Object.prototype.hasOwnProperty.call(query, 'where');
  const key = channelKey(query.collection, hasWhere, query.where);
  const channel = channels.get(key);
  if (!channel) {
    return { status: 'idle', ready: false, subscriberCount: 0, changeCount: 0 };
  }
  return {
    status: channel.status,
    ready: channel.ready,
    subscriberCount: channel.subscribers.size,
    changeCount: channel.changeCount,
  };
}

function _setEngine(fn) {
  engineFn = fn || null;
}

function _setTimers(next) {
  timers = {
    setTimeout: (next && next.setTimeout) || setTimeout,
    clearTimeout: (next && next.clearTimeout) || clearTimeout,
  };
}

function _resetAll() {
  channels.forEach((channel) => removeChannel(channel));
  channels = new Map();
}

module.exports = {
  subscribe,
  getChannelState,
  _setEngine,
  _setTimers,
  _resetAll,
};
