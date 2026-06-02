// Session + persisted state for lightweight local UI flags only.

const ADMIN_KEY = 'fl:is-admin';
const ONBOARD_KEY = 'fl:onboarded';
const ANON_KEY = 'fl:anon-likes-seen';

// ── Session flags ──
function getAdmin() { try { return !!wx.getStorageSync(ADMIN_KEY); } catch (e) { return false; } }
function setAdmin(v) { try { wx.setStorageSync(ADMIN_KEY, !!v); } catch (e) {} getApp().globalData.isAdmin = !!v; }
function getOnboarded() { try { return !!wx.getStorageSync(ONBOARD_KEY); } catch (e) { return false; } }
function setOnboarded(v) { try { wx.setStorageSync(ONBOARD_KEY, !!v); } catch (e) {} getApp().globalData.onboarded = !!v; }

// ── Anonymous likes "seen" counter (results tab) ──
function getAnonSeen() { try { return Number(wx.getStorageSync(ANON_KEY)) || 0; } catch (e) { return 0; } }
function setAnonSeen(n) { try { wx.setStorageSync(ANON_KEY, n); } catch (e) {} }

function hydrate() {}

module.exports = {
  getAdmin, setAdmin, getOnboarded, setOnboarded,
  getAnonSeen, setAnonSeen,
  hydrate,
};
