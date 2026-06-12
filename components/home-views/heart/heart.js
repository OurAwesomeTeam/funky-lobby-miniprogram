const api = require('../../../utils/api.js');
const liveQuery = require('../../../utils/live-query.js');
const session = require('../../../utils/session.js');
const overlayRouter = require('../../../utils/overlay-router.js');
const heartProfileEvents = require('../../../utils/heart-profile-events.js');
const heartMatchEvents = require('../../../utils/heart-match-events.js');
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

// 详情页点赞/跳过:整个全屏详情飞出(右=like,左=skip)的时长,与
// .fl-heart-detail--exit-* 的 transform transition 保持一致。
const DETAIL_EXIT_MS = 420;

// Decorative wine hearts scattered behind the "It's a Match!" takeover.
const MATCH_HEARTS = [
  { l: 6, t: 9, s: 54, r: -16, o: 0.9 }, { l: 78, t: 6, s: 40, r: 14, o: 0.7 },
  { l: 40, t: 4, s: 38, r: -8, o: 0.55 }, { l: 88, t: 30, s: 30, r: 22, o: 0.6 },
  { l: 2, t: 38, s: 34, r: 10, o: 0.7 }, { l: 66, t: 46, s: 40, r: -18, o: 0.5 },
  { l: 16, t: 62, s: 46, r: 12, o: 0.85 }, { l: 84, t: 66, s: 52, r: -14, o: 0.9 },
  { l: 46, t: 76, s: 28, r: 6, o: 0.6 }, { l: 4, t: 84, s: 32, r: -10, o: 0.7 },
  { l: 72, t: 88, s: 38, r: 16, o: 0.75 }, { l: 30, t: 92, s: 22, r: -6, o: 0.5 },
  { l: 58, t: 20, s: 34, r: 8, o: 0.45 }, { l: 24, t: 30, s: 20, r: -12, o: 0.5 },
  { l: 50, t: 13, s: 34, r: 18, o: 0.5 }, { l: 92, t: 16, s: 34, r: -10, o: 0.5 },
  { l: 12, t: 22, s: 26, r: 6, o: 0.6 }, { l: 36, t: 24, s: 30, r: -16, o: 0.4 },
  { l: 76, t: 26, s: 30, r: 12, o: 0.42 }, { l: 50, t: 38, s: 44, r: -8, o: 0.5 },
  { l: 8, t: 52, s: 40, r: 14, o: 0.58 }, { l: 92, t: 48, s: 36, r: -12, o: 0.5 },
  { l: 36, t: 54, s: 36, r: 8, o: 0.45 }, { l: 60, t: 60, s: 46, r: -16, o: 0.62 },
  { l: 2, t: 70, s: 32, r: 10, o: 0.45 }, { l: 48, t: 64, s: 32, r: -6, o: 0.4 },
  { l: 26, t: 74, s: 22, r: 16, o: 0.55 }, { l: 66, t: 78, s: 32, r: -10, o: 0.45 },
  { l: 90, t: 82, s: 40, r: 8, o: 0.55 }, { l: 14, t: 96, s: 18, r: -14, o: 0.45 },
  { l: 54, t: 94, s: 16, r: 10, o: 0.4 },
];

function clamp01(v) { return Math.max(0, Math.min(1, v)); }

function ageNumFromRange(ageRange) {
  // ageRange is like "28 岁 · 双鱼座"; pull the leading number.
  const m = (ageRange || '').match(/\d+/);
  return m ? m[0] : '';
}

function shortName(name) {
  return (name || '').split(' ')[0];
}

