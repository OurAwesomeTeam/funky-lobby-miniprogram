#!/usr/bin/env node
// 静态检查:所有非跳过场景的每个步骤都有定义(不启动 DevTools)。
// 在步骤实现/正则改动后跑,提前暴露"未定义步骤",并打印可粘贴的定义骨架。
const fs = require('fs');
const path = require('path');
const { parseFeature, testNameFor } = require('../tests/e2e/gherkin/parse');

require('../tests/e2e/steps');
const { lookup } = require('../tests/e2e/gherkin/registry');

const ROOT = path.resolve(__dirname, '..');
const FEATURES_DIR = path.join(ROOT, 'docs/BDD/features');
const SKIP_TAGS = new Set(['@pending', '@manual', '@spec-gap', '@skip']);

let missingTotal = 0;
let pickleTotal = 0;
let skipped = 0;

for (const file of fs.readdirSync(FEATURES_DIR).filter((f) => f.endsWith('.feature')).sort()) {
  const { pickles, exampleRowInfo } = parseFeature(path.join(FEATURES_DIR, file));
  for (const pickle of pickles) {
    const tags = (pickle.tags || []).map((t) => t.name);
    if (tags.some((t) => SKIP_TAGS.has(t))) { skipped += 1; continue; }
    pickleTotal += 1;
    const missing = pickle.steps.filter((s) => {
      try { return !lookup(s.text); } catch (e) { return false; } // 二义匹配交给运行时
    });
    if (missing.length) {
      missingTotal += missing.length;
      console.log(`\n${file} · ${testNameFor(pickle, exampleRowInfo)}`);
      for (const s of missing) console.log(`  ✗ ${s.text}`);
    }
  }
}

console.log(`\n检查了 ${pickleTotal} 个待执行场景(另跳过 ${skipped} 个),未定义步骤 ${missingTotal} 个`);
process.exit(missingTotal ? 1 : 0);
