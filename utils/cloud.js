// Thin wrapper around WeChat Cloud Development.
//
// Centralizes wx.cloud.init and gives a uniform calling convention:
//  - callFn(name, data)  → resolves with res.data, rejects with {code,msg} on error
//  - db()                → the cloud database handle (for public direct reads)
//  - available()         → whether cloud is configured & usable
//
// Cloud functions return { code: 0, data } on success or { code: <non-zero>, msg }
// on failure. callFn unwraps that so callers get plain data or a thrown error.
//
// Business calls (whoami/users/event/heartProfile/like/registration) are routed
// to the single `api` gateway function via DOMAIN_OF; e2eTestHelper/seed/
// migrateImages keep being called by their own name. Emptying DOMAIN_OF is the
// rollback switch back to the legacy per-function deploy.
const cfg = require('../config.js');
const { DOMAIN_OF } = require('./contract.js');

const GATEWAY = 'api';

let inited = false;

function ensureInit() {
  if (inited) return true;
  if (!wx.cloud || !cfg.CLOUD_ENV) return false;
  try {
    wx.cloud.init({ env: cfg.CLOUD_ENV, traceUser: true });
    inited = true;
  } catch (e) {
    return false;
  }
  return true;
}

function available() { return ensureInit(); }

function callFn(name, data) {
  if (!ensureInit()) return Promise.reject({ code: -1, msg: 'cloud_not_configured' });
  let fnName = name;
  let payload = data || {};
  const domain = DOMAIN_OF[name];
  if (domain) {
    fnName = GATEWAY;
    payload = Object.assign({ domain }, payload);
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    wx.cloud.callFunction({
      name: fnName,
      data: payload,
      success: (res) => settle(resolve, res),
      fail: (err) => settle(reject, err),
      complete: (res) => {
        if (!res || settled) return;
        const msg = res.errMsg || '';
        if (msg.indexOf(':ok') !== -1 || res.result) settle(resolve, res);
        else settle(reject, res);
      },
    });
  })
    .then((r) => r.result)
    .then((res) => {
      if (!res || res.code !== 0) throw (res || { code: -1, msg: 'empty_result' });
      return res.data;
    });
}

function db() {
  ensureInit();
  return wx.cloud.database();
}

// cloud:// fileID → 本地临时文件路径(本次会话内有效)
function downloadFile(fileID) {
  if (!ensureInit()) return Promise.reject({ code: -1, msg: 'cloud_not_configured' });
  return new Promise((resolve, reject) => {
    wx.cloud.downloadFile({ fileID, success: resolve, fail: reject });
  }).then((res) => {
    if (!res || !res.tempFilePath) throw { code: -1, msg: 'download_failed' };
    return res.tempFilePath;
  });
}

// db.command helper (for _.eq / _.neq / _.inc etc. on the client side)
function command() {
  ensureInit();
  return wx.cloud.database().command;
}

module.exports = { available, callFn, db, command, downloadFile };
