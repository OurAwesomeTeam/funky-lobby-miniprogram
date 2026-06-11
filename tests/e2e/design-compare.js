// design-baseline 套件 —— 小程序当前截图 vs 设计基线(design-baselines/)。
// 基线是设计稿渲染(由 design-render.js 生成),代表"设计意图";本套件不支持 --update,
// 不能用小程序截图覆盖设计基线。与 visual-regression 套件(小程序自比回归)并存、互不污染。
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// pixelmatch v7 是纯 ESM:jest 的 CJS 沙箱加载不了,但裸 Node(≥22)的 require(esm) 可以。
// 对比经 image-diff-cli.js 子进程执行,让本模块在 jest 内零 ESM 依赖。
function compareImagesViaSubprocess(baselinePath, currentPath, opts, diffOut) {
  const out = execFileSync(process.execPath, [
    path.join(__dirname, 'image-diff-cli.js'),
    baselinePath,
    currentPath,
    JSON.stringify(opts || {}),
    diffOut || '',
  ], { encoding: 'utf8', timeout: 60000 });
  return JSON.parse(out);
}

const BASELINE_DIR = path.join(__dirname, 'design-baselines');
const RESULT_DIR = path.join(__dirname, '..', '..', 'test-results', 'e2e-design');
const CURRENT_DIR = path.join(RESULT_DIR, 'current');
const DIFF_DIR = path.join(RESULT_DIR, 'diff');
const DEVTOOLS_BUNDLE_ID = process.env.WECHAT_DEVTOOLS_BUNDLE_ID || 'com.tencent.webplusdevtools';
const SCREENSHOT_TIMEOUT_MS = Number(process.env.E2E_DESIGN_SCREENSHOT_TIMEOUT_MS) || 60000;

function numberFromEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function prepareDesignRun() {
  fs.rmSync(CURRENT_DIR, { recursive: true, force: true });
  fs.rmSync(DIFF_DIR, { recursive: true, force: true });
  fs.mkdirSync(CURRENT_DIR, { recursive: true });
  fs.mkdirSync(DIFF_DIR, { recursive: true });
  return {
    baselineDir: BASELINE_DIR,
    currentDir: CURRENT_DIR,
    diffDir: DIFF_DIR,
    // 跨引擎(设计稿 Chromium vs 小程序 webview)阈值比 visual 自比宽松
    maxDiffPercent: numberFromEnv('E2E_DESIGN_MAX_DIFF_PERCENT', 0.05),
    ssimThreshold: numberFromEnv('E2E_DESIGN_SSIM_THRESHOLD', 0.95),
  };
}

// —— 截图超时保护。前台聚焦默认关闭:跑测前已把 DevTools 窗口移到专屏(run.js
// devtoolsWindow('move-out')),不被遮挡即可截图,无需每张图置顶(置顶反而会跟移屏
// 策略打架、抢焦点)。没配专屏时用 E2E_VISUAL_FOCUS_DEVTOOLS=1 opt-in 兜底。——
function shouldFocus() {
  return process.platform === 'darwin' && process.env.E2E_VISUAL_FOCUS_DEVTOOLS === '1';
}
function focusDevtools() {
  if (!shouldFocus()) return;
  // opt-in 兜底:open -b 恢复最小化窗口 + 置顶,无需 Accessibility 权限。
  try { execFileSync('open', ['-b', DEVTOOLS_BUNDLE_ID], { stdio: 'ignore' }); } catch (e) {}
}
function withTimeout(p, ms, label) {
  let t = null;
  return Promise.race([
    p,
    new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`${label}：${ms}ms`)), ms); }),
  ]).finally(() => { if (t) clearTimeout(t); });
}
function slug(n) {
  return String(n).trim().toLowerCase().replace(/[^a-z0-9一-龥]+/g, '-').replace(/^-+|-+$/g, '');
}

async function captureDesignSnapshot(miniProgram, name, ctx, perSpec) {
  perSpec = perSpec || {};
  const file = `${slug(name)}.png`;
  const currentPath = path.join(ctx.currentDir, file);
  const baselinePath = path.join(ctx.baselineDir, file);

  focusDevtools();
  await withTimeout(miniProgram.screenshot({ path: currentPath }), SCREENSHOT_TIMEOUT_MS, `设计基线 ${name} 截图超时`);

  if (!fs.existsSync(baselinePath)) {
    throw new Error(`设计基线不存在：${baselinePath}（先跑 node tests/e2e/design-render.js ${slug(name)} 生成）`);
  }
  const diffPath = path.join(ctx.diffDir, file);
  const result = compareImagesViaSubprocess(baselinePath, currentPath, {
    method: perSpec.method || 'pixelmatch',
    maxDiffPercent: perSpec.maxDiffPercent != null ? perSpec.maxDiffPercent : ctx.maxDiffPercent,
    ssimThreshold: perSpec.ssimThreshold != null ? perSpec.ssimThreshold : ctx.ssimThreshold,
  }, diffPath);
  if (result.error) throw new Error(`设计基线 ${name} ${result.error}`);
  const metric = result.method === 'ssim'
    ? `ssim=${result.ssim.toFixed(4)} (≥${result.threshold})`
    : `diff=${(result.diffPercent * 100).toFixed(2)}% (≤${(result.maxDiffPercent * 100).toFixed(1)}%)`;
  if (!result.pass) {
    throw new Error(`设计基线 ${name} 不符：${metric}，diff=${diffPath}`);
  }
  return { name, status: 'matched', metric };
}

module.exports = { prepareDesignRun, captureDesignSnapshot };
