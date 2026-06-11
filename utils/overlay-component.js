const PAGE_LIFECYCLES = {
  data: true,
  onLoad: true,
  onReady: true,
  onShow: true,
  onHide: true,
  onUnload: true,
};

function cloneData(data) {
  return JSON.parse(JSON.stringify(data || {}));
}

function stableStringify(value) {
  const obj = value || {};
  return Object.keys(obj).sort().map((k) => k + '=' + obj[k]).join('&');
}

function createOverlayComponent(pageDef) {
  const methods = {};
  Object.keys(pageDef || {}).forEach((key) => {
    if (typeof pageDef[key] === 'function' && !PAGE_LIFECYCLES[key]) {
      methods[key] = pageDef[key];
    }
  });

  Component({
    options: { styleIsolation: 'apply-shared', multipleSlots: true },
    properties: {
      query: { type: Object, value: {} },
      active: { type: Boolean, value: false },
    },
    data: cloneData(pageDef.data),
    lifetimes: {
      attached() {
        this.__overlayLoad(this.data.query || {});
      },
      detached() {
        if (pageDef.onUnload) pageDef.onUnload.call(this);
      },
    },
    observers: {
      query(q) {
        this.__overlayLoad(q || {});
      },
      active(active) {
        if (active) this.__overlayShow();
        else if (this.__overlayReady && pageDef.onHide) pageDef.onHide.call(this);
      },
    },
    pageLifetimes: {
      show() {
        if (this.data.active) this.__overlayShow();
      },
      hide() {
        if (this.data.active && pageDef.onHide) pageDef.onHide.call(this);
      },
    },
    methods: Object.assign({}, methods, {
      __overlayLoad(query) {
        const key = stableStringify(query);
        if (this.__overlayQueryKey === key) return;
        this.__overlayQueryKey = key;
        this.__overlayReady = false;
        // 重置与 onLoad 的 setData 必须落在同一帧:若把 onLoad 放进 setData
        // 回调,默认数据会先渲染一帧(如 my-heart 先闪「个人资料」再切「点赞」)。
        this.setData(cloneData(pageDef.data));
        if (pageDef.onLoad) pageDef.onLoad.call(this, query || {});
        wx.nextTick(() => {
          if (pageDef.onReady) pageDef.onReady.call(this);
          this.__overlayReady = true;
          if (this.data.active && pageDef.onShow) pageDef.onShow.call(this);
        });
      },
      __overlayShow() {
        if (!this.__overlayQueryKey) {
          this.__overlayLoad(this.data.query || {});
          return;
        }
        if (this.__overlayReady && pageDef.onShow) pageDef.onShow.call(this);
      },
    }),
  });
}

module.exports = { createOverlayComponent };
