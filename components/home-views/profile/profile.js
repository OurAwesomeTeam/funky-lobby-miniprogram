const data = require('../../../utils/data.js');
const api = require('../../../utils/api.js');
const myEvents = require('../../../utils/myEvents.js');
const overlayRouter = require('../../../utils/overlay-router.js');
const heartProfileEvents = require('../../../utils/heart-profile-events.js');
const eventsStore = require('../../../utils/events-store.js').getSharedEventsStore();
const inviteStore = require('../../../utils/date-invite-store.js').getSharedDateInviteStore();

// Converted from a Page to a Component: one of the views hosted by
// pages/home/home, toggled with `hidden`. profile is shared by both the user
// and admin tab sets, so it is always mounted.
//
// 身份恒由 OpenID 确定(ADR 0001):头部资料优先用该用户的心动资料(用户名取
// displayName、头像取主图 photos[0])——心动资料优先级最高,会覆盖 users 记录;
// 没有心动资料才用 users 记录上的展示资料(报名时填写的昵称/头像),哪一项都没有
// 才显示占位首字母。不存在登录/退出。
Component({
  options: { styleIsolation: 'apply-shared' },
  data: {
    user: data.USER,
    statsLoading: false,
    // 「我的点赞」入口副题的计数(收到点赞/互相心动),走既有 receivedCount 接口。
    heartStats: { received: 0, mutual: 0 },
    // 视觉快照就绪标记:首次计数请求(无论成败)返回后置 true,截图不再有计数竞态。
    heartStatsLoaded: false,
    // Invites 统计组(Phase 3 邀约):等待回应中的发出/收到邀约数,来自共享邀约 store。
    inviteCounts: { sent: 0, received: 0 },
  },

  methods: {
    // Called by the host when this view becomes visible. Identity is read once
    // whoami has settled (so the header does not flash a placeholder on a cold
    // start straight to this tab); event stats render from the shared store's
    // cache and revalidate silently in the background.
    // 宿主在 overlay 关闭后会不配对地再次 activate,所以引用计数只在状态翻转时增减。
    activate() {
      this._active = true;
      if (!this._storeActive) {
        this._storeActive = true;
        eventsStore.activate();
      } else {
        eventsStore.load();
      }
      if (!this._loaded) {
        this._loaded = true;
        const app = getApp();
        Promise.resolve(app && app.ready).then(() => {
          this.refresh();
          this.loadHeartStats();
          inviteStore.refresh();
        });
        return;
      }
      this.loadHeartStats();
      inviteStore.refresh();
      // Re-read identity on every (re)activation, not just the first: a profile
      // supplied/edited elsewhere this session (e.g. the registration card) must
      // show up here without an app restart. refresh() is diff-based, so an
      // unchanged identity does not re-render.
      this.refresh();
    },

    deactivate() {
      this._active = false;
      if (this._storeActive) {
        this._storeActive = false;
        eventsStore.deactivate();
      }
    },

    refresh() {
      const g = getApp().globalData.user;
      const usersNick = (g && g.nickName) || '';
      const usersAvatar = (g && g.avatar) || null;
      this.resolveIdentity(usersNick, usersAvatar);

      if (!this.data.user.upcoming && !this.data.user.past && !this.data.statsLoading) {
        this.setData({ statsLoading: true });
      }
      // Loading is driven by activate()/the store subscription; refresh() only
      // mirrors identity + current stats, so it can run on every activation.
      this.applyEventStats(eventsStore.snapshot());
    },

    // Patch identity fields via dot-paths so the avatar <image> / header don't
    // re-render on a plain tab return (which flashes). 昵称为空时回到占位首字母。
    applyIdentity(nickName, avatar) {
      const g = getApp().globalData.user;
      const initial = nickName
        ? ((g && g.initial) || nickName.slice(0, 1).toUpperCase())
        : data.USER.initial;
      const patch = {};
      if (this.data.user.nickName !== nickName) patch['user.nickName'] = nickName;
      if (this.data.user.avatar !== avatar) patch['user.avatar'] = avatar;
      if (this.data.user.initial !== initial) patch['user.initial'] = initial;
      if (Object.keys(patch).length) this.setData(patch);
    },

    // 解析头部身份:心动资料优先级最高,覆盖 users 记录。已取过则用缓存同步合成
    // (再激活不闪);没取过才先用 users 记录占位、取回后覆盖。心动资料新建/编辑会
    // bump heartProfileEvents 版本号,版本变了在后台重取(仍先显示旧缓存,不回退到
    // users 值),一次会话通常只取一次。
    resolveIdentity(usersNick, usersAvatar) {
      if (this._heartProfile !== undefined) {
        this.applyResolvedIdentity(this._heartProfile, usersNick, usersAvatar);
      } else {
        this.applyIdentity(usersNick, usersAvatar);
      }

      const version = heartProfileEvents.currentVersion();
      // 已取过且版本未变 → 缓存新鲜,无需再取。
      if (this._heartProfile !== undefined && this._heartProfileVersion === version) return;
      if (this._heartProfilePending) return;
      this._heartProfilePending = true;
      api.myHeartProfile()
        .then((profile) => {
          this._heartProfile = profile || null; // null 也缓存:没有心动资料就不再重取
          this._heartProfileVersion = version;  // 仅成功时记下版本(失败保留旧值、下次重试)
          const cur = getApp().globalData.user;
          this.applyResolvedIdentity(this._heartProfile, (cur && cur.nickName) || '', (cur && cur.avatar) || null);
        })
        .catch(() => {})
        .then(() => { this._heartProfilePending = false; });
    },

    // 合成并应用最终身份:心动资料的用户名(displayName)/主图(photos[0])优先,
    // 缺哪一项就回退到 users 记录的昵称/头像,再没有由 applyIdentity 落到占位。
    applyResolvedIdentity(profile, usersNick, usersAvatar) {
      const photos = (profile && Array.isArray(profile.photos)) ? profile.photos : [];
      const heartNick = (profile && profile.displayName) || '';
      const heartAvatar = photos[0] || null;
      this.applyIdentity(heartNick || usersNick, heartAvatar || usersAvatar);
    },

    // 活动数(即将到来/过往)从共享 store 的快照派生;store 每次变更经 subscribe
    // 推回,这里只做纯计算 + diff 后的 setData。
    applyEventStats(snap) {
      if (!snap.loaded) {
        if (!this.data.statsLoading) this.setData({ statsLoading: true });
        return;
      }
      const split = myEvents.split(myEvents.merge(snap.mine, snap.favEvents));
      const patch = {};
      if (this.data.user.upcoming !== split.upcoming.length) patch['user.upcoming'] = split.upcoming.length;
      if (this.data.user.past !== split.past.length) patch['user.past'] = split.past.length;
      if (this.data.statsLoading) patch.statsLoading = false;
      if (Object.keys(patch).length) this.setData(patch);
    },

    // 心动入口计数:每次激活重取(diff 后 setData,数字未变不重渲染);失败保留旧值。
    loadHeartStats() {
      if (this._heartStatsPending) return;
      this._heartStatsPending = true;
      api.heartReceivedCount()
        .then((d) => {
          const received = (d && d.receivedLikeCount) || 0;
          const mutual = (d && d.matchCount) || 0;
          const patch = {};
          if (this.data.heartStats.received !== received) patch['heartStats.received'] = received;
          if (this.data.heartStats.mutual !== mutual) patch['heartStats.mutual'] = mutual;
          if (Object.keys(patch).length) this.setData(patch);
        })
        .catch(() => {})
        .then(() => {
          this._heartStatsPending = false;
          if (!this.data.heartStatsLoaded) this.setData({ heartStatsLoaded: true });
        });
    },

    // Invites 计数:订阅共享邀约 store,只数等待回应中的 pending(约成/婉拒不计)。
    applyInviteCounts(snap) {
      const counts = (snap && snap.counts) || {};
      const sent = counts.sentPending || 0;
      const received = counts.receivedPending || 0;
      const patch = {};
      if (this.data.inviteCounts.sent !== sent) patch['inviteCounts.sent'] = sent;
      if (this.data.inviteCounts.received !== received) patch['inviteCounts.received'] = received;
      if (Object.keys(patch).length) this.setData(patch);
    },

    goHeartProfile() { overlayRouter.open('/pages/heart-my-profile/heart-my-profile'); },
    goHeartLikes() { overlayRouter.open('/pages/heart-likes/heart-likes'); },
    goMyEvents() { overlayRouter.open('/pages/my-events/my-events?view=upcoming'); },
    goPastEvents() { overlayRouter.open('/pages/my-events/my-events?view=past'); },
    goInvitesSent() { overlayRouter.open('/pages/heart-invites/heart-invites?kind=sent'); },
    goInvitesReceived() { overlayRouter.open('/pages/heart-invites/heart-invites?kind=received'); },
  },

  lifetimes: {
    attached() {
      this._unsubscribe = eventsStore.subscribe((snap) => this.applyEventStats(snap));
      this._unsubscribeInvites = inviteStore.subscribe((snap) => this.applyInviteCounts(snap));
      this.applyInviteCounts(inviteStore.snapshot());
    },
    detached() {
      this.deactivate();
      if (this._unsubscribe) {
        this._unsubscribe();
        this._unsubscribe = null;
      }
      if (this._unsubscribeInvites) {
        this._unsubscribeInvites();
        this._unsubscribeInvites = null;
      }
    },
  },
});
