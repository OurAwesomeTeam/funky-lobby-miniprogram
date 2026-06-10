// 仓库根的兜底配置:有人裸跑 `npx jest` 时转发到 e2e 配置。
// (tests/unit/*.test.js 是裸 node 脚本,自带本地 test(),绝不能被 jest 误抓 —— 单测仍走 npm run test:unit。)
module.exports = require('./tests/e2e/jest.config.js');
