// 与 automator.launch 内部同一个端口探测实现(licia 是 miniprogram-automator 的硬依赖),
// 保证两边对"空闲"的判断口径一致(自实现的 127.0.0.1 探测会漏掉 IPv6 通配监听)。
const getPort = require('licia/getPort');
const { execFileSync } = require('child_process');
const { launch } = require('./harness'); // 加载即给 automator 打基础库版本检查补丁
const { assertEnv, copyProject, findCliPath, TMP_PROJECT } = require('./project');
const { devtoolsWindow } = require('./devtools-window');
const { writeState } = require('./state');

// 启动一次 WeChat DevTools,供所有 spec 文件经 automator.connect 复用。
// 编排与旧 run.js main() 一致:assertEnv → copyProject → 窗口 snapshot →
// launch(显式端口) → 窗口 move-out → 字体预热 → 写状态文件 → 断开本进程的 ws。
module.exports = async function globalSetup() {
  const envId = assertEnv();
  // 上一轮 teardown 偶发关不掉项目窗口;同一路径残留实例会让 `cli auto --auto-port`
  // 复用旧窗口、端口绑定错乱(App 域命令永不响应)。启动前先按路径关掉本项目实例
  // (只影响 e2e 临时项目,未打开时是无害 no-op)。
  try {
    execFileSync(findCliPath(), ['close', '--project', TMP_PROJECT], { stdio: 'ignore', timeout: 30000 });
  } catch (e) {}
  const projectPath = copyProject();
  let port = process.env.WECHAT_DEVTOOLS_PORT
    ? Number(process.env.WECHAT_DEVTOOLS_PORT)
    : await getPort(9420);

  devtoolsWindow('snapshot');        // launch 前记录现有 DevTools 窗口(用于识别 e2e 新开的那个)
  let miniProgram = await launch(projectPath, { port, trustProject: true });
  devtoolsWindow('move-out');        // 把 e2e 的 DevTools 窗口移到专用显示器(WechatDevMonitor)

  // 等小程序真正就绪:App 域命令(currentPage/evaluate)在小程序编译完成前发出会被
  // 服务端直接丢弃、永不响应 —— 必须每轮发"新"命令配超时轮询,不能裸 await 一次。
  // 自愈:IDE 长寿命残留状态(如遗留的真机调试会话)会让模拟器不跑本地小程序、
  // App 域永远无响应 —— 此时整个退出 IDE 重启一次(macOS),通常即可恢复。
  try {
    await waitForAppReady(miniProgram);
  } catch (firstError) {
    if (process.platform !== 'darwin') throw firstError;
    console.warn('[e2e setup] 小程序未就绪,退出 IDE 重启一次自愈:', firstError.message);
    try { miniProgram.disconnect(); } catch (e) {}
    try { execFileSync('osascript', ['-e', 'quit app "wechatwebdevtools"'], { timeout: 20000 }); } catch (e) {}
    await new Promise((resolve) => setTimeout(resolve, 6000));
    try { execFileSync('pkill', ['-f', 'cli.*auto --project'], { timeout: 8000 }); } catch (e) {}
    // quit 是异步的:旧实例若还没释放自动化端口,原端口重启会报 "Port xxx is in use"。
    // 等真正释放;超时仍被占用就换一个空闲端口(端口被 env 钉死时只能报错)。
    port = await waitForPortRelease(port);
    devtoolsWindow('snapshot');
    miniProgram = await launch(projectPath, { port, trustProject: true });
    devtoolsWindow('move-out');
    await waitForAppReady(miniProgram);
  }

  // 中文字体经 jsDelivr(loadFontFace 网络加载)异步就绪;字体没就绪时截图会回退
  // 系统字体 → 行高不同 → 内容整体纵向漂移,设计/视觉基线全屏大差异。
  // 固定 sleep 不可靠(网络抖动) → 用 loadFontFace 本身做就绪信号:字体已加载时
  // success 立即回调(缓存命中),否则触发/等待网络加载。轮询直到 success。
  await waitForFontReady(miniProgram);
  // 字体生效后给 webview 一点重排时间(原固定预热保留为小额收尾,可调)。
  await new Promise((resolve) => setTimeout(resolve, Number(process.env.E2E_FONT_WARMUP_MS) || 3000));

  writeState({ wsEndpoint: `ws://127.0.0.1:${port}`, port, envId, projectPath });
  miniProgram.disconnect();          // 只断本进程的 ws;DevTools 继续运行,任意时刻最多一个客户端
};

// （findFreePort 已由 licia/getPort 取代 —— 与 automator 内部口径一致）

// 中文字体就绪等待:与 app.js loadFonts() 同一字体源(jsDelivr NotoSCSubset)。
async function waitForFontReady(miniProgram) {
  const deadline = Date.now() + (Number(process.env.E2E_FONT_READY_TIMEOUT_MS) || 60000);
  let last = '';
  while (Date.now() < deadline) {
    last = await miniProgram.evaluate(() => new Promise((resolve) => {
      try {
        wx.loadFontFace({
          global: true,
          family: 'NotoSCSubset',
          source: 'url("https://cdn.jsdelivr.net/gh/chengdagong/funky-lobby-fonts@main/NotoSCSubset.ttf")',
          desc: { style: 'normal', weight: '400' },
          scopes: ['webview', 'native'],
          success: () => resolve('ok'),
          fail: (e) => resolve(`fail:${(e && e.errMsg) || ''}`),
        });
        setTimeout(() => resolve('timeout'), 8000);
      } catch (e) {
        resolve(`err:${e && e.message}`);
      }
    })).catch(() => 'evaluate-error');
    if (last === 'ok') return;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  console.warn(`[e2e setup] 中文字体就绪等待超时(最后状态: ${last});视觉类对比可能出现字体回退差异。`);
}

async function waitForPortRelease(port, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 30000);
  while (Date.now() < deadline) {
    if (await getPort(port) === port) return port; // getPort 空闲时原样返回
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (process.env.WECHAT_DEVTOOLS_PORT) {
    throw new Error(`端口 ${port} 在 IDE 重启后仍被占用(WECHAT_DEVTOOLS_PORT 已钉死,无法改用其他端口)。`);
  }
  const fallback = await getPort(port + 1);
  console.warn(`[e2e setup] 端口 ${port} 迟迟未释放,改用空闲端口 ${fallback} 重启。`);
  return fallback;
}

async function waitForAppReady(miniProgram) {
  const deadline = Date.now() + (Number(process.env.E2E_APP_READY_TIMEOUT_MS) || 120000);
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const page = await Promise.race([
        miniProgram.currentPage(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('attempt timeout')), 3000)),
      ]);
      if (page) return;
    } catch (e) {
      lastError = e;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error(`小程序在 DevTools 启动后未就绪(App 域命令无响应)。最后错误: ${lastError && lastError.message}。请检查 WeappLog 编译错误。`);
}

