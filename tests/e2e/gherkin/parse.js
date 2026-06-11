const fs = require('fs');
const Gherkin = require('@cucumber/gherkin');
const Messages = require('@cucumber/messages');

// 解析一个 .feature 文件 → { gherkinDocument, pickles, exampleRowInfo }。
// 官方 compile() 负责全部重活:把 背景(含 规则 级)合并进每个 pickle、
// 展开 场景大纲×例子(替换步骤文本与数据表里的 <参数>)、拍平 规则。
function parseFeature(featurePath) {
  const source = fs.readFileSync(featurePath, 'utf8');
  const uuidFn = Messages.IdGenerator.uuid();
  const builder = new Gherkin.AstBuilder(uuidFn);
  // 默认方言 zh-CN:文件自带的 `# language:` 头仍然优先,
  // 这里只是兜底保护忘写头的拆分文件。
  const matcher = new Gherkin.GherkinClassicTokenMatcher('zh-CN');
  const parser = new Gherkin.Parser(builder, matcher);
  const gherkinDocument = parser.parse(source);
  gherkinDocument.uri = featurePath;
  const pickles = Gherkin.compile(gherkinDocument, featurePath, uuidFn);
  return { gherkinDocument, pickles, exampleRowInfo: indexExampleRows(gherkinDocument) };
}

// 场景大纲的各 pickle 名称相同(本仓库的大纲标题不含 <占位符>),
// 用 例子 行号 + 列值 做测试名消歧:`名称 · 例2 [标签=社交]`。
// pickle.astNodeIds = [场景节点 id, 例子行节点 id] → 这里建 行 id → 行信息 索引。
function indexExampleRows(gherkinDocument) {
  const info = new Map();
  const feature = gherkinDocument.feature;
  if (!feature) return info;
  const scenarios = [];
  for (const child of feature.children || []) {
    if (child.scenario) scenarios.push(child.scenario);
    if (child.rule) {
      for (const ruleChild of child.rule.children || []) {
        if (ruleChild.scenario) scenarios.push(ruleChild.scenario);
      }
    }
  }
  for (const scenario of scenarios) {
    let rowIndex = 0;
    for (const examples of scenario.examples || []) {
      const headers = ((examples.tableHeader || {}).cells || []).map((c) => c.value);
      for (const row of examples.tableBody || []) {
        rowIndex += 1;
        info.set(row.id, {
          rowIndex,
          headers,
          values: (row.cells || []).map((c) => c.value),
        });
      }
    }
  }
  return info;
}

function testNameFor(pickle, exampleRowInfo) {
  if (!pickle.astNodeIds || pickle.astNodeIds.length < 2) return pickle.name;
  const row = exampleRowInfo.get(pickle.astNodeIds[pickle.astNodeIds.length - 1]);
  if (!row) return `${pickle.name} · 例?`;
  const kv = row.headers.map((h, i) => `${h}=${row.values[i]}`).join(', ');
  return `${pickle.name} · 例${row.rowIndex}${kv ? ` [${truncate(kv, 60)}]` : ''}`;
}

function truncate(s, n) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

module.exports = { parseFeature, testNameFor };
