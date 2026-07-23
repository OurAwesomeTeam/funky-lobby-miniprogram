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
  INVITES: 'invites',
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

// invites.status — 约会邀约的生命周期(ADR 0004)。没有过期状态:候选活动全部
// 过期即派生失效,读取时按日期判定,不落成字段。
const INVITE_STATUS = {
  PENDING: 'pending',
  CONFIRMED: 'confirmed',
  DECLINED: 'declined',
  WITHDRAWN: 'withdrawn',
  REPLACED: 'replaced',
};

module.exports = { COLLECTIONS, ATTITUDE, PROFILE_STATUS, INVITE_STATUS };
