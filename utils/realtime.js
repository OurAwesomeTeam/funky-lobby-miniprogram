// live-query.js 的每 channel 引擎:单条 watch 的建立、防抖、ready 超时与轮询退化。
// 页面不要直接调这里 —— 订阅一律走 utils/live-query.js(见 CONTEXT.md「Live Query seam」)。
const cloud = require('./cloud.js');

const DEFAULT_POLL_MS = 1000;
const DEFAULT_MAX_POLL_MS = 10000;
const DEFAULT_POLL_BACKOFF_FACTOR = 2;

function startCollectionWatch(options) {
  options = options || {};
  const collection = options.collection;
  const onRefresh = options.onRefresh;
  if (!collection || typeof onRefresh !== 'function' || !cloud.available()) return null;

  const debounceMs = Math.max(0, Number(options.debounceMs) || 0);
  const initialPollMs = Math.max(1, Number(options.pollMs) || DEFAULT_POLL_MS);
  const maxPollMs = Math.max(initialPollMs, Number(options.maxPollMs) || DEFAULT_MAX_POLL_MS);
  const pollBackoffFactor = Math.max(1, Number(options.pollBackoffFactor) || DEFAULT_POLL_BACKOFF_FACTOR);
  let watcher = null;
  let pollTimer = null;
  let refreshTimer = null;
  let readyTimer = null;
  let ready = false;
  let closed = false;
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

  const close = () => {
    closed = true;
    if (readyTimer) {
      clearTimeout(readyTimer);
      readyTimer = null;
    }
    if (refreshTimer) {
      clearTimeout(refreshTimer);
      refreshTimer = null;
    }
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    if (watcher && watcher.close) {
      try {
        watcher.close();
      } catch (e) {}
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

  const startPolling = (query) => {
    if (!query || typeof query.get !== 'function') return null;
    let currentPollMs = initialPollMs;
    let polling = false;
    const schedulePoll = (delay) => {
      if (closed || pollTimer) return;
      pollTimer = setTimeout(poll, delay);
    };
    const poll = () => {
      pollTimer = null;
      if (closed || polling) return;
      polling = true;
      Promise.resolve(query.get()).then((snapshot) => {
        if (closed) return;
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
        if (!changed) {
          if (!ready) markReady(snapshot);
          currentPollMs = Math.min(maxPollMs, Math.ceil(currentPollMs * pollBackoffFactor));
          return;
        }
      }).catch((err) => {
        if (options.onError) options.onError(err);
      }).then(() => {
        polling = false;
        schedulePoll(currentPollMs);
      });
    };
    schedulePoll(0);
    return {
      close,
      isReady() { return ready; },
    };
  };

  try {
    const db = cloud.db();
    const col = db.collection(collection);
    const query = Object.prototype.hasOwnProperty.call(options, 'where')
      ? col.where(options.where || {})
      : col;
    if (!query) return null;

    if (query.watch) {
      watcher = query.watch({
        onChange(snapshot) {
          if (options.onChange) options.onChange(snapshot);
          if (!ready) {
            markReady(snapshot);
            return;
          }
          scheduleRefresh(snapshot);
        },
        onError(err) {
          if (readyTimer) {
            clearTimeout(readyTimer);
            readyTimer = null;
          }
          if (watcher && watcher.close) {
            try {
              watcher.close();
            } catch (e) {}
          }
          watcher = null;
          if (startPolling(query)) return;
          if (options.onError) options.onError(err);
          close();
        },
      });
      if (watcher) {
        readyTimer = setTimeout(() => {
          markReady(null);
        }, Math.max(0, Number(options.readyTimeoutMs) || 1000));
        return {
          close,
          isReady() { return ready; },
        };
      }
    }

    const pollingWatcher = startPolling(query);
    if (pollingWatcher) return pollingWatcher;
  } catch (e) {
    if (options.onError) options.onError(e);
  }

  close();
  return null;
}

module.exports = { startCollectionWatch };
