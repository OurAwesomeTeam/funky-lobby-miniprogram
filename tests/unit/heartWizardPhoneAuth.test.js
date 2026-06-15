// heart-wizard 第 0 步「手机号授权」前端 handler 的单元测试。
// heart-wizard.logic.js 是 module.exports = {...}(同时供 Page() 与 overlay 组件用),
// 可直接 require;这里 stub 掉 utils/api.js 与全局 wx,逐分支驱动 onGetPhoneNumber。
// e2e 用 setData 绕过了这个 handler,所以它的逻辑只在这一层有覆盖。
const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const LOGIC = path.join(ROOT, 'pages/heart-wizard/heart-wizard.logic.js');
const API = path.join(ROOT, 'utils/api.js');

let passed = 0;

async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function stubModule(absPath, exportsValue) {
  require.cache[absPath] = { id: absPath, filename: absPath, loaded: true, exports: exportsValue };
}

// 载入页面逻辑,注入假 api 与记录型 wx.showToast,返回可直接调方法的实例。
function loadWizard(apiStub) {
  const toasts = [];
  global.wx = { showToast: (o) => toasts.push(o) };
  delete require.cache[API];
  delete require.cache[LOGIC];
  stubModule(API, apiStub);
  const def = require(LOGIC);
  const instance = {
    // setData 支持点路径(如 'phone.binding'),与小程序运行时一致。
    data: JSON.parse(JSON.stringify(def.data)),
    setData(patch, cb) {
      Object.keys(patch || {}).forEach((key) => {
        const parts = key.split('.');
        let obj = this.data;
        for (let i = 0; i < parts.length - 1; i += 1) obj = obj[parts[i]];
        obj[parts[parts.length - 1]] = patch[key];
      });
      if (cb) cb();
    },
  };
  Object.keys(def).forEach((k) => {
    if (typeof def[k] === 'function') instance[k] = def[k].bind(instance);
  });
  return { instance, toasts };
}

function recordingApi() {
  const calls = [];
  return {
    calls,
    bindHeartPhone(code) {
      calls.push(code);
      return Promise.resolve({ phone: '138****8000' });
    },
  };
}

async function testDenyShowsToastAndDoesNotCallApi() {
  const api = recordingApi();
  const { instance, toasts } = loadWizard(api);
  instance.onGetPhoneNumber({ detail: { errMsg: 'getPhoneNumber:fail user deny' } });
  await flush();
  assert.strictEqual(api.calls.length, 0, '拒绝授权不应换号');
  assert.strictEqual(instance.data.phone.verified, false);
  assert.strictEqual(instance.data.phone.binding, false);
  assert(toasts.some((t) => t.title === '需要授权手机号才能继续'), '应提示需要授权');
}

async function testGenericFailureShowsToast() {
  const api = recordingApi();
  const { instance, toasts } = loadWizard(api);
  instance.onGetPhoneNumber({ detail: { errMsg: 'getPhoneNumber:fail' } });
  await flush();
  assert.strictEqual(api.calls.length, 0);
  assert(toasts.some((t) => t.title === '手机号授权未完成'), '非 deny 失败应提示未完成');
}

async function testOkWithoutCodeIsNotGranted() {
  // 旧基础库可能回 encryptedData/iv 而无 code;无 code 不算授权成功。
  const api = recordingApi();
  const { instance, toasts } = loadWizard(api);
  instance.onGetPhoneNumber({ detail: { errMsg: 'getPhoneNumber:ok', encryptedData: 'x', iv: 'y' } });
  await flush();
  assert.strictEqual(api.calls.length, 0, '无 code 不应换号');
  assert(toasts.some((t) => t.title === '手机号授权未完成'));
}

async function testSuccessBindsAndUnlocks() {
  const api = recordingApi();
  const { instance, toasts } = loadWizard(api);
  instance.data.stepError = true; // 预置错误态,验证成功后被清掉
  instance.onGetPhoneNumber({ detail: { errMsg: 'getPhoneNumber:ok', code: 'one-time' } });
  assert.deepStrictEqual(api.calls, ['one-time'], '应把 code 交给后端换号');
  assert.strictEqual(instance.data.phone.binding, true, '请求进行中应置 binding');
  await flush();
  assert.strictEqual(instance.data.phone.verified, true, '换号成功应放行');
  assert.strictEqual(instance.data.phone.number, '138****8000', '回显掩码号');
  assert.strictEqual(instance.data.phone.binding, false, 'binding 应复位');
  assert.strictEqual(instance.data.stepError, false, '成功应清错误态');
  assert(toasts.some((t) => t.title === '手机号已授权'));
}

async function testExchangeFailureShowsRetryToast() {
  const { instance, toasts } = loadWizard({
    bindHeartPhone: () => Promise.reject({ msg: 'phone_exchange_failed' }),
  });
  instance.onGetPhoneNumber({ detail: { errMsg: 'getPhoneNumber:ok', code: 'c' } });
  await flush();
  assert.strictEqual(instance.data.phone.verified, false, '换号失败不放行');
  assert.strictEqual(instance.data.phone.binding, false, 'binding 应复位以便重试');
  assert(toasts.some((t) => t.title === '授权失败，请重试'), 'phone_exchange_failed 应映射为可重试文案');
}

async function testOtherErrorSurfacesMessage() {
  const { instance, toasts } = loadWizard({
    bindHeartPhone: () => Promise.reject({ msg: 'missing_code' }),
  });
  instance.onGetPhoneNumber({ detail: { errMsg: 'getPhoneNumber:ok', code: 'c' } });
  await flush();
  assert(toasts.some((t) => t.title === 'missing_code'), '其它后端错误原样提示');
}

async function testNoDoubleBindWhileBinding() {
  const calls = [];
  const { instance } = loadWizard({
    bindHeartPhone: (code) => { calls.push(code); return new Promise(() => {}); }, // 永不结束
  });
  instance.onGetPhoneNumber({ detail: { errMsg: 'getPhoneNumber:ok', code: 'a1' } }); // binding=true
  instance.onGetPhoneNumber({ detail: { errMsg: 'getPhoneNumber:ok', code: 'a2' } }); // 应被拦
  await flush();
  assert.deepStrictEqual(calls, ['a1'], '进行中不应重复换号');
}

async function testNoBindWhenAlreadyVerified() {
  const api = recordingApi();
  const { instance } = loadWizard(api);
  instance.data.phone.verified = true;
  instance.onGetPhoneNumber({ detail: { errMsg: 'getPhoneNumber:ok', code: 'x' } });
  await flush();
  assert.strictEqual(api.calls.length, 0, '已授权不应再次换号');
}

(async () => {
  await test('拒绝授权:提示且不调用换号', testDenyShowsToastAndDoesNotCallApi);
  await test('非 deny 失败:提示授权未完成', testGenericFailureShowsToast);
  await test('回调 ok 但无 code:不算成功、不换号', testOkWithoutCodeIsNotGranted);
  await test('授权成功:换号、放行、回显掩码号、清错误态', testSuccessBindsAndUnlocks);
  await test('换号失败(phone_exchange_failed):提示可重试且 binding 复位', testExchangeFailureShowsRetryToast);
  await test('其它后端错误:原样提示', testOtherErrorSurfacesMessage);
  await test('换号进行中:重复触发不二次换号', testNoDoubleBindWhileBinding);
  await test('已授权:再次触发不换号', testNoBindWhenAlreadyVerified);
  console.log('\nheartWizardPhoneAuth: ' + passed + ' passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
