#!/usr/bin/env node
// 校验 docs/BDD/features/*.feature 拆分文件与参照文件(默认旧单体)逐场景等价:
// 对每个可执行场景(pickle)取 (功能名, 场景名, 步骤文本序列) 构成多重集,双向比较。
// 标签(@pending 等)与注释不参与比较 —— 拆分允许加标签,不允许动行为内容。
//
//   node tools/check-bdd-parity.js [参照.feature]
//
// 参照文件不存在时(单体已删除)退化为:仅解析全部拆分文件并打印计数(解析健康门)。
const fs = require('fs');
const path = require('path');
const { parseFeature } = require('../tests/e2e/gherkin/parse');

const ROOT = path.resolve(__dirname, '..');
const FEATURES_DIR = path.join(ROOT, 'docs/BDD/features');
const DEFAULT_REF = path.join(ROOT, 'docs/BDD/funky-lobby.feature');
// 伴生文件不属于行为规格单体,不参与等价比较
const COMPANIONS = new Set(['flows.feature', 'visual-regression.feature', 'design-baseline.feature', 'ui-invariants.feature']);

function pickleKeys(file) {
  const { gherkinDocument, pickles } = parseFeature(file);
  const featureName = gherkinDocument.feature ? gherkinDocument.feature.name : '?';
  return pickles.map((p) => `${featureName} ⫽ ${p.name} ⫽ ${p.steps.map((s) => s.text).join(' ¶ ')}`);
}

// 旧单体一个文件塞了 21 个 功能: —— 不是合法 Gherkin(官方语法一文件一功能)。
// 这里按 功能: 边界切块,逐块借临时文件解析,得到与拆分同口径的 pickle 键。
function monolithPickleKeys(file) {
  const os = require('os');
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const starts = [];
  lines.forEach((l, i) => { if (/^功能: /.test(l)) starts.push(i); });
  const keys = [];
  const tmp = path.join(os.tmpdir(), `bdd-parity-chunk-${process.pid}.feature`);
  try {
    starts.forEach((start, idx) => {
      const end = idx + 1 < starts.length ? starts[idx + 1] : lines.length;
      const chunk = ['# language: zh-CN', ...lines.slice(start, end)].join('\n');
      fs.writeFileSync(tmp, chunk);
      keys.push(...pickleKeys(tmp));
    });
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return keys;
}

function main() {
  const ref = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_REF;
  const splitFiles = fs.readdirSync(FEATURES_DIR)
    .filter((f) => f.endsWith('.feature') && !COMPANIONS.has(f))
    .sort()
    .map((f) => path.join(FEATURES_DIR, f));

  const splitKeys = [];
  for (const file of splitFiles) splitKeys.push(...pickleKeys(file));
  console.log(`拆分文件: ${splitFiles.length} 个,可执行场景 ${splitKeys.length} 个`);

  if (!fs.existsSync(ref)) {
    console.log(`参照文件不存在(${path.relative(ROOT, ref)}),仅做解析健康检查 ✓`);
    return;
  }

  const refKeys = monolithPickleKeys(ref);
  console.log(`参照单体: 可执行场景 ${refKeys.length} 个`);

  const count = (arr) => {
    const m = new Map();
    for (const k of arr) m.set(k, (m.get(k) || 0) + 1);
    return m;
  };
  const a = count(refKeys);
  const b = count(splitKeys);
  const missing = [];
  const extra = [];
  for (const [k, n] of a) if ((b.get(k) || 0) !== n) missing.push(k);
  for (const [k, n] of b) if ((a.get(k) || 0) !== n) extra.push(k);

  if (!missing.length && !extra.length) {
    console.log('等价校验通过:拆分与单体的 (功能, 场景, 步骤) 多重集完全一致 ✓');
    return;
  }
  if (missing.length) {
    console.error(`\n✗ 单体中有、拆分中缺失/数量不符（${missing.length}）:`);
    missing.forEach((k) => console.error(`  - ${k.split(' ⫽ ').slice(0, 2).join(' / ')}`));
  }
  if (extra.length) {
    console.error(`\n✗ 拆分中有、单体中没有/数量不符（${extra.length}）:`);
    extra.forEach((k) => console.error(`  - ${k.split(' ⫽ ').slice(0, 2).join(' / ')}`));
  }
  process.exit(1);
}

main();
