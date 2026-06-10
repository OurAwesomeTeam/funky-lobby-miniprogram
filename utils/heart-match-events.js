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

// origin: 触发本次 Match 的来源页(空 = 划卡牌组;'discover' | 'match' | 'profile'
// 对应心动子导航的三个非划卡页)。心动 Lobby 的庆祝弹层据此决定次按钮语义:
// 划卡触发 → "继续划动";非划卡页触发 → "返回上一页"(回到来源页)。
function setPendingMatch(profile, origin) {
  if (!profile || !profile.profileId) return null;
  const pending = { profile: Object.assign({}, profile), origin: origin || '' };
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
  if (!pending) return null;
  // 兼容旧形态(直接存 profile)
  if (!pending.profile) return { profile: pending, origin: '' };
  return pending;
}

module.exports = {
  setPendingMatch,
  consumePendingMatch,
};
