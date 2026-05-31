// Bottom-sheet WeChat login. open() shows the sheet and returns a Promise that
// resolves true once the user logs in, or false if they cancel.
// Login = user supplies their WeChat avatar + nickName; we persist it via the
// `login` cloud function (cloud mode) or in memory (local mode) and mark the
// session onboarded so gated actions are unlocked.
const cloud = require('../../utils/cloud.js');
const store = require('../../utils/store.js');

Component({
  options: { styleIsolation: 'apply-shared' },
  data: { open: false, avatarUrl: '', nickName: '', submitting: false },

  methods: {
    open() {
      const g = (getApp() && getApp().globalData.user) || {};
      this.setData({
        open: true, submitting: false,
        avatarUrl: g.avatar || '',
        nickName: g.nickName || '',
      });
      return new Promise((resolve) => { this._resolve = resolve; });
    },

    _finish(ok) {
      this.setData({ open: false });
      const r = this._resolve; this._resolve = null;
      if (r) r(ok);
    },

    noop() {},
    cancel() { if (this.data.submitting) return; this._finish(false); },

    onChooseAvatar(e) { this.setData({ avatarUrl: e.detail.avatarUrl }); },
    onNick(e) { this.setData({ nickName: e.detail.value }); },

    confirm() {
      if (this.data.submitting) return;
      const nickName = (this.data.nickName || '').trim();
      if (!nickName) { wx.showToast({ title: '请填写昵称', icon: 'none' }); return; }
      this.setData({ submitting: true });

      const localAvatar = this.data.avatarUrl || '';
      const initial = nickName.slice(0, 1).toUpperCase();

      if (!cloud.available()) {
        // LOCAL mode — keep profile in memory only.
        const app = getApp();
        app.globalData.user = { nickName, avatar: localAvatar || null, initial };
        store.setOnboarded(true);
        wx.showToast({ title: '已登录', icon: 'success' });
        this.setData({ submitting: false });
        this._finish(true);
        return;
      }

      // CLOUD mode — upload avatar (if any) then upsert via login function.
      this._uploadAvatar(localAvatar)
        .then((avatar) => cloud.callFn('login', { profile: { nickName, avatar } }))
        .then((res) => {
          const app = getApp();
          app.globalData.cloudReady = true;
          app.globalData.openid = res.openid;
          app.globalData.user = res;
          app.globalData.isAdmin = res.role === 'admin';
          store.setAdmin(res.role === 'admin');
          store.setOnboarded(true);
          wx.showToast({ title: '已登录', icon: 'success' });
          this.setData({ submitting: false });
          this._finish(true);
        })
        .catch((err) => {
          this.setData({ submitting: false });
          wx.showToast({ title: (err && err.msg) || '登录失败，请重试', icon: 'none' });
        });
    },

    // Resolves with a cloud fileID, or null if no avatar / upload fails.
    _uploadAvatar(tempPath) {
      if (!tempPath || /^cloud:\/\//.test(tempPath)) return Promise.resolve(tempPath || null);
      const ext = (tempPath.match(/\.\w+$/) || ['.png'])[0];
      return new Promise((resolve) => {
        wx.cloud.uploadFile({
          cloudPath: 'avatars/' + Date.now() + ext,
          filePath: tempPath,
          success: (u) => resolve(u.fileID),
          fail: () => resolve(null),
        });
      });
    },
  },
});
