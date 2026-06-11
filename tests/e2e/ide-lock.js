// 机器级互斥锁:微信开发者工具是单实例应用,本机任何 checkout(主仓/worktree)
// 的 e2e 都会接入同一个 IDE 进程。不加锁时两套 harness 会互相杀掉对方的 IDE、
// 抢自动化端口(2026-06-10 取证:一方的失败自愈 quit IDE,直接弄死另一方正在
// 跑的一轮)。锁文件放在 os.tmpdir(),全机唯一、与 checkout 无关。
//
// 设计要点:
// - O_EXCL 原子创建;夺取遗弃锁用 renameSync(同样原子,双方同时夺只有一个赢,
//   输家拿 ENOENT 回到循环)——不能裸 unlink,否则会删掉对方刚重建的新锁。
// - 持锁期间每分钟心跳刷新 at;"遗弃"判定 = 持锁 pid 已死,或心跳停了超过
//   STALE_AFTER_MS(活着的长轮永远有新鲜心跳,绝不会被抢锁)。
const fs = require('fs');
const os = require('os');
const path = require('path');

const LOCK_FILE = path.join(os.tmpdir(), 'wechat-devtools-e2e.lock');
const HEARTBEAT_MS = 60 * 1000;
const STALE_AFTER_MS = 5 * 60 * 1000; // 心跳停掉这么久才算遗弃(兜底 pid 复用误判)
const DEFAULT_MAX_WAIT_MS = 15 * 60 * 1000;

let heartbeatTimer = null;

function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return !!(e && e.code === 'EPERM'); // EPERM = 进程在但无权限发信号,仍算活着
  }
}

function readHolder() {
  try {
    return JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8'));
  } catch (e) {
    return null;
  }
}

function startHeartbeat() {
  if (heartbeatTimer) return;
  heartbeatTimer = setInterval(() => {
    const holder = readHolder();
    if (!holder || holder.pid !== process.pid) return; // 锁已被夺走就不再续
    try {
      fs.writeFileSync(LOCK_FILE, JSON.stringify(Object.assign({}, holder, { at: Date.now() })));
    } catch (e) {}
  }, HEARTBEAT_MS);
  if (heartbeatTimer.unref) heartbeatTimer.unref(); // 不阻塞 jest 进程退出
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireIdeLock(ownerLabel, maxWaitMs) {
  const deadline = Date.now() + (maxWaitMs || DEFAULT_MAX_WAIT_MS);
  let announced = false;
  for (;;) {
    try {
      // O_EXCL 原子创建:同一时刻只有一个进程能成功
      fs.writeFileSync(
        LOCK_FILE,
        JSON.stringify({ pid: process.pid, owner: ownerLabel || '', at: Date.now() }),
        { flag: 'wx' },
      );
      startHeartbeat();
      return;
    } catch (e) {
      if (!e || e.code !== 'EEXIST') throw e; // EACCES/ENOSPC/EISDIR 等持久错误直接暴露
    }
    let holder = readHolder();
    if (!holder) {
      // 可能撞上对方 O_EXCL 创建与写入内容之间的空文件窗口:稍候重读再下结论
      await sleep(150);
      holder = readHolder();
    }
    if (holder && holder.pid === process.pid) {
      startHeartbeat(); // 同进程重入(如 watch 模式 setup 重跑):视为已持有
      return;
    }
    const abandoned = !holder
      || !pidAlive(holder.pid)
      || Date.now() - (holder.at || 0) > STALE_AFTER_MS;
    if (abandoned) {
      // 原子夺取:rename 只有一个进程能成功,输家拿 ENOENT 回到循环重新竞争
      const claim = `${LOCK_FILE}.stale-${process.pid}`;
      try {
        fs.renameSync(LOCK_FILE, claim);
        fs.rmSync(claim, { force: true, recursive: true }); // recursive: 路径被目录占住时也能清掉
      } catch (e) {}
      if (Date.now() > deadline) throw new Error('夺取遗弃的 DevTools e2e 锁反复失败,等待超时。');
      continue;
    }
    if (Date.now() > deadline) {
      throw new Error(
        `另一套 e2e 正在使用微信开发者工具(pid ${holder.pid}${holder.owner ? `, ${holder.owner}` : ''}),等待超时。`,
      );
    }
    if (!announced) {
      console.log(
        `[e2e lock] 等待另一套 e2e 释放微信开发者工具(pid ${holder.pid}${holder.owner ? `, ${holder.owner}` : ''})...`,
      );
      announced = true;
    }
    await sleep(5000);
  }
}

function releaseIdeLock() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  const holder = readHolder();
  if (holder && holder.pid !== process.pid) return; // 锁已被别人夺取,不误删
  try { fs.rmSync(LOCK_FILE, { force: true }); } catch (e) {}
}

module.exports = { acquireIdeLock, releaseIdeLock, LOCK_FILE };
