const SEEK_LABELS = { male: '男', female: '女', non_binary_or_other: '非二元' };

const DEFAULT_DECK_LIMIT = 30;
const DEFAULT_EMPTY_DECK_REFRESH_MS = 5000;
const DEFAULT_WATCH_REFRESH_MS = 350;
const DEFAULT_WATCH_RETRY_MS = 1000;
const DEFAULT_WATCH_READY_FALLBACK_MS = 1200;

function noop() {}

function seekLabel(card) {
  if (!card) return '';
  return (card.seekingGenders || []).map((value) => SEEK_LABELS[value] || value).join(' · ');
}

function cardId(card) {
  return card && (card.id || card._id);
}

function cardFromMatch(profile) {
  if (!profile) return null;
  const id = profile.profileId || profile.id || profile._id;
  if (!id) return null;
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
}

function matchProfileFromCard(card) {
  if (!card) return null;
  return {
    profileId: card.id || card._id,
    displayName: card.displayName,
    gender: card.gender,
    photo: card.photo,
    city: card.city,
    bio: card.bio || '',
  };
}

function createHeartLobbySession(adapter) {
  adapter = adapter || {};
  const api = adapter.api || {};
  const auth = adapter.auth || {};
  const realtime = adapter.realtime || {};
  const heartProfileEvents = adapter.heartProfileEvents || { currentVersion: () => 0 };
  const heartMatchEvents = adapter.heartMatchEvents || { consumePendingMatch: () => null };
  const deckLimit = adapter.deckLimit || DEFAULT_DECK_LIMIT;
  const emptyDeckRefreshMs = adapter.emptyDeckRefreshMs || DEFAULT_EMPTY_DECK_REFRESH_MS;
  const watchRefreshMs = adapter.watchRefreshMs || DEFAULT_WATCH_REFRESH_MS;
  const watchRetryMs = adapter.watchRetryMs || DEFAULT_WATCH_RETRY_MS;
  const watchReadyFallbackMs = adapter.watchReadyFallbackMs || DEFAULT_WATCH_READY_FALLBACK_MS;
  const setTimeoutFn = adapter.setTimeout || setTimeout;
  const clearTimeoutFn = adapter.clearTimeout || clearTimeout;
  const setIntervalFn = adapter.setInterval || setInterval;
  const clearIntervalFn = adapter.clearInterval || clearInterval;

  const state = {
    deck: null,
    idx: 0,
    active: false,
    loaded: false,
    loadingDeck: false,
    reloadAfterCurrentLoad: false,
    loggedInSeen: undefined,
    profileVersionSeen: undefined,
    matchedProfile: null,
    profileActionPending: false,
    heartProfileWatcher: null,
    heartProfileWatchReady: false,
    heartProfileWatchStarting: false,
    heartProfileWatchRetryTimer: null,
    heartProfileWatchReadyTimer: null,
    heartProfileWatchChangeCount: 0,
    heartProfileWatchRefreshCount: 0,
    emptyDeckRefreshTimer: null,
  };

  function viewState() {
    return (adapter.getViewState && adapter.getViewState()) || {};
  }

  function setViewState(patch, options) {
    if (adapter.setViewState) adapter.setViewState(patch, options || {});
  }

  function showToast(opts) {
    if (adapter.showToast) adapter.showToast(opts);
  }

  function isLoggedIn() {
    return !!(auth.isLoggedIn && auth.isLoggedIn());
  }

  function render(options) {
    const deck = state.deck || [];
    const current = deck[state.idx] || null;
    setViewState({
      current,
      empty: !current,
      matchCelebrating: false,
      seekLabel: seekLabel(current),
    }, Object.assign({ afterRender: true }, options || {}));
  }

  function setLoadedMarkers() {
    state.loggedInSeen = isLoggedIn();
    state.profileVersionSeen = heartProfileEvents.currentVersion();
  }

  function showProfileRequired() {
    state.deck = [];
    state.idx = 0;
    setViewState({
      current: null,
      seekLabel: '',
      hasMatch: false,
      matchCelebrating: false,
      matchActionPending: false,
      loading: false,
      empty: true,
      needsProfile: true,
    }, { afterRender: true });
  }

  function showCreateProfileRequired() {
    showToast({ title: '请先创建资料', icon: 'none' });
    showProfileRequired();
  }

  function showMatchCelebration(card, profile) {
    const matchProfile = profile || matchProfileFromCard(card);
    const matchCard = card || cardFromMatch(matchProfile);
    if (!matchProfile || !matchCard) return false;
    state.matchedProfile = matchProfile;
    setViewState({
      current: matchCard,
      seekLabel: seekLabel(matchCard),
      hasMatch: true,
      matchCelebrating: true,
      matchActionPending: false,
      empty: false,
      needsProfile: false,
      loading: false,
    }, { afterRender: true });
    return true;
  }

  function load(options) {
    options = options || {};
    const refresh = !!options.refresh;
    const silent = !!options.silent;
    if (state.loadingDeck) {
      state.reloadAfterCurrentLoad = state.reloadAfterCurrentLoad || refresh;
      return Promise.resolve(false);
    }
    state.loadingDeck = true;
    if (!state.deck || refresh) {
      if (refresh) {
        state.deck = [];
        state.idx = 0;
        render();
      }
      setViewState({ loading: !silent, needsProfile: false });
    }

    const browse = api.browseHeartProfiles || (() => Promise.resolve([]));
    return Promise.resolve(browse(deckLimit)).then((deck) => {
      state.deck = deck || [];
      state.idx = 0;
      state.profileVersionSeen = heartProfileEvents.currentVersion();
      render();
      setViewState({ loading: false, needsProfile: false });
      return true;
    }).catch((error) => {
      if (error && (error.msg === 'no_profile' || error.msg === 'logged_out')) {
        showProfileRequired();
        return false;
      }
      if (!state.deck || refresh) {
        state.deck = [];
        state.idx = 0;
        render();
      }
      setViewState({ loading: false, needsProfile: false });
      return false;
    }).then((result) => {
      state.loadingDeck = false;
      if (state.reloadAfterCurrentLoad && state.active) {
        state.reloadAfterCurrentLoad = false;
        load({ refresh: true, silent: true });
      } else {
        state.reloadAfterCurrentLoad = false;
      }
      return result;
    });
  }

  function cycleToNextCard() {
    const deck = state.deck || [];
    if (!deck.length) {
      render();
      return;
    }
    state.idx = (state.idx + 1) % deck.length;
    render();
  }

  function removeCardFromDeck(card) {
    const deck = state.deck || [];
    if (!deck.length) {
      render();
      return;
    }
    const targetId = cardId(card || viewState().current);
    let index = deck.findIndex((item) => cardId(item) === targetId);
    if (index < 0) index = Math.max(0, Math.min(state.idx || 0, deck.length - 1));
    deck.splice(index, 1);
    if (!deck.length) state.idx = 0;
    else if (index < state.idx) state.idx -= 1;
    else if (state.idx >= deck.length) state.idx = 0;
    render();
  }

  function refillDeckIfEmpty() {
    const data = viewState();
    if (data.current || data.loading || data.needsProfile) return;
    load({ refresh: true, silent: true });
  }

  function refreshDeckFromProfileWatch() {
    const data = viewState();
    if (!state.active || data.loading || data.needsProfile || data.matchCelebrating) return;
    load({ refresh: true, silent: true });
  }

  function runProfileAction(action) {
    if (state.profileActionPending) return Promise.resolve(false);
    state.profileActionPending = true;
    const mine = api.myHeartProfile || (() => Promise.resolve(null));
    return Promise.resolve(mine()).then((profile) => {
      state.profileActionPending = false;
      if (!profile) {
        showCreateProfileRequired();
        return false;
      }
      action();
      return true;
    }).catch(() => {
      state.profileActionPending = false;
      showToast({ title: '资料检查失败，请重试', icon: 'none' });
      return false;
    });
  }

  function runProfileActionAfterLogin(action) {
    const ensureLogin = auth.ensureLogin || (() => Promise.resolve(false));
    return Promise.resolve(ensureLogin(adapter.loginContext)).then((ok) => (
      ok ? runProfileAction(action) : false
    ));
  }

  function likeCurrent(card) {
    const current = card || viewState().current;
    if (!current) return Promise.resolve(false);
    const data = viewState();
    if (data.matchCelebrating || data.matchActionPending) return Promise.resolve(false);
    if (!isLoggedIn()) return runProfileActionAfterLogin(() => likeCurrent(current));
    return runProfileAction(() => {
      const id = current.id || current._id;
      setViewState({ matchActionPending: true });
      const likeHeartUser = api.likeHeartUser || (() => Promise.resolve({ matched: false }));
      Promise.resolve(likeHeartUser(id)).then((result) => {
        if (result && result.matched) {
          showMatchCelebration(current, result.profile);
        } else {
          setViewState({ matchActionPending: false });
          removeCardFromDeck(current);
          refillDeckIfEmpty();
        }
      }).catch((error) => {
        setViewState({ matchActionPending: false });
        if (error && error.msg === 'no_profile') showProfileRequired();
      });
    });
  }

  function skipCurrent() {
    const data = viewState();
    if (!data.current) return false;
    if (data.matchCelebrating || data.matchActionPending) return false;
    if (adapter.resetCardDrag) adapter.resetCardDrag();
    cycleToNextCard();
    return true;
  }

  function skipProfileFromDetail(id) {
    const currentId = cardId(viewState().current);
    if (!id || !currentId || String(currentId) !== String(id)) return false;
    return skipCurrent();
  }

  function blockProfileFromDetail(id) {
    const data = viewState();
    const currentId = cardId(data.current);
    if (!id || !currentId || String(currentId) !== String(id)) return false;
    if (data.matchActionPending) return false;
    if (adapter.resetCardDrag) adapter.resetCardDrag();
    state.matchedProfile = null;
    setViewState({ hasMatch: false, matchCelebrating: false, matchActionPending: false });
    removeCardFromDeck(data.current);
    refillDeckIfEmpty();
    return true;
  }

  function consumePendingMatch() {
    const pending = heartMatchEvents.consumePendingMatch();
    if (!pending) return false;
    return showMatchCelebration(null, pending);
  }

  function continueAfterMatch() {
    state.matchedProfile = null;
    setViewState({ hasMatch: false, matchCelebrating: false, matchActionPending: false });
    if (!state.deck) load({ refresh: true });
    else {
      removeCardFromDeck(viewState().current);
      refillDeckIfEmpty();
    }
  }

  function openMineWithProfileGate() {
    const openMine = adapter.openMineSheet || noop;
    if (!isLoggedIn()) return runProfileActionAfterLogin(openMine);
    return runProfileAction(openMine);
  }

  function openCreateProfileAfterLogin() {
    if (isLoggedIn()) {
      if (adapter.openEditor) adapter.openEditor();
      return Promise.resolve(true);
    }
    const ensureLogin = auth.ensureLogin || (() => Promise.resolve(false));
    return Promise.resolve(ensureLogin(adapter.loginContext)).then((ok) => {
      if (!ok) return false;
      const mine = api.myHeartProfile || (() => Promise.resolve(null));
      return Promise.resolve(mine()).then((profile) => {
        if (!profile) {
          if (adapter.openEditor) adapter.openEditor();
          return true;
        }
        showToast({ title: '登录成功', icon: 'success' });
        state.loggedInSeen = isLoggedIn();
        load({ refresh: true });
        return true;
      }).catch(() => {
        showToast({ title: '资料检查失败，请重试', icon: 'none' });
        load({ refresh: true });
        return false;
      });
    });
  }

  function scheduleHeartProfileWatchRetry() {
    if (state.heartProfileWatchRetryTimer) return;
    state.heartProfileWatchRetryTimer = setTimeoutFn(() => {
      state.heartProfileWatchRetryTimer = null;
      if (state.active) startHeartProfileWatch();
    }, watchRetryMs);
  }

  function markHeartProfileWatchReady() {
    state.heartProfileWatchReady = true;
    if (state.heartProfileWatchReadyTimer) {
      clearTimeoutFn(state.heartProfileWatchReadyTimer);
      state.heartProfileWatchReadyTimer = null;
    }
  }

  function scheduleHeartProfileWatchReadyFallback() {
    if (state.heartProfileWatchReadyTimer || state.heartProfileWatchReady) return;
    state.heartProfileWatchReadyTimer = setTimeoutFn(() => {
      state.heartProfileWatchReadyTimer = null;
      if (state.heartProfileWatcher) markHeartProfileWatchReady();
    }, watchReadyFallbackMs);
  }

  function stopHeartProfileWatch() {
    if (state.heartProfileWatcher && state.heartProfileWatcher.close) {
      try {
        state.heartProfileWatcher.close();
      } catch (e) {}
    }
    state.heartProfileWatcher = null;
    state.heartProfileWatchReady = false;
    state.heartProfileWatchStarting = false;
    if (state.heartProfileWatchRetryTimer) {
      clearTimeoutFn(state.heartProfileWatchRetryTimer);
      state.heartProfileWatchRetryTimer = null;
    }
    if (state.heartProfileWatchReadyTimer) {
      clearTimeoutFn(state.heartProfileWatchReadyTimer);
      state.heartProfileWatchReadyTimer = null;
    }
  }

  function startHeartProfileWatch() {
    if (state.heartProfileWatcher || state.heartProfileWatchStarting || state.heartProfileWatchRetryTimer) return;
    state.heartProfileWatchStarting = true;
    state.heartProfileWatchReady = false;
    const startWatch = realtime.startCollectionWatch || (() => null);
    state.heartProfileWatcher = startWatch({
      collection: 'heartProfiles',
      where: { visible: true, status: 'published' },
      debounceMs: watchRefreshMs,
      onChange: () => {
        state.heartProfileWatchChangeCount += 1;
      },
      onReady: markHeartProfileWatchReady,
      onRefresh: () => {
        state.heartProfileWatchRefreshCount += 1;
        refreshDeckFromProfileWatch();
      },
      onError: () => {
        stopHeartProfileWatch();
        if (state.active) scheduleHeartProfileWatchRetry();
      },
    });
    state.heartProfileWatchStarting = false;
    if (state.heartProfileWatcher) scheduleHeartProfileWatchReadyFallback();
    else if (state.active) scheduleHeartProfileWatchRetry();
  }

  function startEmptyDeckRefresh() {
    if (state.emptyDeckRefreshTimer) return;
    state.emptyDeckRefreshTimer = setIntervalFn(() => {
      const data = viewState();
      if (!state.active) return;
      if (data.current || data.loading || data.needsProfile || data.matchCelebrating) return;
      load({ refresh: true, silent: true });
    }, emptyDeckRefreshMs);
  }

  function stopEmptyDeckRefresh() {
    if (!state.emptyDeckRefreshTimer) return;
    clearIntervalFn(state.emptyDeckRefreshTimer);
    state.emptyDeckRefreshTimer = null;
  }

  function activate() {
    state.active = true;
    startEmptyDeckRefresh();
    startHeartProfileWatch();
    if (consumePendingMatch()) return;
    const loggedIn = isLoggedIn();
    const version = heartProfileEvents.currentVersion();
    const data = viewState();
    const profileChanged = state.profileVersionSeen !== undefined && state.profileVersionSeen !== version;
    const loginChanged = state.loggedInSeen !== undefined && state.loggedInSeen !== loggedIn;
    const deckEmpty = state.loaded && !data.current && !data.loading && !data.needsProfile;
    if (state.loaded && !data.needsProfile && !profileChanged && !loginChanged && !deckEmpty) return;
    state.loaded = true;
    setLoadedMarkers();
    load({ refresh: profileChanged || loginChanged || deckEmpty, silent: deckEmpty });
  }

  function deactivate() {
    state.active = false;
    stopEmptyDeckRefresh();
    stopHeartProfileWatch();
  }

  function dispose() {
    deactivate();
  }

  function getDebugState() {
    return state;
  }

  return {
    activate,
    deactivate,
    load,
    likeCurrent,
    skipCurrent,
    skipProfileFromDetail,
    blockProfileFromDetail,
    openMineWithProfileGate,
    openCreateProfileAfterLogin,
    continueAfterMatch,
    consumePendingMatch,
    dispose,
    startEmptyDeckRefresh,
    stopEmptyDeckRefresh,
    startHeartProfileWatch,
    stopHeartProfileWatch,
    getMatchedProfile: () => state.matchedProfile,
    getDebugState,
  };
}

module.exports = { createHeartLobbySession, cardFromMatch, seekLabel };
