// heart-mine panel — shows EITHER the profile view (个人资料) OR the results
// view (点赞) depending on `initTab`. Shared by 点赞页/我的资料页 two thin hosts and
// the swipe-up sheet on the heart Lobby, so the markup and data-loading logic
// live in one place. The results view has three flat categories (收到点赞 /
// 我的 Match / 赞过谁) switched locally via `cat`.
const api = require('../../utils/api.js');
const overlayRouter = require('../../utils/overlay-router.js');
const heartDetail = require('../../utils/heart-detail.js');
const heartProfileEvents = require('../../utils/heart-profile-events.js');
const liveQuery = require('../../utils/live-query.js');
const store = require('../../utils/store.js');
const relationsStore = require('../../utils/heart-relations-store.js').getSharedHeartRelationsStore();

const LOCK_GRID_MAX = 12;

// 模块级缓存(stale-while-revalidate):面板随 overlay 销毁重建,从划卡切到
// "点赞"时先渲染上次结果、后台静默刷新。只缓存资料半边(hasProfile/me);
// 点赞/Match/赞过谁在共享的 heart-relations-store 里,经 subscribe 收变更。
// 按 openid 隔离,身份变化即失效;load() 拿到新数据后回写。
let viewCache = null; // { openid, view }

function readViewCache(openid) {
  return (openid && viewCache && viewCache.openid === openid) ? viewCache.view : null;
}

function patchViewCache(openid, patch) {
  if (!openid) return;
  viewCache = { openid, view: Object.assign({}, readViewCache(openid) || {}, patch) };
}

function currentOpenid() {
  return ((getApp().globalData || {}).openid) || null;
}

function normalizeTab(tab) { return tab === 'results' ? 'results' : 'profile'; }

