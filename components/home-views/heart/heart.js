const api = require('../../../utils/api.js');
const liveQuery = require('../../../utils/live-query.js');
const session = require('../../../utils/session.js');
const store = require('../../../utils/store.js');
const overlayRouter = require('../../../utils/overlay-router.js');
const heartProfileEvents = require('../../../utils/heart-profile-events.js');
const matchStore = require('../../../utils/heart-match-store.js').getSharedHeartMatchStore();
const heartBrowseCache = require('../../../utils/heart-browse-cache.js');
const { createHeartLobbySession } = require('../../../utils/heart-lobby-session.js');
const { decorateProfile } = require('../../../utils/heart-detail.js');

const EMPTY_DECK_REFRESH_MS = 5000;
const HEART_PROFILE_WATCH_REFRESH_MS = 350;
// openid 未就绪时延后再订阅 attitudes watch 的重试间隔(传输层重试在 live-query 内部)
const HEART_PROFILE_WATCH_RETRY_MS = 1000;

// Free-direction drag-to-decide. Threshold is the distance (px) the card must
// travel from the press point before a release commits like (right) / skip (left).
const CARD_SWIPE_THRESHOLD = 110;
const CARD_SWIPE_ACTIVATE = 8; // px before a move counts as a drag (vs a tap)
const CARD_TAP_MAX = 10; // movement under this on release is treated as a tap
const CARD_ROTATION_MAX = 22;
// 划卡飞出动画时长,与 styles/screens.wxss 里 fl-card-fly-out 关键帧的
// animation 时长保持一致(幽灵节点在动画结束后由 JS 销毁)。
const CARD_EXIT_MS = 300;

// 详情页点赞/跳过:整个全屏详情飞出(右=like,左=skip)的时长,与
// .fl-heart-detail--exit-* 的 transform transition 保持一致。
const DETAIL_EXIT_MS = 420;

function clamp01(v) { return Math.max(0, Math.min(1, v)); }

function ageNumFromRange(ageRange) {
  // ageRange is like "28 岁 · 双鱼座"; pull the leading number.
  const m = (ageRange || '').match(/\d+/);
  return m ? m[0] : '';
}

