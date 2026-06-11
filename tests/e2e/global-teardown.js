const { connect } = require('./harness');
const { devtoolsWindow } = require('./devtools-window');
const { readState, clearState } = require('./state');
const { releaseIdeLock } = require('./ide-lock');

module.exports = async function globalTeardown() {
  let miniProgram = null;
  try {
    const state = readState();
    miniProgram = await connect(state.wsEndpoint);
    await miniProgram.close();       // App.exit → Tool.close,与旧 run.js finally 等价
  } catch (e) {
    console.warn('[e2e teardown] 关闭 DevTools 失败(可能已被手动关闭):', e && e.message);
  } finally {
    // close() 中途抛错(如 Tool.close 在 IDE 关闭过程中断连)会跳过它内部的 disconnect,
    // 留下的 ws 句柄会让 jest 主进程永不退出 —— 这里兜底断开。
    try { if (miniProgram) miniProgram.disconnect(); } catch (e) {}
  }
  try {
    devtoolsWindow('move-back');     // e2e 结束:把 DevTools 窗口还原回原位置
    clearState();
  } finally {
    releaseIdeLock();                // 机器级 IDE 互斥锁(setup 中拿的)必须释放
  }
};
