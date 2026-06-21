const api = require('../../utils/api.js');
const overlayRouter = require('../../utils/overlay-router.js');
const heartDetail = require('../../utils/heart-detail.js');
const liveQuery = require('../../utils/live-query.js');
const browseCache = require('../../utils/heart-browse-cache.js');

const DECK_LIMIT = 30;

function currentOpenid() {
  return ((getApp().globalData || {}).openid) || null;
}

module.exports = {
  // needsProfile:浏览需要调用者自己的资料,browse 返回 no_profile 时置真,
  // 据此隐藏子导航(与心动主视图介绍页一致)。网络错误不算无资料,保持为假。
  data: { people: [], loading: true, error: false, needsProfile: false },

  onLoad() { this.load(); },
  onShow() { this.startHeartProfileWatch(); },
  onHide() { this.stopHeartProfileWatch(); },
  onUnload() { this.stopHeartProfileWatch(); },

  load() {
    const openid = currentOpenid();
    // 与划卡 deck 共享同一份候选缓存(stale-while-revalidate):overlay 随子导航
    // 销毁重建,切回"发现"时先渲染缓存、后台静默刷新,不再每次都等 browse 往返。
    const cached = browseCache.read(openid);
    if (cached) {
      this.setData({
        people: cached.map((doc) => heartDetail.decorateProfile(doc)),
        loading: false,
        error: false,
      });
    } else {
      this.setData({ loading: true, error: false });
    }
    return api.browseHeartProfiles(DECK_LIMIT)
      .then((list) => {
        browseCache.write(openid, list || []);
        const people = (list || []).map((doc) => heartDetail.decorateProfile(doc));
        this.setData({ people, loading: false, error: false, needsProfile: false });
      })
      .catch((e) => {
        // OpenID-only: browse needs the caller's own profile. no_profile here is
        // not an error — just an empty deck (the create gate lives on the heart tab).
        const noProfile = e && e.msg === 'no_profile';
        if (noProfile) {
          browseCache.clear();
          this.setData({ people: [], loading: false, error: false, needsProfile: true });
          return;
        }
        // 已经渲染了缓存时,后台刷新失败保持旧列表,不闪错误态。
        if (cached) {
          this.setData({ loading: false });
          return;
        }
        this.setData({ people: [], loading: false, error: true });
      });
  },

  openCandidate(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    overlayRouter.open('/pages/candidate/candidate?id=' + id + '&from=heart-discover');
  },

  startHeartProfileWatch() {
    if (this._heartProfileWatcher) return;
    this._heartProfileWatcher = liveQuery.subscribe({
      collection: 'heartProfiles',
      where: { visible: true, status: 'published' },
      onData: () => this.load(),
    });
  },

  stopHeartProfileWatch() {
    if (this._heartProfileWatcher) this._heartProfileWatcher();
    this._heartProfileWatcher = null;
  },
};