// Converted from a Page to a Component: one of the views hosted by
// pages/home/home, toggled with `hidden`. The heart-mine panel that used to live
// here now opens via the heart sub-nav.
Component({
  options: { styleIsolation: 'apply-shared' },
  data: {
    current: null, next: null, seekLabel: '',
    hasMatch: false, loading: true, empty: false, needsProfile: false, loadError: false,
    // 「上次是否有心动资料」的乐观提示(store.getHeartProfileHint),仅用于加载期决定
    // 是否钉住底部子导航:已知有资料才在 loading 帧渲染,未知/无资料则等 browse 确认
    // 有资料后才出现,避免无资料用户进入心动 tab 时子导航先闪后消。
    knownHasProfile: false,
    matchActionPending: false,
    // drag gesture state
    // 卡片 transform 的动画模式,wxml 据此选 transition:
    //   ''     静止/弹性回弹(弹性曲线)
    //   'drag' 跟手拖动(无 transition)
    //   'snap' 瞬时归位(无 transition;换卡后新卡直接出现在原位)
    // 约定:凡修改 cardDragX/Y/Rotation 的 setData 必须同时写入 cardAnim,
    // 否则 transform 会沿用上一次的 transition,出现意外的滑动/弹跳。
    cardAnim: '',
    cardDragging: false, cardDragX: 0, cardDragY: 0, cardDragRotation: 0,
    likeOpacity: 0, skipOpacity: 0,
    // 飞出动画的幽灵节点(松手瞬间的卡面快照 + 起止 transform),null 不渲染。
    // 飞出语义完全由它承担:动作在松手时立即提交,牌堆随提交自由换卡,
    // 幽灵与 current 互不相干,动画结束销毁。
    exitGhost: null,
    // fullscreen detail; detailExit: '' | 'like'(向右飞出) | 'skip'(向左飞出)
    expanded: false, detailExit: '', detailPhotoIdx: 0, ageNum: '',
  },

  lifetimes: {
    attached() {
      this.setData({ knownHasProfile: store.getHeartProfileHint() });
      this.ensureSession();
    },

    detached() {
      // 组件销毁后,仍在飞行的幽灵清理定时器、点赞响应等异步回调会迟到:
      // 各回调先查此标志再 setData,免得往已销毁的节点上写数据(基础库报错)。
      this._detached = true;
      if (this._session) this._session.dispose();
      if (this._cardTapIgnoreTimer) clearTimeout(this._cardTapIgnoreTimer);
    },
  },

  methods: {
    ensureSession() {
      if (this._session) return this._session;
      this._session = createHeartLobbySession({
        api,
        liveQuery,
        heartProfileEvents,
        matchStore,
        browseCache: heartBrowseCache,
        setHeartProfileHint: (has) => store.setHeartProfileHint(has),
        getOpenid: () => session.openid(),
        deckLimit: 30,
        emptyDeckRefreshMs: EMPTY_DECK_REFRESH_MS,
        watchRefreshMs: HEART_PROFILE_WATCH_REFRESH_MS,
        watchRetryMs: HEART_PROFILE_WATCH_RETRY_MS,
        getViewState: () => this.data,
        setViewState: (patch, options) => {
          this.applyViewState(patch, options);
        },
        // the heart-mine panel now lives behind the sub-nav; route there instead.
        openMineSheet: () => overlayRouter.replaceAll('/pages/heart-likes/heart-likes'),
        // First-time creation goes through the step-by-step wizard. Editing an
        // existing profile (empty-deck CTA, 我的资料页) still routes to heart-edit.
        openEditor: () => overlayRouter.open('/pages/heart-wizard/heart-wizard'),
        showToast: (opts) => wx.showToast(opts),
      });
      return this._session;
    },

    // Intercepts the session's view-state patches so we can decorate `current`
    // (photo carousel, gender icon, age, seeking label, …), derive the back
    // card, and populate the match takeover — without touching session wiring.
    applyViewState(patch, options) {
      patch = patch || {};
      options = options || {};
      const next = Object.assign({}, patch);

      if (Object.prototype.hasOwnProperty.call(patch, 'current')) {
        const decorated = patch.current ? decorateProfile(patch.current) : null;
        next.current = decorated;
        next.ageNum = decorated ? ageNumFromRange(decorated.ageRange) : '';
        next.next = this.deriveNextCard(decorated);
        // A new candidate resets the detail carousel + collapses the sheet.
        const prevId = this.data.current && (this.data.current.id || this.data.current._id);
        const nextId = decorated && (decorated.id || decorated._id);
        if (String(prevId || '') !== String(nextId || '')) {
          next.detailPhotoIdx = 0;
          next.expanded = false;
          // 换卡与卡片归位必须在同一次 setData 里原子完成:若分两次,前卡
          // (已换成新人)会有一帧停在松手位置,随后带着 transition 滑回原位。
          // 'snap' 模式关掉 transition,新卡直接出现在原位(飞出画面由幽灵
          // 节点独立承担,与这里的归位互不相干)。
          if (this.data.cardDragX || this.data.cardDragY) {
            Object.assign(next, this.cardSettlePatch('snap'));
          }
        }
      }

      this.setData(next, () => {
        if (options.afterRender) wx.nextTick(() => {});
      });
    },

    deckLength() {
      try {
        const state = this.ensureSession().getDebugState();
        return (state && state.deck && state.deck.length) || 0;
      } catch (e) {
        return 0;
      }
    },

    // Peek the upcoming deck card (purely decorative back card) without
    // mutating session state. getDebugState() exposes the live deck + index.
    deriveNextCard(decoratedCurrent) {
      try {
        const state = this._session && this._session.getDebugState && this._session.getDebugState();
        const deck = state && state.deck;
        if (!deck || !deck.length) return null;
        const idx = state.idx || 0;
        const raw = deck[(idx + 1) % deck.length];
        if (!raw) return null;
        const curId = decoratedCurrent && (decoratedCurrent.id || decoratedCurrent._id);
        const rawId = raw.id || raw._id;
        if (String(rawId || '') === String(curId || '')) return null;
        return decorateProfile(raw);
      } catch (e) {
        return null;
      }
    },

    // Called by the host when this view becomes visible.
    activate() {
      const session = this.ensureSession();
      this.settleCard('snap');
      // 进 tab 即在加载首帧前同步刷新提示:删除资料/换账号等场景可能在上次离开后变化。
      this.setData({ expanded: false, detailExit: '', knownHasProfile: store.getHeartProfileHint() });
      session.activate();
    },

    deactivate() {
      this.ensureSession().deactivate();
    },

    load(options) {
      return this.ensureSession().load(options);
    },

    retryLoad() {
      return this.ensureSession().load({ refresh: true });
    },

    startHeartProfileWatch() { this.ensureSession().startHeartProfileWatch(); },
    stopHeartProfileWatch() { this.ensureSession().stopHeartProfileWatch(); },
    startEmptyDeckRefresh() { this.ensureSession().startEmptyDeckRefresh(); },
    stopEmptyDeckRefresh() { this.ensureSession().stopEmptyDeckRefresh(); },

    // ── Decisions ──
    // ✕/♥ 按钮与划卡走同一套飞出动画(方向各自向左/向右)。
    onSkip() {
      if (!this.data.current || this.data.matchActionPending) return;
      this.flyOutCard(-1, 0);
    },
    skipCurrent() { return this.ensureSession().skipCurrent(); },
    skipProfileFromDetail(id) { return this.ensureSession().skipProfileFromDetail(id); },
    blockProfileFromDetail(id) { return this.ensureSession().blockProfileFromDetail(id); },
    onLike() {
      if (!this.data.current || this.data.matchActionPending) return;
      this.flyOutCard(1, 0);
    },
    likeCurrent(cur) { return this.ensureSession().likeCurrent(cur); },

    // 详情页点赞:整个全屏详情向右飞出(与划卡右滑同语义的"点赞成功"),
    // 同时发起点赞。成功后新卡已把详情收起,清掉飞出态不可见;失败
    // (网络/资料门禁)则详情滑回原位,错误提示由 session 弹出。
    onDetailLike() {
      if (!this.data.current || this.data.matchActionPending || this.data.detailExit) return;
      this.setData({ detailExit: 'like' });
      const animDone = new Promise((resolve) => setTimeout(resolve, DETAIL_EXIT_MS));
      Promise.all([this.likeCurrent(), animDone]).then(() => {
        this.setData({ detailExit: '' });
      });
    },

    // 详情页跳过:与点赞同一套飞出动画,方向相反(向左)。跳过是纯本地推进,
    // 立即换卡(藏在飞出的详情后面),动画结束后清掉飞出态不可见。
    onDetailSkip() {
      if (!this.data.current || this.data.matchActionPending || this.data.detailExit) return;
      this.setData({ detailExit: 'skip' });
      setTimeout(() => { this.setData({ detailExit: '' }); }, DETAIL_EXIT_MS);
      this.skipCurrent();
    },

    // ── Free-direction drag gesture ──
    onCardTouchStart(e) {
      if (!this.data.current || this.data.matchActionPending || this.data.expanded || this.data.exitGhost) return;
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return;
      this._cardTouchStartX = t.clientX;
      this._cardTouchStartY = t.clientY;
      this._cardTouchDragged = false;
    },

    onCardTouchMove(e) {
      if (this._cardTouchStartX === undefined || this.data.matchActionPending || this.data.exitGhost) return;
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return;
      const dx = t.clientX - this._cardTouchStartX;
      const dy = t.clientY - this._cardTouchStartY;
      if (!this._cardTouchDragged && Math.max(Math.abs(dx), Math.abs(dy)) < CARD_SWIPE_ACTIVATE) return;
      this._cardTouchDragged = true;
      const rotate = Math.max(-CARD_ROTATION_MAX, Math.min(CARD_ROTATION_MAX, dx * 0.05));
      const progress = clamp01(Math.max(Math.abs(dx), Math.abs(dy)) / CARD_SWIPE_THRESHOLD);
      this.setData({
        cardAnim: 'drag',
        cardDragging: true,
        cardDragX: Math.round(dx),
        cardDragY: Math.round(dy),
        cardDragRotation: Math.round(rotate * 10) / 10,
        likeOpacity: dx >= 0 ? progress : 0,
        skipOpacity: dx < 0 ? progress : 0,
      });
    },

    onCardTouchEnd(e) {
      if (this._cardTouchStartX === undefined) return;
      const t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]);
      const dx = t ? t.clientX - this._cardTouchStartX : this.data.cardDragX;
      const dy = t ? t.clientY - this._cardTouchStartY : this.data.cardDragY;
      const startX = this._cardTouchStartX;
      const dragged = this._cardTouchDragged;
      this._cardTouchStartX = undefined;
      this._cardTouchStartY = undefined;
      this._cardTouchDragged = false;

      const moved = Math.sqrt(dx * dx + dy * dy);
      const outside = Math.max(Math.abs(dx), Math.abs(dy)) > CARD_SWIPE_THRESHOLD;

      if (!outside) {
        // Near-stationary tap → navigate the current person's photos by half.
        if (!dragged && moved < CARD_TAP_MAX) {
          this.navigateFrontPhoto(startX, t);
        }
        this.settleCard('');
        return;
      }
      this.flyOutCard(dx, dy);
    },

    // 滑过阈值(或点 ✕/♥ 按钮):把松手瞬间的卡面快照交给幽灵节点飞出屏幕,
    // 动作立即提交 —— 幽灵与牌堆数据彻底解耦,换卡/弹层随时发生都不影响
    // 飞行中的画面。跳过同步换卡(藏在幽灵下面);点赞在途期间前卡隐藏、
    // 露出背卡(视觉上牌堆已前进),失败则幽灵销毁、前卡从松手位置弹回,
    // 错误提示由 session 弹出。
    flyOutCard(dx, dy) {
      if (this.data.exitGhost) return;
      const like = dx >= 0;
      if (!like && this.deckLength() <= 1) {
        // 仅剩最后一位:跳过不会换卡(session 只弹提示),卡片弹回即可。
        this.skipCurrent();
        this.settleCard('');
        return;
      }
      const card = this.data.current;
      if (!card) return;
      const d = this.data;
      const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const dist = Math.round((win.windowWidth || 375) * 1.3);
      const ghost = {
        id: card.id || card._id,
        card,
        photoIdx: d.detailPhotoIdx,
        seekLabel: d.seekLabel,
        like,
        fromX: d.cardDragX,
        fromY: d.cardDragY,
        fromR: d.cardDragRotation,
        toX: like ? dist : -dist,
        toY: Math.round(d.cardDragY * 1.5),
        toR: like ? CARD_ROTATION_MAX : -CARD_ROTATION_MAX,
      };
      this.setData({ exitGhost: ghost });
      const animDone = new Promise((resolve) => setTimeout(resolve, CARD_EXIT_MS));
      const action = Promise.resolve(like ? this.likeCurrent(card) : this.skipCurrent());
      Promise.all([animDone, action]).then(([, ok]) => {
        if (this._detached) return;
        // 动画与提交都结束才销毁幽灵。成功:前卡已随换卡归位('snap' 为空操
        // 作);点赞失败:同一次 setData 里销毁幽灵 + 前卡带弹性弹回原位。
        this.setData(Object.assign({ exitGhost: null }, this.cardSettlePatch(ok === false ? '' : 'snap')));
      }).catch(() => {
        if (this._detached) return;
        // 提交环节抛错也要销毁幽灵,否则前卡被一直隐藏。
        this.setData(Object.assign({ exitGhost: null }, this.cardSettlePatch('')));
      });
    },

    // Tap on the left/right half of the front photo to step through photos.
    navigateFrontPhoto(startX, touch) {
      const cur = this.data.current;
      if (!cur || !cur.hasMultiplePhotos) return;
      const n = (cur.photoItems || []).length;
      if (n <= 1) return;
      const x = startX !== undefined ? startX : (touch ? touch.clientX : 0);
      const half = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()).windowWidth / 2;
      const left = x < half;
      const idx = left
        ? (this.data.detailPhotoIdx - 1 + n) % n
        : (this.data.detailPhotoIdx + 1) % n;
      this.setData({ detailPhotoIdx: idx });
    },

    // 卡片归位的统一 patch。mode='snap' 瞬时归位(换卡/进 Match 弹层后),
    // mode=''(默认)带弹性 transition 弹回(小幅拖动松手、点赞失败)。
    cardSettlePatch(mode) {
      return {
        cardAnim: mode || '',
        cardDragging: false, cardDragX: 0, cardDragY: 0, cardDragRotation: 0,
        likeOpacity: 0, skipOpacity: 0,
      };
    },

    settleCard(mode) {
      const d = this.data;
      if (!d.cardDragging && !d.cardDragX && !d.cardDragY
        && !d.cardDragRotation && !d.likeOpacity && !d.skipOpacity) return;
      this.setData(this.cardSettlePatch(mode));
    },

    // ── Fullscreen detail ──
    toggleExpand() {
      if (this.data.expanded) {
        this.collapse();
        return;
      }
      // 幽灵飞行期间不展开详情:点赞在途时 current 可能马上换人,
      // 详情打开后内容会在用户眼前被换掉。
      if (this.data.exitGhost) return;
      this.setData({ expanded: true });
    },
    collapse() {
      this.setData({ expanded: false });
    },
    // profile-detail emits photochange; the deck owns detailPhotoIdx so the
    // front card and the expanded detail step through photos in sync.
    onDetailPhotoChange(e) {
      const index = Number(e && e.detail && e.detail.index);
      if (!Number.isFinite(index)) return;
      this.setData({ detailPhotoIdx: index });
    },

    // Confirmed 屏蔽 emitted by the shared profile-detail component.
    onDetailBlock() {
      const cur = this.data.current;
      const id = cur && (cur.id || cur._id);
      this.setData({ expanded: false });
      if (id) this.blockProfileFromDetail(id);
    },

    showProfileRequired() {
      this.setData({
        current: null, next: null, seekLabel: '', hasMatch: false,
        matchActionPending: false,
        loading: false, empty: true, needsProfile: true, loadError: false,
        expanded: false,
      });
    },

    // Match 庆祝层已提升到 app 级(home 顶层的 match-takeover 组件 + heart-match-store),
    // 不再由本视图渲染或托管按钮。

    goEdit() {
      this.ensureSession().openCreateProfileAfterLogin();
    },
    openCreateProfileAfterLogin() {
      return this.ensureSession().openCreateProfileAfterLogin();
    },
  },
});
