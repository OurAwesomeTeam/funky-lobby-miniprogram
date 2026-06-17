#!/usr/bin/env node
// 心动点赞调试工具(命令行)——直接对 release 库的 attitudes 集合写/删一条
// "某个 openid → 目标资料" 的喜欢,用来模拟「某人喜欢了 <无名>」并可撤销。
//
// 用法:
//   node tools/heart-like.js like   --from <openid> [--to <displayName>] [--to-id <profileId>] [--env <envId>] [--dry-run]
//   node tools/heart-like.js unlike --from <openid> [--to <displayName>] [--to-id <profileId>] [--env <envId>] [--dry-run]
//
//   --from   点赞方 openid(被模拟的喜欢发起者,必填)
//   --to     目标资料的 displayName(默认「无名」);多条同名时需改用 --to-id
//   --to-id  目标资料的 _id(profileId),精确指定时用,优先于 --to
//   --env    CloudBase 环境 ID(默认取 config.js 的 CLOUD_ENV)
//   --dry-run 只解析+打印将要做的事,不写库
//
// 鉴权:腾讯云 API 密钥经环境变量传入(管理员 SDK 直连库):
//   TENCENTCLOUD_SECRETID / TENCENTCLOUD_SECRETKEY
//   (亦兼容 SECRET_ID/SECRET_KEY、CLOUDBASE_SECRET_ID/CLOUDBASE_SECRET_KEY)
//
// 写入语义与服务端 writeAttitude 对齐:关系以资料为主体,每对
// {fromProfileId,toProfileId} 至多一行(openid 一并写入,只供读规则与 watch);
// like = upsert attitude:'like';unlike = 删除该对的 like 行。点赞方 openid 必须
// 已有心动资料(需要其 _id 作 fromProfileId),否则报错退出。

const tcb = require('@cloudbase/node-sdk');

const DEFAULT_TARGET_NAME = '无名';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i += 1;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

function resolveEnv(args) {
  if (args.env) return String(args.env);
  if (process.env.CLOUD_ENV) return process.env.CLOUD_ENV;
  try {
    return require('../config.js').CLOUD_ENV;
  } catch (e) {
    return null;
  }
}

function resolveSecrets() {
  const id = process.env.TENCENTCLOUD_SECRETID
    || process.env.SECRET_ID || process.env.CLOUDBASE_SECRET_ID;
  const key = process.env.TENCENTCLOUD_SECRETKEY
    || process.env.SECRET_KEY || process.env.CLOUDBASE_SECRET_KEY;
  return { id, key };
}

function fail(msg) {
  console.error('✗ ' + msg);
  process.exit(1);
}

async function resolveTarget(db, args) {
  if (args['to-id']) {
    const r = await db.collection('heartProfiles').doc(String(args['to-id'])).get().catch(() => null);
    const doc = r && r.data && r.data[0];
    if (!doc) fail('找不到资料 _id=' + args['to-id']);
    return doc;
  }
  const name = args.to ? String(args.to) : DEFAULT_TARGET_NAME;
  const r = await db.collection('heartProfiles').where({ displayName: name }).limit(20).get();
  const list = (r && r.data) || [];
  if (!list.length) fail('找不到 displayName="' + name + '" 的心动资料');
  if (list.length > 1) {
    console.error('✗ displayName="' + name + '" 有多条,请用 --to-id 精确指定其一:');
    list.forEach((d) => {
      console.error('   --to-id ' + d._id + '  (openid=' + d._openid + ', city=' + (d.city || '?') + ', visible=' + d.visible + ')');
    });
    process.exit(1);
  }
  return list[0];
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const action = args._[0];
  if (action !== 'like' && action !== 'unlike') {
    fail('用法: node tools/heart-like.js <like|unlike> --from <openid> [--to <displayName>] [--to-id <id>] [--env <envId>] [--dry-run]');
  }
  const from = args.from && String(args.from);
  if (!from) fail('缺少 --from <openid>(点赞方 openid)');

  const env = resolveEnv(args);
  if (!env) fail('无法确定环境 ID:用 --env 指定,或确保 config.js 有 CLOUD_ENV');

  const { id: secretId, key: secretKey } = resolveSecrets();
  if (!secretId || !secretKey) {
    fail('缺少腾讯云密钥:请设置 TENCENTCLOUD_SECRETID / TENCENTCLOUD_SECRETKEY 环境变量');
  }

  const app = tcb.init({ secretId, secretKey, env });
  const db = app.database();

  const target = await resolveTarget(db, args);
  const toOpenid = target._openid;
  const fromRes = await db.collection('heartProfiles').where({ _openid: from }).limit(1).get();
  const fromProfile = (fromRes && fromRes.data && fromRes.data[0]) || null;
  if (!fromProfile) fail('点赞方 openid=' + from + ' 没有心动资料,无法构造 fromProfileId(关系以资料为主体)');
  const fromProfileId = fromProfile._id;
  console.log('环境   : ' + env);
  console.log('目标   : ' + (target.displayName || '?') + '  (profileId=' + target._id + ', openid=' + toOpenid + ')');
  console.log('点赞方 : ' + from + '  (profileId=' + fromProfileId + ')');
  console.log('动作   : ' + action);

  if (args['dry-run']) {
    console.log('— dry-run:未写库 —');
    return;
  }

  const attitudes = db.collection('attitudes');
  if (action === 'like') {
    const ex = await attitudes.where({ fromProfileId: fromProfileId, toProfileId: target._id }).limit(1).get();
    const row = ex.data && ex.data[0];
    if (row) {
      await attitudes.doc(row._id).update({ attitude: 'like', updatedAt: db.serverDate() });
      console.log('✓ 已更新现有 attitude 为 like (_id=' + row._id + ')');
    } else {
      const res = await attitudes.add({
        _openid: from,
        toOpenid: toOpenid,
        fromProfileId: fromProfileId,
        toProfileId: target._id,
        attitude: 'like',
        createdAt: db.serverDate(),
      });
      console.log('✓ 已新增 like (_id=' + (res && res.id) + ')');
    }
  } else {
    const found = await attitudes.where({ fromProfileId: fromProfileId, toProfileId: target._id, attitude: 'like' }).get();
    const rows = (found && found.data) || [];
    for (const r of rows) {
      await attitudes.doc(r._id).remove();
    }
    console.log('✓ 已删除 ' + rows.length + ' 条 like 记录');
  }
}

main().catch((e) => {
  console.error('✗ 失败:', (e && (e.message || e.code)) || e);
  process.exit(1);
});
