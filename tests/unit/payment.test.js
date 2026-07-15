// 支付链路的单元测试:契约镜像、金额换算、provider 选择、订单状态机与各域动作。
// 经 lib-db 的数据访问 seam 注入内存假数据库(tests/unit/helpers/fake-db.js)。
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const libDb = require(path.join(ROOT, 'cloudfunctions/api/lib-db.js'));
const { createFakeDb, createFakeCloud } = require('./helpers/fake-db.js');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

const E2E_ENV = 'cloud1-d5gbek9nyfa557917';
const RELEASE_ENV = 'funky-lobby-release-env-d3a9637e';

// 注入假 adapter;env 决定 lib-pay 的 provider 选择。
function useDb(db, env) {
  libDb.setDatabase(db);
  libDb.setCloud(createFakeCloud({
    getWXContext: () => ({ OPENID: 'fake-openid', ENV: env || E2E_ENV }),
  }));
  return db;
}

async function testContractMirror() {
  const a = fs.readFileSync(path.join(ROOT, 'cloudfunctions/api/constants.js'), 'utf8');
  const b = fs.readFileSync(path.join(ROOT, 'utils/contract.js'), 'utf8');
  // 头部注释各表身份,允许不同;自 DOMAINS 起必须逐字一致。
  const from = (s) => s.slice(s.indexOf('const DOMAINS'));
  assert.strictEqual(from(a), from(b), 'constants.js 与 contract.js 自 DOMAINS 起必须逐字一致');
  const { DOMAINS, DOMAIN_OF } = require(path.join(ROOT, 'cloudfunctions/api/constants.js'));
  assert.strictEqual(DOMAINS.ORDER, 'order');
  assert.strictEqual(DOMAIN_OF.order, 'order');
  const { COLLECTIONS } = require(path.join(ROOT, 'cloudfunctions/api/lib-schema.js'));
  assert.strictEqual(COLLECTIONS.ORDERS, 'orders');
}

async function testToFen() {
  const pay = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  assert.strictEqual(pay.toFen('88'), 8800);
  assert.strictEqual(pay.toFen('88.5'), 8850);
  assert.strictEqual(pay.toFen('88.55'), 8855);
  assert.strictEqual(pay.toFen('0'), null);
  assert.strictEqual(pay.toFen('-1'), null);
  assert.strictEqual(pay.toFen('abc'), null);
  assert.strictEqual(pay.toFen(''), null);
  assert.strictEqual(pay.toFen('88.555'), null);
  assert.strictEqual(pay.toFen(null), null);
}

async function testProviderByEnv() {
  const pay = require(path.join(ROOT, 'cloudfunctions/api/lib-pay.js'));
  useDb(createFakeDb({}), E2E_ENV);
  assert.strictEqual(pay.getProvider().name, 'mock');
  useDb(createFakeDb({}), RELEASE_ENV);
  assert.strictEqual(pay.getProvider(), null, 'release 商户号开通前 provider 应为 disabled(null)');
  useDb(createFakeDb({}), 'unknown-env');
  assert.strictEqual(pay.getProvider(), null, '未知环境必须视为 disabled');
}

(async () => {
  await test('契约镜像一致且含 ORDER domain 与 orders 集合', testContractMirror);
  await test('金额换算:元字符串→分,非法输入返回 null', testToFen);
  await test('provider 按环境选择:cloud1=mock,release/未知=disabled', testProviderByEnv);
  console.log('\npayment: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
