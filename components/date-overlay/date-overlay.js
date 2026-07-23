// App 级约会邀约全屏浮层(pick/sent/respond/done 四态,ADR 0004)。
// 状态与服务端动作全在共享的 date-invite-store,本组件只订阅 snapshot 渲染;
// 组件内仅持「还没提交的选择」:pick 的候选勾选与留言、respond 的场次单选。
// 渲染在宿主页顶层(z-950,盖过 overlay 栈/tabbar/match 接管层);宿主有
// home、candidate 资料页与邀请列表页。
const inviteStore = require('../../utils/date-invite-store.js').getSharedDateInviteStore();

// 留言候选(设计稿 MSGS;可选,单选可取消)。
const MSGS = ['都可以，看你时间', '周末白天更方便', '这场我想去很久了'];
const MAX_PICK = 3;

function whenOf(ev) {
  if (!ev) return '';
  const day = [ev.weekday, ev.shortDate].filter(Boolean).join(' ');
  const time = ev.startTime ? ev.startTime + '–' + (ev.endTime || '') : '';
  return [day, time].filter(Boolean).join(' · ');
}

Component({
  options: { styleIsolation: 'apply-shared' },

  data: {
    open: false,
    stage: '',
    busy: false,
    isCounter: false,
    targetName: '',
    targetPhoto: '',
    mePhoto: '',
    msgs: MSGS,
    // pick
    pickCards: [],
    selCount: 0,
    msgIdx: null,
    // sent
    sentCards: [],
    sentQuote: '',
    waitText: '',
    // respond
    respondCards: [],
    respSel: '',
    respondStatus: '',
    respondQuote: '',
    // done
    doneSub: '',
    doneWhen: '',
    doneTitle: '',
    voucherSub: '',
    voucherAmt: '',
    cameraOn: null,       // 我的出镜选择(null = 未选)
    cameraLocked: false,  // 已选定(每人各选一次)
    amountBase: '',
    amountOnCamera: '',
  },

  lifetimes: {
    attached() {
      this._selIds = [];
      this._viewKey = '';
      // e2e 复位缝:共享邀约 store 是常驻单例,测试逐用例经此引用调用 reset()
      // (见 tests/e2e/harness.js resetData),与 match-takeover 的 _matchStore 同一约定。
      this._inviteStore = inviteStore;
      this._unsub = inviteStore.subscribe((snap) => this.applySnapshot(snap));
      this.applySnapshot(inviteStore.snapshot());
    },
    detached() {
      if (this._unsub) this._unsub();
    },
  },

  methods: {
    noop() {},

    // 动作失败的统一反馈:store 把服务端错误码写进 snapshot().error,这里译成
    // 可读提示。浮层保持打开,列表已由 store 在失败路径上重拉。
    toastActionError() {
      const err = inviteStore.snapshot().error;
      if (!err) return;
      const text = {
        full: '该场次名额已满',
        event_ended: '该场次已结束，换一场试试',
        event_not_available: '所选场次已不可赴约，请重新选择',
        not_pending: '邀约状态已更新，请刷新后再试',
        not_matched: '你们当前未互相心动，无法发出邀约',
        pending_exists: '你们之间已有待回应的邀约',
        camera_already_set: '出镜选择已锁定，不可更改',
        invite_expired: '该邀约已失效',
      }[err] || '操作失败，请稍后再试';
      wx.showToast({ title: text, icon: 'none' });
    },

    applySnapshot(snap) {
      if (!snap.open) {
        // 连同视图键与未提交的本地选择一起清掉:关闭后再次打开同一对象/邀约
        // 时 key 相同,不清会让上一次的勾选残留为已选中态。
        this._viewKey = '';
        this._selIds = [];
        if (this.data.open) this.setData({ open: false, stage: '', msgIdx: null, respSel: '' });
        return;
      }
      // 换了对象/邀约/阶段就清掉未提交的本地选择。
      const key = snap.stage + ':' + (snap.invite ? snap.invite.id : '') + ':' + (snap.target ? snap.target.profileId : '');
      if (key !== this._viewKey) {
        this._viewKey = key;
        this._selIds = [];
        this.setData({ msgIdx: null, respSel: '' });
      }
      const name = (snap.target && snap.target.displayName) || 'TA';
      const patch = {
        open: true,
        stage: snap.stage,
        busy: snap.busy,
        isCounter: !!(inviteStore.getDebugState && inviteStore.getDebugState().counterOfId),
        targetName: name,
        targetPhoto: (snap.target && snap.target.photo) || '',
        mePhoto: snap.mePhoto || '',
      };
      if (snap.stage === 'pick') {
        patch.pickCards = (snap.pickEvents || []).map((e) => ({
          id: e.id || e._id,
          when: whenOf(e),
          title: e.title,
          tags: e.tags || [],
          on: this._selIds.indexOf(e.id || e._id) !== -1,
        }));
        patch.selCount = this._selIds.length;
      }
      const inv = snap.invite;
      if (snap.stage === 'sent' && inv) {
        patch.sentCards = (inv.events || []).filter((e) => !e.expired).map((e) => ({
          id: e.id, when: whenOf(e), title: e.title,
        }));
        patch.sentQuote = inv.message || '';
        patch.waitText = '等待 ' + name + ' 回应 · 回应后自动报名';
      }
      if (snap.stage === 'respond' && inv) {
        // 只列未过期场次:部分过期的邀约剩余场次仍可确认(ADR 0004)。
        patch.respondCards = (inv.events || []).filter((e) => !e.expired).map((e) => ({
          id: e.id, when: whenOf(e), title: e.title,
          on: this.data.respSel === e.id,
        }));
        patch.respondStatus = '提议了 ' + patch.respondCards.length + ' 场 · 你确认任一场即约成';
        patch.respondQuote = inv.message || '';
      }
      if (snap.stage === 'done' && inv) {
        const confirmedEv = (inv.events || []).find((e) => e.id === inv.confirmedEventId) || (inv.events || [])[0] || {};
        const meConfirmed = inv.confirmedBy && snap.meProfileId && inv.confirmedBy === snap.meProfileId;
        patch.doneSub = meConfirmed
          ? '你确认了 ' + name + ' 的邀约 · 到时见 ✻'
          : name + ' 确认了你的邀约 · 到时见 ✻';
        patch.doneWhen = whenOf(confirmedEv);
        patch.doneTitle = confirmedEv.title || '';
        const amounts = inv.voucherAmounts || {};
        patch.amountBase = amounts.base != null ? String(amounts.base) : '';
        patch.amountOnCamera = amounts.onCamera != null ? String(amounts.onCamera) : '';
        const mine = (inv.camera || {})[snap.meProfileId] || {};
        const chosen = mine.onCamera === true || mine.onCamera === false;
        patch.cameraOn = chosen ? mine.onCamera : null;
        patch.cameraLocked = chosen;
        const amt = chosen ? mine.voucherAmount : amounts.base;
        patch.voucherAmt = amt != null ? String(amt) : '';
        patch.voucherSub = (mine.onCamera === true ? '出镜加码 · ' : '') + '本次约会活动立减 ¥' + patch.voucherAmt;
      }
      this.setData(patch);
    },

    onClose() { inviteStore.close(); },

    // ── pick ──
    onTogglePick(e) {
      const id = e.currentTarget.dataset.id;
      const i = this._selIds.indexOf(id);
      if (i !== -1) this._selIds.splice(i, 1);
      else if (this._selIds.length < MAX_PICK) this._selIds.push(id);
      this.applySnapshot(inviteStore.snapshot());
    },
    onPickMsg(e) {
      const idx = Number(e.currentTarget.dataset.idx);
      this.setData({ msgIdx: this.data.msgIdx === idx ? null : idx });
    },
    onSend() {
      if (this.data.busy || !this._selIds.length) return;
      const message = this.data.msgIdx != null ? MSGS[this.data.msgIdx] : '';
      inviteStore.send(this._selIds.slice(), message).then((r) => {
        if (!r) this.toastActionError();
      });
    },

    // ── sent ──
    onWithdraw() {
      if (this.data.busy) return;
      inviteStore.withdraw().then((r) => {
        if (r === null) this.toastActionError();
      });
    },
    onSentDone() { inviteStore.close(); },

    // ── respond ──
    onRespondSelect(e) {
      this.setData({ respSel: e.currentTarget.dataset.id });
      this.applySnapshot(inviteStore.snapshot());
    },
    onConfirm() {
      if (this.data.busy || !this.data.respSel) return;
      inviteStore.confirm(this.data.respSel).then((r) => {
        if (!r || !r.invite) this.toastActionError();
      });
    },
    onDecline() {
      if (this.data.busy) return;
      inviteStore.decline().then((r) => {
        if (r === null) this.toastActionError();
      });
    },
    onSnooze() {
      if (this.data.busy) return;
      inviteStore.snooze().then((r) => {
        if (r === null) this.toastActionError();
      });
    },
    onCounter() {
      this._selIds = [];
      inviteStore.counterStart();
    },

    // ── done ──
    onCameraOn() { this.pickCamera(true); },
    onCameraOff() { this.pickCamera(false); },
    pickCamera(value) {
      if (this.data.busy || this.data.cameraLocked) return;
      inviteStore.setCamera(value).then((r) => {
        if (!r || !r.camera) this.toastActionError();
      });
    },
    onFinishDone() {
      if (this.data.cameraOn === null) return;
      inviteStore.close();
    },
  },
});
