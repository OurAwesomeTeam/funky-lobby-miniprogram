// 屏幕注册表:BDD 规格里的中文屏幕名 → 路由 + 就绪谓词。
// 导航步骤(我处于/我打开 "X")与到达断言(我应进入 "X")都从这里解析,
// .feature 保持业务语言,选择器与数据字段细节留在代码里。
//
// ready 谓词作用于该屏的"作用域"数据:
//   kind:'view' → pages/home/home 内的视图组件元素(#view-x)的 data
//   kind:'page' → 独立页面对象的 data
//   scope:'mine' → heart-mine 组件元素的 data(点赞页/我的资料页内)
const { EVENT_ID, HEART } = require('./fixtures');

const SCREENS = {
  '欢迎页': {
    route: '/pages/welcome/welcome', kind: 'page',
    ready: (d) => !!(d.venue || d.error),
  },
  '发现': {
    route: '/pages/discover/discover', kind: 'view', view: 'discover',
    ready: (d) => !!(d.venue && !d.error),
  },
  '个人中心': {
    route: '/pages/profile/profile', kind: 'view', view: 'profile',
    ready: (d) => d.user.nickName !== '' && d.statsLoading === false,
  },
  '心动 Lobby 介绍页': { // 心动 tab 的 needsProfile 态(不是独立路由)
    route: '/pages/heart/heart', kind: 'view', view: 'heart',
    ready: (d) => d.loading === false && d.needsProfile === true,
  },
  '心动 Lobby 划卡': {
    route: '/pages/heart/heart', kind: 'view', view: 'heart',
    seedDefaults: { currentProfile: true },
    ready: (d) => d.loading === false && d.needsProfile === false && !!d.current,
  },
  '活动管理工作台': {
    route: '/pages/admin/admin', kind: 'view', view: 'admin',
    ready: (d) => !!(d.venue || (d.events || []).length),
  },
  '心动的 Lobby 管理': {
    route: '/pages/admin-heart/admin-heart', kind: 'view', view: 'admin-heart',
    ready: (d) => (d.profiles || []).length > 0,
  },
  '活动详情': {
    route: `/pages/detail/detail?id=${EVENT_ID}`, kind: 'page',
    ready: (d) => !!(d.ev && d.venue),
  },
  '活动报名': {
    route: `/pages/register/register?id=${EVENT_ID}`, kind: 'page',
    ready: (d) => !!(d.ev && d.venue),
  },
  '报名成功': {
    route: `/pages/success/success?id=${EVENT_ID}`, kind: 'page',
    ready: (d) => !!(d.ev && d.venue && !d.cancelled),
  },
  '我的活动 · 即将到来': {
    route: '/pages/my-events/my-events?view=upcoming', kind: 'page',
    ready: (d) => d.view === 'upcoming' && d.loading === false,
  },
  '我的活动 · 过往活动': {
    route: '/pages/my-events/my-events?view=past', kind: 'page',
    ready: (d) => d.view === 'past' && d.loading === false,
  },
  '心动 · 发现': {
    route: '/pages/heart-discover/heart-discover', kind: 'page',
    seedDefaults: { currentProfile: true },
    ready: (d) => d.loading === false && !d.error && (d.people || []).length > 0,
  },
  '点赞页': {
    route: '/pages/heart-likes/heart-likes', kind: 'page', scope: 'mine',
    seedDefaults: { currentProfile: true },
    ready: (d) => d.tab === 'results' && d.loading === false,
  },
  '我的资料页': {
    route: '/pages/heart-my-profile/heart-my-profile', kind: 'page', scope: 'mine',
    seedDefaults: { currentProfile: true },
    ready: (d) => d.tab === 'profile' && d.loading === false,
  },
  '编辑个人资料': {
    route: '/pages/heart-edit/heart-edit', kind: 'page',
    seedDefaults: { currentProfile: true },
    ready: (d) => !!(d.form && d.form.displayName !== undefined),
  },
  '候选人资料页': {
    route: `/pages/candidate/candidate?id=${HEART.likeTargetId}`, kind: 'page',
    seedDefaults: { currentProfile: true },
    ready: (d) => !!(d.c && d.c.displayName),
  },
};

// ───────────────────────── 视觉/设计快照屏清单(移植自旧 run.js) ─────────────────────────
// ready 谓词 (page|scope, helpers) → Promise;helpers = { waitForData, waitForMine, sleep }。
const { EVENT_ID: EV, HEART: H } = { EVENT_ID, HEART };

