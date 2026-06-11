// 与 automator.launch 内部同一个端口探测实现(licia 是 miniprogram-automator 的硬依赖),
// 保证两边对"空闲"的判断口径一致(自实现的 127.0.0.1 探测会漏掉 IPv6 通配监听)。
const getPort = require('licia/getPort');
const { execFileSync } = require('child_process');
const { launch } = require('./harness'); // 加载即给 automator 打基础库版本检查补丁
const { ROOT, assertEnv, copyProject, findCliPath, TMP_PROJECT } = require('./project');
const { devtoolsWindow } = require('./devtools-window');
const { writeState } = require('./state');
const { acquireIdeLock } = require('./ide-lock');

// 启动一次 WeChat DevTools,供所有 spec 文件经 automator.connect 复用。
// 编排与旧 run.js main() 一致:assertEnv → copyProject → 窗口 snapshot →
// launch(显式端口) → 窗口 move-out → 字体预热 → 写状态文件 → 断开本进程的 ws。
module.exports = async function globalSetup() {
  const envId = assertEnv();
  // 微信开发者工具是单实例应用:主仓与各 worktree 的 e2e 都接入同一个 IDE 进程。
  // 先拿机器级互斥锁,避免两套 harness 互相杀掉对方的 IDE、抢自动化端口。
  // (setup 中途抛错不会跑 teardown 释放锁 —— 锁内有 pid 存活检测,死锁会被夺取。)
  await acquireIdeLock(ROOT);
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
    // 健康轮 1.5s 左右就绪;首次预算 60s 足够,失败轮少烧一分钟再进自愈。
    await waitForAppReady(miniProgram, 60000);
  } catch (firstError) {
    if (process.platform !== 'darwin') throw firstError;
    console.warn('[e2e setup] 小程序未就绪,退出 IDE 重启一次自愈:', firstError.message);
    try { miniProgram.disconnect(); } catch (e) {}
    await quitIdeAndWait();
    // 二次启动不回收原端口:直接跳到远处空闲口,消灭"刚确认释放就被抢"的竞态
    // (automator 在 spawn 前还会自己再查一次)。端口被 env 钉死时退回等待释放。
    port = process.env.WECHAT_DEVTOOLS_PORT
      ? await waitForPortRelease(port)
      : await getPort(port + 17);
    devtoolsWindow('snapshot');
    try {
      miniProgram = await launch(projectPath, { port, trustProject: true });
    } catch (secondError) {
      const msg = String((secondError && secondError.message) || '');
      if (process.env.WECHAT_DEVTOOLS_PORT || !/port .* is in use|http port is open/i.test(msg)) {
        throw secondError;
      }
      // 最后一搏:再次确认 IDE 真正退出,换一个口重试一次
      await quitIdeAndWait();
      port = await getPort(port + 17);
      devtoolsWindow('snapshot');
      miniProgram = await launch(projectPath, { port, trustProject: true });
    }
    devtoolsWindow('move-out');
    await waitForAppReady(miniProgram, 120000);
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

// 锚定到可执行文件路径,不能裸用 "wechatwebdevtools":pgrep/pkill -f 匹配整条
// 命令行,会误伤 argv 里带 WECHAT_DEVTOOLS_CLI=...路径 的包装 shell(包括本次
// 运行自己的祖先进程)。两个模式分别盖住 主进程/守护进程 与 渲染进程,都不会
// 命中 .../Contents/MacOS/cli。
const IDE_PROCESS_PATTERNS = ['/Contents/MacOS/wechatwebdevtools', '/Contents/MacOS/wechatdevtools'];

function devtoolsAlive() {
  return IDE_PROCESS_PATTERNS.some((pattern) => {
    try {
      execFileSync('pgrep', ['-f', pattern], { stdio: 'ignore', timeout: 5000 });
      return true;
    } catch (e) {
      return false;
    }
  });
}

// 自愈用:礼貌退出 IDE 并轮询确认进程**真正退出**。quit 是异步的,裸 sleep 后
// 重启会撞上半死实例(cli 经 Default/.ide 里的陈旧 HTTP 端口联系不上 IDE,报
// "please make sure http port is open",且 automator 把 cli 的报错全部吞掉)。
// 礼貌退出超时才升级 pkill -9。注意:IDE 是单实例应用,这里的退出/强杀对开发者
// 手动打开的同一 IDE 同样生效——这是自愈的有意取舍(机器级锁只串行化 e2e,不护人)。
async function quitIdeAndWait(graceMs) {
  try { execFileSync(findCliPath(), ['quit'], { stdio: 'pipe', timeout: 15000 }); } catch (e) {}
  try { execFileSync('osascript', ['-e', 'quit app "wechatwebdevtools"'], { timeout: 15000 }); } catch (e) {}
  let deadline = Date.now() + (graceMs || 20000);
  while (Date.now() < deadline) {
    if (!devtoolsAlive()) return true;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  for (const pattern of IDE_PROCESS_PATTERNS) {
    try { execFileSync('pkill', ['-9', '-f', pattern], { timeout: 8000 }); } catch (e) {}
  }
  deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (!devtoolsAlive()) return true;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  console.warn('[e2e setup] IDE 进程未能确认退出,仍尝试重启。');
  return false;
}

// 仅用于 WECHAT_DEVTOOLS_PORT 钉死端口的场景:等旧实例释放该端口,等不到只能报错。
// (端口未钉死时自愈直接换空闲端口,不走这里。)
async function waitForPortRelease(port, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 30000);
  while (Date.now() < deadline) {
    if (await getPort(port) === port) return port; // getPort 空闲时原样返回
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`端口 ${port} 在 IDE 重启后仍被占用(WECHAT_DEVTOOLS_PORT 已钉死,无法改用其他端口)。`);
}

async function waitForAppReady(miniProgram, timeoutMs) {
  const deadline = Date.now() + (Number(process.env.E2E_APP_READY_TIMEOUT_MS) || timeoutMs || 120000);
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

