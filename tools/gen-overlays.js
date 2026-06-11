#!/usr/bin/env node
// 由 utils/overlay-router.js 的 OVERLAY_ROUTES(overlay 清单)生成全部 overlay 注册产物:
//   components/page-overlays/<page>/ 副本(js/json/wxml/wxss,wxss 仅当页面有 wxss 时生成)
//   pages/home/home.json 的 overlay-* usingComponents 条目
//   pages/home/home.wxml 的 wx:if 渲染行(gen:overlay-stack 标记区)
// 生成产物入库;tests/unit/overlayArtifacts.test.js 里有漂移检查,清单变更后须重跑:
//   npm run gen:overlays
// 用法: node tools/gen-overlays.js [--check]   (--check 只比对不写盘,有漂移时退出码 1)
const fs = require('fs');
const path = require('path');
const { OVERLAY_ROUTES } = require('../utils/overlay-router.js');

const ROOT = path.resolve(__dirname, '..');
const HOME_JSON = 'pages/home/home.json';
const HOME_WXML = 'pages/home/home.wxml';
const OVERLAYS_DIR = 'components/page-overlays';
const MARK_START = '<!-- gen:overlay-stack start — 自动生成,请勿手改。来源: utils/overlay-router.js (OVERLAY_ROUTES)。重新生成: npm run gen:overlays -->';
const MARK_END = '<!-- gen:overlay-stack end -->';
const BANNER = '自动生成 — 请勿手改。来源: utils/overlay-router.js (OVERLAY_ROUTES)。重新生成: npm run gen:overlays';

function pageNames() {
  return Object.keys(OVERLAY_ROUTES).map((route) => {
    const m = /^pages\/([^/]+)\/\1$/.exec(route);
    if (!m) throw new Error(`OVERLAY_ROUTES 路由不符合 pages/<name>/<name> 约定: ${route}`);
    return m[1];
  });
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function overlayJs(name) {
  return [
    `// ${BANNER}`,
    `const pageDef = require('../../../pages/${name}/${name}.logic.js');`,
    "const { createOverlayComponent } = require('../../../utils/overlay-component.js');",
    '',
    'createOverlayComponent(pageDef);',
    '',
  ].join('\n');
}

function overlayWxml(name) {
  return `<!-- ${BANNER} -->\n<include src="../../../pages/${name}/${name}.wxml" />\n`;
}

function overlayWxss(name) {
  return `/* ${BANNER} */\n@import "../../../pages/${name}/${name}.wxss";\n`;
}

function overlayJson(name) {
  const pageJson = JSON.parse(read(`pages/${name}/${name}.json`));
  return JSON.stringify({
    component: true,
    usingComponents: pageJson.usingComponents || {},
  }, null, 2) + '\n';
}

function homeJson(names) {
  const json = JSON.parse(read(HOME_JSON));
  const using = {};
  Object.keys(json.usingComponents || {}).forEach((tag) => {
    if (!tag.startsWith('overlay-')) using[tag] = json.usingComponents[tag];
  });
  names.forEach((name) => {
    using[`overlay-${name}`] = `/${OVERLAYS_DIR}/${name}/${name}`;
  });
  json.usingComponents = using;
  return JSON.stringify(json, null, 2) + '\n';
}

function homeWxml(names) {
  const wxml = read(HOME_WXML);
  const lines = names.map((name) => (
    `      <overlay-${name} wx:if="{{item.route === 'pages/${name}/${name}'}}" class="fl-overlay-host" query="{{item.query}}" active="{{item.active}}"></overlay-${name}>`
  ));
  const block = `      ${MARK_START}\n${lines.join('\n')}\n      ${MARK_END}`;
  const re = /[ \t]*<!-- gen:overlay-stack start[\s\S]*?<!-- gen:overlay-stack end -->/;
  if (!re.test(wxml)) {
    throw new Error(`${HOME_WXML} 缺少 gen:overlay-stack 标记区,无法定位生成位置`);
  }
  return wxml.replace(re, block);
}

// 期望产物全集: [{ file, content }],file 为仓库相对路径
function plan() {
  const names = pageNames();
  const files = [];
  names.forEach((name) => {
    const dir = `${OVERLAYS_DIR}/${name}`;
    files.push({ file: `${dir}/${name}.js`, content: overlayJs(name) });
    files.push({ file: `${dir}/${name}.wxml`, content: overlayWxml(name) });
    files.push({ file: `${dir}/${name}.json`, content: overlayJson(name) });
    if (fs.existsSync(path.join(ROOT, `pages/${name}/${name}.wxss`))) {
      files.push({ file: `${dir}/${name}.wxss`, content: overlayWxss(name) });
    }
  });
  files.push({ file: HOME_JSON, content: homeJson(names) });
  files.push({ file: HOME_WXML, content: homeWxml(names) });
  return files;
}

// 清单之外的孤儿产物:不在清单里的副本目录、页面已无 wxss 的残留 @import 副本
function orphans() {
  const names = new Set(pageNames());
  const found = [];
  fs.readdirSync(path.join(ROOT, OVERLAYS_DIR), { withFileTypes: true }).forEach((ent) => {
    if (!ent.isDirectory()) return;
    if (!names.has(ent.name)) {
      found.push(`${OVERLAYS_DIR}/${ent.name}/ (不在 OVERLAY_ROUTES 清单中)`);
      return;
    }
    const overlayCss = path.join(ROOT, OVERLAYS_DIR, ent.name, `${ent.name}.wxss`);
    const pageCss = path.join(ROOT, `pages/${ent.name}/${ent.name}.wxss`);
    if (fs.existsSync(overlayCss) && !fs.existsSync(pageCss)) {
      found.push(`${OVERLAYS_DIR}/${ent.name}/${ent.name}.wxss (页面已无 wxss)`);
    }
  });
  return found;
}

// 返回漂移清单(空数组 = 产物与清单一致)
function check() {
  const drift = [];
  plan().forEach(({ file, content }) => {
    const abs = path.join(ROOT, file);
    if (!fs.existsSync(abs)) drift.push(`缺失: ${file}`);
    else if (fs.readFileSync(abs, 'utf8') !== content) drift.push(`过期: ${file}`);
  });
  orphans().forEach((o) => drift.push(`孤儿: ${o}`));
  return drift;
}

function write() {
  let changed = 0;
  plan().forEach(({ file, content }) => {
    const abs = path.join(ROOT, file);
    if (fs.existsSync(abs) && fs.readFileSync(abs, 'utf8') === content) return;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    console.log(`  写入 ${file}`);
    changed += 1;
  });
  const left = orphans();
  left.forEach((o) => console.log(`  ⚠ 孤儿产物需人工处理: ${o}`));
  console.log(changed ? `完成,更新 ${changed} 个文件。` : '完成,产物已是最新。');
  return left.length === 0;
}

module.exports = { pageNames, plan, check, orphans };

if (require.main === module) {
  if (process.argv.includes('--check')) {
    const drift = check();
    if (drift.length) {
      console.error('overlay 产物与 OVERLAY_ROUTES 清单不一致:');
      drift.forEach((d) => console.error('  ' + d));
      console.error('请运行: npm run gen:overlays');
      process.exit(1);
    }
    console.log('overlay 产物与清单一致。');
  } else if (!write()) {
    process.exit(1);
  }
}
