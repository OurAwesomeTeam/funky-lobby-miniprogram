const api = require('../../utils/api.js');
const data = require('../../utils/data.js');
const overlayRouter = require('../../utils/overlay-router.js');
const liveQuery = require('../../utils/live-query.js');
const session = require('../../utils/session.js');

module.exports = {
  data: { ev: null, venue: null, user: data.USER, submitting: false, error: '' },

  onLoad(q) {
    this.eventId = q.id;
    this.loadEvent();
    this.scheduleEventWatch();
    // 资料卡预填:启动时 whoami 镜像到 globalData.user;等 app.ready 保证冷启动
    // 直达本页时也能拿到。没有昵称就留空,由用户在卡片上填写(ADR 0001:需要
    // 微信资料的场景就地获取,不设前置登录步骤)。
    const app = getApp();
    Promise.resolve(app && app.ready).then(() => this.fillUser());
  },

  onShow() { this.scheduleEventWatch(); },
  onHide() { this.stopEventWatch(); },
  onUnload() { this.stopEventWatch(); },

  fillUser() {
    if (this.data.user.nickName) return; // 用户已在本页填过,不覆盖
    const g = getApp().globalData.user;
    if (g && g.nickName) {
      this.setData({
        user: Object.assign({}, data.USER, {
          nickName: g.nickName,
          avatar: g.avatar,
          initial: g.initial || g.nickName.slice(0, 1).toUpperCase(),
        }),
      });
    }
  },

  onChooseAvatar(e) {
    this.setData({ 'user.avatar': e.detail.avatarUrl });
  },

  onNick(e) {
    const nickName = (e.detail.value || '').trim();
    this.setData({
      'user.nickName': nickName,
      'user.initial': (nickName || '·').slice(0, 1).toUpperCase(),
    });
  },

  loadEvent() {
    return Promise.all([api.getEvent(this.eventId), api.getVenueSettings()])
      .then(([ev, venue]) => { if (ev) this.setData({ ev, venue, error: '' }); })
      .catch((e) => this.setData({ error: (e && e.msg) || '加载失败' }));
  },

  confirm() {
    if (this.data.submitting || !this.data.ev) return;
    const nickName = (this.data.user.nickName || '').trim();
    if (!nickName) { wx.showToast({ title: '请填写昵称', icon: 'none' }); return; }
    // The display avatar already on the card (a chooseAvatar local path or the
    // https URL prefilled from whoami) is what renders in-session; the server
    // gets the uploaded cloud fileID.
    const displayAvatar = this.data.user.avatar || null;
    const payable = !!this.data.ev.payable;
    this.setData({ submitting: true });
    this.stopEventWatch();
    wx.showLoading({ title: payable ? '正在下单' : '报名中', mask: true });
    this._uploadAvatar(displayAvatar)
      .then((avatar) => (payable
        ? api.createOrder(this.data.ev.id, { nickName, avatar }).then((order) => this._payOrder(order))
        : api.registerEvent(this.data.ev.id, { nickName, avatar })))
      .then(() => {
        // registration/order 已把资料持久化到 users;镜像进 session 让个人中心与
        // 下次报名预填立即反映(ADR 0001)。
        session.setDisplayProfile({ nickName, avatar: displayAvatar });
        wx.hideLoading();
        overlayRouter.replace('/pages/success/success?id=' + this.data.ev.id);
      })
      .catch((e) => {
        wx.hideLoading();
        this.setData({ submitting: false });
        const msg = e && e.msg;
        const text = msg === 'full' ? '名额已满'
          : msg === 'already_registered' ? '你已报名该活动'
            : msg === 'not_open' ? '活动未开放报名'
              : msg === 'pay_cancelled' ? '未完成支付，报名未生效'
                : msg === 'paid_but_released' ? '名额已被释放，票款将原路退回'
                  : msg === 'pay_unavailable' ? '支付暂不可用，请稍后再试'
                    : msg === 'invalid_price' ? '活动价格配置有误'
                      : msg === 'not_payable' ? '该活动无需支付'
                        : msg === 'payment_required' ? '该活动需要支付后报名'
                          : msg === 'order_closed' ? '订单已失效，请重新报名'
                            : payable ? '支付失败，请重试' : '报名失败，请重试';
        wx.showToast({ title: text, icon: 'none' });
      });
  },

  // 付费下单后的支付环节。mock 环境(e2e/开发)直接走模拟支付;真实环境拉起微信
  // 支付,成功后由服务端向微信侧核实(confirmPaid)。用户取消/失败则关单释放占座。
  _payOrder(order) {
    if (order.mock) return api.mockPayOrder(order.orderId);
    return new Promise((resolve, reject) => {
      wx.requestPayment(Object.assign({}, order.payment, { success: resolve, fail: reject }));
    }).then(
      () => api.confirmOrderPaid(order.orderId),
      () => api.cancelOrder(order.orderId)
        .catch(() => null)
        .then(() => { throw { msg: 'pay_cancelled' }; }),
    );
  },

  // chooseAvatar 给的是本地临时路径,上传成 cloud fileID 后服务端才会把头像
  // 持久化到 users;已是 cloud fileID 或 https 临时 URL(来自 whoami)原样传递。
  _uploadAvatar(path) {
    if (!path || /^(cloud:|https?:)\/\//.test(path)) return Promise.resolve(path || null);
    const ext = (path.match(/\.\w+$/) || ['.png'])[0];
    return new Promise((resolve) => {
      wx.cloud.uploadFile({
        cloudPath: 'avatars/' + Date.now() + ext,
        filePath: path,
        success: (u) => resolve(u.fileID),
        fail: () => resolve(null),
      });
    });
  },

  startEventWatch() {
    if (this._eventWatcher || !this.eventId) return;
    this._eventWatcher = liveQuery.subscribe({
      collection: 'events',
      where: { _id: this.eventId, status: 'published' },
      onData: () => {
        if (!this.data.submitting) this.loadEvent();
      },
    });
  },

  scheduleEventWatch() {
    if (this._eventWatchStartTimer || this._eventWatcher) return;
    this._eventWatchStartTimer = setTimeout(() => {
      this._eventWatchStartTimer = null;
      this.startEventWatch();
    }, 0);
  },

  stopEventWatch() {
    if (this._eventWatchStartTimer) {
      clearTimeout(this._eventWatchStartTimer);
      this._eventWatchStartTimer = null;
    }
    if (this._eventWatcher) this._eventWatcher();
    this._eventWatcher = null;
  },
};
