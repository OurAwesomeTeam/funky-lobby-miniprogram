const api = require('../../utils/api.js');
const overlayRouter = require('../../utils/overlay-router.js');
const heartDetail = require('../../utils/heart-detail.js');
const heartMatchEvents = require('../../utils/heart-match-events.js');
const heartProfileEvents = require('../../utils/heart-profile-events.js');
const heartRelationsStore = require('../../utils/heart-relations-store.js').getSharedHeartRelationsStore();
const liveQuery = require('../../utils/live-query.js');

function ageNumFromRange(ageRange) {
  // ageRange is like "27 岁 · 水瓶座"; pull the leading number.
  const m = (ageRange || '').match(/\d+/);
  return m ? m[0] : '';
}

function findHeartView() {
  const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
  for (let i = pages.length - 1; i >= 0; i -= 1) {
    const page = pages[i];
    const heart = page && page.selectComponent && page.selectComponent('#view-heart');
    if (heart) return heart;
  }
  return null;
}

module.exports = {
  data: {
    c: null,
    relation: 'none',
    // The candidate page always renders as the fullscreen detail (design
    // 07/07b) — every entry (发现平铺 / 点赞页 / Match 弹层) uses this form.
    // Kept in data because flow tests assert it.
    fullscreen: true,
    ageNum: '',
    genderLabel: '',
    seekLabel: '',
    genderMark: '',
    photoIndex: 0,
  },

  onLoad(q) {
    this.id = q.id;
    this.fromHeart = q.from === 'heart';
    // 非划卡来源('discover' | 'match' | 'profile',对应心动子导航的三个非划卡页):
    // Match 弹层据此提供"返回上一页"。白名单归一化,异常值按划卡处理。
    const ORIGIN_ALIAS = { 'heart-discover': 'discover' };
    const origin = ORIGIN_ALIAS[q.from] || q.from || '';
    this.origin = ['discover', 'match', 'profile'].indexOf(origin) !== -1 ? origin : '';
    this.matchedFlag = q.matched === '1';
    // Relation: a matched=1 query (from the match list / match flash) means a mutual
    // match. Otherwise, an explicit relation=liked query (from the "赞过谁" list) means
    // we have liked TA but it is not yet mutual. The browsing deck passes neither, so
    // the default is 'none'.
    this.relation = this.matchedFlag
      ? 'matched'
      : (q.relation === 'liked' ? 'liked' : 'none');
    this.load();
    this.startHeartProfileWatch();
  },
  onShow() { this.startHeartProfileWatch(); },
  onHide() { this.stopHeartProfileWatch(); },
  onUnload() { this.stopHeartProfileWatch(); },

  load() {
    api.getHeartProfile(this.id).then((doc) => {
      if (!doc) return;
      const c = heartDetail.decorateProfile(doc);
      this.setData({
        c,
        // Relation drives the stamp and the bottom actions (返回 pill vs
        // 点赞/跳过), not the chrome — the page is always fullscreen.
        relation: this.relation,
        ageNum: ageNumFromRange(c.ageRange),
        genderLabel: c.genderLabel || '—',
        seekLabel: c.seekingLabel || '',
        genderMark: c.genderMark || '',
        photoIndex: c.photoIndex || 0,
      });
    }).catch((e) => {
      if (e && e.msg === 'no_profile') this.promptCreate();
      else this.back();
    });
  },

  setPhotoIndex(index) {
    const c = this.data.c;
    if (!c || !c.hasMultiplePhotos) return;
    const next = heartDetail.withPhotoIndex(c, index);
    this.setData({ c: next, photoIndex: next.photoIndex || 0 });
  },

  // profile-detail emits photochange; the page owns photoIndex (and mirrors it
  // into c.photo/c.photoIndex) so tests and bindings keep one source of truth.
  onDetailPhotoChange(e) {
    const index = Number(e && e.detail && e.detail.index);
    if (!Number.isFinite(index)) return;
    this.setPhotoIndex(index);
  },

  like() {
    api.likeHeartUser(this.id)
      .then((r) => {
        // 态度变化改变了可浏览集合:让存活中的划卡会话在下次 activate 时整组刷新
        // (与资料保存共用同一失效信号,见 heart-lobby-session.activate)。
        heartProfileEvents.markChanged();
        // 新点的赞进"赞过谁"(或直接成 Match):后台重拉共享关系缓存。
        heartRelationsStore.load();
        if (r && r.matched) {
          // 只携带导航上下文;弹层本身由心动会话的统一 Match 通知机制触发。
          heartMatchEvents.setPendingMatch({ profileId: this.id, origin: this.origin });
          // 非划卡来源:立即切到心动 Lobby 展示庆祝弹层(弹层集中渲染在心动视图,
          // 次按钮"返回上一页"会带用户回来源页 —— 对齐设计原型)。
          if (this.origin) {
            const overlayRouter = require('../../utils/overlay-router.js');
            overlayRouter.toHomeView('heart');
            return;
          }
        }
        this.back();
      })
      .catch((e) => { if (e && e.msg === 'no_profile') this.promptCreate(); else this.back(); });
  },
  skip() {
    if (this.fromHeart) {
      const heart = findHeartView();
      if (heart && heart.skipProfileFromDetail) heart.skipProfileFromDetail(this.id);
    }
    this.back();
  },
  block() {
    api.blockHeartUser(this.id)
      .then(() => {
        heartProfileEvents.markChanged(); // 同 like():屏蔽改变可浏览集合
        // 屏蔽解除既有关系:从共享关系缓存两个列表里都剔除(不在则为空操作)。
        heartRelationsStore.removeMatch(this.id);
        heartRelationsStore.removeLiked(this.id);
        if (this.fromHeart) {
          const heart = findHeartView();
          if (heart && heart.blockProfileFromDetail) heart.blockProfileFromDetail(this.id);
        }
        wx.showToast({ title: '已屏蔽', icon: 'none' });
        this.back();
      })
      .catch((e) => {
        if (e && e.msg === 'no_profile') this.promptCreate();
        else wx.showToast({ title: '屏蔽失败，请重试', icon: 'none' });
      });
  },
  undo() {
    api.cancelHeartUserLike(this.id)
      .then(() => {
        // 取消点赞后 TA 重新可浏览:失效划卡牌组,切回划卡页时立刻重新出现。
        heartProfileEvents.markChanged();
        // 共享关系缓存就地剔除:回到点赞页时列表已是取消后的样子,不等重拉。
        if (this.relation === 'matched') heartRelationsStore.removeMatch(this.id);
        else heartRelationsStore.removeLiked(this.id);
        // Unliking from the match flow unmakes the match — dismiss the deck's
        // celebration so 滑卡 doesn't replay it.
        if (this.fromHeart && this.relation === 'matched') {
          const heart = findHeartView();
          if (heart && heart.continueAfterMatch) heart.continueAfterMatch();
        }
        this.back();
      })
      .catch((e) => {
        // 留在资料页并提示(此前静默退回,看起来像取消成功了)。
        if (e && e.msg === 'no_profile') this.promptCreate();
        else wx.showToast({ title: '取消点赞失败，请重试', icon: 'none' });
      });
  },

  // Confirmed actions emitted by the shared profile-detail component.
  onDetailUnlike() { this.undo(); },
  onDetailBlock() { this.block(); },

  promptCreate() {
    wx.showModal({
      title: '先创建资料', content: '创建心动资料后才能开始心动。', confirmText: '去创建',
      success: (m) => { if (m.confirm) overlayRouter.replace('/pages/heart-edit/heart-edit'); },
    });
  },

  back() { overlayRouter.back({ fallbackUrl: '/pages/home/home?view=heart' }); },

  // Bottom 返回 pill. Per design screen 07 (已 Match 对象的资料页), a mutual
  // match's detail page returns to 点赞 → 我的 Match rather than the screen it
  // came from. Arriving from the It's-a-Match takeover also dismisses the
  // deck's celebration so switching back to 滑卡 doesn't replay it.
  backFromDetail() {
    if (this.relation !== 'matched') { this.back(); return; }
    if (this.fromHeart) {
      const heart = findHeartView();
      if (heart && heart.continueAfterMatch) heart.continueAfterMatch();
    }
    overlayRouter.replaceAll('/pages/heart-likes/heart-likes');
  },

  // 路由层左缘右滑返回的提交动作(见 pages/home/home.js onOverlayEdgeTouchEnd):
  // 已 Match 的资料页按设计回点赞页而非弹栈,与底部"返回"按钮一致。
  onOverlaySwipeBack() { this.backFromDetail(); },

  startHeartProfileWatch() {
    if (this._heartProfileWatcher || !this.id) return;
    this._heartProfileWatcher = liveQuery.subscribe({
      collection: 'heartProfiles',
      where: { _id: this.id, visible: true, status: 'published' },
      onData: () => this.load(),
    });
  },

  stopHeartProfileWatch() {
    if (this._heartProfileWatcher) this._heartProfileWatcher();
    this._heartProfileWatcher = null;
  },
};
