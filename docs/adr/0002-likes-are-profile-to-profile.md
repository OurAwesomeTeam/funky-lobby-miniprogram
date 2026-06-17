# 2. 点赞关系以资料（Profile）为主体，不以 OpenID

- **Status**: Accepted
- **Date**: 2026-06-15
- **Scope**: 心动 Lobby 的点赞 / 互相心动（`attitudes` 集合）

## Context

[ADR 0001](0001-identity-is-openid-no-login-state.md) 确立:身份恒由 OpenID 确定。但点赞 / 互相心动的关系此前也直接挂在 OpenID 上:`attitudes` 行存 `_openid`(点赞方)与 `toOpenid`(被赞方),互赞判定为「A→B 与 B→A 两向 like 都在」。

问题:OpenID 在「删资料 → 重建」前后不变。用户删掉心动资料、再建一份新的,新资料的 OpenID 与旧的相同,于是旧的 `attitudes` 行仍按 OpenID 命中新资料——已删的旧 match 在新资料上复活。线上实例「无名」(资料 2026-06-15 重建)就因此仍显示两条来自 06-13 / 06-14 旧资料的 match。

原因在于:OpenID 标识的是「人」,而点赞表达的是「对这一份呈现出来的资料的态度」。一份资料才是用户主动呈现给他人的东西;同一个人删掉旧资料、另建新资料,是两份不同的资料,旧资料收到 / 发出的赞不应转移到新资料上。

## Decision

1. **点赞 / 互相心动以资料 `_id` 为关系主键。** `attitudes` 行新增 `fromProfileId`(点赞方资料 `_id`)与 `toProfileId`(被赞方资料 `_id`);互赞 / 收到点赞 / 赞过谁等关系读取一律据此计算。
2. **OpenID 退居身份 / 门禁层。** `attitudes` 仍保留 `_openid` / `toOpenid`,但**只**供两处使用:
   - 云开发数据库读规则(`doc._openid == auth.openid || doc.toOpenid == auth.openid`);
   - 客户端实时 watch(按 `toOpenid == 我` 订阅来赞)。

   云开发规则只能比对 `auth.openid`,无法比对资料 `_id`,也没有 `auth.profileId`,所以这两处只能继续用 OpenID。它们不参与互赞判定。
3. **重建资料天然从零开始。** 新资料 `_id` 与旧的不同,旧 `attitudes` 行挂的是旧 `_id`,关系读取按新 `_id` 查自然查不到——复活在结构上不可能。删资料时按 OpenID 连带清理 `attitudes`,从「正确性必需」降为「日常清理」。

## Consequences

- 读侧 `cloudfunctions/api/lib-relations.js`(`relationsFor` / `currentlyLikes` / `mutualsFromAttitudes` 等)改以 profileId 连接;写侧 `cloudfunctions/api/domain-like.js`(`writeAttitude` / `like` / `cancel` / 各 admin 动作)写入并据 profileId 去重;`cancel` 需先取本人资料拿 `_id`。
- `cloudfunctions/api/domain-heart.js` 的 `browse` 候选排除与 `purgeAttitudesFor` 仍按 OpenID(browse 过滤的是以 `_openid` 建的 `heartProfiles`;purge 按 OpenID 能跨历次资料一并清)。
- 客户端 `utils/heart-match-store.js` 的「谁赞了我」乐观名单改以 `fromProfileId` 建、按候选资料 `_id` 命中;watch 的 where 不变。
- **本决定推翻了原先「`attitudes` 只存双方 OpenID 与态度、不存资料 ID」的约定**(原 BDD `heart-match.feature` 与 FEATURE_DESIGN §4.5)。那条约定假设资料 `_id` 可由 OpenID 推出、属冗余;复活 bug 证明它不冗余——它标识的是「哪一份资料实例」。
- 迁移:已部署库里的旧 `attitudes` 不含 profileId,新代码按 profileId 读会查不到它们(变为惰性数据)。须在部署新读取逻辑**之前**先删除旧行;否则会出现「部署后某条新写入的 like 要和一条无 profileId 的旧 like 配对却配不上」的静默漏配窗口。本项目线上旧行均为前述复活残留,直接删除即可,无需回填。
- 索引:`attitudes` 新增 `fromProfileId,toProfileId` / `toProfileId,attitude` / `fromProfileId,attitude` 三组(支撑互赞读取),保留 `toOpenid,attitude`(客户端 watch)与 `_openid,attitude`(browse 排除 / adminRecent / 删档清理)。

## Alternatives considered

- **彻底去掉 OpenID,`attitudes` 只存 profileId。** 否决:读规则与客户端 watch 都只能比对 `auth.openid`,去掉后客户端既读不到自己的来赞、也建不起实时 watch(Match 弹层失效),除非整块改走云函数轮询——体验降级且改动更大。
- **仍按 OpenID 配对,但读取时用资料 `createdAt` 过滤掉早于当前资料的旧行。** 否决:保留了「按 OpenID 配对」这一与产品语义不符的核心(用户要的是「资料对资料」),且每次判定都要联表取双方资料的 `createdAt`、读取更重、机制更隐晦。