const VISUAL_SCREENS = {
  welcome: { route: '/pages/welcome/welcome', ready: (p, h) => h.waitForData(p, (d) => d.venue || d.error, '欢迎页视觉加载') },
  discover: { route: '/pages/discover/discover', ready: (p, h) => h.waitForData(p, (d) => d.loading === false || d.venue || d.error, '发现页视觉加载') },
  'event-detail': { route: `/pages/detail/detail?id=${EV}`, ready: (p, h) => h.waitForData(p, (d) => d.ev && d.venue, '活动详情视觉加载') },
  'register-confirm': { route: `/pages/register/register?id=${EV}`, ready: (p, h) => h.waitForData(p, (d) => d.ev && d.venue, '报名确认视觉加载') },
  'register-success': { route: `/pages/success/success?id=${EV}`, ready: (p, h) => h.waitForData(p, (d) => d.ev && d.venue, '报名成功视觉加载') },
  profile: { route: '/pages/profile/profile', ready: (p, h) => h.waitForData(p, (d) => d.user.nickName !== '' && d.statsLoading === false, '个人中心视觉加载') },
  'heart-deck': { route: '/pages/heart/heart', ready: (p, h) => h.waitForData(p, (d) => d.loading === false && d.needsProfile === false && d.current && d.current.displayName, '心动 Lobby 视觉加载').then(() => h.sleep(800)) },
  'heart-my-profile': { route: '/pages/heart-my-profile/heart-my-profile', mine: true, ready: (p, h) => h.waitForMine(p, (d) => d.loading === false && d.tab === 'profile' && d.hasProfile === true, '我的资料页视觉加载') },
  'heart-likes': { route: '/pages/heart-likes/heart-likes', mine: true, ready: (p, h) => h.waitForMine(p, (d) => d.loading === false && d.tab === 'results' && d.stats && d.stats.matchCount === 1, '点赞页视觉加载') },
  'admin-heart': { route: '/pages/admin-heart/admin-heart', ready: (p, h) => h.waitForData(p, (d) => d.totalMatches === 1 && (d.matchPairs || []).length === 1, '管理员心动视觉加载') },
  'heart-discover': { route: '/pages/heart-discover/heart-discover', ready: (p, h) => h.waitForData(p, (d) => d.loading === false, '心动发现网格视觉加载') },
  'candidate-matched': { route: `/pages/candidate/candidate?id=${H.mutualTargetId}&matched=1`, ready: (p, h) => h.waitForData(p, (d) => d.c && d.c.displayName, '已 Match 资料视觉加载') },
  'admin-heart-profile': { route: `/pages/admin-heart-profile/admin-heart-profile?id=${H.mutualTargetId}`, ready: (p, h) => h.waitForData(p, (d) => d.c && d.c.displayName, '管理员资料详情视觉加载') },
  'heart-intro-no-profile': { route: '/pages/heart/heart', ready: (p, h) => h.waitForData(p, (d) => d.loading === false && d.needsProfile === true, '无资料创建资料门禁视觉加载') },
  'heart-deck-empty': { route: '/pages/heart/heart', ready: (p, h) => h.waitForData(p, (d) => d.loading === false && d.needsProfile === false && d.empty === true && !d.current, '空牌组视觉加载') },
};

// seed 分 4 组(同组复用一次 resetData;adminMatch 组额外补一次 like 造互相心动)。
const DESIGN_SEED_GROUPS = {
  base: { currentProfile: true, designFixture: true },
  past: { currentProfile: true, designFixture: true },
  adminMatch: { currentProfile: true, incomingLike: true, userRole: 'admin' },
  admin: { userRole: 'admin', designFixture: true },
};
const DESIGN_NEEDS_MUTUAL = new Set(['adminMatch']);

