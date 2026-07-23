// 服务端「今天」(YYYY-MM-DD,Asia/Shanghai 历法日)。e2e 环境经 settings/testTime.now
// 覆盖(e2eTestHelper 种子写入,与客户端 config.TEST_NOW 同值 2026-06-01),生产环境该
// 文档不存在 → 真实时钟。用于必须在服务端执行的日期闸门(报名拦截、用户列表的未过期
// 过滤);展示层的过去/未来分桶仍在客户端做(ADR 0003)。
// 结果按进程缓存 60s:list/报名高频调用,不必每次读数据库。
const { db } = require('./lib-db');
const { COLLECTIONS } = require('./lib-schema');

let cached = null;
let cachedAt = 0;

function realTodayShanghai() {
  const shifted = new Date(Date.now() + 8 * 3600 * 1000);
  const p = (n) => (n < 10 ? '0' : '') + n;
  return shifted.getUTCFullYear() + '-' + p(shifted.getUTCMonth() + 1) + '-' + p(shifted.getUTCDate());
}

async function serverToday() {
  if (cached && Date.now() - cachedAt < 60000) return cached;
  let pinned = null;
  try {
    const r = await db.collection(COLLECTIONS.SETTINGS).doc('testTime').get();
    pinned = r && r.data && r.data.now ? String(r.data.now) : null;
  } catch (e) { /* 文档不存在 = 生产环境 */ }
  cached = pinned || realTodayShanghai();
  cachedAt = Date.now();
  return cached;
}

// 测试用:清掉缓存,让注入的假数据库立即生效。
function _resetCache() { cached = null; cachedAt = 0; }

module.exports = { serverToday, realTodayShanghai, _resetCache };
