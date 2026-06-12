// 暂时下线"发现"入口(产品决定):heart-discover 页面与路由保留,深链仍可达,
// 恢复时把开关置回 true 并同步 BDD(heart-subnav / ui-invariants / flows)即可。
const SHOW_DISCOVER = false;

const ITEMS = [
  { id: 'swipe',   label: '滑卡',   icon: 'heart-swipe' },
  { id: 'discover', label: '发现',  icon: 'search' },
  { id: 'match',   label: '点赞',   icon: 'heart-filled' },
  { id: 'profile', label: '个人资料', icon: 'user' },
].filter((item) => SHOW_DISCOVER || item.id !== 'discover');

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
          ? '/pages/heart-likes/heart-likes'
          : '/pages/heart-my-profile/heart-my-profile';
      overlayRouter.replaceAll(url);
    },
  },
});
