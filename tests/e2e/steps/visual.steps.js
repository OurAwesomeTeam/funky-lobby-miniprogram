// visual 域步骤:视觉回归(应用自比)。截图/对比实现复用 tests/e2e/visual.js。
const assert = require('assert');
const { Given, When, Then } = require('../gherkin/registry');
const {
  relaunch,
  waitForData,
  resetData,
  callCloudRaw,
  helper,
  sleep,
  autoConfirmModals,
} = require('../harness');
const { HEART } = require('../fixtures');
const { VISUAL_SCREENS } = require('../screens');
const { prepareVisualRun, captureVisualSnapshot } = require('../visual');
const { waitForMine, waitForSelector } = require('./support');

const READY_HELPERS = { waitForData, waitForMine, sleep };

// 同一 spec 文件内连续场景共享种子(模块状态随文件重置):同键不重复 resetData,
// 复刻旧 runner"一次种子跑全部屏"的成本结构。
let activeSeedKey = null;
let visualCtx = null;

function ctx() {
  if (!visualCtx) {
    visualCtx = prepareVisualRun({ updateBaseline: process.env.E2E_UPDATE_VISUAL === '1' });
  }
  return visualCtx;
}

Given(/^视觉快照种子已就绪（管理员 \+ 心动资料 \+ 收到点赞 \+ 过往活动 \+ 互相心动）$/, async (world) => {
  world.seeded = true; // 本套件自行管理种子,绕过 world 懒种子
  if (activeSeedKey === 'full') return;
  await resetData(world.miniProgram, world.envId, {
    currentProfile: true,
    incomingLike: true,
    pastEvents: true,
    userRole: 'admin',
  });
  const liked = await callCloudRaw(world.miniProgram, 'like', { action: 'like', targetProfileId: HEART.mutualTargetId });
  assert.strictEqual(liked && liked.code, 0, '视觉快照准备互相心动失败');
  assert.strictEqual(liked.data && liked.data.matched, true, '视觉快照没有生成互相心动');
  activeSeedKey = 'full';
});

Given(/^无资料用户种子已就绪$/, async (world) => {
  world.seeded = true;
  if (activeSeedKey === 'bare-user') return;
  await resetData(world.miniProgram, world.envId, { userRole: 'user' });
  activeSeedKey = 'bare-user';
});

Given(/^空牌组种子已就绪（有资料且已划完所有候选）$/, async (world) => {
  world.seeded = true;
  if (activeSeedKey === 'empty-deck') return;
  await resetData(world.miniProgram, world.envId, { currentProfile: true, userRole: 'user' });
  await helper(world.miniProgram, world.envId, 'markMyProfilesSeen', {
    profileIds: [HEART.skipTargetId, HEART.likeTargetId, HEART.mutualTargetId],
  });
  activeSeedKey = 'empty-deck';
});

When(/^我进入视觉快照屏幕 "([^"]*)"$/, async (world, name) => {
  const spec = VISUAL_SCREENS[name];
  assert(spec, `VISUAL_SCREENS 没有屏幕「${name}」(tests/e2e/screens.js)`);
  await autoConfirmModals(world.miniProgram);
  const page = await relaunch(world.miniProgram, spec.route);
  await spec.ready(page, READY_HELPERS);
  await sleep(500);
  world.vars.visualScreen = name;
});

Then(/^当前屏幕截图应与视觉基线一致$/, async (world) => {
  const name = world.vars.visualScreen;
  assert(name, '缺少前置"进入视觉快照屏幕"步骤');
  const result = await captureVisualSnapshot(world.miniProgram, name, ctx());
  if (result.status === 'missing-baseline') {
    console.warn(`[visual] ${name} 无基线,当前截图已保存: ${result.currentPath}`);
  }
});
