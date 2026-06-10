const api = require('../../utils/api.js');
const overlayRouter = require('../../utils/overlay-router.js');
const heartDetail = require('../../utils/heart-detail.js');
const heartMatchEvents = require('../../utils/heart-match-events.js');
const realtime = require('../../utils/realtime.js');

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
    matched: false,
    relation: 'none',
    genderLabel: '',
    seekLabel: '',
    genderMark: '',
    photoIndex: 0,
    confirmBlock: false,
    confirmUnlike: false,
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
        c, matched: this.matchedFlag,
        relation: this.relation,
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

  selectPhoto(e) {
    const index = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index);
    if (!Number.isFinite(index)) return;
    this.setPhotoIndex(index);
  },

  onPhotoSwiperChange(e) {
    const index = Number(e && e.detail && e.detail.current);
    if (!Number.isFinite(index)) return;
    this.setPhotoIndex(index);
  },

  like() {
    api.likeHeartUser(this.id)
      .then((r) => {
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
    api.cancelHeartUserLike(this.id).then(() => this.back()).catch(() => this.back());
  },

  openBlockDialog() { this.setData({ confirmBlock: true }); },
  closeBlockDialog() { this.setData({ confirmBlock: false }); },
  confirmBlockAction() { this.setData({ confirmBlock: false }); this.block(); },

  openUnlikeDialog() { this.setData({ confirmUnlike: true }); },
  closeUnlikeDialog() { this.setData({ confirmUnlike: false }); },
  confirmUnlikeAction() { this.setData({ confirmUnlike: false }); this.undo(); },

  noop() {},

  promptCreate() {
    wx.showModal({
      title: '先创建资料', content: '创建心动资料后才能开始心动。', confirmText: '去创建',
      success: (m) => { if (m.confirm) overlayRouter.replace('/pages/heart-edit/heart-edit'); },
    });
  },

  back() { overlayRouter.back({ fallbackUrl: '/pages/home/home?view=heart' }); },

  startHeartProfileWatch() {
    if (this._heartProfileWatcher || !this.id) return;
    this._heartProfileWatcher = realtime.startCollectionWatch({
      collection: 'heartProfiles',
      where: { _id: this.id, visible: true, status: 'published' },
      debounceMs: 350,
      onRefresh: () => this.load(),
      onError: () => this.stopHeartProfileWatch(),
    });
  },

  stopHeartProfileWatch() {
    if (this._heartProfileWatcher && this._heartProfileWatcher.close) this._heartProfileWatcher.close();
    this._heartProfileWatcher = null;
  },
};
