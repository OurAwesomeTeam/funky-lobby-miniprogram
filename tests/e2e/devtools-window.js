const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// 把 e2e 的「微信开发者工具」窗口移到一块空的专用显示器(WechatDevMonitor),让模拟器全程不被遮挡 →
// miniProgram.screenshot() 截图稳定(否则 DevTools 被最小化/遮蔽会截图超时 / Connection closed)。
//   snapshot:launch 前记录现有窗口(用于识别 e2e 新开的那个,绝不动你别的项目的窗口)
//   move-out:launch 后把"新出现的"窗口移到专屏  ·  move-back:结束后把它还原回原位置
// 实现:跨平台的 Python 脚本 tools/e2e-devtools-window.py(pywinctl,macOS/Windows 通用),
// 取代旧的 Hammerspoon 脚本。没装依赖 / 没有名为 WechatDevMonitor 的显示器时静默跳过,不影响测试;
// 用 E2E_DEVTOOLS_MONITOR=0 显式禁用。macOS 上移动别的 App 窗口需给运行测试的终端开「辅助功能」权限。
const DEVTOOLS_WINDOW_SCRIPT = path.resolve(__dirname, '../../tools/e2e-devtools-window.py');

function venvPython(repoRoot) {
  return process.platform === 'win32'
    ? path.join(repoRoot, 'tools/.venv/Scripts/python.exe')
    : path.join(repoRoot, 'tools/.venv/bin/python');
}

function devtoolsPython() {
  if (process.env.E2E_DEVTOOLS_PYTHON) return process.env.E2E_DEVTOOLS_PYTHON;
  // 优先用项目本地虚拟环境(见 tools/requirements-e2e.txt);在 git worktree 里本地
  // tools/.venv 通常不存在(venv 不入库),退而找主 checkout 的 venv(经 git common dir
  // 定位主仓根);都没有才退回系统 python3。
  const candidates = [venvPython(path.resolve(__dirname, '../..'))];
  try {
    const commonDir = execSync('git rev-parse --git-common-dir', {
      cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    candidates.push(venvPython(path.dirname(path.resolve(__dirname, commonDir))));
  } catch (e) {}
  const found = candidates.find((p) => fs.existsSync(p));
  return found || (process.platform === 'win32' ? 'python' : 'python3');
}

function devtoolsWindow(cmd) {
  if (process.env.E2E_DEVTOOLS_MONITOR === '0') return;
  try {
    // stderr 透传:脚本每次调用只打 1-2 行 [funky-e2e] 日志,留着便于诊断
    // 「窗口没移出去/没移回来」这类静默问题(失败本身仍不影响测试)。
    // IDE 刚启动时枚举窗口(System Events)可能远超 8s,超时会让 move-out 静默失效。
    execFileSync(devtoolsPython(), [DEVTOOLS_WINDOW_SCRIPT, cmd], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 30000 });
  } catch (e) {}
}

module.exports = { devtoolsWindow };
