// 跨引擎图像对比(设计稿渲染 vs 小程序 webview 截图)。
// 默认 pixelmatch + includeAA:false(忽略抗锯齿像素,吸收两引擎字体平滑差异);
// 文字密集屏可切 ssim(结构相似度)。供 design-baseline 套件使用,visual-regression 套件后续可迁移共用。
const fs = require('fs');
const { PNG } = require('pngjs');
const pixelmatch = require('pixelmatch').default; // pixelmatch v7 是 ESM,CJS interop 取 .default
const { ssim } = require('ssim.js');

function readPNG(p) { return PNG.sync.read(fs.readFileSync(p)); }

// compareImages(baseline, current, { method, threshold, maxDiffPercent, ssimThreshold })
// 返回 { pass, method, ...metrics, diffPng? }；尺寸不一致返回 { pass:false, error }。
function compareImages(baselinePath, currentPath, opts = {}) {
  const a = readPNG(baselinePath);
  const b = readPNG(currentPath);
  if (a.width !== b.width || a.height !== b.height) {
    return { pass: false, error: `尺寸不一致: baseline ${a.width}×${a.height} vs current ${b.width}×${b.height}` };
  }
  if (opts.method === 'ssim') {
    const threshold = opts.ssimThreshold != null ? opts.ssimThreshold : 0.95;
    const { mssim } = ssim(
      { data: a.data, width: a.width, height: a.height },
      { data: b.data, width: b.width, height: b.height },
    );
    return { method: 'ssim', ssim: mssim, threshold, pass: mssim >= threshold };
  }
  const diff = new PNG({ width: a.width, height: a.height });
  const diffPixels = pixelmatch(a.data, b.data, diff.data, a.width, a.height, {
    threshold: opts.threshold != null ? opts.threshold : 0.15,
    includeAA: false,
  });
  const total = a.width * a.height;
  const diffPercent = diffPixels / total;
  const maxDiffPercent = opts.maxDiffPercent != null ? opts.maxDiffPercent : 0.02;
  return { method: 'pixelmatch', diffPixels, total, diffPercent, maxDiffPercent, pass: diffPercent <= maxDiffPercent, diffPng: diff };
}

function writeDiff(result, outPath) {
  if (result.diffPng) fs.writeFileSync(outPath, PNG.sync.write(result.diffPng));
}

module.exports = { compareImages, writeDiff };
