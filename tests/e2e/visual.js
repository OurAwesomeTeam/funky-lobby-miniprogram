const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const Jimp = require('jimp');

const ROOT = path.resolve(__dirname, '../..');
const BASELINE_DIR = path.join(__dirname, 'visual-regression-baselines');
const RESULT_DIR = path.join(ROOT, 'test-results', 'e2e-visual-regression');
const CURRENT_DIR = path.join(RESULT_DIR, 'current');
const DIFF_DIR = path.join(RESULT_DIR, 'diff');

const DEFAULT_PIXEL_THRESHOLD = 0.12;
const DEFAULT_MAX_DIFF_PERCENT = 0.01;
const DEVTOOLS_BUNDLE_ID = process.env.WECHAT_DEVTOOLS_BUNDLE_ID || 'com.tencent.webplusdevtools';
const DEFAULT_SCREENSHOT_TIMEOUT_MS = 15000;

function prepareVisualRun(options) {
  const updateBaseline = !!(options && options.updateBaseline);
  const requireBaseline = process.env.E2E_VISUAL_REQUIRE_BASELINE === '1';
  const pixelThreshold = numberFromEnv('E2E_VISUAL_PIXEL_THRESHOLD', DEFAULT_PIXEL_THRESHOLD);
  const maxDiffPercent = numberFromEnv('E2E_VISUAL_MAX_DIFF_PERCENT', DEFAULT_MAX_DIFF_PERCENT);
  const screenshotTimeoutMsValue = screenshotTimeoutMs();

  fs.rmSync(CURRENT_DIR, { recursive: true, force: true });
  fs.rmSync(DIFF_DIR, { recursive: true, force: true });
  fs.mkdirSync(CURRENT_DIR, { recursive: true });
  fs.mkdirSync(DIFF_DIR, { recursive: true });
  if (updateBaseline) fs.mkdirSync(BASELINE_DIR, { recursive: true });

  return {
    updateBaseline,
    requireBaseline,
    pixelThreshold,
    maxDiffPercent,
    screenshotTimeoutMs: screenshotTimeoutMsValue,
    baselineDir: BASELINE_DIR,
    currentDir: CURRENT_DIR,
    diffDir: DIFF_DIR,
  };
}

async function captureVisualSnapshot(miniProgram, name, context) {
  const fileName = `${slug(name)}.png`;
  const currentPath = path.join(context.currentDir, fileName);
  const baselinePath = path.join(context.baselineDir, fileName);
  const diffPath = path.join(context.diffDir, fileName);

  focusDevtoolsForScreenshot();
  await withTimeout(
    miniProgram.screenshot({ path: currentPath }),
    context.screenshotTimeoutMs,
    `视觉回归快照 ${name} 截图超时`,
  );
  const current = await Jimp.read(currentPath);
  assertUsefulImage(current, name);

  const result = {
    name,
    currentPath,
    baselinePath,
    diffPath,
    width: current.bitmap.width,
    height: current.bitmap.height,
  };

  if (context.updateBaseline) {
    fs.copyFileSync(currentPath, baselinePath);
    return Object.assign(result, { status: 'updated' });
  }

  if (!fs.existsSync(baselinePath)) {
    if (context.requireBaseline) {
      throw new Error(`视觉 baseline 不存在：${baselinePath}`);
    }
    return Object.assign(result, { status: 'missing-baseline' });
  }

  const baseline = await Jimp.read(baselinePath);
  assert.strictEqual(
    `${current.bitmap.width}x${current.bitmap.height}`,
    `${baseline.bitmap.width}x${baseline.bitmap.height}`,
    `视觉回归快照 ${name} 尺寸变化：current=${current.bitmap.width}x${current.bitmap.height}, baseline=${baseline.bitmap.width}x${baseline.bitmap.height}`,
  );

  const diff = Jimp.diff(baseline, current, context.pixelThreshold);
  if (diff.percent > context.maxDiffPercent) {
    await writeImage(diff.image, diffPath);
    throw new Error(
      `视觉回归快照 ${name} 差异过大：${formatPercent(diff.percent)} > ${formatPercent(context.maxDiffPercent)}，diff=${diffPath}`,
    );
  }

  return Object.assign(result, { status: 'matched', diffPercent: diff.percent });
}

function summarizeVisualResults(results, context) {
  const counts = results.reduce((acc, item) => {
    acc[item.status] = (acc[item.status] || 0) + 1;
    return acc;
  }, {});
  const parts = Object.keys(counts).sort().map((key) => `${key}: ${counts[key]}`);
  const baselineNote = counts['missing-baseline']
    ? `；${counts['missing-baseline']} 张没有 baseline，当前截图已保存`
    : '';
  return `visual snapshots ${parts.join(', ')}${baselineNote}；current=${context.currentDir}`;
}

function numberFromEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function screenshotTimeoutMs() {
  return numberFromEnv('E2E_VISUAL_SCREENSHOT_TIMEOUT_MS', DEFAULT_SCREENSHOT_TIMEOUT_MS);
}

function shouldFocusDevtools() {
  // Off by default: the e2e run already parks the DevTools window on a spare
  // monitor (run.js devtoolsWindow('move-out')), so it isn't occluded and
  // miniProgram.screenshot() doesn't need it frontmost. Per-screenshot
  // foregrounding also fights that monitor-move and steals focus. Opt back in
  // with E2E_VISUAL_FOCUS_DEVTOOLS=1 when running without the monitor-move helper.
  return process.platform === 'darwin' && process.env.E2E_VISUAL_FOCUS_DEVTOOLS === '1';
}

function runAppleScript(script) {
  return execFileSync('osascript', ['-e', script], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

function focusDevtoolsForScreenshot() {
  if (!shouldFocusDevtools()) return;
  // Opt-in fallback (E2E_VISUAL_FOCUS_DEVTOOLS=1) for runs without the spare-monitor
  // helper: open -b restores a minimized window + brings it front, no Accessibility needed.
  try { execFileSync('open', ['-b', DEVTOOLS_BUNDLE_ID], { stdio: 'ignore' }); } catch (e) {}
}

function restoreFrontmostApp(frontmostAppId) {
  if (!shouldFocusDevtools() || !frontmostAppId || frontmostAppId === DEVTOOLS_BUNDLE_ID) return;
  try {
    runAppleScript(`tell application id "${frontmostAppId}" to activate`);
  } catch (e) {}
}

function withTimeout(promise, timeoutMs, label) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`${label}：${timeoutMs}ms`)), timeoutMs);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function slug(name) {
  return String(name)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function assertUsefulImage(image, name) {
  const { width, height, data } = image.bitmap;
  assert(width >= 100 && height >= 100, `视觉回归快照 ${name} 尺寸异常：${width}x${height}`);

  const colors = new Set();
  const stepX = Math.max(1, Math.floor(width / 24));
  const stepY = Math.max(1, Math.floor(height / 24));
  for (let y = 0; y < height; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      const idx = (width * y + x) << 2;
      colors.add(`${data[idx]},${data[idx + 1]},${data[idx + 2]},${data[idx + 3]}`);
      if (colors.size >= 4) return;
    }
  }
  throw new Error(`视觉回归快照 ${name} 看起来像空白图，采样颜色数=${colors.size}`);
}

function writeImage(image, targetPath) {
  return new Promise((resolve, reject) => {
    image.write(targetPath, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function formatPercent(value) {
  return `${(value * 100).toFixed(2)}%`;
}

module.exports = {
  prepareVisualRun,
  captureVisualSnapshot,
  summarizeVisualResults,
};
