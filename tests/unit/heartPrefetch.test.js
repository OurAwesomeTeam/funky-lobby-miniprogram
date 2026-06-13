// Unit tests for utils/heart-prefetch.js — 心动模块首屏数据预取的胶水层。
// 纯 node 运行;api / browseCache / relationsStore / getOpenid 全部注入假实现,
// 共享单例(prefetchHeartData)不在此触碰。验证:openid 就绪时并行预取划卡候选
// 与点赞关系并写入各自缓存;openid 未就绪时整体跳过;任一项失败都静默且不影响
// 另一项。
const assert = require('assert');
const { createHeartPrefetch } = require('../../utils/heart-prefetch.js');

let passed = 0;

async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

async function flushAll() {
  await flush();
  await flush();
  await flush();
  await flush();
}

function createHarness(overrides) {
  overrides = overrides || {};
  const calls = [];
  const writes = [];
  const identity = { openid: 'openid-me' };
  const api = Object.assign({
    browseHeartProfiles(limit) {
      calls.push(['browse', limit]);
      return Promise.resolve([{ id: 'p1' }, { id: 'p2' }]);
    },
  }, overrides.api || {});
  const browseCache = Object.assign({
    write(openid, list) { writes.push([openid, list]); },
    read() { return null; },
    clear() {},
  }, overrides.browseCache || {});
  const relationsStore = Object.assign({
    load() { calls.push(['relations.load']); return Promise.resolve(true); },
  }, overrides.relationsStore || {});
  const prefetch = createHeartPrefetch({
    api,
    browseCache,
    relationsStore,
    getOpenid: () => identity.openid,
    deckLimit: overrides.deckLimit || 30,
  });
  return { prefetch, calls, writes, identity };
}

// openid 就绪:按 deck 上限拉候选并写入共享缓存(键为当前 openid);同时触发
// 关系 store 重拉填充 snapshot。两支并行,整体 resolve 为 true。
async function testPrefetchesBothTabsWhenOpenidReady() {
  const { prefetch, calls, writes } = createHarness();
  const result = await prefetch.prefetch();
  await flushAll();
  assert.strictEqual(result, true);
  assert.deepStrictEqual(calls[0], ['browse', 30]);
  assert.strictEqual(writes.length, 1);
  assert.strictEqual(writes[0][0], 'openid-me');
  assert.deepStrictEqual(writes[0][1], [{ id: 'p1' }, { id: 'p2' }]);
  assert.ok(calls.some((c) => c[0] === 'relations.load'), '应触发 relations.load');
}

// openid 未就绪:整体跳过,不发起任何拉取、不写缓存,返回 false。
async function testSkipsEverythingWhenOpenidMissing() {
  const { prefetch, calls, writes, identity } = createHarness();
  identity.openid = null;
  const result = await prefetch.prefetch();
  await flushAll();
  assert.strictEqual(result, false);
  assert.strictEqual(calls.length, 0, 'openid 未就绪不应发起任何拉取');
  assert.strictEqual(writes.length, 0, 'openid 未就绪不应写缓存');
}

// 划卡预取失败:静默,不写坏缓存,且不影响点赞预取。
async function testDeckFailureIsSilentAndRelationsStillRuns() {
  const { prefetch, calls, writes } = createHarness({
    api: { browseHeartProfiles() { return Promise.reject(new Error('browse 500')); } },
  });
  const result = await prefetch.prefetch();
  await flushAll();
  assert.strictEqual(result, true);
  assert.strictEqual(writes.length, 0, 'browse 失败时不写坏缓存');
  assert.ok(calls.some((c) => c[0] === 'relations.load'), 'browse 失败不影响 relations 预取');
}

// 点赞预取失败:静默,不影响划卡候选写缓存。
async function testRelationsFailureIsSilentAndDeckStillWrites() {
  const { prefetch, writes } = createHarness({
    relationsStore: { load() { return Promise.reject(new Error('relations 500')); } },
  });
  const result = await prefetch.prefetch();
  await flushAll();
  assert.strictEqual(result, true);
  assert.strictEqual(writes.length, 1, 'relations 失败不影响划卡候选写缓存');
}

(async () => {
  await test('openid 就绪时并行预取划卡候选与点赞关系并各自写缓存', testPrefetchesBothTabsWhenOpenidReady);
  await test('openid 未就绪时整体跳过,不拉取不写缓存', testSkipsEverythingWhenOpenidMissing);
  await test('划卡预取失败静默,不写坏缓存且不影响点赞预取', testDeckFailureIsSilentAndRelationsStillRuns);
  await test('点赞预取失败静默,不影响划卡候选写缓存', testRelationsFailureIsSilentAndDeckStillWrites);
  console.log('\nheartPrefetch: ' + passed + ' passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
