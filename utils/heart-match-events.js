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

// "刚发生的 Match"的导航上下文(不是通知机制本身):Match 通知统一由心动会话的
// checkIncomingMatch(互相列表新增成员)触发;本模块只在跨页跳转时携带两件事 ——
//   profileId: 刚成立互相关系的对方资料 id(让会话首跑基线不吞掉这条新 Match)
//   origin:    触发来源页(空 = 划卡;'discover' | 'match' | 'profile' 对应
//              心动子导航的非划卡页 → 弹层次按钮变"返回上一页"回到来源)
function setPendingMatch(context) {
  if (!context || !context.profileId) return null;
  const pending = { profileId: String(context.profileId), origin: context.origin || '' };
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
