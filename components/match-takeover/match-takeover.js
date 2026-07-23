// App 级 "It's a Match!" 庆祝层 —— 渲染在 home 顶层(z-900),盖过所有视图、
// overlay 栈与 tabbar,所以用户在任何界面都能收到弹层。状态来自共享的
// heart-match-store(检测/队列/单层锁全在那),本组件只订阅 snapshot 渲染。
const matchStore = require('../../utils/heart-match-store.js').getSharedHeartMatchStore();
const inviteStore = require('../../utils/date-invite-store.js').getSharedDateInviteStore();
const overlayRouter = require('../../utils/overlay-router.js');

// 庆祝层背后散落的装饰心形(静态位置)。
const MATCH_HEARTS = [
  { l: 6, t: 9, s: 54, r: -16, o: 0.9 }, { l: 78, t: 6, s: 40, r: 14, o: 0.7 },
  { l: 40, t: 4, s: 38, r: -8, o: 0.55 }, { l: 88, t: 30, s: 30, r: 22, o: 0.6 },
  { l: 2, t: 38, s: 34, r: 10, o: 0.7 }, { l: 66, t: 46, s: 40, r: -18, o: 0.5 },
  { l: 16, t: 62, s: 46, r: 12, o: 0.85 }, { l: 84, t: 66, s: 52, r: -14, o: 0.9 },
  { l: 46, t: 76, s: 28, r: 6, o: 0.6 }, { l: 4, t: 84, s: 32, r: -10, o: 0.7 },
  { l: 72, t: 88, s: 38, r: 16, o: 0.75 }, { l: 30, t: 92, s: 22, r: -6, o: 0.5 },
  { l: 58, t: 20, s: 34, r: 8, o: 0.45 }, { l: 24, t: 30, s: 20, r: -12, o: 0.5 },
  { l: 50, t: 13, s: 34, r: 18, o: 0.5 }, { l: 92, t: 16, s: 34, r: -10, o: 0.5 },
  { l: 12, t: 22, s: 26, r: 6, o: 0.6 }, { l: 36, t: 24, s: 30, r: -16, o: 0.4 },
  { l: 76, t: 26, s: 30, r: 12, o: 0.42 }, { l: 50, t: 38, s: 44, r: -8, o: 0.5 },
  { l: 8, t: 52, s: 40, r: 14, o: 0.58 }, { l: 92, t: 48, s: 36, r: -12, o: 0.5 },
  { l: 36, t: 54, s: 36, r: 8, o: 0.45 }, { l: 60, t: 60, s: 46, r: -16, o: 0.62 },
  { l: 2, t: 70, s: 32, r: 10, o: 0.45 }, { l: 48, t: 64, s: 32, r: -6, o: 0.4 },
  { l: 26, t: 74, s: 22, r: 16, o: 0.55 }, { l: 66, t: 78, s: 32, r: -10, o: 0.45 },
  { l: 90, t: 82, s: 40, r: 8, o: 0.55 }, { l: 14, t: 96, s: 18, r: -14, o: 0.45 },
  { l: 54, t: 94, s: 16, r: 10, o: 0.4 },
];

Component({
  options: { styleIsolation: 'apply-shared' },
  data: {
    celebrating: false,
    matchedName: '',
    matchedPhoto: '',
    matchedProfileId: '',
    mePhoto: '',
    matchHearts: MATCH_HEARTS.map(function (h, i) { return Object.assign({ k: i }, h); }),
  },

  lifetimes: {
    attached() {
      // e2e 复位缝:庆祝层 store 是常驻单例(app 级,relaunch 不重建运行环境、也无人复位),
      // 测试逐用例经此引用调用 reset(),避免上一条用例的 celebrating/已知 Match 名单串进下一条。
      this._matchStore = matchStore;
      this._unsubscribe = matchStore.subscribe((snap) => this.applySnapshot(snap));
      this.applySnapshot(matchStore.snapshot());
    },
    detached() {
      if (this._unsubscribe) this._unsubscribe();
      this._unsubscribe = null;
    },
  },

  methods: {
    applySnapshot(snap) {
      this.setData({
        celebrating: snap.celebrating,
        matchedName: snap.matchedName,
        matchedPhoto: snap.matchedPhoto,
        matchedProfileId: snap.matchedProfileId,
        mePhoto: snap.mePhoto,
      });
    },

    // 查看对方资料:先关庆祝层(否则 z-900 会盖住新开的 candidate),再开 candidate。
    openMatched() {
      const id = this.data.matchedProfileId;
      matchStore.dismiss();
      if (!id) return;
      overlayRouter.open('/pages/candidate/candidate?id=' + id + '&matched=1&from=heart');
    },

    // 去约会:关庆祝层(z-900,邀约浮层 z-950 更高,但语义上是离开庆祝层),
    // 以刚配对的对方为对象打开邀约浮层的选场次界面。
    onDate() {
      const target = {
        profileId: this.data.matchedProfileId,
        displayName: this.data.matchedName,
        photo: this.data.matchedPhoto,
      };
      matchStore.dismiss();
      if (!target.profileId) return;
      inviteStore.openPick(target);
    },

    // 返回上一页:队列非空则原位换上下一个,否则关闭、回到原界面。
    onContinue() {
      matchStore.continueOrShowNext();
    },
  },
});
