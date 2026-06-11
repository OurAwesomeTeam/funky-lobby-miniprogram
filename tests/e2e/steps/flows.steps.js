// flows 域步骤:每个导航流转场景固定三步(到达起点 / 执行操作 / 断言终点),
// 实现完全复用 tests/e2e/flows.js 的阶段函数 —— 选择器/就绪谓词/种子全在 SPECS 里。
const assert = require('assert');
const { Given, When, Then } = require('../gherkin/registry');
const flows = require('../flows');

const SPEC_BY_NAME = new Map(flows.SPECS.map((spec) => [spec.name, spec]));

function flowOptions() {
  return { updateVisualRegression: process.env.E2E_UPDATE_VISUAL === '1' };
}

Given(/^我到达导航流转 "([^"]*)" 的起点$/, async (world, name) => {
  const spec = SPEC_BY_NAME.get(name);
  assert(spec, `tests/e2e/flows.js SPECS 里没有名为「${name}」的流转(flows.feature 漂移?)`);
  world.seeded = true; // 流转自带 resetData(SPECS.start.seeds),绕过 world 的懒种子
  world.vars.flowSpec = spec;
  world.vars.flowStartEl = await flows.arriveAtFlowStart(world.miniProgram, world.envId, spec, flowOptions());
});

When(/^我执行该导航流转的操作$/, async (world) => {
  assert(world.vars.flowSpec, '缺少前置步骤:我到达导航流转 "..." 的起点');
  await flows.performFlowOp(world.miniProgram, world.vars.flowSpec, world.vars.flowStartEl);
});

Then(/^我应到达该导航流转的终点$/, async (world) => {
  assert(world.vars.flowSpec, '缺少前置步骤:我到达导航流转 "..." 的起点');
  await flows.assertFlowArrivedAndCapture(world.miniProgram, world.vars.flowSpec, flowOptions());
});
