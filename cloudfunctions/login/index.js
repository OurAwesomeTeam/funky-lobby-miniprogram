// login — resolve the caller's openid, upsert their users record, return role.
// openid is taken from the WX context and is never trusted from the client.
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { code: 401, msg: 'no_openid' };

  const users = db.collection('users');
  const profile = event.profile || {};

  try {
    const found = await users.doc(OPENID).get().catch(() => null);

    if (found && found.data) {
      const u = found.data;
      const patch = { updatedAt: db.serverDate() };
      if (profile.nickName) {
        patch.nickName = profile.nickName;
        patch.initial = profile.nickName.slice(0, 1).toUpperCase();
        patch.onboarded = true; // supplying a profile = product-level "logged in"
      }
      if (profile.avatar) patch.avatar = profile.avatar;
      await users.doc(OPENID).update({ data: patch });
      return {
        code: 0,
        data: {
          openid: OPENID,
          role: u.role || 'user',
          onboarded: patch.onboarded || !!u.onboarded,
          nickName: patch.nickName || u.nickName || '',
          avatar: patch.avatar || u.avatar || null,
        },
      };
    }

    const doc = {
      _id: OPENID,
      role: 'user',
      onboarded: !!profile.nickName,
      nickName: profile.nickName || '',
      avatar: profile.avatar || null,
      initial: (profile.nickName || 'U').slice(0, 1).toUpperCase(),
      createdAt: db.serverDate(),
      updatedAt: db.serverDate(),
    };
    await users.add({ data: doc });
    return {
      code: 0,
      data: { openid: OPENID, role: 'user', onboarded: doc.onboarded, nickName: doc.nickName, avatar: doc.avatar },
    };
  } catch (e) {
    return { code: 500, msg: e.message || 'login_failed' };
  }
};
