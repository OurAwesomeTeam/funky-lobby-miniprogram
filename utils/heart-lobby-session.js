const SEEK_LABELS = { male: '男', female: '女', non_binary_or_other: '非二元' };

const DEFAULT_DECK_LIMIT = 30;
const DEFAULT_EMPTY_DECK_REFRESH_MS = 5000;
const DEFAULT_WATCH_REFRESH_MS = 350;
const DEFAULT_WATCH_RETRY_MS = 1000;

function noop() {}

function seekLabel(card) {
  if (!card) return '';
  return (card.seekingGenders || []).map((value) => SEEK_LABELS[value] || value).join(' · ');
}

function cardId(card) {
  return card && (card.id || card._id);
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
  const liveQuery = adapter.liveQuery || {};
  // 与"发现"平铺页共享的候选缓存(utils/heart-browse-cache.js):deck 数组按
  // 引用写入,splice 划卡即同步;无资料时清空。测试不注入时为惰性空实现。
  const browseCache = adapter.browseCache || { read: () => null, write: noop, clear: noop };
  const heartProfileEvents = adapter.heartProfileEvents || { currentVersion: () => 0 };
  // 庆祝层(检测/队列/单层锁/UI)已提升到 app 级 heart-match-store;心动会话只
  // 留牌堆,点赞命中互赞时把 Match 喂给 store。生产取共享单例,单测注入假实现。
  const matchStore = adapter.matchStore
    || require('./heart-match-store.js').getSharedHeartMatchStore();
  const getOpenid = adapter.getOpenid || (() => null);
  // 学到「当前用户是否有心动资料」时回写持久化提示(store.setHeartProfileHint),
  // 供心动视图下次在 browse 返回前同步决定加载期是否渲染子导航。测试不注入时为空实现。
  const setProfileHint = adapter.setHeartProfileHint || noop;
  const deckLimit = adapter.deckLimit || DEFAULT_DECK_LIMIT;
  const emptyDeckRefreshMs = adapter.emptyDeckRefreshMs || DEFAULT_EMPTY_DECK_REFRESH_MS;
  const watchRefreshMs = adapter.watchRefreshMs || DEFAULT_WATCH_REFRESH_MS;
  // 仅用于「openid 未就绪时延后再订阅」的 domain 级重试;传输层重试在 live-query 内部。
  const watchRetryMs = adapter.watchRetryMs || DEFAULT_WATCH_RETRY_MS;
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
    profileActionPending: false,
    heartProfileWatcher: null,
    heartProfileWatchReady: false,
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
    // 庆祝层已 app 级、盖在牌堆之上(z-900),牌堆可自由重渲,无需再设闸门。
    const deck = state.deck || [];
    const current = deck[state.idx] || null;
    setViewState({
      current,
      empty: !current,
      seekLabel: seekLabel(current),
    }, Object.assign({ afterRender: true }, options || {}));
  }

  function setLoadedMarkers() {
    state.profileVersionSeen = heartProfileEvents.currentVersion();
  }

  function showProfileRequired() {
    state.deck = [];
    state.idx = 0;
    // 无资料是「无资料」状态的统一入口(覆盖 browse no_profile、门禁、点赞 no_profile),
    // 在此清除提示,下次进入心动 tab 加载期即不渲染子导航。
    setProfileHint(false);
    setViewState({
      current: null,
      seekLabel: '',
      hasMatch: false,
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

  function load(options) {
    options = options || {};
    const refresh = !!options.refresh;
    const silent = !!options.silent;
    if (state.loadingDeck) {
      state.reloadAfterCurrentLoad = state.reloadAfterCurrentLoad || refresh;
      return Promise.resolve(false);
    }
    state.loadingDeck = true;
    // 首次加载且"发现"页已拉过同一份候选:先用缓存渲染(不进 loading 骨架),
    // 后台照常刷新覆盖。
    if (!state.deck && !refresh) {
      const cachedDeck = browseCache.read(getOpenid());
      if (cachedDeck && cachedDeck.length) {
        state.deck = cachedDeck.slice();
        state.idx = 0;
        render();
        setViewState({ loading: false, needsProfile: false, loadError: false });
      }
    }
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
      browseCache.write(getOpenid(), state.deck);
      // browse 成功即证明当前用户有资料(否则服务端返回 no_profile);记下提示。
      setProfileHint(true);
      state.profileVersionSeen = heartProfileEvents.currentVersion();
      render();
      setViewState({ loading: false, needsProfile: false, loadError: false });
      return true;
    }).catch((error) => {
      if (error && (error.msg === 'no_profile' || error.msg === 'logged_out')) {
        browseCache.clear();
        showProfileRequired();
        return false;
      }
      if (!state.deck || refresh) {
        state.deck = [];
        state.idx = 0;
        render();
      }
      // Server failures (e.g. browse 500) are an error state, not an empty
      // deck — but only when there is no card left to show.
      const current = (state.deck || [])[state.idx];
      setViewState({ loading: false, needsProfile: false, loadError: !current });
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
    if (!state.active || data.loading || data.needsProfile) return;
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
    if (data.matchActionPending) return Promise.resolve(false);
    // 本地抢先判定:候选卡带对方资料 id,matchStore 的名单是"哪份资料喜欢了我"——
    // 命中即在点击那一刻弹层(app 级庆祝层),先于资料门禁与 like 写入,不等网络。
    const matchedProfile = matchProfileFromCard(current);
    const candidateProfileId = current.id || current._id;
    const optimistic = !!(candidateProfileId && matchStore.hasLikedMe(candidateProfileId));
    if (optimistic) matchStore.enqueueOrShowMatch(matchedProfile);
    return runProfileAction(() => {
      const id = current.id || current._id;
      setViewState({ matchActionPending: true });
      const likeHeartUser = api.likeHeartUser || (() => Promise.resolve({ matched: false }));
      return Promise.resolve(likeHeartUser(id)).then((result) => {
        setViewState({ matchActionPending: false });
        if (result && result.matched) {
          // 名单没命中但服务端确认 Match(对方在上次快照后才赞我、或本地名单
          // 尚未就绪):退化为用 like 响应弹,仍经 store 唯一入口。已乐观弹过则不重复。
          if (!optimistic) matchStore.enqueueOrShowMatch(result.profile || matchedProfile);
          // 背景再核对一次:把同时发生的其它 Match 入队。
          matchStore.checkIncomingMatch();
        } else if (optimistic) {
          // 服务端说没配上 —— 极窄的过期误判,撤回乐观弹层。
          matchStore.retract(matchedProfile.profileId);
        }
        // 牌堆推进与庆祝层解耦:matched/未 matched 两支都推进一张(庆祝层 app 级,
        // 不再依赖保留当前卡;庆祝层盖在牌堆之上,底下换不换卡用户看不到)。
        removeCardFromDeck(current);
        refillDeckIfEmpty();
        return true;
      }).catch((error) => {
        setViewState({ matchActionPending: false });
        if (optimistic) matchStore.retract(matchedProfile.profileId);
        if (error && error.msg === 'no_profile') showProfileRequired();
        else showToast({ title: '点赞失败，请重试', icon: 'none' });
        return false;
      });
    });
  }

  function skipCurrent() {
    const data = viewState();
    if (!data.current) return false;
    if (data.matchActionPending) return false;
    const deck = state.deck || [];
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
    removeCardFromDeck(data.current);
    refillDeckIfEmpty();
    return true;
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

  function stopHeartProfileWatch() {
    if (state.heartProfileWatcher) {
      try {
        state.heartProfileWatcher();
      } catch (e) {}
    }
    state.heartProfileWatcher = null;
    state.heartProfileWatchReady = false;
  }

  // 订阅 live-query channel;启停/重试/退避/ready 超时都在 live-query 内部,
  // 这里只保留 e2e 可见的调试字段(watcher 真值、ready、change/refresh 计数)。
  function startHeartProfileWatch() {
    if (state.heartProfileWatcher) return;
    state.heartProfileWatchReady = false;
    const subscribe = liveQuery.subscribe || (() => null);
    state.heartProfileWatcher = subscribe({
      collection: 'heartProfiles',
      where: { visible: true, status: 'published' },
      debounceMs: watchRefreshMs,
      onChange: () => {
        state.heartProfileWatchChangeCount += 1;
      },
      onReady: () => {
        state.heartProfileWatchReady = true;
      },
      onData: () => {
        state.heartProfileWatchRefreshCount += 1;
        refreshDeckFromProfileWatch();
      },
    }) || null;
  }

  function startEmptyDeckRefresh() {
    if (state.emptyDeckRefreshTimer) return;
    state.emptyDeckRefreshTimer = setIntervalFn(() => {
      const data = viewState();
      if (!state.active) return;
      if (data.current || data.loading || data.needsProfile) return;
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
    // 庆祝层检测(attitudes watch + checkIncomingMatch)已提升到 app 级
    // heart-match-store,由 home 全程激活;本会话不再持有。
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
    dispose,
    startEmptyDeckRefresh,
    stopEmptyDeckRefresh,
    startHeartProfileWatch,
    stopHeartProfileWatch,
    getDebugState,
  };
}

module.exports = { createHeartLobbySession, seekLabel };
