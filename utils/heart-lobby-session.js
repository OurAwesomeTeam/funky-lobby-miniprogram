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
  const realtime = adapter.realtime || {};
  const heartProfileEvents = adapter.heartProfileEvents || { currentVersion: () => 0 };
  const heartMatchEvents = adapter.heartMatchEvents || { consumePendingMatch: () => null };
  const getOpenid = adapter.getOpenid || (() => null);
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

  function render(options) {
    // 庆祝接管层显示期间,后台 deck 渲染(activate 并发加载/补卡/watch 刷新)不得
    // 把它关掉或在其下换卡;关闭只由"继续划动/返回/屏蔽"等显式动作触发,
    // 那些路径都先清 matchCelebrating 再渲染。
    if (viewState().matchCelebrating) return;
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
      loadError: false,
    }, { afterRender: true });
  }

  function showCreateProfileRequired() {
    showToast({ title: '请先创建资料', icon: 'none' });
    showProfileRequired();
  }

  function showMatchCelebration(card, profile, origin) {
    const matchProfile = profile || matchProfileFromCard(card);
    const matchCard = card || cardFromMatch(matchProfile);
    if (!matchProfile || !matchCard) return false;
    state.matchedProfile = matchProfile;
    // 本人动作产生的 Match 也登记到已知集合,避免 attitudes watch 把它当"新增"重复弹层
    const knownId = String(matchProfile.profileId || matchProfile.id || '');
    if (knownId) {
      state.knownMatchIds = state.knownMatchIds || {};
      state.knownMatchIds[knownId] = true;
    }
    setViewState({
      current: matchCard,
      seekLabel: seekLabel(matchCard),
      hasMatch: true,
      matchCelebrating: true,
      matchActionPending: false,
      matchOrigin: origin || '', // 非划卡页触发时记录来源 → 次按钮变"返回上一页"
      empty: false,
      needsProfile: false,
      loading: false,
      loadError: false, // match 推送即证明服务可达,庆祝层取代加载失败态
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
      // Silent background refreshes keep an existing error banner up instead of
      // flickering it away while the retry is still in flight.
      const startPatch = { loading: !silent, needsProfile: false };
      if (!silent) startPatch.loadError = false;
      setViewState(startPatch);
    }

    const browse = api.browseHeartProfiles || (() => Promise.resolve([]));
    return Promise.resolve(browse(deckLimit)).then((deck) => {
      state.deck = deck || [];
      state.idx = 0;
      state.profileVersionSeen = heartProfileEvents.currentVersion();
      render();
      setViewState({ loading: false, needsProfile: false, loadError: false });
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
      // Server failures (e.g. browse 500) are an error state, not an empty
      // deck — but only when there is no card left to show. 庆祝接管层显示期间
      // 同 render() 的约定:后台加载失败也不得把它顶掉(失败态留待弹层撤下后续查)。
      const current = (state.deck || [])[state.idx];
      setViewState({ loading: false, needsProfile: false, loadError: !current && !viewState().matchCelebrating });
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

  // 动作的结果(true/false)一路贯通返回:调用方(如详情页的滑出动画)要等
  // 点赞真正落定才知道该前进还是滑回。action 自身的链上需自行兜错。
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
      return Promise.resolve(action()).then((result) => (result === undefined ? true : result));
    }).catch(() => {
      state.profileActionPending = false;
      showToast({ title: '资料检查失败，请重试', icon: 'none' });
      return false;
    });
  }

  function likeCurrent(card) {
    const current = card || viewState().current;
    if (!current) return Promise.resolve(false);
    const data = viewState();
    if (data.matchCelebrating || data.matchActionPending) return Promise.resolve(false);
    return runProfileAction(() => {
      const id = current.id || current._id;
      setViewState({ matchActionPending: true });
      const likeHeartUser = api.likeHeartUser || (() => Promise.resolve({ matched: false }));
      return Promise.resolve(likeHeartUser(id)).then((result) => {
        if (result && result.matched) {
          // Match 弹层统一由 checkIncomingMatch(互相列表新增成员)触发 ——
          // 与"先点赞方"经 attitudes watch 是同一条路径;这里只主动促发一次,
          // 不再从点赞响应直弹。当前卡保持不动,弹层会带着对方卡片接管。
          setViewState({ matchActionPending: false });
          return Promise.resolve(checkIncomingMatch()).then(() => true);
        }
        setViewState({ matchActionPending: false });
        removeCardFromDeck(current);
        refillDeckIfEmpty();
        return true;
      }).catch((error) => {
        setViewState({ matchActionPending: false });
        if (error && error.msg === 'no_profile') showProfileRequired();
        else showToast({ title: '点赞失败，请重试', icon: 'none' });
        return false;
      });
    });
  }

  function skipCurrent() {
    const data = viewState();
    if (!data.current) return false;
    if (data.matchCelebrating || data.matchActionPending) return false;
    const deck = state.deck || [];
    if (adapter.resetCardDrag) adapter.resetCardDrag();
    if (deck.length <= 1) {
      showToast({ title: '当前已是最后一个候选人', icon: 'none', duration: 1600 });
      return false;
    }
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
    setViewState({ hasMatch: false, matchCelebrating: false, matchActionPending: false, matchOrigin: '' });
    removeCardFromDeck(data.current);
    refillDeckIfEmpty();
    return true;
  }

  function continueAfterMatch() {
    state.matchedProfile = null;
    setViewState({ hasMatch: false, matchCelebrating: false, matchActionPending: false, matchOrigin: '' });
    if (!state.deck) load({ refresh: true });
    else {
      removeCardFromDeck(viewState().current);
      refillDeckIfEmpty();
    }
  }

  function openMineWithProfileGate() {
    const openMine = adapter.openMineSheet || noop;
    return runProfileAction(openMine);
  }

  // Identity is the OpenID; the create-profile CTA just opens the wizard. The
  // gate (no profile) is already decided by load(), so there is nothing to log in.
  function openCreateProfileAfterLogin() {
    if (adapter.openEditor) adapter.openEditor();
    return Promise.resolve(true);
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

  // ── 被动 Match 推送(先点赞的一方):监听 attitudes 集合,对方回赞时互相关系
  // 在云端成立,这里感知后在划卡视图实时弹出庆祝层。需要 attitudes 配置自定义
  // 读规则(read: doc._openid == auth.openid || doc.toOpenid == auth.openid;
  // 写权限保持服务端专属);未配置时 watch 静默失败重试,不影响任何主流程。──
  function scheduleIncomingMatchWatchRetry() {
    if (!state.active || state.incomingMatchWatchRetryTimer) return;
    state.incomingMatchWatchRetryTimer = setTimeoutFn(() => {
      state.incomingMatchWatchRetryTimer = null;
      if (state.active) startIncomingMatchWatch();
    }, watchRetryMs);
  }

  function startIncomingMatchWatch() {
    if (state.incomingMatchWatcher || state.incomingMatchWatchRetryTimer) return;
    // 自定义安全规则要求客户端查询条件可被规则证明覆盖,裸查询会被拒:
    // 只监听"指向我的来赞"(toOpenid == 我)。本人发出的点赞不需要监听 ——
    // matched 响应会主动促发 checkIncomingMatch。openid 未就绪时延后重试。
    const openid = getOpenid();
    if (!openid) {
      scheduleIncomingMatchWatchRetry();
      return;
    }
    const startWatch = realtime.startCollectionWatch || (() => null);
    state.incomingMatchWatcher = startWatch({
      collection: 'attitudes',
      where: { toOpenid: openid, attitude: 'like' },
      debounceMs: watchRefreshMs,
      onRefresh: () => { checkIncomingMatch(); },
      onError: () => {
        stopIncomingMatchWatch();
        scheduleIncomingMatchWatchRetry();
      },
    });
    if (!state.incomingMatchWatcher) scheduleIncomingMatchWatchRetry();
  }

  function stopIncomingMatchWatch() {
    if (state.incomingMatchWatcher && state.incomingMatchWatcher.close) state.incomingMatchWatcher.close();
    state.incomingMatchWatcher = null;
    if (state.incomingMatchWatchRetryTimer) {
      clearTimeoutFn(state.incomingMatchWatchRetryTimer);
      state.incomingMatchWatchRetryTimer = null;
    }
  }

  // ── 统一的 Match 通知机制:以"互相列表出现新成员"判定新 Match 并弹层。──
  // 先点的一方与后点的一方都走这一条路径,触发时机有三种:attitudes watch 推送、
  // 进入划卡视图(activate)、本人点赞响应 matched 后的主动促发。首跑只取基线
  // (历史 Match 不补弹);跨页跳转携带的 pendingMatch 上下文(profileId+origin)
  // 用于:①让基线不吞掉"刚发生"的那条;②给弹层标注来源页(次按钮"返回上一页")。
  function checkIncomingMatch() {
    if (!state.active) return Promise.resolve(false);
    const myMatches = api.myMatches || (() => Promise.resolve([]));
    return Promise.resolve(myMatches()).then((matches) => {
      const list = Array.isArray(matches) ? matches : [];
      state.incomingMatchCheckCount = (state.incomingMatchCheckCount || 0) + 1;
      const pending = heartMatchEvents.consumePendingMatch
        ? heartMatchEvents.consumePendingMatch()
        : null;
      if (!state.knownMatchIds) {
        state.knownMatchIds = {};
        list.forEach((m) => {
          const id = String(m.profileId || m.id || '');
          if (pending && String(pending.profileId) === id) return; // 刚发生的不入基线
          state.knownMatchIds[id] = true;
        });
      }
      const fresh = list.filter((m) => !state.knownMatchIds[String(m.profileId || m.id || '')]);
      list.forEach((m) => { state.knownMatchIds[String(m.profileId || m.id || '')] = true; });
      if (!fresh.length) return false;
      const data = viewState();
      if (data.needsProfile || data.matchCelebrating) return false;
      const target = pending
        ? (fresh.find((m) => String(m.profileId || m.id || '') === String(pending.profileId)) || fresh[0])
        : fresh[0];
      return showMatchCelebration(null, target, (pending && pending.origin) || '');
    }).catch(() => false);
  }

  function activate() {
    state.active = true;
    startEmptyDeckRefresh();
    startHeartProfileWatch();
    startIncomingMatchWatch();
    // 统一 Match 通知:取基线 + 处理跨页携带的"刚发生的 Match"(替代旧的直弹路径)
    checkIncomingMatch();
    const version = heartProfileEvents.currentVersion();
    const data = viewState();
    const profileChanged = state.profileVersionSeen !== undefined && state.profileVersionSeen !== version;
    const deckEmpty = state.loaded && !data.current && !data.loading && !data.needsProfile;
    if (state.loaded && !data.needsProfile && !profileChanged && !deckEmpty) return;
    state.loaded = true;
    setLoadedMarkers();
    load({ refresh: profileChanged || deckEmpty, silent: deckEmpty });
  }

  function deactivate() {
    state.active = false;
    stopEmptyDeckRefresh();
    stopHeartProfileWatch();
    stopIncomingMatchWatch();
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
    checkIncomingMatch,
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
