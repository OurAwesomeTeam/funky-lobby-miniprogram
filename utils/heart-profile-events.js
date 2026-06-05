const KEY = 'heartProfileChangedVersion';

let localVersion = 0;

function getGlobalData() {
  if (typeof getApp !== 'function') return null;
  try {
    const app = getApp();
    return app && app.globalData ? app.globalData : null;
  } catch (e) {
    return null;
  }
}

function currentVersion() {
  const globalData = getGlobalData();
  return (globalData && globalData[KEY]) || localVersion || 0;
}

function markChanged() {
  const next = Math.max(Date.now(), currentVersion() + 1);
  localVersion = next;
  const globalData = getGlobalData();
  if (globalData) globalData[KEY] = next;
  return next;
}

module.exports = {
  currentVersion,
  markChanged,
};
