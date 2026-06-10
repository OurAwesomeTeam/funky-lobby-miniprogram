const { resetData } = require('../harness');

// 每个场景一个全新 world,作为所有步骤的第一个参数。
//   miniProgram / envId  连接与环境
//   page                 当前页面对象或视图组件元素(由导航步骤维护)
//   vars                 跨步骤草稿(创建的活动 id、快照、openid 等)
//   seed / ensureSeeded  懒种子:Given 步骤只往 seed 合并标志,
//                        第一个导航/动作步骤调用 ensureSeeded() 触发恰好一次
//                        resetData —— 保持旧 runner「每例一次 reset」的成本。
function createWorld({ miniProgram, envId }) {
  return {
    miniProgram,
    envId,
    page: null,
    vars: {},
    seed: {},
    seeded: false,

    mergeSeed(extra) {
      if (this.seeded) {
        throw new Error(
          `种子已应用,Given 种子步骤必须出现在第一个导航/动作步骤之前(尝试合并 ${JSON.stringify(extra)})`,
        );
      }
      Object.assign(this.seed, extra || {});
    },

    async ensureSeeded() {
      if (this.seeded) return null;
      this.seeded = true;
      return resetData(this.miniProgram, this.envId, this.seed);
    },

    // 场景中途显式重置(对应旧 testHeartProfileGate 的二次 reset)
    async reseed(extra) {
      Object.assign(this.seed, extra || {});
      this.seeded = true;
      return resetData(this.miniProgram, this.envId, this.seed);
    },
  };
}

module.exports = { createWorld };
