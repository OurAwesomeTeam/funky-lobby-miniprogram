const fs = require('fs');
const path = require('path');
const { connect, dumpState } = require('../harness');
const { readState } = require('../state');
const { parseFeature, testNameFor } = require('./parse');
const { lookup } = require('./registry');
const { DataTable } = require('./data-table');
const { createWorld } = require('./world');

const FAILURE_SHOT_DIR = path.resolve(__dirname, '../../../test-results/e2e-failures');
const SKIP_TAGS = ['@pending', '@manual', '@spec-gap', '@skip'];

// 把一个 .feature 绑定为 Jest 测试:describe(功能) + 每个 pickle 一个 test()。
// 在 spec 文件顶层调用。opts: { timeout?: number } 整个 feature 的场景超时覆盖。
function bindFeature(featurePath, opts = {}) {
  require('../steps'); // 注册全部步骤定义(幂等副作用)
  const { gherkinDocument, pickles, exampleRowInfo } = parseFeature(featurePath);
  const feature = gherkinDocument.feature;
  if (!feature) throw new Error(`没有可执行的功能定义：${featurePath}`);

  describe(`功能: ${feature.name}`, () => {
    let miniProgram = null;
    let envId = null;

    beforeAll(async () => {
      const state = readState();
      envId = state.envId;
      miniProgram = await connect(state.wsEndpoint);
      attachDebugLogs(miniProgram);
      // 每个 spec 文件先把应用复位到欢迎页(DevTools 级导航,带竞速超时):
      // 给长会话一个干净的导航起点,缓解页面栈/弹层状态跨套件累积导致的退化。
      await Promise.race([
        miniProgram.reLaunch('/pages/welcome/welcome').catch(() => null),
        new Promise((resolve) => setTimeout(resolve, 15000)),
      ]);
    }, 60000);

    afterAll(() => {
      if (miniProgram) miniProgram.disconnect();
    });

    for (const pickle of pickles) {
      const name = testNameFor(pickle, exampleRowInfo);
      const tags = (pickle.tags || []).map((t) => t.name);
      const skipTag = tags.find((t) => SKIP_TAGS.includes(t));
      if (skipTag) {
        // 跳过必须可见:测试名挂上标签,运行报告里能数出每类多少个
        test.skip(`${name} ⟨${skipTag}⟩`, () => {});
        continue;
      }
      const timeout = timeoutFromTags(tags) || opts.timeout;
      test(
        name,
        () => runPickle(pickle, name, { miniProgram: () => miniProgram, envId: () => envId }),
        timeout,
      );
    }
  });
}

const STEP_TIMEOUT_MS = Number(process.env.E2E_STEP_TIMEOUT_MS) || 120000;

// 会话健康速检:automator 命令在小程序假死时会永久挂起(无超时),
// 不做这步检查的话一个死会话会让后续每个场景各烧满测试超时。
async function assertSessionAlive(miniProgram) {
  const alive = await Promise.race([
    miniProgram.currentPage().then(() => true).catch(() => false),
    new Promise((resolve) => setTimeout(() => resolve(false), 8000)),
  ]);
  if (!alive) {
    throw new Error('小程序会话无响应(健康速检失败,快速失败以避免逐场景烧满超时)。通常需重启 DevTools 后重跑。');
  }
}

function withStepTimeout(promise, step) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`步骤执行超过 ${STEP_TIMEOUT_MS}ms(疑似 automator 命令对假死会话永久挂起)`)),
        STEP_TIMEOUT_MS,
      );
    }),
  ]).finally(() => { if (timer) clearTimeout(timer); });
}

