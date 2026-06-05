const KEY = 'heartPendingMatch';

let localPending = null;

function getGlobalData() {
  if (typeof getApp !== 'function') return null;
  try {
    const app = getApp();
    return app && app.globalData ? app.globalData : null;
  } catch (e) {
    return null;
  }
}

function setPendingMatch(profile) {
  if (!profile || !profile.profileId) return null;
  const pending = Object.assign({}, profile);
  localPending = pending;
  const globalData = getGlobalData();
  if (globalData) globalData[KEY] = pending;
  return pending;
}

function consumePendingMatch() {
  const globalData = getGlobalData();
  const pending = (globalData && globalData[KEY]) || localPending;
  if (globalData) globalData[KEY] = null;
  localPending = null;
  return pending || null;
}

module.exports = {
  setPendingMatch,
  consumePendingMatch,
};
