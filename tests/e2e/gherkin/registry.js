// 步骤定义注册表。cucumber 语义:关键字(假如/当/那么/而且/但是)不参与匹配,
// 只匹配步骤文本,所以 Given/When/Then 是同一个 defineStep 的别名 ——
// 写哪个只为可读性。pattern 支持 RegExp(捕获组作为参数传给 fn)或字符串(精确匹配)。
const definitions = [];

function defineStep(pattern, fn) {
  if (typeof fn !== 'function') {
    throw new Error(`步骤定义缺少实现函数：${pattern}`);
  }
  let normalized = pattern;
  if (pattern instanceof RegExp) {
    // 去掉 g/y 标志,避免 lastIndex 状态影响重复匹配
    normalized = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ''));
  } else if (typeof pattern !== 'string') {
    throw new Error(`步骤 pattern 必须是 RegExp 或字符串：${pattern}`);
  }
  definitions.push({ pattern: normalized, fn, source: callerSite() });
}

function callerSite() {
  const lines = String(new Error().stack || '').split('\n');
  for (const line of lines.slice(1)) {
    if (line.includes('registry.js')) continue;
    const m = /\(?([^()\s]+:\d+:\d+)\)?\s*$/.exec(line.trim());
    if (m) return m[1];
  }
  return '';
}

// lookup(text) → { fn, captures } | null;命中多于一个定义时直接报错(列出冲突来源)。
function lookup(text) {
  const matches = [];
  for (const def of definitions) {
    if (def.pattern instanceof RegExp) {
      const m = def.pattern.exec(text);
      if (m) matches.push({ def, captures: m.slice(1) });
    } else if (def.pattern === text) {
      matches.push({ def, captures: [] });
    }
  }
  if (!matches.length) return null;
  if (matches.length > 1) {
    // 决胜:恰有一个"零捕获组"(精确句式)定义时,它胜过参数化的泛型定义 ——
    // 让「我在“报名成功”页」这类需要专属前置逻辑的步骤可以覆盖通用导航句式。
    const exact = matches.filter((m) => m.captures.length === 0);
    if (exact.length === 1) {
      return { fn: exact[0].def.fn, captures: [] };
    }
    throw new Error(
      `步骤文本命中多个定义："${text}"\n${matches
        .map((m) => `  - ${m.def.pattern} (${m.def.source})`)
        .join('\n')}`,
    );
  }
  return { fn: matches[0].def.fn, captures: matches[0].captures };
}

module.exports = {
  Given: defineStep,
  When: defineStep,
  Then: defineStep,
  defineStep,
  lookup,
  definitions,
};