async function runPickle(pickle, name, ctx) {
  const world = createWorld({ miniProgram: ctx.miniProgram(), envId: ctx.envId() });
  const missing = pickle.steps.filter((s) => !safeLookup(s.text));
  if (missing.length) {
    throw new Error(undefinedStepsError(missing));
  }
  await assertSessionAlive(world.miniProgram);
  for (const step of pickle.steps) {
    const { fn, captures } = lookup(step.text);
    const args = [...captures];
    if (step.argument && step.argument.dataTable) args.push(new DataTable(step.argument.dataTable));
    else if (step.argument && step.argument.docString) args.push(step.argument.docString.content);
    try {
      await withStepTimeout(fn(world, ...args), step);
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      err.message = `步骤失败: ${keywordOf(step)} ${step.text}\n${err.message}`;
      try {
        console.error(`[e2e] 场景「${name}」页面栈 dump:\n${await dumpState(world.miniProgram)}`);
      } catch (_) {}
      try {
        fs.mkdirSync(FAILURE_SHOT_DIR, { recursive: true });
        const shot = path.join(FAILURE_SHOT_DIR, `${sanitize(name)}.png`);
        await world.miniProgram.screenshot({ path: shot });
        console.error(`[e2e] 失败截图: ${shot}`);
      } catch (_) {}
      throw err;
    }
  }
}

function safeLookup(text) {
  try {
    return lookup(text);
  } catch (e) {
    // 二义匹配也算"有定义",留给执行时报错
    return true;
  }
}

function keywordOf(step) {
  switch (step.type) {
    case 'Context': return '假如';
    case 'Action': return '当';
    case 'Outcome': return '那么';
    default: return '·';
  }
}

function undefinedStepsError(steps) {
  const snippets = steps.map((s) => stepSnippet(s)).join('\n\n');
  return [
    `未定义步骤（${steps.length} 个）。请把以下片段粘贴到 tests/e2e/steps/ 下相应模块：`,
    '',
    snippets,
  ].join('\n');
}

function stepSnippet(step) {
  const kw = { Context: 'Given', Action: 'When', Outcome: 'Then' }[step.type] || 'defineStep';
  const { pattern, argNames } = snippetPattern(step.text);
  const extraArg = step.argument && step.argument.dataTable ? ', table'
    : step.argument && step.argument.docString ? ', docString' : '';
  const args = ['world', ...argNames].join(', ');
  return [
    `${kw}(${pattern}, async (${args}${extraArg}) => {`,
    '  // TODO: 实现步骤',
    `  throw new Error('未实现: ${step.text.replace(/'/g, "\\'")}');`,
    '});',
  ].join('\n');
}

// 由步骤文本生成可粘贴的正则:转义元字符,"..."/“...”/整数 变捕获组。
function snippetPattern(text) {
  const tokenRe = /("[^"]*")|(“[^”]*”)|(\d+)/g;
  let out = '';
  let last = 0;
  let argCount = 0;
  let m;
  while ((m = tokenRe.exec(text))) {
    out += escapeRegExp(text.slice(last, m.index));
    if (m[1]) out += '"([^"]*)"';
    else if (m[2]) out += '“([^”]*)”';
    else out += '(\\d+)';
    argCount += 1;
    last = m.index + m[0].length;
  }
  out += escapeRegExp(text.slice(last));
  return {
    pattern: `/^${out}$/`,
    argNames: Array.from({ length: argCount }, (_, i) => `arg${i + 1}`),
  };
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function timeoutFromTags(tags) {
  for (const tag of tags) {
    const m = /^@timeout:(\d+)$/.exec(tag);
    if (m) return Number(m[1]);
  }
  return null;
}

function sanitize(name) {
  return name.replace(/[^\w一-鿿·-]+/g, '_').slice(0, 120);
}

function attachDebugLogs(miniProgram) {
  if (!process.env.E2E_DEBUG_LOGS || !miniProgram || !miniProgram.on) return;
  miniProgram.on('console', (msg) => {
    console.log('[mp:console]', JSON.stringify(msg));
  });
  miniProgram.on('exception', (err) => {
    console.log('[mp:exception]', JSON.stringify(err));
  });
}

module.exports = { bindFeature };
