#!/usr/bin/env node
// 由 tests/e2e/flows.js 的 SPECS(屏幕转换图)生成 docs/BDD/features/flows.feature。
// 生成产物入库;specs/flows/flows.spec.js 里有漂移检查,SPECS 变更后须重跑:
//   npm run gen:features:flows
//
// 注意:转换图的源头是 .design-ref 原型,但 .design-ref 只存在于主 checkout、
// 不在 worktree 里 —— 所以这里读已落库的 flows.js SPECS,而不是原型本身。
const fs = require('fs');
const path = require('path');
const { SPECS } = require('../tests/e2e/flows');

const OUT = path.resolve(__dirname, '../docs/BDD/features/flows.feature');

function generateFlowsFeature() {
  const names = new Set();
  for (const spec of SPECS) {
    if (names.has(spec.name)) throw new Error(`flows.js SPECS 中流转名重复：${spec.name}`);
    names.add(spec.name);
  }

  const lines = [
    '# language: zh-CN',
    '# ⚠ 自动生成 — 请勿手改。来源: tests/e2e/flows.js (SPECS)。',
    '# 重新生成: npm run gen:features:flows（specs/flows 内含漂移检查）',
    '@generated',
    '功能: 导航流转（自动生成）',
    '  数据驱动的「在 X 屏，做 O 操作，应到达 Y 屏」流转用例，',
    '  来源是设计原型的屏幕转换图。步骤实现复用 tests/e2e/flows.js 的阶段函数。',
  ];

  for (const spec of SPECS) {
    lines.push('');
    if (spec.skip) {
      if (spec.skipReason) lines.push(`  # 跳过原因: ${spec.skipReason}`);
      lines.push('  @skip');
    }
    lines.push(`  场景: ${spec.name}`);
    lines.push(`    假如 我到达导航流转 "${spec.name}" 的起点`);
    lines.push('    当 我执行该导航流转的操作');
    lines.push('    那么 我应到达该导航流转的终点');
  }
  lines.push('');
  return lines.join('\n');
}

function main() {
  const content = generateFlowsFeature();
  fs.writeFileSync(OUT, content);
  console.log(`已生成 ${path.relative(process.cwd(), OUT)}（${SPECS.length} 个流转，其中 @skip ${SPECS.filter((s) => s.skip).length} 个）`);
}

if (require.main === module) main();

module.exports = { generateFlowsFeature };
