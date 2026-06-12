// 心动候选列表(browseHeartProfiles)结果的共享缓存:划卡 deck 与"发现"平铺
// 展示的是同一份候选,谁先拉到谁写入,另一载体打开时先渲染再后台刷新
// (stale-while-revalidate)。按 openid 隔离,身份变化即失效;无资料时清空。
// 注意:划卡 session 写入的就是它正在用的 deck 数组(同一引用),划掉的卡
// 会随 splice 同步从缓存消失,发现页不会短暂显示刚点过的人。
let cache = null; // { openid, list }

function read(openid) {
  return (openid && cache && cache.openid === openid) ? cache.list : null;
}

function write(openid, list) {
  if (!openid) return;
  cache = { openid, list: list || [] };
}

function clear() {
  cache = null;
}

module.exports = { read, write, clear };
