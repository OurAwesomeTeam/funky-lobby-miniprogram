// profile-detail — the shared 全屏资料详情 content (see CONTEXT.md 术语表).
// Renders the photo carousel + relation stamp, meta line, info sections and
// the danger zone with its confirm dialogs. Hosts (资料页 pages/candidate,
// 划卡内详情 components/home-views/heart) own the chrome around it (header /
// topbar, float actions) and perform the confirmed actions:
//   bind:photochange — swiper/tap moved; e.detail.index is the new photo index
//   bind:unlike      — user confirmed 取消点赞
//   bind:block       — user confirmed 屏蔽
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    // A decorated profile (utils/heart-detail.js decorateProfile output).
    profile: { type: Object, value: null },
    // none | liked | matched — drives the stamp and the 取消点赞 entry.
    relation: { type: String, value: 'none' },
    seekLabel: { type: String, value: '' },
    // Photo index is host-owned so the deck card and the detail stay in sync.
    photoIndex: { type: Number, value: 0 },
    // 危险区(取消点赞/屏蔽)是用户对用户的态度操作;管理员审阅视角传 false 不渲染。
    showDanger: { type: Boolean, value: true },
  },
  data: { confirmBlock: false, confirmUnlike: false },
  observers: {
    profile() {
      if (this.data.confirmBlock || this.data.confirmUnlike) {
        this.setData({ confirmBlock: false, confirmUnlike: false });
      }
    },
  },
  methods: {
    onPhotoSwiperChange(e) {
      const index = Number(e && e.detail && e.detail.current);
      if (!Number.isFinite(index)) return;
      this.triggerEvent('photochange', { index });
    },

    onPhotoZoneTap(e) {
      const direction = e && e.currentTarget && e.currentTarget.dataset
        ? e.currentTarget.dataset.direction
        : '';
      this.stepPhoto(direction === 'prev' ? -1 : 1);
    },

    stepPhoto(delta) {
      const profile = this.data.profile || {};
      const items = profile.photoItems || profile.photos || [];
      const total = items.length;
      if (!profile.hasMultiplePhotos || total <= 1) return;
      const current = Number(this.data.photoIndex) || 0;
      const index = (current + delta + total) % total;
      this.triggerEvent('photochange', { index });
    },

    openUnlikeDialog() { this.setData({ confirmUnlike: true }); },
    closeUnlikeDialog() { this.setData({ confirmUnlike: false }); },
    confirmUnlikeAction() {
      this.setData({ confirmUnlike: false });
      this.triggerEvent('unlike');
    },

    openBlockDialog() { this.setData({ confirmBlock: true }); },
    closeBlockDialog() { this.setData({ confirmBlock: false }); },
    confirmBlockAction() {
      this.setData({ confirmBlock: false });
      this.triggerEvent('block');
    },

    noop() {},
  },
});
