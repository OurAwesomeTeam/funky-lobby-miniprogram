// migrateImages — admin maintenance tool. Given a { basename: fileID } map,
// rewrites events.cover and heartProfiles.photos that reference those basenames
// (e.g. '/images/space_dining_wide.png') to the uploaded cloud fileIDs.
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

function base(p) { return String(p || '').split('/').pop(); }

async function isAdmin(openid) {
  const r = await db.collection('users').doc(openid).get().catch(() => null);
  return !!(r && r.data && r.data.role === 'admin');
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!(await isAdmin(OPENID))) return { code: 403, msg: 'forbidden' };
  const map = event.map || {};

  try {
    let evUpdated = 0;
    let hpUpdated = 0;

    const evs = await db.collection('events').limit(200).get();
    for (const e of evs.data) {
      const fid = map[base(e.cover)];
      if (fid && e.cover !== fid) {
        await db.collection('events').doc(e._id).update({ data: { cover: fid } });
        evUpdated += 1;
      }
    }

    const hps = await db.collection('heartProfiles').limit(200).get();
    for (const p of hps.data) {
      const photos = (p.photos || []).map((ph) => map[base(ph)] || ph);
      if (JSON.stringify(photos) !== JSON.stringify(p.photos || [])) {
        await db.collection('heartProfiles').doc(p._id).update({ data: { photos } });
        hpUpdated += 1;
      }
    }

    return { code: 0, data: { evUpdated, hpUpdated } };
  } catch (e) {
    return { code: 500, msg: e.message || 'migrate_failed' };
  }
};
