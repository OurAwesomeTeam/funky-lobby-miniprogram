// api — gateway cloud function. Routes { domain, action } to the matching domain
// handler, and centralizes the two things every old function used to duplicate:
// the outer try/catch (→ 500) and the { code, data } / { code, msg } envelope.
//
// The client keeps calling by the legacy function name; utils/cloud.js rewrites
// those to this function with a `domain` field (see utils/contract.js).
//
// Files are kept flat (lib-*, domain-*) because the WeChat CLI's `--r` cloud
// deploy does not recurse into subdirectories.
const { cloud } = require('./lib-db');
const { fail } = require('./lib-respond');
const { DOMAINS } = require('./constants');

const registry = {
  [DOMAINS.WHOAMI]: require('./domain-whoami'),
  [DOMAINS.USERS]: require('./domain-users'),
  [DOMAINS.EVENT]: require('./domain-event'),
  [DOMAINS.HEART]: require('./domain-heart'),
  [DOMAINS.LIKE]: require('./domain-like'),
  [DOMAINS.REGISTRATION]: require('./domain-registration'),
  [DOMAINS.INVITE]: require('./domain-invite'),
  [DOMAINS.ORDER]: require('./domain-order'),
};

// Single-action domains; allow callers to omit `action`.
const DEFAULT_ACTION = {
  [DOMAINS.WHOAMI]: 'whoami',
};

exports.main = async (event) => {
  // keepWarm timer trigger (config.json): keeps an instance resident so the
  // welcome page's whoami does not pay the 1–3s cold start. No-op by design.
  if (event && /^timer$/i.test(event.Type || '')) return { code: 0, data: 'warm' };

  // 微信支付回调:平台以支付/退款结果报文直接调用本函数(无 domain 字段)。
  // 支付结果带 outTradeNo;退款结果的订单号在加密的 reqInfo 里,只需应答 errcode:0
  // 防重复投递(退款状态由 registration.cancel/finalizeOrder 同步维护)。
  // handlePayNotify 内部会向微信侧查单核实,不信任报文本身。
  if (event && !event.domain && event.returnCode && (event.outTradeNo || event.reqInfo || event.req_info)) {
    return require('./domain-order').handlePayNotify(event);
  }

  const { OPENID } = cloud.getWXContext();
  const domain = event.domain;
  const action = event.action || DEFAULT_ACTION[domain];

  const mod = registry[domain];
  if (!mod) return fail(400, 'unknown_domain');
  const handler = mod.actions[action];
  if (!handler) return fail(400, 'unknown_action');

  try {
    return await handler(event, { OPENID });
  } catch (e) {
    return fail(500, (e && e.message) || (domain + '_failed'));
  }
};
