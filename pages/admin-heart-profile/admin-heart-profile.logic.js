const api = require('../../utils/api.js');
const heartDetail = require('../../utils/heart-detail.js');
const adminGuard = require('../../utils/admin-guard.js');
const realtime = require('../../utils/realtime.js');

function ageNumFromRange(ageRange) {
  // ageRange is like "27 岁 · 水瓶座"; pull the leading number.
  const m = (ageRange || '').match(/\d+/);
  return m ? m[0] : '';
}

module.exports = {
  data: { c: null, canAdmin: false, ageNum: '', seekLabel: '', photoIndex: 0 },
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
        ageNum: ageNumFromRange(c.ageRange),
        seekLabel: c.seekingLabel || '',
        photoIndex: c.photoIndex || 0,
      });
      this.startHeartProfileWatch();
      // Moderation stats (收到心动 / 互相心动) are not part of the profile doc.
      api.adminHeartProfileStats(this.id)
        .then((s) => {
          if (!s) return;
          this.setData({ 'c.receivedLikes': s.receivedLikes || 0, 'c.matches': s.matches || 0 });
        })
        .catch(() => {});
    });
  },

  // profile-detail emits photochange; the page owns photoIndex (and mirrors it
  // into c.photo/c.photoIndex) so tests and bindings keep one source of truth.
  onDetailPhotoChange(e) {
    const index = Number(e && e.detail && e.detail.index);
    if (!Number.isFinite(index)) return;
    const c = this.data.c;
    if (!c || !c.hasMultiplePhotos) return;
    const next = heartDetail.withPhotoIndex(c, index);
    this.setData({ c: next, photoIndex: next.photoIndex || 0 });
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
      where: { _id: this.id },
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
