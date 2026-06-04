const api = require('../../utils/api.js');
const auth = require('../../utils/auth.js');

const SEEK = { male: '男', female: '女', non_binary_or_other: '非二元' };

// Converted from a Page to a Component: one of the views hosted by
// pages/home/home, toggled with `hidden`. The 我的心动 sheet stays
// position:fixed (viewport-relative), so its bottom offset still aligns above
// the host's tab bar, which occupies the same band the old native tab bar did.
Component({
  options: { styleIsolation: 'apply-shared' },
  data: {
    current: null, next: null, seekLabel: '',
    hasMatch: false, loading: true, empty: false, needsProfile: false,
    // 我的心动 sheet: sheetY is the sheet's translateY in px (0 = open,
    // sheetH = fully closed below the fold).
    sheetH: 0, sheetY: 0, sheetOpen: false, sheetVisible: false, sheetDragging: false,
  },

  lifetimes: {
    attached() {
      const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const winH = win.windowHeight || 640;
      const screenH = win.screenHeight || winH;
      const safe = win.safeArea || {};
      // With navigationStyle:custom, winH includes the status-bar region, so the
      // sheet must leave room at the top or its title slides under the status bar
      // / Dynamic Island. Mirror the CSS bottom offset (60 + home indicator) and
      // reserve the status bar + a small gap up top.
      const safeBottom = safe.bottom ? Math.max(0, screenH - safe.bottom) : 0;
      const bottomOffset = 60 + safeBottom;
      const topReserve = (win.statusBarHeight || 20) + 12;
      const h = Math.max(
        240,
        Math.round(Math.min(winH * 0.9, winH - bottomOffset - topReserve))
      );
      this.setData({ sheetH: h, sheetY: h });
    },
  },

  methods: {
    // Called by the host when this view becomes visible. Fetch only the first
    // time; switching back to the tab does NOT re-fetch. Exception: keep trying
    // while a heart profile is still required, so creating one and coming back
    // shows the deck.
    activate() {
      if (this._loaded && !this.data.needsProfile) return;
      this._loaded = true;
      this.load();
    },

    load() {
      if (!this.deck) this.setData({ loading: true, needsProfile: false });
      api.browseHeartProfiles(30).then((deck) => {
        this.deck = deck || [];
        this.idx = 0;
        this.render();
        this.setData({ loading: false, needsProfile: false });
      }).catch((e) => {
        if (e && e.msg === 'no_profile') {
          this.showProfileRequired();
          return;
        }
        // Only blank on the first load; keep stale cards on a transient refresh fail.
        if (!this.deck) {
          this.deck = [];
          this.idx = 0;
          this.render();
        }
        this.setData({ loading: false, needsProfile: false });
      });
    },

    render() {
      const c = this.deck || [];
      const cur = c[this.idx] || null;
      const nxt = c[this.idx + 1] || null;
      this.setData({
        current: cur, next: nxt, empty: !cur,
        seekLabel: cur ? (cur.seekingGenders || []).map((v) => SEEK[v] || v).join(' · ') : '',
      });
    },

    advance() { this.idx += 1; this.render(); },

    onPass() {
      const cur = this.data.current;
      if (!cur) return;
      if (!auth.isLoggedIn()) { auth.ensureLogin(this); return; }
      const id = cur.id;
      this.advance();
      api.passProfile(id).catch(() => {});
    },

    onLike() {
      const cur = this.data.current;
      if (!cur) return;
      if (!auth.isLoggedIn()) { auth.ensureLogin(this); return; }
      const id = cur.id;
      this.advance();
      api.likeProfile(id).then((r) => {
        if (r && r.matched) { this.matched = r.profile; this.setData({ hasMatch: true }); }
      }).catch((e) => { if (e && e.msg === 'no_profile') this.showProfileRequired(); });
    },

    showProfileRequired() {
      this.deck = [];
      this.idx = 0;
      this.setData({
        current: null,
        next: null,
        seekLabel: '',
        hasMatch: false,
        loading: false,
        empty: true,
        needsProfile: true,
      });
    },

    // ---- 我的心动 sheet: swipe up on the handle to slide it out ----
    onSheetTouchStart(e) {
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return;
      this._startY = t.clientY;
      this._baseY = this.data.sheetY;
      this._startOpen = this.data.sheetOpen;
      this._dragged = false;
      this._lastDy = 0;
      this.setData({ sheetDragging: true, sheetVisible: true });
    },

    onSheetTouchMove(e) {
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return;
      const dy = t.clientY - this._startY;
      this._lastDy = dy;
      if (Math.abs(dy) > 6) this._dragged = true;
      let y = this._baseY + dy;
      if (y < 0) y = 0;
      if (y > this.data.sheetH) y = this.data.sheetH;
      this.setData({ sheetY: y });
    },

    onSheetTouchEnd() {
      // A tap (no real drag) toggles; a drag snaps by swipe direction so a light
      // upward flick on the handle is enough to open (no need to drag it sky-high).
      if (!this._dragged) {
        if (this.data.sheetOpen) this.closeSheet(); else this.openSheet();
        return;
      }
      const FLICK = 24; // px — a gentle swipe past this clearly shows intent
      const dy = this._lastDy || 0;
      if (this._startOpen) {
        // Started open: keep open unless clearly dragged down.
        if (dy > FLICK) this.closeSheet(); else this.openSheet();
      } else {
        // Started closed: a light upward swipe opens it.
        if (dy < -FLICK) this.openSheet(); else this.closeSheet();
      }
    },

    openSheet() {
      this.setData({ sheetDragging: false, sheetVisible: true, sheetY: 0, sheetOpen: true });
      const mine = this.selectComponent('#heartMine');
      if (mine) mine.reload();
    },

    closeSheet() {
      const h = this.data.sheetH;
      this.setData({ sheetDragging: false, sheetY: h, sheetOpen: false });
      setTimeout(() => { if (!this.data.sheetOpen) this.setData({ sheetVisible: false }); }, 280);
    },

    openCandidate() { if (this.data.current) wx.navigateTo({ url: '/pages/candidate/candidate?id=' + this.data.current.id }); },
    openMatched() { if (this.matched) wx.navigateTo({ url: '/pages/candidate/candidate?id=' + this.matched.profileId + '&matched=1' }); },
    dismissMatch() { this.setData({ hasMatch: false }); },
    goEdit() { wx.navigateTo({ url: '/pages/heart-edit/heart-edit' }); },
  },
});
