// 支付 provider seam — 微信支付「云调用」的统一出入口。三种 provider:
//   wxpay    真实支付(cloudPay 云调用),商户号开通并绑定后才可用
//   mock     e2e/开发环境的内存模拟,不出网
//   disabled 未开通支付的环境:事件的 payable 恒为 false,order.create 直接拒绝
// 按运行环境(getWXContext().ENV)选择;把 release 切到真实支付只改 PROVIDER_BY_ENV
// 一行 + 填 SUB_MCH_ID,再重新部署。
const { cloud } = require('./lib-db');

// 商户号开通后填写(公众平台绑定的微信支付子商户号)。
const SUB_MCH_ID = '';

const PROVIDER_BY_ENV = {
  'cloud1-d5gbek9nyfa557917': 'mock', // e2e 测试环境
  'funky-lobby-release-env-d3a9637e': 'disabled', // 商户号开通后改 'wxpay'
};

// priceAmount 字符串(元)→ 分。要求正数、最多两位小数;不合法返回 null。
function toFen(priceAmount) {
  const s = String(priceAmount == null ? '' : priceAmount).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const fen = Math.round(parseFloat(s) * 100);
  return fen > 0 ? fen : null;
}

function currentEnv() {
  const ctx = cloud.getWXContext() || {};
  return ctx.ENV || '';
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

// 真实支付。参数与响应字段按微信支付云调用文档编写;商户号开通后的首次真机验证
// 必须逐一核对(unifiedOrder 参数是 camelCase,query/refund/close 是 snake_case,
// 这是官方接口的历史差异)。
const wxpayProvider = {
  name: 'wxpay',
  async unifiedOrder(order, ev) {
    const res = await cloud.cloudPay.unifiedOrder({
      body: truncateBytes((ev && ev.title) || '活动报名', 120),
      outTradeNo: order.outTradeNo,
      spbillCreateIp: '127.0.0.1',
      subMchId: SUB_MCH_ID,
      totalFee: order.amountFen,
      envId: currentEnv(),
      functionName: 'api', // 支付结果回调投递回网关,index.js 识别后路由到 handlePayNotify
    });
    if (!res || !res.payment) throw new Error('unified_order_failed');
    return { payment: res.payment };
  },
  async queryOrder(order) {
    const res = await cloud.cloudPay.queryOrder({
      sub_mch_id: SUB_MCH_ID,
      out_trade_no: order.outTradeNo,
    });
    const paid = !!res && res.returnCode === 'SUCCESS' && res.tradeState === 'SUCCESS';
    return { paid, transactionId: (res && res.transactionId) || '' };
  },
  async refund(order) {
    const res = await cloud.cloudPay.refund({
      sub_mch_id: SUB_MCH_ID,
      out_trade_no: order.outTradeNo,
      out_refund_no: order.outTradeNo + '-R1',
      total_fee: order.amountFen,
      refund_fee: order.amountFen,
    });
    return !!res && res.returnCode === 'SUCCESS' && res.resultCode === 'SUCCESS';
  },
  async closeOrder(order) {
    await cloud.cloudPay.closeOrder({ sub_mch_id: SUB_MCH_ID, out_trade_no: order.outTradeNo });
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
  const name = PROVIDER_BY_ENV[currentEnv()] || 'disabled';
  if (name === 'mock') return mockProvider;
  if (name === 'wxpay') return wxpayProvider;
  return null;
}

module.exports = { toFen, getProvider, truncateBytes };
