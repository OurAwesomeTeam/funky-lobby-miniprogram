const api = require('../../../utils/api.js');
const auth = require('../../../utils/auth.js');
const realtime = require('../../../utils/realtime.js');
const overlayRouter = require('../../../utils/overlay-router.js');
const heartProfileEvents = require('../../../utils/heart-profile-events.js');
const heartMatchEvents = require('../../../utils/heart-match-events.js');

const SEEK = { male: '男', female: '女', non_binary_or_other: '非二元' };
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
      this.stopEmptyDeckRefresh();
      this.stopHeartProfileWatch();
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
    // Called by the host when this view becomes visible. Fetch only the first
    // time unless the user's heart profile has changed since the last deck load.
    activate() {
      this._active = true;
      this.syncSheetMetrics();
      this.syncCardMetrics();
      this.startEmptyDeckRefresh();
      this.startHeartProfileWatch();
      if (this.data.sheetOpen) this.reloadMine();
      if (this.consumePendingMatch()) return;
      const loggedIn = auth.isLoggedIn();
      const version = heartProfileEvents.currentVersion();
      const profileChanged = this._profileVersionSeen !== undefined && this._profileVersionSeen !== version;
      const loginChanged = this._loggedInSeen !== undefined && this._loggedInSeen !== loggedIn;
      const deckEmpty = this._loaded && !this.data.current && !this.data.loading && !this.data.needsProfile;
      if (this._loaded && !this.data.needsProfile && !profileChanged && !loginChanged && !deckEmpty) return;
      this._loaded = true;
      this._loggedInSeen = loggedIn;
      this._profileVersionSeen = version;
      this.load({ refresh: profileChanged || loginChanged || deckEmpty, silent: deckEmpty });
    },

    deactivate() {
      this._active = false;
      this.stopEmptyDeckRefresh();
      this.stopHeartProfileWatch();
    },

    consumePendingMatch() {
      const pending = heartMatchEvents.consumePendingMatch();
      if (!pending) return false;
      this.showMatchCelebration(null, pending);
      return true;
    },

    cardFromMatch(profile) {
      if (!profile) return null;
      const id = profile.profileId || profile.id || profile._id;
      return {
        id,
        _id: id,
        displayName: profile.displayName || '',
        gender: profile.gender || '',
        photo: profile.photo || '',
        city: profile.city || '',
        occupation: profile.occupation || '',
        seekingGenders: profile.seekingGenders || [],
        tagline: profile.tagline || '你们已互相心动',
      };
    },

    showMatchCelebration(card, profile) {
      const matchProfile = profile || (card ? {
        profileId: card.id || card._id,
        displayName: card.displayName,
        gender: card.gender,
        photo: card.photo,
        city: card.city,
        bio: card.bio || '',
      } : null);
      const matchCard = card || this.cardFromMatch(matchProfile);
      if (!matchProfile || !matchCard) return;
      this.matched = matchProfile;
      const seekLabel = (matchCard.seekingGenders || []).map((v) => SEEK[v] || v).join(' · ');
      this.setData({
        current: matchCard,
        seekLabel,
        hasMatch: true,
        matchCelebrating: true,
        matchActionPending: false,
        empty: false,
        needsProfile: false,
        loading: false,
      }, () => {
        wx.nextTick(() => this.syncCardMetrics());
      });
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
      const refresh = !!(options && options.refresh);
      const silent = !!(options && options.silent);
      if (this._loadingDeck) {
        this._reloadAfterCurrentLoad = this._reloadAfterCurrentLoad || refresh;
        return;
      }
      this._loadingDeck = true;
      if (!this.deck || refresh) {
        if (refresh) {
          this.deck = [];
          this.idx = 0;
          this.render();
        }
        this.setData({ loading: !silent, needsProfile: false });
      }
      api.browseHeartProfiles(30).then((deck) => {
        this.deck = deck || [];
        this.idx = 0;
        this._profileVersionSeen = heartProfileEvents.currentVersion();
        this.render();
        this.setData({ loading: false, needsProfile: false });
      }).catch((e) => {
        if (e && (e.msg === 'no_profile' || e.msg === 'logged_out')) {
          this.showProfileRequired();
          return;
        }
        // Keep stale cards on normal transient failures; profile changes need
        // a blank deck so old candidates do not remain visible.
        if (!this.deck || refresh) {
          this.deck = [];
          this.idx = 0;
          this.render();
        }
        this.setData({ loading: false, needsProfile: false });
      }).then(() => {
        this._loadingDeck = false;
        if (this._reloadAfterCurrentLoad && this._active) {
          this._reloadAfterCurrentLoad = false;
          this.load({ refresh: true, silent: true });
        } else {
          this._reloadAfterCurrentLoad = false;
        }
      });
    },

    render() {
      const c = this.deck || [];
      const cur = c[this.idx] || null;
      this.setData({
        current: cur, empty: !cur,
        matchCelebrating: false,
        seekLabel: cur ? (cur.seekingGenders || []).map((v) => SEEK[v] || v).join(' · ') : '',
      }, () => {
        wx.nextTick(() => this.syncCardMetrics());
      });
    },

    cycleToNextCard() {
      const deck = this.deck || [];
      if (!deck.length) {
        this.render();
        return;
      }
      this.idx = (this.idx + 1) % deck.length;
      this.render();
    },

    removeCardFromDeck(card) {
      const deck = this.deck || [];
      if (!deck.length) {
        this.render();
        return;
      }
      const target = card || this.data.current;
      const targetId = target && (target.id || target._id);
      let index = deck.findIndex((item) => item && (item.id || item._id) === targetId);
      if (index < 0) index = Math.max(0, Math.min(this.idx || 0, deck.length - 1));
      deck.splice(index, 1);
      if (!deck.length) {
        this.idx = 0;
      } else if (index < this.idx) {
        this.idx -= 1;
      } else if (this.idx >= deck.length) {
        this.idx = 0;
      }
      this.render();
    },

    refillDeckIfEmpty() {
      if (this.data.current || this.data.loading || this.data.needsProfile) return;
      this.load({ refresh: true, silent: true });
    },

    refreshDeckFromProfileWatch() {
      if (!this._active || this.data.loading || this.data.needsProfile || this.data.matchCelebrating) return;
      this.load({ refresh: true, silent: true });
    },

    startHeartProfileWatch() {
      if (this._heartProfileWatcher || this._heartProfileWatchStarting || this._heartProfileWatchRetryTimer) return;
      this._heartProfileWatchStarting = true;
      this._heartProfileWatchReady = false;
      this._heartProfileWatchChangeCount = 0;
      this._heartProfileWatchRefreshCount = 0;
      this._heartProfileWatcher = realtime.startCollectionWatch({
        collection: 'heartProfiles',
        where: { visible: true, status: 'published' },
        debounceMs: HEART_PROFILE_WATCH_REFRESH_MS,
        onChange: () => {
          this._heartProfileWatchChangeCount = (this._heartProfileWatchChangeCount || 0) + 1;
        },
        onReady: () => {
          this.markHeartProfileWatchReady();
        },
        onRefresh: () => {
          this._heartProfileWatchRefreshCount = (this._heartProfileWatchRefreshCount || 0) + 1;
          this.refreshDeckFromProfileWatch();
        },
        onError: () => {
          this.stopHeartProfileWatch();
          if (this._active) this.scheduleHeartProfileWatchRetry();
        },
      });
      this._heartProfileWatchStarting = false;
      if (this._heartProfileWatcher) this.scheduleHeartProfileWatchReadyFallback();
      else if (this._active) this.scheduleHeartProfileWatchRetry();
    },

    scheduleHeartProfileWatchRetry() {
      if (this._heartProfileWatchRetryTimer) return;
      this._heartProfileWatchRetryTimer = setTimeout(() => {
        this._heartProfileWatchRetryTimer = null;
        if (this._active) this.startHeartProfileWatch();
      }, HEART_PROFILE_WATCH_RETRY_MS);
    },

    scheduleHeartProfileWatchReadyFallback() {
      if (this._heartProfileWatchReadyTimer || this._heartProfileWatchReady) return;
      this._heartProfileWatchReadyTimer = setTimeout(() => {
        this._heartProfileWatchReadyTimer = null;
        if (this._heartProfileWatcher) this.markHeartProfileWatchReady();
      }, HEART_PROFILE_WATCH_READY_FALLBACK_MS);
    },

    markHeartProfileWatchReady() {
      this._heartProfileWatchReady = true;
      if (this._heartProfileWatchReadyTimer) {
        clearTimeout(this._heartProfileWatchReadyTimer);
        this._heartProfileWatchReadyTimer = null;
      }
    },

    stopHeartProfileWatch() {
      if (this._heartProfileWatcher && this._heartProfileWatcher.close) {
        try {
          this._heartProfileWatcher.close();
        } catch (e) {}
      }
      this._heartProfileWatcher = null;
      this._heartProfileWatchReady = false;
      this._heartProfileWatchStarting = false;
      if (this._heartProfileWatchRetryTimer) {
        clearTimeout(this._heartProfileWatchRetryTimer);
        this._heartProfileWatchRetryTimer = null;
      }
      if (this._heartProfileWatchReadyTimer) {
        clearTimeout(this._heartProfileWatchReadyTimer);
        this._heartProfileWatchReadyTimer = null;
      }
    },

    startEmptyDeckRefresh() {
      if (this._emptyDeckRefreshTimer) return;
      this._emptyDeckRefreshTimer = setInterval(() => {
        if (!this._active) return;
        if (this.data.current || this.data.loading || this.data.needsProfile || this.data.matchCelebrating) return;
        this.load({ refresh: true, silent: true });
      }, EMPTY_DECK_REFRESH_MS);
    },

    stopEmptyDeckRefresh() {
      if (!this._emptyDeckRefreshTimer) return;
      clearInterval(this._emptyDeckRefreshTimer);
      this._emptyDeckRefreshTimer = null;
    },

    onSkip() {
      this.skipCurrent();
    },

    skipCurrent() {
      if (!this.data.current) return;
      if (this.data.matchCelebrating || this.data.matchActionPending) return;
      this.resetCardDrag();
      this.cycleToNextCard();
    },

    onLike() {
      const cur = this.data.current;
      if (!cur) return;
      if (this.data.matchCelebrating || this.data.matchActionPending) return;
      if (!auth.isLoggedIn()) {
        this.runProfileActionAfterLogin(() => this.likeCurrent(cur));
        return;
      }
      this.runProfileAction(() => this.likeCurrent(cur));
    },

    likeCurrent(cur) {
      const id = cur.id;
      this.setData({ matchActionPending: true });
      api.likeProfile(id).then((r) => {
        if (r && r.matched) this.showMatchCelebration(cur, r.profile);
        else {
          this.setData({ matchActionPending: false });
          this.removeCardFromDeck(cur);
          this.refillDeckIfEmpty();
        }
      }).catch((e) => {
        this.setData({ matchActionPending: false });
        if (e && e.msg === 'no_profile') this.showProfileRequired();
      });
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

    runProfileActionAfterLogin(action) {
      auth.ensureLogin(this).then((ok) => {
        if (ok) this.runProfileAction(action);
      });
    },

    runProfileAction(action) {
      if (this._profileActionPending) return;
      this._profileActionPending = true;
      api.myHeartProfile().then((profile) => {
        this._profileActionPending = false;
        if (!profile) {
          this.showCreateProfileRequired();
          return;
        }
        action();
      }).catch(() => {
        this._profileActionPending = false;
        wx.showToast({ title: '资料检查失败，请重试', icon: 'none' });
      });
    },

    showProfileRequired() {
      this.deck = [];
      this.idx = 0;
      this.setData({
        current: null,
        seekLabel: '',
        hasMatch: false,
        matchCelebrating: false,
        matchActionPending: false,
        loading: false,
        empty: true,
        needsProfile: true,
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
      if (!auth.isLoggedIn()) {
        this.runProfileActionAfterLogin(() => this.openMineSheet());
        return;
      }
      this.runProfileAction(() => this.openMineSheet());
    },

    openMineSheet() {
      this.syncSheetMetrics();
      this.setData({ sheetDragging: false, sheetVisible: true, sheetY: 0, sheetOpen: true });
      this.reloadMine();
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
      if (this.data.current) overlayRouter.open('/pages/candidate/candidate?id=' + this.data.current.id);
    },
    openMatched() {
      if (this.matched && this.matched.profileId) {
        overlayRouter.open('/pages/candidate/candidate?id=' + this.matched.profileId + '&matched=1');
        return;
      }
      this.openCandidate();
    },
    continueAfterMatch() {
      this.matched = null;
      this.setData({ hasMatch: false, matchCelebrating: false, matchActionPending: false });
      if (!this.deck) this.load({ refresh: true });
      else {
        this.removeCardFromDeck(this.data.current);
        this.refillDeckIfEmpty();
      }
    },
    dismissMatch() { this.continueAfterMatch(); },
    goEdit() {
      if (!auth.isLoggedIn()) {
        auth.ensureLogin(this).then((ok) => {
          if (ok) this.openCreateProfileAfterLogin();
        });
        return;
      }
      overlayRouter.open('/pages/heart-edit/heart-edit');
    },

    openCreateProfileAfterLogin() {
      api.myHeartProfile().then((profile) => {
        if (!profile) {
          overlayRouter.open('/pages/heart-edit/heart-edit');
          return;
        }
        wx.showToast({ title: '登录成功', icon: 'success' });
        this._loggedInSeen = auth.isLoggedIn();
        this.load({ refresh: true });
      }).catch(() => {
        wx.showToast({ title: '资料检查失败，请重试', icon: 'none' });
        this.load({ refresh: true });
      });
    },
  },
});
