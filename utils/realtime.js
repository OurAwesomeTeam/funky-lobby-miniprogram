const cloud = require('./cloud.js');

function startCollectionWatch(options) {
  options = options || {};
  const collection = options.collection;
  const onRefresh = options.onRefresh;
  if (!collection || typeof onRefresh !== 'function' || !cloud.available()) return null;

  const debounceMs = Math.max(0, Number(options.debounceMs) || 0);
  let watcher = null;
  let refreshTimer = null;
  let readyTimer = null;
  let ready = false;
  let closed = false;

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

  try {
    const db = cloud.db();
    const col = db.collection(collection);
    const query = Object.prototype.hasOwnProperty.call(options, 'where')
      ? col.where(options.where || {})
      : col;
    if (!query || !query.watch) return null;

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
        if (options.onError) options.onError(err);
        close();
      },
    });
    readyTimer = setTimeout(() => {
      markReady(null);
    }, Math.max(0, Number(options.readyTimeoutMs) || 1000));
  } catch (e) {
    if (options.onError) options.onError(e);
    close();
    return null;
  }

  return {
    close,
    isReady() { return ready; },
  };
}

module.exports = { startCollectionWatch };
