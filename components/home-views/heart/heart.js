const api = require('../../../utils/api.js');
const auth = require('../../../utils/auth.js');
const realtime = require('../../../utils/realtime.js');
const overlayRouter = require('../../../utils/overlay-router.js');
const heartProfileEvents = require('../../../utils/heart-profile-events.js');
const heartMatchEvents = require('../../../utils/heart-match-events.js');
const { createHeartLobbySession } = require('../../../utils/heart-lobby-session.js');

const CARD_TARGET_HEIGHT = 540;
const CARD_HANDLE_GAP = 12;
const BOTTOM_TAB_HEIGHT = 60;
const EMPTY_DECK_REFRESH_MS = 5000;
const HEART_PROFILE_WATCH_REFRESH_MS = 350;
const HEART_PROFILE_WATCH_RETRY_MS = 1000;
const HEART_PROFILE_WATCH_READY_FALLBACK_MS = 1200;
const CARD_SWIPE_TRIGGER_X = 86;
const CARD_SWIPE_ACTIVATE_X = 12;
const CARD_SWIPE_TAP_CANCEL = 8;
const CARD_SWIPE_ROTATION_MAX = 12;

function readWindowInfo() {
  return wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
}

function readSafeAreaBottomInset(win) {
  if (win.safeArea && win.screenHeight) {
    return Math.max(0, win.screenHeight - win.safeArea.bottom);
  }
  const app = typeof getApp === 'function' ? getApp() : null;
  return Math.max(0, (app && app.globalData && app.globalData.safeAreaBottomInset) || 0);
}

function readStatusBarHeight(win) {
  const app = typeof getApp === 'function' ? getApp() : null;
  return Math.max(0, (win && win.statusBarHeight) || (app && app.globalData && app.globalData.statusBarHeight) || 0);
}

function readMenuButtonBottom() {
  const app = typeof getApp === 'function' ? getApp() : null;
  const fallback = app && app.globalData && app.globalData.menuButtonRect;
  try {
    const rect = wx.getMenuButtonBoundingClientRect && wx.getMenuButtonBoundingClientRect();
    return Math.max(0, (rect && rect.bottom) || (fallback && fallback.bottom) || 0);
  } catch (e) {
    return Math.max(0, (fallback && fallback.bottom) || 0);
  }
}

function sheetLayout(rectHeight) {
  const win = readWindowInfo();
  const winH = win.windowHeight || 640;
  const statusBarHeight = readStatusBarHeight(win);
  const safeAreaBottomInset = readSafeAreaBottomInset(win);
  const bottomOffset = BOTTOM_TAB_HEIGHT + safeAreaBottomInset;
  const topReserve = Math.max(statusBarHeight + 12, readMenuButtonBottom() + 10);
  const availableH = Math.max(320, Math.round(winH - bottomOffset - topReserve));
  const baseH = Math.max(320, Math.round(rectHeight || winH));
  return {
    height: Math.min(baseH, availableH),
    top: topReserve,
    topPad: 10,
  };
}

