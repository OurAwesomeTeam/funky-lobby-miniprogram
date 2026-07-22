// 支付 provider seam — 微信支付「云调用」的统一出入口。三种 provider:
//   wxpay    真实支付(cloudPay 云调用),需要 config.subMchId 已配置
//   mock     e2e/开发环境的内存模拟,不出网
//   disabled 未启用支付的环境:事件的 payable 恒为 false,order.create 直接拒绝
// 按运行环境(getWXContext().ENV)选择。release 已映射到 wxpay,但 subMchId 未
// 配置时等同 disabled——配置缺失不能把线上推进半启用状态。
const { cloud } = require('./lib-db');

// 运行配置。subMchId 是公众平台绑定的微信支付子商户号;单测经 config 注入。
const config = {
  subMchId: '1114310964', // 阔即(上海)餐饮管理有限公司 · Funky Lobby(公众平台已关联)
  providerByEnv: {
    'cloud1-d5gbek9nyfa557917': 'mock', // e2e 测试环境
    'funky-lobby-release-env-d3a9637e': 'wxpay',
  },
};

// priceAmount 字符串(元)→ 分。要求正数、最多两位小数;不合法返回 null。
function toFen(priceAmount) {
  const s = String(priceAmount == null ? '' : priceAmount).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const fen = Math.round(parseFloat(s) * 100);
  return fen > 0 ? fen : null;
}

function currentEnv() {
  // getWXContext().ENV 只在小程序客户端调用时存在;支付/退款回调与控制台调用没有
  // 微信调用方上下文,必须回退到 SCF 注入的环境变量,否则回调里选不到 provider。
  const ctx = cloud.getWXContext() || {};
  return ctx.ENV || process.env.TCB_ENV || process.env.SCF_NAMESPACE || '';
}

// 云调用各接口必填的随机串(32 位)。
function nonceStr() {
  let s = '';
  while (s.length < 32) s += Math.random().toString(36).slice(2);
  return s.slice(0, 32).toUpperCase();
}

// 按 UTF-8 字节数截断到 maxBytes 以内(微信支付 body 字段上限 128 字节;中文
// 字符在 UTF-8 下通常占 3 字节,原来按字符数 slice(0, 60) 对较长的中文活动标题
// 仍可能超限导致下单失败)。逐字符累加字节数,避免把多字节字符从中间切断。
function truncateBytes(s, maxBytes) {
  const str = String(s == null ? '' : s);
  let out = '';
  let bytes = 0;
  for (const ch of str) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    if (bytes + chBytes > maxBytes) break;
    out += ch;
    bytes += chBytes;
  }
  return out;
}

// 真实支付。参数与响应字段已逐字核对官方文档(2026-07):unifiedOrder 入参为
// camelCase 且 nonceStr/tradeType 必填;queryOrder/refund/closeOrder 入参为
// snake_case 且 nonce_str 必填;refund 还必须带退款结果回调的 functionName/envId。
// 响应字段大小写在文档中混用(returnCode 与 result_code/trade_state 并存),
// 读取时两种拼写都认,防 SDK 版本差异。
const wxpayProvider = {
  name: 'wxpay',
  async unifiedOrder(order, ev) {
    const res = await cloud.cloudPay.unifiedOrder({
      body: truncateBytes((ev && ev.title) || '活动报名', 120),
      outTradeNo: order.outTradeNo,
      spbillCreateIp: '127.0.0.1',
      subMchId: config.subMchId,
      totalFee: order.amountFen,
      envId: currentEnv(),
      functionName: 'api', // 支付结果回调投递回网关,index.js 识别后路由到 handlePayNotify
      nonceStr: nonceStr(),
      tradeType: 'JSAPI',
    });
    // 通信成功但业务失败时,SDK 仍会拼出 package 为空 prepay 的 payment 对象;
    // 空 package 传给 wx.requestPayment 会报误导性的「缺少参数: total_fee」。
    // 这里以「package 含非空 prepay_id」为成功判据,失败时把业务错误码抛出来
    // (console.error 落函数日志,供排查商户配置类问题)。
    const payment = res && res.payment;
    const prepayOk = !!payment && /^prepay_id=.+/.test(String(payment.package || ''));
    if (!prepayOk) {
      const detail = JSON.stringify({
        returnCode: res && (res.returnCode || res.return_code),
        resultCode: (res && (res.resultCode || res.result_code)) || (payment && (payment.resultCode || payment.result_code)),
        errCode: (res && (res.errCode || res.err_code)) || (payment && (payment.errCode || payment.err_code)),
        errCodeDes: (res && (res.errCodeDes || res.err_code_des)) || (payment && (payment.errCodeDes || payment.err_code_des)),
      });
      console.error('[pay] unifiedOrder 业务失败:', detail);
      throw new Error('unified_order_failed: ' + detail);
    }
    return { payment };
  },
  async queryOrder(order) {
    const res = await cloud.cloudPay.queryOrder({
      sub_mch_id: config.subMchId,
      out_trade_no: order.outTradeNo,
      nonce_str: nonceStr(),
    });
    const okComm = !!res && (res.returnCode || res.return_code) === 'SUCCESS';
    const state = res && (res.tradeState || res.trade_state);
    return {
      paid: okComm && state === 'SUCCESS',
      transactionId: (res && (res.transactionId || res.transaction_id)) || '',
    };
  },
  async refund(order) {
    const res = await cloud.cloudPay.refund({
      sub_mch_id: config.subMchId,
      nonce_str: nonceStr(),
      out_trade_no: order.outTradeNo,
      out_refund_no: order.outTradeNo + '-R1',
      total_fee: order.amountFen,
      refund_fee: order.amountFen,
      envId: currentEnv(),
      functionName: 'api', // 退款结果回调同样投递回网关(handlePayNotify 幂等消化)
    });
    return !!res
      && (res.returnCode || res.return_code) === 'SUCCESS'
      && (res.resultCode || res.result_code) === 'SUCCESS';
  },
  async closeOrder(order) {
    await cloud.cloudPay.closeOrder({
      sub_mch_id: config.subMchId,
      out_trade_no: order.outTradeNo,
      nonce_str: nonceStr(),
    });
  },
};

// 模拟支付:下单返回带 mock 标记的假参数,客户端据此改调 order.mockPay;
// queryOrder 以订单文档状态为准 —— 伪造的支付回调因此推不动状态(防欺骗与真实同构)。
const mockProvider = {
  name: 'mock',
  async unifiedOrder(order) {
    return { payment: { mock: true, outTradeNo: order.outTradeNo } };
  },
  async queryOrder(order) {
    return {
      paid: order.status === 'paid',
      transactionId: order.transactionId || ('MOCK-' + order.outTradeNo),
    };
  },
  async refund() { return true; },
  async closeOrder() {},
};

function getProvider() {
  const name = config.providerByEnv[currentEnv()] || 'disabled';
  if (name === 'mock') return mockProvider;
  // subMchId 未配置时 wxpay 等同 disabled,防止配置缺失下的半启用。
  if (name === 'wxpay') return config.subMchId ? wxpayProvider : null;
  return null;
}

module.exports = { toFen, getProvider, truncateBytes, config };