const DESIGN_SCREENS = {
  welcome: { route: '/pages/welcome/welcome', ready: (p, h) => h.waitForData(p, (d) => d.venue || d.error, 'welcome') },
  discover: { route: '/pages/discover/discover', ready: (p, h) => h.waitForData(p, (d) => d.loading === false || d.venue || d.error, 'discover') },
  'event-detail': { route: '/pages/detail/detail?id=funky-open-night', ready: (p, h) => h.waitForData(p, (d) => d.ev && d.venue, 'event-detail') },
  'event-detail-unregistered': { route: '/pages/detail/detail?id=dj-night-1999', ready: (p, h) => h.waitForData(p, (d) => d.ev && d.venue, 'event-detail-unregistered') },
  'event-register': { route: '/pages/register/register?id=dj-night-1999', ready: (p, h) => h.waitForData(p, (d) => d.ev && d.venue, 'event-register') },
  'register-success': { route: '/pages/success/success?id=dj-night-1999', ready: (p, h) => h.waitForData(p, (d) => d.ev && d.venue, 'register-success') },
  'my-events-incoming': { route: '/pages/my-events/my-events?view=upcoming', ready: (p, h) => h.waitForData(p, (d) => d.loading === false, 'my-events-incoming') },
  'heart-discover-grid': { route: '/pages/heart-discover/heart-discover', ready: (p, h) => h.waitForData(p, (d) => d.loading === false, 'heart-discover-grid') },
  'heart-my-profile': { route: '/pages/heart-my-profile/heart-my-profile', mine: true, ready: (p, h) => h.waitForMine(p, (d) => d.loading === false && d.tab === 'profile' && d.hasProfile === true, 'heart-my-profile') },
  'heart-edit-profile': { route: '/pages/heart-edit/heart-edit', ready: (p, h) => h.waitForData(p, (d) => d.form && d.form.displayName, 'heart-edit-profile') },
  'my-events-past': { route: '/pages/my-events/my-events?view=past', ready: (p, h) => h.waitForData(p, (d) => d.view === 'past' && d.loading === false, 'my-events-past') },
  'user-profile': { route: '/pages/profile/profile', ready: (p, h) => h.waitForData(p, (d) => d.user.nickName !== '' && d.statsLoading === false, 'user-profile') },
  'heart-lobby-swipe': { route: '/pages/heart/heart', ready: (p, h) => h.waitForData(p, (d) => d.loading === false && d.needsProfile === false && d.current && d.current.displayName, 'heart-lobby-swipe').then(() => h.sleep(800)) },
  'heart-candidate-profile': { route: `/pages/candidate/candidate?id=${H.mutualTargetId}`, ready: (p, h) => h.waitForData(p, (d) => d.c && d.c.displayName, 'heart-candidate-profile') },
  'heart-likes': { route: '/pages/heart-likes/heart-likes', mine: true, ready: (p, h) => h.waitForMine(p, (d) => d.loading === false && d.tab === 'results' && d.stats && d.stats.matchCount === 1, 'heart-likes') },
  'admin-heart-lobby': { route: '/pages/admin-heart/admin-heart', ready: (p, h) => h.waitForData(p, (d) => d.totalMatches === 1 && (d.matchPairs || []).length === 1, 'admin-heart-lobby') },
  'admin-heart-profile': { route: `/pages/admin-heart-profile/admin-heart-profile?id=${H.mutualTargetId}`, ready: (p, h) => h.waitForData(p, (d) => d.c && d.c.displayName, 'admin-heart-profile') },
  'admin-workbench': { route: '/pages/admin/admin', ready: (p, h) => h.waitForData(p, (d) => d.venue || (d.events || []).length > 0, 'admin-workbench') },
  'admin-event-list': { route: '/pages/admin-events/admin-events', ready: (p, h) => h.waitForData(p, (d) => d.loading === false || (d.events || []).length > 0, 'admin-event-list') },
  'admin-edit-event': { route: '/pages/admin-edit/admin-edit?id=dj-night-1999', ready: (p, h) => h.waitForData(p, (d) => d.form && d.form.title, 'admin-edit-event') },
};

// 名称归一:去掉装饰性引号/“页”后缀的常见变体,让规格语言宽松一点。
function resolveScreen(rawName) {
  const name = String(rawName || '')
    .replace(/^[“"']+|[”"']+$/g, '')
    .replace(/页$/, '')
    .trim();
  const candidates = [rawName, name, `${name}页`];
  for (const key of candidates) {
    if (SCREENS[key]) return { name: key, spec: SCREENS[key] };
  }
  // 全名包含匹配兜底(如 "心动 Lobby 划卡"页 → 心动 Lobby 划卡)
  for (const key of Object.keys(SCREENS)) {
    if (name === key || name.replace(/\s+/g, '') === key.replace(/\s+/g, '')) {
      return { name: key, spec: SCREENS[key] };
    }
  }
  throw new Error(`屏幕注册表里没有「${rawName}」。已知屏幕: ${Object.keys(SCREENS).join(' / ')}`);
}

module.exports = {
  SCREENS,
  resolveScreen,
  VISUAL_SCREENS,
  DESIGN_SCREENS,
  DESIGN_SEED_GROUPS,
  DESIGN_NEEDS_MUTUAL,
};
