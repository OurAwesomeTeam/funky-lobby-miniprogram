const api = require('../../utils/api.js');
const cloud = require('../../utils/cloud.js');
const overlayRouter = require('../../utils/overlay-router.js');
const adminGuard = require('../../utils/admin-guard.js');
const myEvents = require('../../utils/myEvents.js');

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function deriveDateParts(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || '');
  if (!m) return { weekday: '', shortDate: '' };
  const y = +m[1], mo = +m[2], d = +m[3];
  let weekday = '';
  try { weekday = WEEKDAYS[new Date(y, mo - 1, d).getDay()]; } catch (e) {}
  return { weekday, shortDate: mo + '月' + d + '日' };
}

function parsePrice(p) {
  if (!p || p === 'FREE' || /免费/.test(p)) return { mode: 'free', amount: '88' };
  if (p === 'PWYC' || /随心/.test(p)) return { mode: 'pwyc', amount: '88' };
  const m = String(p).match(/(\d+(?:\.\d+)?)/);
  return { mode: 'paid', amount: m ? m[1] : '88' };
}
function buildPrice(mode, amount) {
  if (mode === 'free') return 'FREE';
  if (mode === 'pwyc') return 'PWYC';
  return '¥ ' + (amount || '0');
}

const BLANK = {
  title: '', subtitle: '', blurb: '',
  date: '', startTime: '19:00', endTime: '22:00',
  category: '社交', tags: [], schedule: [], cover: '',
};

