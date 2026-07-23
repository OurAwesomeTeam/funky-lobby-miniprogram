// 数据访问 seam(Feathers 意义上的 seam:不修改使用处代码即可替换其行为的位置)。
// 本文件导出的 db / cloud / _ 都是按调用时机转发的薄壳,转发目标是「当前 adapter」:
//   - 生产 adapter: wx-server-sdk,首次真正访问数据库/云 API 时才初始化(懒加载,
//     这样单测 require 本文件不需要安装/初始化 wx-server-sdk);
//   - 测试 adapter: 经 setDatabase()/setCloud() 注入的内存假实现
//     (tests/unit/helpers/fake-db.js)。
// domain 代码对两种 adapter 无感知;测试与生产经由同一 interface 进入。
//
// NOTE: this function is kept flat (no subdirectories) because the WeChat CLI's
// `--r` cloud deploy does not recurse into subfolders; hence the lib-/domain-
// filename prefixes instead of lib/ and domains/ directories.

let database = null;
let cloudApi = null;

function initProd() {
  // eslint-disable-next-line global-require
  const sdk = require('wx-server-sdk');
  sdk.init({ env: sdk.DYNAMIC_CURRENT_ENV });
  if (!cloudApi) cloudApi = sdk;
  // throwOnNotFound:false —— doc().get() 对不存在的文档 resolve { data: null },
  // 与内存假实现(tests/unit/helpers/fake-db.js)同一语义。缺省的 true 会 reject,
  // 事务体内的 doc get 也一样:被删活动留在邀约候选里时,confirm 事务内的
  // events get 会抛 "document does not exist",错误穿透成 500 而非约定的
  // 409 event_ended(审查修复)。仓库所有调用处都以判空(而非捕获异常)处理缺档。
  if (!database) database = sdk.database({ throwOnNotFound: false });
}

function currentDb() {
  if (!database) initProd();
  return database;
}

function currentCloud() {
  if (!cloudApi) initProd();
  return cloudApi;
}

// 注意:不要在模块顶层持有 db.collection(...) 的返回值——那会把「当时的 adapter」
// 固定进句柄,之后注入新 adapter 也换不掉它。集合句柄一律在调用时获取
// (domain 文件里用 () => db.collection(...))。
const db = {
  collection: (name) => currentDb().collection(name),
  serverDate: (...args) => currentDb().serverDate(...args),
  runTransaction: (fn) => currentDb().runTransaction(fn),
};

// db.command 的查询/更新操作符,同样按调用时机转发。
// 操作符显式列举:漏列会以 TypeError 立刻暴露,而不是静默查错数据。
const COMMAND_OPS = [
  'eq', 'neq', 'in', 'nin', 'gt', 'gte', 'lt', 'lte',
  'exists', 'inc', 'mul', 'push', 'pop', 'shift', 'unshift',
  'and', 'or', 'set', 'remove',
];
const _ = {};
COMMAND_OPS.forEach((op) => {
  _[op] = (...args) => currentDb().command[op](...args);
});

const cloud = {
  getWXContext: (...args) => currentCloud().getWXContext(...args),
  getTempFileURL: (...args) => currentCloud().getTempFileURL(...args),
  // WeChat open APIs (e.g. phonenumber.getPhoneNumber). Exposed as a getter so
  // the prod adapter is lazily initialized and the test adapter (createFakeCloud)
  // can inject a recording fake via setCloud({ openapi: ... }).
  get openapi() { return currentCloud().openapi; },
  // 微信支付云调用(unifiedOrder/queryOrder/refund/closeOrder)。getter 同 openapi:
  // 生产 adapter 懒初始化,测试 adapter 可经 setCloud({ cloudPay: ... }) 注入。
  get cloudPay() { return currentCloud().cloudPay; },
};

// 测试侧入口:注入替代 adapter。传 null 可还原为「下次访问时懒初始化生产 adapter」。
function setDatabase(adapter) { database = adapter; }
function setCloud(adapter) { cloudApi = adapter; }

module.exports = {
  cloud,
  db,
  _,
  setDatabase,
  setCloud,
};
