const ITEMS = [
  { id: 'swipe',   label: '滑卡',   icon: 'heart-swipe' },
  { id: 'discover', label: '发现',  icon: 'search' },
  { id: 'match',   label: '点赞',   icon: 'heart-filled' },
  { id: 'profile', label: '个人资料', icon: 'user' },
];

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    active: { type: String, value: 'swipe' },
  },
  data: { items: ITEMS },
  methods: {
    go(e) {
      const id = e.currentTarget.dataset.id;
      if (!id || id === this.data.active) return;
      const overlayRouter = require('../../utils/overlay-router.js');
      if (id === 'swipe') {
        overlayRouter.toHomeView('heart');
        return;
      }
      const url = id === 'discover'
        ? '/pages/heart-discover/heart-discover'
        : id === 'match'
          ? '/pages/my-heart/my-heart?tab=results'
          : '/pages/my-heart/my-heart?tab=profile';
      overlayRouter.replaceAll(url);
    },
  },
});
