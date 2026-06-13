// live-query.js 的每 channel 引擎:单条 watch 的建立、防抖、ready 超时、轮询退化,
// 以及断连后的自动重建。页面不要直接调这里 —— 订阅一律走 utils/live-query.js
// (见 CONTEXT.md「Live Query seam」)。
//
// 连接生命周期:优先用实时 watch;watch 报错(断连/失败)时,立刻起一个轮询做
// 数据桥(保持新鲜),同时按退避不断尝试重建 watch;新 watch 一旦交付首帧快照,
// 就撤掉轮询桥、回到秒级推送。只有连轮询也失败才把 onError 上抛给 channel 层。
const cloud = require('./cloud.js');

const DEFAULT_POLL_MS = 1000;
const DEFAULT_MAX_POLL_MS = 10000;
const DEFAULT_POLL_BACKOFF_FACTOR = 2;
const DEFAULT_RECONNECT_BACKOFF_MS = [5000, 15000, 60000];

function startCollectionWatch(options) {
  options = options || {};
  const collection = options.collection;
  const onRefresh = options.onRefresh;
  if (!collection || typeof onRefresh !== 'function' || !cloud.available()) return null;

  const debounceMs = Math.max(0, Number(options.debounceMs) || 0);
  const initialPollMs = Math.max(1, Number(options.pollMs) || DEFAULT_POLL_MS);
  const maxPollMs = Math.max(initialPollMs, Number(options.maxPollMs) || DEFAULT_MAX_POLL_MS);
  const pollBackoffFactor = Math.max(1, Number(options.pollBackoffFactor) || DEFAULT_POLL_BACKOFF_FACTOR);
  const reconnectBackoff = Array.isArray(options.reconnectMs) && options.reconnectMs.length
    ? options.reconnectMs.map((v) => Math.max(0, Number(v) || 0))
    : (options.reconnectMs ? [Math.max(0, Number(options.reconnectMs) || 0)] : DEFAULT_RECONNECT_BACKOFF_MS);

  let watcher = null;       // 当前活的实时 watcher(无则为 null)
  let pollStop = null;      // 轮询桥的停止函数(无则未在轮询)
  let refreshTimer = null;
  let readyTimer = null;
  let reconnectTimer = null;
  let ready = false;
  let closed = false;
  let watchFailures = 0;    // 连续 watch 失败次数,决定重建退避档位
  let lastPollSignature = null;

  const markReady = (snapshot) => {
    if (ready || closed) return;
    ready = true;
    if (readyTimer) {
      clearTimeout(readyTimer);
      readyTimer = null;
    }
    if (options.onReady) options.onReady(snapshot);
  };

  const stopPolling = () => {
    if (pollStop) {
      try { pollStop(); } catch (e) {}
      pollStop = null;
    }
  };

  const close = () => {
    closed = true;
    if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
    if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    stopPolling();
    if (watcher && watcher.close) {
      try { watcher.close(); } catch (e) {}
    }
    watcher = null;
  };

  const scheduleRefresh = (snapshot) => {
    if (refreshTimer || closed) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      if (closed) return;
      onRefresh(snapshot);
    }, debounceMs);
  };

  const snapshotSignature = (snapshot) => {
    const docs = (snapshot && snapshot.data) || [];
    return JSON.stringify(docs.slice().sort((a, b) => {
      const aId = String((a && (a._id || a.id)) || '');
      const bId = String((b && (b._id || b.id)) || '');
      return aId < bId ? -1 : (aId > bId ? 1 : 0);
    }));
  };

  // 轮询桥:可独立停止(不牵动整个引擎),返回 stop()。
  function startPolling(query) {
    if (!query || typeof query.get !== 'function') return null;
    let stopped = false;
    let pollTimer = null;
    let currentPollMs = initialPollMs;
    let polling = false;
    const schedulePoll = (delay) => {
      if (stopped || closed || pollTimer) return;
      pollTimer = setTimeout(poll, delay);
    };
    const poll = () => {
      pollTimer = null;
      if (stopped || closed || polling) return;
      polling = true;
      Promise.resolve(query.get()).then((snapshot) => {
        if (stopped || closed) return;
        const signature = snapshotSignature(snapshot);
        const firstPoll = lastPollSignature === null;
        const changed = !firstPoll && signature !== lastPollSignature;
        lastPollSignature = signature;
        if (firstPoll) {
          if (options.onChange) options.onChange(snapshot);
          if (!ready) markReady(snapshot);
          currentPollMs = initialPollMs;
          return;
        }
        if (changed) {
          if (options.onChange) options.onChange(snapshot);
          if (!ready) markReady(snapshot);
          else scheduleRefresh(snapshot);
          currentPollMs = initialPollMs;
          return;
        }
        if (!ready) markReady(snapshot);
        currentPollMs = Math.min(maxPollMs, Math.ceil(currentPollMs * pollBackoffFactor));
      }).catch((err) => {
        // 轮询也失败(如查询被拒)才上抛给 channel 层做退避/失败隔离。
        if (options.onError) options.onError(err);
      }).then(() => {
        polling = false;
        schedulePoll(currentPollMs);
      });
    };
    schedulePoll(0);
    return function stop() {
      stopped = true;
      if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    };
  }

  function ensurePolling(query) {
    if (pollStop || closed) return;
    pollStop = startPolling(query);
  }

  function scheduleReconnect(query) {
    if (reconnectTimer || closed) return;
    const idx = Math.min(Math.max(0, watchFailures - 1), reconnectBackoff.length - 1);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (closed) return;
      connectWatch(query, false);
    }, reconnectBackoff[idx]);
  }

  // 建立(或重建)实时 watch。first=true 时安排 ready 超时;失败/断连时桥接轮询
  // 并安排重建。
  function connectWatch(query, first) {
    if (closed) return;
    let localWatcher = null;
    try {
      localWatcher = query.watch({
        onChange(snapshot) {
          if (closed) return;
          // watch 交付快照 = 实时通道活着:清零失败计数、撤掉轮询桥。
          watchFailures = 0;
          stopPolling();
          watcher = localWatcher;
          if (options.onChange) options.onChange(snapshot);
          if (!ready) markReady(snapshot);
          else scheduleRefresh(snapshot);
        },
        onError(err) {
          if (closed) return;
          if (localWatcher && localWatcher.close) {
            try { localWatcher.close(); } catch (e) {}
          }
          if (watcher === localWatcher) watcher = null;
          watchFailures += 1;
          ensurePolling(query);     // 桥接:断连期间数据照刷
          scheduleReconnect(query); // 退避重建 watch
        },
      });
    } catch (e) {
      localWatcher = null;
    }
    if (localWatcher) {
      watcher = localWatcher;
      if (first && !ready) {
        readyTimer = setTimeout(() => { markReady(null); }, Math.max(0, Number(options.readyTimeoutMs) || 1000));
      }
      return;
    }
    // watch() 返回空/抛错:桥接轮询并继续尝试重建。
    watchFailures += 1;
    ensurePolling(query);
    scheduleReconnect(query);
  }

  try {
    const db = cloud.db();
    const col = db.collection(collection);
    const query = Object.prototype.hasOwnProperty.call(options, 'where')
      ? col.where(options.where || {})
      : col;
    if (!query) return null;

    const handle = { close, isReady() { return ready; } };

    if (query.watch) {
      connectWatch(query, true);
      return handle;
    }
    // SDK 无 watch 能力:只能轮询(无 watch 可重建)。
    if (typeof query.get === 'function') {
      ensurePolling(query);
      return handle;
    }
  } catch (e) {
    if (options.onError) options.onError(e);
  }

  close();
  return null;
}

module.exports = { startCollectionWatch };
