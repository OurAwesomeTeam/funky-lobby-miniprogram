const cloud = require('./cloud.js');

function startCollectionWatch(options) {
  options = options || {};
  const collection = options.collection;
  const onRefresh = options.onRefresh;
  if (!collection || typeof onRefresh !== 'function' || !cloud.available()) return null;

  const debounceMs = Math.max(0, Number(options.debounceMs) || 0);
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
      clearInterval(pollTimer);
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
    const pollMs = Math.max(50, Number(options.pollMs) || 1000);
    const poll = () => {
      Promise.resolve(query.get()).then((snapshot) => {
        if (closed) return;
        const signature = snapshotSignature(snapshot);
        const changed = lastPollSignature === null || signature !== lastPollSignature;
        lastPollSignature = signature;
        if (!changed) {
          if (!ready) markReady(snapshot);
          return;
        }
        if (options.onChange) options.onChange(snapshot);
        if (!ready) markReady(snapshot);
        else scheduleRefresh(snapshot);
      }).catch((err) => {
        if (options.onError) options.onError(err);
      });
    };
    poll();
    pollTimer = setInterval(poll, pollMs);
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