// Converted from a Page to a Component: one of the views hosted by
// pages/home/home, toggled with `hidden`. The heart-mine panel that used to live
// here now opens via the heart sub-nav.
Component({
  options: { styleIsolation: 'apply-shared' },
  data: {
    current: null, next: null, seekLabel: '',
    hasMatch: false, loading: true, empty: false, needsProfile: false, loadError: false,
    matchCelebrating: false, matchActionPending: false,
    // drag gesture state
    cardDragging: false, cardDragX: 0, cardDragY: 0, cardDragRotation: 0,
    likeOpacity: 0, skipOpacity: 0,
    // fullscreen detail; detailExit: '' | 'like'(向右飞出) | 'skip'(向左飞出)
    expanded: false, detailExit: '', detailPhotoIdx: 0, ageNum: '',
    // match takeover
    matchedName: '', matchedPhoto: '', mePhoto: '', matchOrigin: '',
    matchHearts: MATCH_HEARTS.map(function (h, i) { return Object.assign({ k: i }, h); }),
  },

  lifetimes: {
    attached() {
      this.ensureSession();
    },

    detached() {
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
        heartMatchEvents,
        browseCache: heartBrowseCache,
        getOpenid: () => session.openid(),
        deckLimit: 30,
        emptyDeckRefreshMs: EMPTY_DECK_REFRESH_MS,
        watchRefreshMs: HEART_PROFILE_WATCH_REFRESH_MS,
        watchRetryMs: HEART_PROFILE_WATCH_RETRY_MS,
        getViewState: () => this.data,
        setViewState: (patch, options) => {
          this.applyViewState(patch, options);
        },
        resetCardDrag: () => this.resetCardDrag(),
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
        }
      }

      if (patch.matchCelebrating) {
        // 庆祝层画在划卡区内(z-60),压不过 fixed 的全屏详情(z-400):弹层接管时
        // 必须收起详情,否则"详情页点赞命中互相心动"看起来什么都没发生。
        next.expanded = false;
        const matched = this._session && this._session.getMatchedProfile && this._session.getMatchedProfile();
        const cur = next.current || this.data.current;
        const matchedPhoto = (matched && matched.photo) || (cur && cur.photo) || '';
        const matchedName = shortName((matched && matched.displayName) || (cur && cur.displayName) || '');
        next.matchedName = matchedName;
        next.matchedPhoto = matchedPhoto;
        // 自己的照片取自心动资料(身份只认 OpenID,没有产品登录层的头像可用)。
        // 异步取回前先留空,绝不能用对方照片占位,否则两个相框是同一个人。
        const profileVersion = heartProfileEvents.currentVersion();
        if (this._mePhotoVersion !== profileVersion) this._mePhoto = '';
        next.mePhoto = this._mePhoto || '';
        if (!this._mePhoto) {
          this._mePhotoVersion = profileVersion;
          api.myHeartProfile().then((p) => {
            const photo = (p && p.photo) || '';
            if (!photo) return;
            this._mePhoto = photo;
            if (this.data.matchCelebrating) this.setData({ mePhoto: photo });
          }).catch(() => {});
        }
      }

      this.setData(next, () => {
        if (options.afterRender) wx.nextTick(() => {});
      });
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
      this.resetCardDrag();
      this.setData({ expanded: false, detailExit: '' });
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
    onSkip() { this.skipCurrent(); },
    skipCurrent() { return this.ensureSession().skipCurrent(); },
    skipProfileFromDetail(id) { return this.ensureSession().skipProfileFromDetail(id); },
    blockProfileFromDetail(id) { return this.ensureSession().blockProfileFromDetail(id); },
    onLike() { this.ensureSession().likeCurrent(); },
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
      if (!this.data.current || this.data.matchCelebrating || this.data.matchActionPending || this.data.expanded) return;
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return;
      this._cardTouchStartX = t.clientX;
      this._cardTouchStartY = t.clientY;
      this._cardTouchDragged = false;
    },

    onCardTouchMove(e) {
      if (this._cardTouchStartX === undefined || this.data.matchCelebrating || this.data.matchActionPending) return;
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return;
      const dx = t.clientX - this._cardTouchStartX;
      const dy = t.clientY - this._cardTouchStartY;
      if (!this._cardTouchDragged && Math.max(Math.abs(dx), Math.abs(dy)) < CARD_SWIPE_ACTIVATE) return;
      this._cardTouchDragged = true;
      const rotate = Math.max(-CARD_ROTATION_MAX, Math.min(CARD_ROTATION_MAX, dx * 0.05));
      const progress = clamp01(Math.max(Math.abs(dx), Math.abs(dy)) / CARD_SWIPE_THRESHOLD);
      this.setData({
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
        this.resetCardDrag();
        return;
      }
      this.resetCardDrag();
      if (dx < 0) this.skipCurrent();
      else this.onLike();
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

    resetCardDrag() {
      if (!this.data.cardDragging && !this.data.cardDragX && !this.data.cardDragY
        && !this.data.cardDragRotation && !this.data.likeOpacity && !this.data.skipOpacity) return;
      this.setData({
        cardDragging: false, cardDragX: 0, cardDragY: 0, cardDragRotation: 0,
        likeOpacity: 0, skipOpacity: 0,
      });
    },

    // ── Fullscreen detail ──
    toggleExpand() {
      if (this.data.expanded) this.collapse();
      else this.setData({ expanded: true });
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
        matchCelebrating: false, matchActionPending: false,
        loading: false, empty: true, needsProfile: true, loadError: false,
        expanded: false,
      });
    },

    // ── Match takeover ──
    // 查看 TA 的资料 always navigates to the 资料页 (single 全屏资料详情 carrier,
    // see CONTEXT.md): matches can arrive asynchronously from any heart screen,
    // so the matched person is NOT necessarily the current deck card.
    openMatched() {
      const matched = this.ensureSession().getMatchedProfile();
      const cur = this.data.current;
      const id = (matched && matched.profileId) || (cur && (cur.id || cur._id));
      if (!id) return;
      overlayRouter.open('/pages/candidate/candidate?id=' + id + '&matched=1&from=heart');
    },
    continueAfterMatch() {
      this.ensureSession().continueAfterMatch();
    },
    dismissMatch() { this.continueAfterMatch(); },

    // 弹层次按钮:划卡触发 → 继续划动;非划卡页触发(matchOrigin)→ 返回上一页
    // (回到来源页,与心动子导航同一路由语义;对齐设计原型 heart-lobby.jsx 的
    // fromDiscover ? '返回上一页' : '继续划动')。
    onMatchSecondary() {
      const origin = this.data.matchOrigin;
      this.ensureSession().continueAfterMatch();
      if (!origin) return;
      const url = origin === 'discover'
        ? '/pages/heart-discover/heart-discover'
        : origin === 'match'
          ? '/pages/heart-likes/heart-likes'
          : '/pages/heart-my-profile/heart-my-profile';
      overlayRouter.replaceAll(url);
    },

    goEdit() {
      this.ensureSession().openCreateProfileAfterLogin();
    },
    openCreateProfileAfterLogin() {
      return this.ensureSession().openCreateProfileAfterLogin();
    },
  },
});
