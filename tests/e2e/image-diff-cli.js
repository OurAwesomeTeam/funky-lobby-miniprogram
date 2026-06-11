#!/usr/bin/env node
// image-diff 的子进程入口。pixelmatch v7 是纯 ESM:jest 的 CJS 模块沙箱无法加载它,
// 而裸 Node(≥22)的 require(esm) 可以 —— 所以设计基线对比放到子进程跑,jest 内零 ESM 依赖。
//   node image-diff-cli.js <baseline.png> <current.png> <optsJson> [diffOut.png]
// stdout 输出 JSON(compareImages 结果去掉 diffPng;未通过且给了 diffOut 时已写出 diff 图)。
const { compareImages, writeDiff } = require('./image-diff');

const [, , baselinePath, currentPath, optsJson, diffOut] = process.argv;
const result = compareImages(baselinePath, currentPath, JSON.parse(optsJson || '{}'));
if (!result.pass && diffOut) writeDiff(result, diffOut);
const { diffPng, ...rest } = result;
process.stdout.write(JSON.stringify(rest));
