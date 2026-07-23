// 邀请列表页(Date Invites,Phase 3 邀约):按方向(kind=sent|received)列出
// 约会邀约。数据来自共享 date-invite-store;点行直接全屏打开对应邀约界面
// (发出方 sent / 收到方 respond / 约成 done),关闭/婉拒/稍后回应回到本列表。
const inviteStore = require('../../utils/date-invite-store.js').getSharedDateInviteStore();

const COPY = {
  sent: {
    heading: '发出邀请',
    headingEn: 'INVITES SENT',
    emptyText: '在已配对对象的资料页点「邀请约会」发出第一个邀请。',
  },
  received: {
    heading: '收到邀请',
    headingEn: 'INVITES RECEIVED',
    emptyText: '收到的约会邀请会出现在这里。',
  },
};

// 状态 badge:收到的待回应用高亮样式(action);婉拒结果按决议 10 只在发出侧
// 以 badge 呈现,不弹层。
function badgeOf(view, kind) {
  if (view.status === 'confirmed') return { text: '已约成', action: false };
  if (view.status === 'declined') return { text: '已婉拒', action: false };
  return kind === 'received' ? { text: '待你回应', action: true } : { text: '等待回应', action: false };
}

function relTime(iso) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (!t) return '';
  const diff = Date.now() - t;
  const MIN = 60000;
  const H = 3600000;
  const DAY = 86400000;
  if (diff < H) return Math.max(1, Math.floor(diff / MIN)) + ' 分钟前';
  if (diff < DAY) return Math.floor(diff / H) + ' 小时前';
  const d = new Date(t);
  return (d.getMonth() + 1) + '月' + d.getDate() + '日';
}

function rowOf(view, kind) {
  // pending 只展示仍可赴约的场次;confirmed 只展示约定的那场。
  let events = view.events || [];
  if (view.status === 'pending') events = events.filter((e) => !e.expired);
  if (view.status === 'confirmed') events = events.filter((e) => e.id === view.confirmedEventId);
  const badge = badgeOf(view, kind);
  return {
    id: view.id,
    name: (view.other && view.other.displayName) || '',
    photo: (view.other && view.other.photo) || '',
    when: (kind === 'sent' ? '发出于 ' : '收到于 ') + relTime(view.createdAt),
    badge: badge.text,
    badgeAction: badge.action,
    acts: events.map((e) => [e.weekday, e.shortDate].filter(Boolean).join(' ') + ' · ' + e.title),
    message: view.message || '',
  };
}

module.exports = {
  data: {
    kind: 'received',
    heading: '',
    headingEn: '',
    emptyText: '',
    subline: '',
    invites: [],
    loaded: false,
  },

  onLoad(q) {
    const kind = q && q.kind === 'sent' ? 'sent' : 'received';
    this.kind = kind;
    this.setData({
      kind,
      heading: COPY[kind].heading,
      headingEn: COPY[kind].headingEn,
      emptyText: COPY[kind].emptyText,
    });
    this._unsub = inviteStore.subscribe((snap) => this.applySnapshot(snap));
    this.applySnapshot(inviteStore.snapshot());
  },

  onShow() {
    inviteStore.refresh().then(() => this.setData({ loaded: true }));
  },

  onUnload() {
    if (this._unsub) this._unsub();
    this._unsub = null;
  },

  applySnapshot(snap) {
    const kind = this.kind || 'received';
    const views = kind === 'sent' ? (snap.sent || []) : (snap.received || []);
    const invites = views.map((v) => rowOf(v, kind));
    const pendingCount = views.filter((v) => v.status === 'pending').length;
    const subline = invites.length === 0
      ? (kind === 'sent' ? '还没有发出的邀请' : '还没有收到的邀请')
      : invites.length + ' 个邀请 · ' + (kind === 'sent' ? 'TA 确认任一场即约成' : '确认一场即约成');
    this.setData({ invites, subline, pendingCount });
  },

  openInvite(e) {
    const id = e.currentTarget.dataset.id;
    const snap = inviteStore.snapshot();
    const views = this.kind === 'sent' ? snap.sent : snap.received;
    const view = (views || []).find((v) => v.id === id);
    if (view) inviteStore.openForInvite(view);
  },
};
