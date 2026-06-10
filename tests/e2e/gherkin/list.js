#!/usr/bin/env node
// 列出全部 Gherkin 场景(旧 run.js --list 的替代),兼做拆分文件的解析健康门:
//   node tests/e2e/gherkin/list.js [feature 路径...] [--strict]
// 无参数时默认 docs/BDD/features/*.feature(不存在则退回单体 funky-lobby.feature)。
// --strict: 有 feature 未被任何 specs/**/*.spec.js 绑定(或被绑定多次)时退出码 1。
const fs = require('fs');
const path = require('path');
const { parseFeature, testNameFor } = require('./parse');

const ROOT = path.resolve(__dirname, '../../..');
const FEATURES_DIR = path.join(ROOT, 'docs/BDD/features');
const MONOLITH = path.join(ROOT, 'docs/BDD/funky-lobby.feature');
const SPECS_DIR = path.resolve(__dirname, '../specs');

function main() {
  const args = process.argv.slice(2);
  const strict = args.includes('--strict');
  const explicit = args.filter((a) => !a.startsWith('--'));
  const files = explicit.length ? explicit.map((p) => path.resolve(p)) : defaultFeatureFiles();
  if (!files.length) {
    console.error('没有找到任何 .feature 文件。');
    process.exit(1);
  }

  let featureCount = 0;
  let definitionCount = 0;
  let outlineCount = 0;
  let pickleCount = 0;
  const skipCounts = {};

  for (const file of files) {
    const { gherkinDocument, pickles, exampleRowInfo } = parseFeature(file);
    const feature = gherkinDocument.feature;
    if (!feature) continue;
    featureCount += 1;
    const defs = countDefinitions(feature);
    definitionCount += defs.scenarios + defs.outlines;
    outlineCount += defs.outlines;
    pickleCount += pickles.length;

    console.log(`\n${path.relative(ROOT, file)}`);
    console.log(`  功能: ${feature.name}（${defs.scenarios} 场景 + ${defs.outlines} 场景大纲 → ${pickles.length} 个可执行场景）`);
    for (const pickle of pickles) {
      const tags = (pickle.tags || []).map((t) => t.name);
      for (const t of tags) {
        if (/^@(pending|manual|spec-gap|skip)$/.test(t)) skipCounts[t] = (skipCounts[t] || 0) + 1;
      }
      const tagSuffix = tags.length ? `  ${tags.join(' ')}` : '';
      console.log(`    - ${testNameFor(pickle, exampleRowInfo)}${tagSuffix}`);
    }
  }

  console.log(`\n合计: ${featureCount} 功能 / ${definitionCount} 个场景定义（含 ${outlineCount} 个场景大纲）/ ${pickleCount} 个可执行场景`);
  const skipSummary = Object.entries(skipCounts).map(([k, v]) => `${k}: ${v}`).join('，');
  if (skipSummary) console.log(`跳过标签: ${skipSummary}`);

  if (!explicit.length) {
    const problems = checkBindings(files);
    if (problems.length) {
      console.log('');
      for (const p of problems) console.warn(`⚠ ${p}`);
      if (strict) process.exit(1);
    } else if (fs.existsSync(SPECS_DIR)) {
      console.log('绑定检查: 每个 feature 都被恰好一个 spec 绑定 ✓');
    }
  }
}

function defaultFeatureFiles() {
  if (fs.existsSync(FEATURES_DIR)) {
    return fs.readdirSync(FEATURES_DIR)
      .filter((f) => f.endsWith('.feature'))
      .sort()
      .map((f) => path.join(FEATURES_DIR, f));
  }
  return fs.existsSync(MONOLITH) ? [MONOLITH] : [];
}

function countDefinitions(feature) {
  let scenarios = 0;
  let outlines = 0;
  const visit = (children) => {
    for (const child of children || []) {
      if (child.scenario) {
        if ((child.scenario.examples || []).length) outlines += 1;
        else scenarios += 1;
      }
      if (child.rule) visit(child.rule.children);
    }
  };
  visit(feature.children);
  return { scenarios, outlines };
}

// 守卫:docs/BDD/features 下每个 feature 必须被恰好一个 spec 文件绑定,防止静默丢文件。
function checkBindings(featureFiles) {
  if (!fs.existsSync(SPECS_DIR)) return [];
  const specFiles = walk(SPECS_DIR).filter((f) => f.endsWith('.spec.js'));
  const specContents = specFiles.map((f) => ({ file: f, text: fs.readFileSync(f, 'utf8') }));
  const problems = [];
  for (const featureFile of featureFiles) {
    // 用 "/<basename>" 匹配,避免 heart-my-profile.feature 误命中 profile.feature 这类子串。
    const base = `/${path.basename(featureFile)}`;
    const binders = specContents.filter(({ text }) => text.includes(base));
    if (binders.length === 0) {
      problems.push(`feature 未被任何 spec 绑定: ${path.relative(ROOT, featureFile)}`);
    } else if (binders.length > 1) {
      problems.push(`feature 被多个 spec 绑定: ${path.relative(ROOT, featureFile)} ← ${binders
        .map((b) => path.relative(ROOT, b.file)).join(', ')}`);
    }
  }
  return problems;
}

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

main();