module.exports = {
  data: {
    isNew: true, saving: false,
    ev: null, form: null, tagsText: '',
    capacity: 0, priceMode: 'free', amount: '88',
    canAdmin: false,
  },

  onLoad(q) {
    adminGuard.ensurePage(this).then((ok) => {
      if (!ok) return;
      this.loadEvent(q || {});
    });
  },

  loadEvent(q) {
    if (q.id) {
      this.id = q.id;
      api.getEvent(q.id).then((ev) => {
        if (!ev) return;
        const pp = parsePrice(ev.price);
        this.setData({
          // 状态条显示派生状态(ADR 0003:已结束由日期推导,draft 除外)。
          isNew: false, ev, evStatus: myEvents.eventStatus(ev),
          form: {
            title: ev.title || '', subtitle: ev.subtitle || '', blurb: ev.blurb || '',
            date: ev.date || '', startTime: ev.startTime || '',
            endTime: ev.endTime || '', category: ev.category || '', tags: ev.tags || [],
            schedule: ev.schedule || [], cover: ev.cover || '',
          },
          tagsText: (ev.tags || []).join(' '),
          capacity: ev.capacity || 0, priceMode: pp.mode, amount: pp.amount,
        });
      });
    } else {
      this.id = null;
      this.setData({
        isNew: true,
        ev: { title: '新活动', going: 0, status: 'draft', cover: '' }, evStatus: 'draft',
        form: Object.assign({}, BLANK), tagsText: '',
        capacity: 20, priceMode: 'free', amount: '88',
      });
    }
  },

  chooseCover() {
    if (!cloud.available()) { wx.showToast({ title: '云存储未配置', icon: 'none' }); return; }
    wx.chooseMedia({
      count: 1, mediaType: ['image'], sourceType: ['album', 'camera'], sizeType: ['compressed'],
      success: (res) => {
        const fp = res.tempFiles[0].tempFilePath;
        const ext = (fp.match(/\.\w+$/) || ['.png'])[0];
        wx.showLoading({ title: '上传中', mask: true });
        wx.cloud.uploadFile({
          cloudPath: 'events/cover_' + Date.now() + ext,
          filePath: fp,
          success: (u) => { wx.hideLoading(); this.setData({ 'form.cover': u.fileID }); },
          fail: () => { wx.hideLoading(); wx.showToast({ title: '上传失败', icon: 'none' }); },
        });
      },
    });
  },

  onField(e) {
    const f = e.currentTarget.dataset.field;
    this.setData({ ['form.' + f]: e.detail.value });
  },
  onTags(e) { this.setData({ tagsText: e.detail.value }); },
  onDate(e) { this.setData({ 'form.date': e.detail.value }); },
  onStart(e) { this.setData({ 'form.startTime': e.detail.value }); },
  onEnd(e) { this.setData({ 'form.endTime': e.detail.value }); },

  viewRoster() {
    if (!this.id) return;
    overlayRouter.open('/pages/admin-registrations/admin-registrations?id=' + this.id + '&title=' + encodeURIComponent(this.data.form.title || ''));
  },

  addScheduleRow() {
    const schedule = (this.data.form.schedule || []).slice();
    schedule.push({ time: '20:00', title: '' });
    this.setData({ 'form.schedule': schedule });
  },
  removeScheduleRow(e) {
    const i = Number(e.currentTarget.dataset.index);
    if (!Number.isFinite(i)) return;
    const schedule = (this.data.form.schedule || []).slice();
    schedule.splice(i, 1);
    this.setData({ 'form.schedule': schedule });
  },
  onScheduleTime(e) {
    const i = Number(e.currentTarget.dataset.index);
    if (!Number.isFinite(i)) return;
    this.setData({ ['form.schedule[' + i + '].time']: e.detail.value });
  },
  onScheduleTitle(e) {
    const i = Number(e.currentTarget.dataset.index);
    if (!Number.isFinite(i)) return;
    this.setData({ ['form.schedule[' + i + '].title']: e.detail.value });
  },

  capDec() { this.setData({ capacity: Math.max(0, this.data.capacity - 1) }); },
  capInc() { this.setData({ capacity: this.data.capacity + 1 }); },
  setMode(e) { this.setData({ priceMode: e.currentTarget.dataset.mode }); },
  onAmount(e) { this.setData({ amount: e.detail.value }); },

  buildData() {
    const f = this.data.form;
    const tags = (this.data.tagsText || '').split(/[\s,，]+/).filter(Boolean);
    const dp = deriveDateParts(f.date);
    return {
      title: (f.title || '').trim(), subtitle: f.subtitle, blurb: f.blurb,
      date: f.date, weekday: dp.weekday, shortDate: dp.shortDate,
      startTime: f.startTime, endTime: f.endTime, category: f.category,
      tags, schedule: f.schedule || [], cover: f.cover || '',
      capacity: this.data.capacity,
      price: buildPrice(this.data.priceMode, this.data.amount),
      priceMode: this.data.priceMode, priceAmount: this.data.amount,
    };
  },

  validate(d) {
    if (!d.title) { wx.showToast({ title: '请填写活动名称', icon: 'none' }); return false; }
    if (!d.date) { wx.showToast({ title: '请选择日期', icon: 'none' }); return false; }
    return true;
  },

  saveDraft() { this._save(false); },
  savePublish() { this._save(true); },

  _save(publish) {
    if (this.data.saving) return;
    const d = this.buildData();
    if (!this.validate(d)) return;
    this.setData({ saving: true });
    wx.showLoading({ title: '保存中', mask: true });

    const back = () => {
      wx.hideLoading(); this.setData({ saving: false });
      overlayRouter.back({ fallbackUrl: '/pages/admin-events/admin-events' });
    };
    const fail = (e) => {
      wx.hideLoading(); this.setData({ saving: false });
      wx.showToast({ title: (e && e.msg) || '保存失败', icon: 'none' });
    };

    if (this.id) {
      api.updateEvent(this.id, d)
        .then(() => (publish ? api.setEventStatus(this.id, 'publish') : null))
        .then(back).catch(fail);
    } else {
      api.createEvent(d)
        .then((res) => (publish && res && res._id ? api.setEventStatus(res._id, 'publish') : null))
        .then(back).catch(fail);
    }
  },

  remove() {
    if (!this.id) { overlayRouter.back(); return; }
    wx.showModal({
      title: '删除活动',
      content: '确定删除「' + (this.data.form.title || '此活动') + '」？此操作不可撤销。',
      confirmText: '删除', confirmColor: '#d9534f',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '删除中', mask: true });
        api.deleteEvent(this.id).then(() => {
          wx.hideLoading();
          overlayRouter.back({ fallbackUrl: '/pages/admin-events/admin-events' });
        }).catch((e) => { wx.hideLoading(); wx.showToast({ title: (e && e.msg) || '删除失败', icon: 'none' }); });
      },
    });
  },
};