// Converted from a Page to a Component: one of the views hosted by
// pages/home/home, toggled with `hidden`. The 我的心动 panel opens as a
// viewport-fixed full-screen layer over the Lobby view.
Component({
  options: { styleIsolation: 'apply-shared' },
  data: {
    current: null, seekLabel: '',
    hasMatch: false, loading: true, empty: false, needsProfile: false,
    matchCelebrating: false, matchActionPending: false,
    cardDragging: false, cardDragX: 0, cardDragY: 0, cardDragRotation: 0, cardSwipeIntent: '',
    cardHeight: CARD_TARGET_HEIGHT,
    // 我的心动 panel: sheetY is the panel's translateY in px (0 = open,
    // sheetClosedY = fully closed below the fold).
    sheetH: 0, sheetClosedY: 0, sheetY: 0, sheetTop: 0, sheetTopPad: 10,
    sheetOpen: false, sheetVisible: false, sheetDragging: false,
  },

  lifetimes: {
    attached() {
      this.ensureSession();
      const layout = sheetLayout();
      const h = layout.height;
      this.setData({ sheetH: h, sheetClosedY: h, sheetY: h, sheetTop: layout.top, sheetTopPad: layout.topPad }, () => {
        wx.nextTick(() => {
          this.syncSheetMetrics();
          this.syncCardMetrics();
        });
      });
    },

    detached() {
      if (this._session) this._session.dispose();
      if (this._cardTapIgnoreTimer) clearTimeout(this._cardTapIgnoreTimer);
    },
  },

  pageLifetimes: {
    resize() {
      this.syncSheetMetrics();
      this.syncCardMetrics();
    },
  },

  methods: {
    ensureSession() {
      if (this._session) return this._session;
      this._session = createHeartLobbySession({
        api,
        auth,
        realtime,
        heartProfileEvents,
        heartMatchEvents,
        loginContext: this,
        deckLimit: 30,
        emptyDeckRefreshMs: EMPTY_DECK_REFRESH_MS,
        watchRefreshMs: HEART_PROFILE_WATCH_REFRESH_MS,
        watchRetryMs: HEART_PROFILE_WATCH_RETRY_MS,
        watchReadyFallbackMs: HEART_PROFILE_WATCH_READY_FALLBACK_MS,
        getViewState: () => this.data,
        setViewState: (patch, options) => {
          this.setData(patch, () => {
            if (options && options.afterRender) wx.nextTick(() => this.syncCardMetrics());
          });
        },
        resetCardDrag: () => this.resetCardDrag(),
        openMineSheet: () => this.openMineSheet(),
        openEditor: () => overlayRouter.open('/pages/heart-edit/heart-edit'),
        showToast: (opts) => wx.showToast(opts),
      });
      return this._session;
    },

    // Called by the host when this view becomes visible. Fetch only the first
    // time unless the user's heart profile has changed since the last deck load.
    activate() {
      const session = this.ensureSession();
      // Home view components stay mounted while hidden; clear transient sheet state on re-entry.
      this.resetSheetState();
      this.syncSheetMetrics();
      this.syncCardMetrics();
      session.activate();
    },

    deactivate() {
      this.ensureSession().deactivate();
    },

    reloadMine() {
      const mine = this.selectComponent('#heartMine');
      if (mine && mine.reload) mine.reload();
    },

    syncSheetMetrics() {
      const query = this.createSelectorQuery && this.createSelectorQuery();
      if (!query) return;
      query.select('.screen').boundingClientRect((rect) => {
        if (!rect || !rect.height) return;
        const layout = sheetLayout(rect.height);
        const h = layout.height;
        const y = this.data.sheetOpen ? 0 : h;
        if (
          h === this.data.sheetH &&
          y === this.data.sheetY &&
          h === this.data.sheetClosedY &&
          layout.top === this.data.sheetTop &&
          layout.topPad === this.data.sheetTopPad
        ) return;
        this.setData({ sheetH: h, sheetClosedY: h, sheetY: y, sheetTop: layout.top, sheetTopPad: layout.topPad });
      }).exec();
    },

    syncCardMetrics() {
      const query = this.createSelectorQuery && this.createSelectorQuery();
      if (!query) return;
      query.select('.fl-heart-deck').boundingClientRect();
      query.select('.fl-mine-handle').boundingClientRect();
      query.select('.screen').boundingClientRect();
      query.exec((res) => {
        const deck = res && res[0];
        const handle = res && res[1];
        const screen = res && res[2];
        if (!deck || !screen || typeof deck.top !== 'number') return;
        const stopTop = handle && handle.top ? handle.top : screen.bottom;
        const available = Math.floor(stopTop - deck.top - CARD_HANDLE_GAP);
        if (!isFinite(available) || available <= 0) return;
        const nextHeight = Math.round(Math.min(CARD_TARGET_HEIGHT, available));
        if (nextHeight === this.data.cardHeight) return;
        this.setData({ cardHeight: nextHeight });
      });
    },

    load(options) {
      return this.ensureSession().load(options);
    },

    startHeartProfileWatch() {
      this.ensureSession().startHeartProfileWatch();
    },

    stopHeartProfileWatch() {
      this.ensureSession().stopHeartProfileWatch();
    },

    startEmptyDeckRefresh() {
      this.ensureSession().startEmptyDeckRefresh();
    },

    stopEmptyDeckRefresh() {
      this.ensureSession().stopEmptyDeckRefresh();
    },

    onSkip() {
      this.skipCurrent();
    },

    skipCurrent() {
      return this.ensureSession().skipCurrent();
    },

    skipProfileFromDetail(id) {
      return this.ensureSession().skipProfileFromDetail(id);
    },

    blockProfileFromDetail(id) {
      return this.ensureSession().blockProfileFromDetail(id);
    },

    onLike() {
      this.ensureSession().likeCurrent();
    },

    likeCurrent(cur) {
      return this.ensureSession().likeCurrent(cur);
    },

    onCardTouchStart(e) {
      if (!this.data.current || this.data.matchCelebrating || this.data.matchActionPending) return;
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return;
      this._cardTouchStartX = t.clientX;
      this._cardTouchStartY = t.clientY;
      this._cardTouchDragged = false;
      this._skipNextCardTap = false;
    },

    onCardTouchMove(e) {
      if (this._cardTouchStartX === undefined || this.data.matchCelebrating || this.data.matchActionPending) return;
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return;
      const dx = t.clientX - this._cardTouchStartX;
      const dy = t.clientY - this._cardTouchStartY;
      if (!this._cardTouchDragged && Math.abs(dx) < CARD_SWIPE_ACTIVATE_X) return;
      if (Math.abs(dx) < Math.abs(dy)) return;
      this._cardTouchDragged = true;
      const rotate = Math.max(-CARD_SWIPE_ROTATION_MAX, Math.min(CARD_SWIPE_ROTATION_MAX, dx / 12));
      this.setData({
        cardDragging: true,
        cardDragX: Math.round(dx),
        cardDragY: Math.round(dy * 0.16),
        cardDragRotation: Math.round(rotate * 10) / 10,
        cardSwipeIntent: dx < 0 ? 'skip' : 'like',
      });
    },

    onCardTouchEnd(e) {
      if (this._cardTouchStartX === undefined) return;
      const t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]);
      const dx = t ? t.clientX - this._cardTouchStartX : this.data.cardDragX;
      const dy = t ? t.clientY - this._cardTouchStartY : this.data.cardDragY;
      const dragged = this._cardTouchDragged || Math.abs(dx) > CARD_SWIPE_TAP_CANCEL || Math.abs(dy) > CARD_SWIPE_TAP_CANCEL;
      this._cardTouchStartX = undefined;
      this._cardTouchStartY = undefined;
      this._cardTouchDragged = false;
      if (!dragged) {
        this.resetCardDrag();
        return;
      }
      this.ignoreNextCardTap();
      if (Math.abs(dx) >= CARD_SWIPE_TRIGGER_X && Math.abs(dx) > Math.abs(dy)) {
        this.resetCardDrag();
        if (dx < 0) this.skipCurrent();
        else this.onLike();
        return;
      }
      this.resetCardDrag();
    },

    ignoreNextCardTap() {
      this._skipNextCardTap = true;
      if (this._cardTapIgnoreTimer) clearTimeout(this._cardTapIgnoreTimer);
      this._cardTapIgnoreTimer = setTimeout(() => {
        this._skipNextCardTap = false;
        this._cardTapIgnoreTimer = null;
      }, 120);
    },

    resetCardDrag() {
      if (!this.data.cardDragging && !this.data.cardDragX && !this.data.cardDragY && !this.data.cardDragRotation && !this.data.cardSwipeIntent) return;
      this.setData({ cardDragging: false, cardDragX: 0, cardDragY: 0, cardDragRotation: 0, cardSwipeIntent: '' });
    },

    showProfileRequired() {
      this.setData({
        current: null, seekLabel: '', hasMatch: false, matchCelebrating: false,
        matchActionPending: false, loading: false, empty: true, needsProfile: true,
      });
    },

    showCreateProfileRequired() {
      wx.showToast({ title: '请先创建资料', icon: 'none' });
      this.showProfileRequired();
    },

    // ---- 我的心动 panel: swipe up on the handle to open it full screen ----
    onSheetTouchStart(e) {
      if (!this.data.sheetOpen && !auth.isLoggedIn()) {
        this._loginRequiredForSheet = true;
        return;
      }
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return;
      this._startY = t.clientY;
      this._baseY = this.data.sheetY;
      this._startOpen = this.data.sheetOpen;
      this._tapToggles = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.sheetToggle === 'true';
      this._dragged = false;
      this._lastDy = 0;
      this.setData({ sheetDragging: true, sheetVisible: true });
    },

    onSheetTouchMove(e) {
      if (this._loginRequiredForSheet) return;
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return;
      const dy = t.clientY - this._startY;
      this._lastDy = dy;
      if (Math.abs(dy) > 6) this._dragged = true;
      let y = this._baseY + dy;
      if (y < 0) y = 0;
      if (y > this.data.sheetClosedY) y = this.data.sheetClosedY;
      this.setData({ sheetY: y });
    },

    onSheetTouchEnd() {
      if (this._loginRequiredForSheet) {
        this._loginRequiredForSheet = false;
        this.openSheet();
        return;
      }
      // The outer handle supports tap-to-toggle. The full-screen title bar only
      // reacts to drags, so tapping the title does not close the panel.
      if (!this._dragged) {
        if (this._tapToggles) {
          if (this.data.sheetOpen) this.closeSheet(); else this.openSheet();
        } else {
          this.openSheet();
        }
        return;
      }
      const FLICK = 24; // px — a gentle swipe past this clearly shows intent
      const dy = this._lastDy || 0;
      if (this._startOpen) {
        // Started open: keep open unless clearly dragged down.
        if (dy > FLICK) this.closeSheet(); else this.openSheet();
      } else {
        // Started closed: a light upward swipe opens it.
        if (dy < -FLICK) this.openSheet(); else this.closeSheet();
      }
    },

    openSheet() {
      this.ensureSession().openMineWithProfileGate();
    },

    openMineSheet() {
      this.syncSheetMetrics();
      this.setData({ sheetDragging: false, sheetVisible: true, sheetY: 0, sheetOpen: true });
      this.reloadMine();
    },

    resetSheetState() {
      const y = this.data.sheetClosedY || this.data.sheetH;
      if (!this.data.sheetOpen && !this.data.sheetVisible && !this.data.sheetDragging && this.data.sheetY === y) return;
      this.setData({ sheetDragging: false, sheetVisible: false, sheetY: y, sheetOpen: false });
    },

    closeSheet() {
      const y = this.data.sheetClosedY || this.data.sheetH;
      this.setData({ sheetDragging: false, sheetY: y, sheetOpen: false });
      setTimeout(() => { if (!this.data.sheetOpen) this.setData({ sheetVisible: false }); }, 280);
    },

    openCandidate() {
      if (this._skipNextCardTap) {
        this._skipNextCardTap = false;
        if (this._cardTapIgnoreTimer) {
          clearTimeout(this._cardTapIgnoreTimer);
          this._cardTapIgnoreTimer = null;
        }
        return;
      }
      if (this.data.current) overlayRouter.open('/pages/candidate/candidate?id=' + this.data.current.id + '&from=heart');
    },
    openMatched() {
      const matched = this.ensureSession().getMatchedProfile();
      if (matched && matched.profileId) {
        overlayRouter.open('/pages/candidate/candidate?id=' + matched.profileId + '&matched=1&from=heart');
        return;
      }
      this.openCandidate();
    },
    continueAfterMatch() {
      this.ensureSession().continueAfterMatch();
    },
    dismissMatch() { this.continueAfterMatch(); },
    goEdit() {
      this.ensureSession().openCreateProfileAfterLogin();
    },

    openCreateProfileAfterLogin() {
      return this.ensureSession().openCreateProfileAfterLogin();
    },
  },
});
