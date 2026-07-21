// 服务端 schema 常量 — 集合名与心动域状态枚举的唯一定义处。
// 不放 constants.js:那个文件是 utils/contract.js 的字节级镜像,只承载网关契约;
// 集合名与枚举是服务端私有知识,客户端不应依赖。
// (活动/报名域的 status 字面量暂未迁入,迁移时在此扩展。)

const COLLECTIONS = {
  USERS: 'users',
  EVENTS: 'events',
  REGISTRATIONS: 'registrations',
  ORDERS: 'orders',
  SETTINGS: 'settings',
  HEART_PROFILES: 'heartProfiles',
  ATTITUDES: 'attitudes',
};

// attitudes.attitude — 一个用户对另一个用户当前持有的态度。
const ATTITUDE = {
  LIKE: 'like',
  BLOCK: 'block',
};

// heartProfiles.status — 心动资料的发布状态。
const PROFILE_STATUS = {
  PUBLISHED: 'published',
};

module.exports = { COLLECTIONS, ATTITUDE, PROFILE_STATUS };