function lockSlots(count) {
  const n = Math.max(0, Math.min(Number(count) || 0, LOCK_GRID_MAX));
  const slots = [];
  for (let i = 0; i < n; i += 1) slots.push(i);
  return slots;
}

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    // Initial tab to open on first render: 'profile' (个人资料) | 'results' (点赞).
    initTab: {
      type: String,
      value: 'profile',
      observer(value) {
        this.setData({ tab: normalizeTab(value) });
      },
    },
    // When true (the standalone page) the panel loads on attach and on every
    // page show. When false (the Lobby sheet) the host triggers reload() lazily.
    auto: { type: Boolean, value: true },
  },
  data: {
    tab: 'profile', cat: 'match', loading: true, hasProfile: false, me: null,
    stats: { receivedLikeCount: 0, matchCount: 0 }, matches: [],
    liked: [], lockSlots: [],
    genderLabel: '—', genderMark: '',
  },

  // 把"资料是否存在 + 是否加载中"上抛给宿主页(点赞页/我的资料页),宿主据此
  // 决定是否显示心动子导航:无资料时子导航的其它目的地也都进不去,应一并隐藏。
  // 带上 loading 是为了让宿主在加载期间先保持子导航可见,避免有资料的用户每次
  // 进页都闪一下(规则见宿主的 onProfileState:loading || hasProfile 才显示)。
  observers: {
    'hasProfile, loading': function observeProfileState(hasProfile, loading) {
      this.triggerEvent('profilestate', { hasProfile: !!hasProfile, loading: !!loading });
    },
  },

  lifetimes: {
    attached() {
      const cached = readViewCache(currentOpenid());
      const snap = relationsStore.snapshot();
      this._unsubscribeRelations = relationsStore.subscribe((s) => this.applyRelations(s));
      this.setData(Object.assign(
        { tab: normalizeTab(this.data.initTab) },
        cached ? Object.assign({}, cached, { loading: false }) : null,
        snap.loaded ? this.relationsPatch(snap) : null
      ));
    },

    detached() {
      this.stopMyHeartProfileWatch();
      if (this._unsubscribeRelations) this._unsubscribeRelations();
      this._unsubscribeRelations = null;
      this.deactivateRelations();
    },
  },

  pageLifetimes: {
    // Fires on the host page's first show and every return. Auto hosts (the
    // standalone page) always refresh; the Lobby sheet only refreshes once it
    // has been opened at least once.
    show() { if (this.data.auto || this._everLoaded) this.reload(); },
    hide() {
      this.stopMyHeartProfileWatch();
      this.deactivateRelations();
    },
  },

  methods: {
    // Public: (re)load profile, stats and matches. Called by the host sheet when
    // it opens, and automatically by the standalone page.
    reload() {
      this._everLoaded = true;
      this.load();
    },

    load() {
      const seq = (this._loadSeq || 0) + 1;
      this._loadSeq = seq;
      this.startMyHeartProfileWatch();
      this.activateRelations();
      const openid = currentOpenid();
      const cached = readViewCache(openid);
      // 有缓存先渲染旧数据,不进 loading 骨架;后台刷新落地后覆盖。
      if (cached) this.setData(Object.assign({}, cached, { loading: false }));
      else this.setData({ loading: true });
      api.myHeartProfile().then((doc) => {
        if (this._loadSeq !== seq) return;
        if (!doc) {
          patchViewCache(openid, { hasProfile: false, me: null });
          // 同步持久化提示,让心动主视图下次进 tab 加载期即按无资料处理(不渲染子导航)。
          store.setHeartProfileHint(false);
          this.setData({ hasProfile: false, me: null, loading: false });
          return;
        }
        const me = heartDetail.decorateProfile(doc);
        const patch = {
          hasProfile: true, me,
          genderLabel: me.genderLabel || '—', genderMark: me.genderMark || '',
        };
        patchViewCache(openid, patch);
        store.setHeartProfileHint(true);
        this.setData(Object.assign({}, patch, { loading: false }));
      }).catch(() => {
        if (this._loadSeq === seq) this.setData({ loading: false });
      });
    },

    // ── 心动关系数据(收到点赞 / Match / 赞过谁):共享 store 的消费方 ──
    relationsPatch(snap) {
      return {
        stats: snap.stats,
        matches: snap.matches,
        liked: snap.liked,
        lockSlots: lockSlots(snap.stats.receivedLikeCount),
      };
    },

    applyRelations(snap) {
      if (snap.loaded) this.setData(this.relationsPatch(snap));
    },

    // activate/deactivate 必须成对(store 按引用计数维持 attitudes watch),
    // 面板可见期间只 activate 一次,后续 load() 只触发 store 重拉。
    activateRelations() {
      if (this._relationsActive) {
        relationsStore.load();
        return;
      }
      this._relationsActive = true;
      relationsStore.activate();
    },

    deactivateRelations() {
      if (!this._relationsActive) return;
      this._relationsActive = false;
      relationsStore.deactivate();
    },

    switchCat(e) {
      const cat = e.currentTarget.dataset.cat;
      if (!cat || cat === this.data.cat) return;
      this.setData({ cat });
    },
    goEdit() { overlayRouter.open('/pages/heart-edit/heart-edit'); },
    openMatch(e) {
      const id = e.currentTarget.dataset.id;
      if (!id) return;
      overlayRouter.open('/pages/candidate/candidate?id=' + encodeURIComponent(id) + '&matched=1&from=match');
    },
    openLiked(e) {
      const id = e.currentTarget.dataset.id;
      if (!id) return;
      overlayRouter.open('/pages/candidate/candidate?id=' + encodeURIComponent(id) + '&relation=liked&from=match');
    },
    cancelLike(e) {
      const id = e.currentTarget.dataset.id;
      if (!id) return;
      wx.showModal({
        title: '取消点赞', content: '取消后将撤回你对 TA 的点赞，TA 不会知道你曾点赞过。',
        confirmText: '取消点赞', confirmColor: '#d9534f',
        success: (r) => {
          if (!r.confirm) return;
          wx.showLoading({ title: '处理中', mask: true });
          api.cancelHeartUserLike(id)
            // markChanged:取消点赞后 TA 重新可浏览,划卡牌组下次 activate 时整组刷新;
            // removeLiked:就地改共享缓存,列表立即少这一项,不等重拉。
            .then(() => {
              heartProfileEvents.markChanged();
              relationsStore.removeLiked(id);
              wx.hideLoading();
              this.load();
            })
            .catch((err) => { wx.hideLoading(); wx.showToast({ title: (err && err.msg) || '操作失败', icon: 'none' }); });
        },
      });
    },

    removeProfile() {
      wx.showModal({
        title: '删除资料', content: '确定删除心动资料？会清空你的心动结果。',
        confirmText: '删除', confirmColor: '#d9534f',
        success: (r) => {
          if (!r.confirm) return;
          wx.showLoading({ title: '删除中', mask: true });
          api.deleteHeartProfile()
            // reset:服务端连带清掉关系数据,共享缓存同步清空,不让旧列表闪现。
            .then(() => {
              heartProfileEvents.markChanged();
              relationsStore.reset();
              // 同步清掉本组件的模块级资料缓存(只存资料半边)。否则同一会话稍后经
              // deep link 再开"个人资料"页,attached() 会先用旧缓存渲染已删除的资料,
              // 等请求回来才翻成无资料。等同于原 this.load() 在 no_profile 分支写的缓存。
              patchViewCache(currentOpenid(), { hasProfile: false, me: null });
              // 一并清除持久化提示:否则回到心动 Lobby 加载期会按「有资料」钉住子导航,
              // 等 browse 返回 no_profile 再卸载,正是要消除的闪现。
              store.setHeartProfileHint(false);
              wx.hideLoading();
              // 删除资料后离开"个人资料"页,回到心动 Lobby 介绍页:markChanged 已
              // 让心动主视图在 activate 时重新加载,服务端返回 no_profile → needsProfile,
              // 介绍页(无子导航)即显示。留在本页只会渲染空资料且子导航仍在。
              overlayRouter.toHomeView('heart');
            })
            .catch((e) => { wx.hideLoading(); wx.showToast({ title: (e && e.msg) || '删除失败', icon: 'none' }); });
        },
      });
    },

    startMyHeartProfileWatch() {
      const g = getApp().globalData || {};
      const openid = g.openid;
      if (!openid) {
        this.stopMyHeartProfileWatch();
        return;
      }
      if (this._heartProfileWatcher && this._heartProfileWatchOpenid === openid) return;
      this.stopMyHeartProfileWatch();
      this._heartProfileWatchOpenid = openid;
      this._heartProfileWatcher = liveQuery.subscribe({
        collection: 'heartProfiles',
        where: { _openid: openid },
        onData: () => this.load(),
      });
    },

    stopMyHeartProfileWatch() {
      if (this._heartProfileWatcher) this._heartProfileWatcher();
      this._heartProfileWatcher = null;
      this._heartProfileWatchOpenid = null;
    },
  },
});
