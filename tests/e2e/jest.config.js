// e2e 专用 Jest 配置。务必通过 `jest -c tests/e2e/jest.config.js` 运行;
// 不要在仓库根裸跑 `npx jest`(会误抓 tests/unit/*.test.js —— 那些是裸 node 脚本)。
module.exports = {
  rootDir: __dirname,
  testEnvironment: 'node',
  testMatch: ['<rootDir>/specs/**/*.spec.js'],
  maxWorkers: 1,            // 全套共用一个 DevTools 实例,文件严格串行
  testTimeout: 180000,      // e2e 步骤慢;单个 feature 可经 bindFeature(opts.timeout) 覆盖
  globalSetup: '<rootDir>/global-setup.js',
  globalTeardown: '<rootDir>/global-teardown.js',
  verbose: true,            // 逐场景输出,对应旧 runner 的逐 case 行
  bail: false,              // 设计基线等套件要求单屏失败不中断
};
