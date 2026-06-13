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
  const liveQuery = adapter.liveQuery || {};
  // 与"发现"平铺页共享的候选缓存(utils/heart-browse-cache.js):deck 数组按
  // 引用写入,splice 划卡即同步;无资料时清空。测试不注入时为惰性空实现。
  const browseCache = adapter.browseCache || { read: () => null, write: noop, clear: noop };
  const heartProfileEvents = adapter.heartProfileEvents || { currentVersion: () => 0 };
  const heartMatchEvents = adapter.heartMatchEvents || { consumePendingMatch: () => null };
  const getOpenid = adapter.getOpenid || (() => null);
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
    matchedProfile: null,
    profileActionPending: false,
    heartProfileWatcher: null,
    heartProfileWatchReady: false,
    heartProfileWatchChangeCount: 0,
    heartProfileWatchRefreshCount: 0,
    emptyDeckRefreshTimer: null,
    // 同时发生、当下显示不了的 Match 排队等待(被动 Match,origin 恒 '')。
    matchQueue: [],
    // 基线是否已建。与 knownMatchIds 是否存在解耦:本人点赞乐观弹会先创建
    // knownMatchIds,不能因此误判基线已建而把历史 Match 当 fresh 误弹。
    matchBaselineBuilt: false,
    // 本地"谁喜欢了我"名单(openid 集合),由 incoming-match watch 的快照维护。
    // 本人点赞时用它在点击那一刻判定 Match,无需等网络。
    likedMeOpenids: null,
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
    // "从头来过":丢弃排队的 Match 与基线,避免无资料态残留旧上下文。
    state.matchQueue = [];
    state.matchBaselineBuilt = false;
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

  // ── Match 显示的唯一入口 ──
  // 铁律:检测到一个 Match(本地缓存抢先判定 / like 响应 matched / attitudes
  // watch 经 checkIncomingMatch),无论来源都只调这里,谁都不许直接调
  // showMatchCelebration。已有层在显示 → 入队;空闲 → 显示。由此"任意时刻
  // 最多一个庆祝层、新 Match 永不叠层"成为入口处的硬保证。
  function enqueueOrShowMatch(profile, origin) {
    if (!profile) return false;
    // 凡决定要呈现(显示或入队)的 Match 都登记到 knownMatchIds,否则后续
    // checkIncomingMatch 会把"已入队还没显示"的当 fresh 再入队一次。
    const id = String(profile.profileId || profile.id || profile._id || '');
    if (id) {
      state.knownMatchIds = state.knownMatchIds || {};
      state.knownMatchIds[id] = true;
    }
    if (viewState().matchCelebrating) {
      state.matchQueue.push(profile);
      return false;
    }
    return showMatchCelebration(null, profile, origin);
  }

  // 出队"显示下一个":把已入队、已决定要弹的下一个换上台。这是队列消费而非
  // 新 Match 检测,且必须单次 setData 原位换人以免关层闪屏,故直接调
  // showMatchCelebration(不经入口 —— 入口在显示中会拒显、改入队)。
  function promoteQueuedMatch() {
    if (viewState().matchCelebrating) return false;
    if (!state.matchQueue.length) return false;
    return showMatchCelebration(null, state.matchQueue.shift(), '');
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
    // 本地抢先判定:候选卡带对方 _openid,likedMeOpenids 是"谁喜欢了我"的本地
    // 名单 —— 命中即在点击那一刻弹层,先于资料门禁与 like 写入,不等任何网络。
    // 门禁失败(无资料)由 runProfileAction→showCreateProfileRequired 收场,
    // 那条路径会清掉 matchCelebrating 与队列,等同把乐观层撤掉。
    const optimistic = !!(state.likedMeOpenids && current._openid
      && state.likedMeOpenids.has(current._openid));
    if (optimistic) enqueueOrShowMatch(matchProfileFromCard(current), '');
    return runProfileAction(() => {
      const id = current.id || current._id;
      setViewState({ matchActionPending: true });
      const likeHeartUser = api.likeHeartUser || (() => Promise.resolve({ matched: false }));
      return Promise.resolve(likeHeartUser(id)).then((result) => {
        setViewState({ matchActionPending: false });
        if (result && result.matched) {
          // 名单没命中但服务端确认 Match(对方在上次快照后才赞我、或本地名单
          // 尚未就绪):退化为用 like 响应弹,仍经唯一入口。已乐观弹过则不重复。
          if (!optimistic) enqueueOrShowMatch(result.profile || matchProfileFromCard(current), '');
          // 背景再核对一次:把同时发生的其它 Match 入队(当前卡已在 knownMatchIds 不重复)。
          return Promise.resolve(checkIncomingMatch()).then(() => true);
        }
        // 服务端说没配上。乐观弹过则属极窄的过期误判,撤回;否则普通 like 推进牌堆。
        if (optimistic) retractOptimisticMatch(current);
        removeCardFromDeck(current);
        refillDeckIfEmpty();
        return true;
      }).catch((error) => {
        setViewState({ matchActionPending: false });
        if (optimistic) retractOptimisticMatch(current);
        if (error && error.msg === 'no_profile') showProfileRequired();
        else showToast({ title: '点赞失败，请重试', icon: 'none' });
        return false;
      });
    });
  }

  // 极窄的乐观误判收尾(对方刚撤回喜欢、本地名单还没由下一帧快照更新)。
  // 只撤庆祝层 UI,不动牌堆 —— 牌堆推进由调用方(likeCurrent)统一做一次,
  // 避免双重 removeCardFromDeck。
  function retractOptimisticMatch(card) {
    const openid = card && card._openid;
    if (openid && state.likedMeOpenids) state.likedMeOpenids.delete(openid);
    const id = String((card && (card.id || card._id)) || '');
    const shownId = String(cardId(viewState().current) || '');
    if (viewState().matchCelebrating && id && shownId === id) {
      // 正显示这张乐观卡:关闭它(清掉 matchCelebrating 后 render/补弹才生效);
      // 若飞行期间已有别的并发 Match 入队,补弹下一个,否则重渲牌堆。
      state.matchedProfile = null;
      setViewState({ hasMatch: false, matchCelebrating: false, matchActionPending: false, matchOrigin: '' });
      if (!promoteQueuedMatch()) render();
      return;
    }
    // 还在队列里没轮到:剔除即可,正显示的别的层不受影响。
    state.matchQueue = state.matchQueue.filter(
      (p) => String(p.profileId || p.id || '') !== id
    );
  }

  function skipCurrent() {
    const data = viewState();
    if (!data.current) return false;
    if (data.matchCelebrating || data.matchActionPending) return false;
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

  // 划卡页"继续划动":队列还有就换上下一个庆祝层(原位换人,不回牌堆),
  // 否则才真正关闭回牌堆。注意只挂这一个入口 —— continueAfterMatch 被
  // candidate 页取消/离开与跨页"返回上一页"共用,属撤销/离开语义,不消费队列。
  function continueOrShowNextMatch() {
    if (state.matchQueue.length) {
      showMatchCelebration(null, state.matchQueue.shift(), '');
      return;
    }
    continueAfterMatch();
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
  // 写权限保持服务端专属);未配置时由 live-query 内部退避重试,不影响任何主流程。──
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
    // matched 响应会主动促发 checkIncomingMatch。openid 未就绪时延后重试
    // (这是 domain 级判断,传输层失败的重试在 live-query 内部)。
    const openid = getOpenid();
    if (!openid) {
      scheduleIncomingMatchWatchRetry();
      return;
    }
    const subscribe = liveQuery.subscribe || (() => null);
    state.incomingMatchWatcher = subscribe({
      collection: 'attitudes',
      where: { toOpenid: openid, attitude: 'like' },
      debounceMs: watchRefreshMs,
      // 快照即"喜欢我的人"全集(where 已自限定 toOpenid==我):每次整体重建
      // 本地名单,自然跟随对方撤回。onChange 让名单尽早就绪;onData(去抖)再
      // 促发 Match 核对。
      onChange: (snapshot) => { captureLikedMe(snapshot); },
      onData: (snapshot) => { captureLikedMe(snapshot); checkIncomingMatch(); },
    }) || null;
    if (!state.incomingMatchWatcher) scheduleIncomingMatchWatchRetry();
  }

  // 从 attitudes 快照重建"谁喜欢了我"的本地 openid 名单。
  function captureLikedMe(snapshot) {
    const docs = (snapshot && snapshot.data) || [];
    state.likedMeOpenids = new Set(docs.map((d) => d && d._openid).filter(Boolean));
  }

  function stopIncomingMatchWatch() {
    if (state.incomingMatchWatcher) state.incomingMatchWatcher();
    state.incomingMatchWatcher = null;
    // 名单随订阅失效:停订期间不点赞,下次 activate 重订会重新填充。
    state.likedMeOpenids = null;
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
      state.knownMatchIds = state.knownMatchIds || {};
      // 基线判定与 knownMatchIds 是否存在解耦:本人点赞乐观弹会先建 knownMatchIds,
      // 不能因此误判基线已建,否则历史 Match 会被当 fresh 误弹。
      if (!state.matchBaselineBuilt) {
        state.matchBaselineBuilt = true;
        list.forEach((m) => {
          const id = String(m.profileId || m.id || '');
          if (pending && String(pending.profileId) === id) return; // 刚发生的不入基线
          state.knownMatchIds[id] = true;
        });
      }
      const fresh = list.filter((m) => !state.knownMatchIds[String(m.profileId || m.id || '')]);
      list.forEach((m) => { state.knownMatchIds[String(m.profileId || m.id || '')] = true; });
      if (!fresh.length) return false;
      if (viewState().needsProfile) return false;
      // pending(刚发生、跨页携带 origin 的那条)排到队首并带上 origin;其余 ''。
      // 逐个经唯一入口 enqueueOrShowMatch —— 空闲显示第一个、其余入队;已有层全入队。
      let ordered = fresh;
      let firstOrigin = '';
      if (pending) {
        const p = fresh.find((m) => String(m.profileId || m.id || '') === String(pending.profileId));
        if (p) {
          ordered = [p].concat(fresh.filter((m) => m !== p));
          firstOrigin = pending.origin || '';
        }
      }
      ordered.forEach((m, i) => enqueueOrShowMatch(m, i === 0 ? firstOrigin : ''));
      return true;
    }).catch(() => false);
  }

  function activate() {
    state.active = true;
    startEmptyDeckRefresh();
    startHeartProfileWatch();
    startIncomingMatchWatch();
    // 统一 Match 通知:取基线 + 处理跨页携带的"刚发生的 Match"(替代旧的直弹路径)
    checkIncomingMatch();
    // 跨页"返回上一页"或看完资料返回时留下的队列,回到划卡页空闲则补弹下一个。
    promoteQueuedMatch();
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
    continueOrShowNextMatch,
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
