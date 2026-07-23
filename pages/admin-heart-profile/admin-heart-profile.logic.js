const api = require('../../utils/api.js');
const heartDetail = require('../../utils/heart-detail.js');
const adminGuard = require('../../utils/admin-guard.js');
const liveQuery = require('../../utils/live-query.js');

function ageNumFromRange(ageRange) {
  // ageRange is like "27 岁 · 水瓶座"; pull the leading number.
  const m = (ageRange || '').match(/\d+/);
  return m ? m[0] : '';
}

const GENDER_LABEL = { male: '男', female: '女', non_binary_or_other: '非二元/其他' };

// hero 副行「{age} 岁 · {city} · {occupation}」,缺项跳过。
function heroMetaOf(c, ageNum) {
  const parts = [];
  if (ageNum) parts.push(ageNum + ' 岁');
  if (c.city) parts.push(c.city);
  if (c.occupation) parts.push(c.occupation);
  return parts.join(' · ');
}

module.exports = {
  data: { c: null, canAdmin: false, genderLabel: '—', heroMeta: '' },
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
      const ageNum = ageNumFromRange(c.ageRange);
      this.setData({
        c,
        genderLabel: GENDER_LABEL[c.gender] || '—',
        heroMeta: heroMetaOf(c, ageNum),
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
    this._heartProfileWatcher = liveQuery.subscribe({
      collection: 'heartProfiles',
      where: { _id: this.id },
      onData: () => this.refresh(),
    });
  },

  stopHeartProfileWatch() {
    if (this._heartProfileWatcher) this._heartProfileWatcher();
    this._heartProfileWatcher = null;
  },
};
