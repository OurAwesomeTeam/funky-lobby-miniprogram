const fs = require('fs');
const path = require('path');

// globalSetup 与各 spec worker / globalTeardown 跑在不同进程里,无法直接共享
// automator 连接对象;靠这个状态文件传递 DevTools 自动化端口(jest-puppeteer 同款模式)。
const STATE_FILE = path.resolve(__dirname, '../../.e2e-tmp/automator-state.json');

function writeState(state) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function readState() {
  if (!fs.existsSync(STATE_FILE)) {
    throw new Error('找不到 e2e 连接状态文件(.e2e-tmp/automator-state.json)。请通过 jest -c tests/e2e/jest.config.js 运行(globalSetup 负责启动 DevTools),不要直接运行单个 spec。');
  }
  return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
}

function clearState() {
  fs.rmSync(STATE_FILE, { force: true });
}

module.exports = { STATE_FILE, writeState, readState, clearState };
