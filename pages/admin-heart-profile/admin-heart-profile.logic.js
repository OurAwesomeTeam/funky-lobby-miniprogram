const api = require('../../utils/api.js');
const heartDetail = require('../../utils/heart-detail.js');
const adminGuard = require('../../utils/admin-guard.js');
const realtime = require('../../utils/realtime.js');

module.exports = {
  data: { c: null, matched: false, genderLabel: '—', seekLabel: '', genderMark: '', photoIndex: 0, canAdmin: false },
  onLoad(q) {
    q = q || {};
    this.id = q.id;
    adminGuard.ensurePage(this).then((ok) => {
      if (ok) this.refresh();
    });
  },
  onShow() { this.startHeartProfileWatch(); },
  onHide() { this.stopHeartProfileWatch(); },
  onUnload() { this.stopHeartProfileWatch(); },

  refresh() {
    api.getHeartProfile(this.id).then((doc) => {
      if (!doc) return;
      const c = heartDetail.decorateProfile(doc);
      this.setData({
        c,
        genderLabel: c.genderLabel || '—',
        seekLabel: c.seekingLabel || '',
        genderMark: c.genderMark || '',
        photoIndex: c.photoIndex || 0,
      });
      this.startHeartProfileWatch();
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

  toggle() {
    const c = this.data.c;
    if (!c) return;
    wx.showLoading({ title: '处理中', mask: true });
    api.adminUpdateHeartProfile(this.id, { visible: !c.visible })
      .then(() => { wx.hideLoading(); this.refresh(); })
      .catch((e) => { wx.hideLoading(); wx.showToast({ title: (e && e.msg) || '操作失败', icon: 'none' }); });
  },

  startHeartProfileWatch() {
    if (this._heartProfileWatcher || !this.id) return;
    this._heartProfileWatcher = realtime.startCollectionWatch({
      collection: 'heartProfiles',
      where: { _id: this.id, visible: true, status: 'published' },
      debounceMs: 350,
      onRefresh: () => this.refresh(),
      onError: () => this.stopHeartProfileWatch(),
    });
  },

  stopHeartProfileWatch() {
    if (this._heartProfileWatcher && this._heartProfileWatcher.close) this._heartProfileWatcher.close();
    this._heartProfileWatcher = null;
  },
};
