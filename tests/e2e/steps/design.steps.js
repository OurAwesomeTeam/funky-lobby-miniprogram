// design 域步骤:设计基线一致性。截图/对比实现复用 tests/e2e/design-compare.js。
const assert = require('assert');
const { Given, When, Then } = require('../gherkin/registry');
const {
  relaunch,
  waitForData,
  resetData,
  callCloudRaw,
  sleep,
  autoConfirmModals,
} = require('../harness');
const { HEART } = require('../fixtures');
const { DESIGN_SCREENS, DESIGN_SEED_GROUPS, DESIGN_NEEDS_MUTUAL } = require('../screens');
const { prepareDesignRun, captureDesignSnapshot } = require('../design-compare');
const { waitForMine } = require('./support');

const READY_HELPERS = { waitForData, waitForMine, sleep };

let activeGroup = null; // 连续同组场景不重复 reset(复刻旧 runner 的 4 组成本)
let designCtx = null;

function ctx() {
  if (!designCtx) designCtx = prepareDesignRun();
  return designCtx;
}

Given(/^设计种子组 "([^"]*)" 已就绪$/, async (world, group) => {
  const seeds = DESIGN_SEED_GROUPS[group];
  assert(seeds, `未知设计种子组「${group}」(tests/e2e/screens.js DESIGN_SEED_GROUPS)`);
  world.seeded = true;
  if (activeGroup === group) return;
  await resetData(world.miniProgram, world.envId, seeds);
  if (DESIGN_NEEDS_MUTUAL.has(group)) {
    const liked = await callCloudRaw(world.miniProgram, 'like', { action: 'like', targetProfileId: HEART.mutualTargetId });
    assert.strictEqual(liked && liked.code, 0, `设计快照准备互相心动失败: ${JSON.stringify(liked)}`);
  }
  activeGroup = group;
});

When(/^我进入设计快照屏幕 "([^"]*)"$/, async (world, name) => {
  const spec = DESIGN_SCREENS[name];
  assert(spec, `DESIGN_SCREENS 没有屏幕「${name}」(tests/e2e/screens.js)`);
  await autoConfirmModals(world.miniProgram);
  const page = await relaunch(world.miniProgram, spec.route);
  await spec.ready(page, READY_HELPERS);
  await sleep(500);
  world.vars.designScreen = name;
});

// 与旧 runner 等价的语义:设计基线对比默认是"记录型"(跨引擎渲染天然有出入,
// 旧 testDesignSnapshots 逐屏 try/catch 收集并打印 X/N matched,从不让套件失败,
// 金标准是人工审阅 test-results/e2e-design/diff/)。E2E_DESIGN_STRICT=1 时升级为硬断言。
Then(/^当前屏幕截图应与设计基线对比（方法 (pixelmatch|ssim)，差异记录到报告）$/, async (world, method) => {
  const name = world.vars.designScreen;
  assert(name, '缺少前置"进入设计快照屏幕"步骤');
  try {
    const result = await captureDesignSnapshot(world.miniProgram, name, ctx(), { method });
    console.log(`[design] ${name} ${result.status} ${result.metric}`);
  } catch (e) {
    if (process.env.E2E_DESIGN_STRICT === '1') throw e;
    console.warn(`[design] ${name} 未匹配(记录,不判失败): ${e && e.message}`);
  }
});
