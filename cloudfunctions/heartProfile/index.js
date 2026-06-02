// heartProfile — CRUD for the heartProfiles collection (心动 Lobby resumes).
// One profile per user (keyed by _openid).
//
// actions:
//   mine          {}                    → my profile or null
//   upsert        { data }              → create/update my profile
//   delete        {}                    → delete my profile
//   setVisibility { visible }           → self show/hide
//   browse        { limit? }            → candidate deck (visible, published, not me,
//                                          excluding ones I already liked/passed)
//   get           { id }                → one profile by _id
//   adminList     {}                    → admin: all profiles
//   adminUpdate   { id, visible, flag } → admin: set visibility / review flag
//   adminRemoveAnySeeking {}            → admin: remove legacy "any" seeking value
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const EDITABLE = [
  'displayName', 'gender', 'seekingGenders', 'ageRange', 'city', 'occupation',
  'incomeRange', 'tagline', 'bio', 'photos', 'photoTint', 'roomNo',
];

function pick(obj, keys) {
  const o = {};
  keys.forEach((k) => { if (obj && obj[k] !== undefined) o[k] = obj[k]; });
  return o;
}

async function getRole(openid) {
  const r = await db.collection('users').doc(openid).get().catch(() => null);
  return (r && r.data && r.data.role) || 'user';
}

async function myProfile(openid) {
  const r = await db.collection('heartProfiles').where({ _openid: openid }).limit(1).get();
  return r.data[0] || null;
}

async function removeAnySeeking(col) {
  let scanned = 0;
  let updated = 0;
  const updatedIds = [];

  while (true) {
    const r = await col.skip(scanned).limit(100).get();
    const docs = r.data || [];
    if (!docs.length) break;
    scanned += docs.length;

    for (const doc of docs) {
      const values = doc.seekingGenders;
      if (!Array.isArray(values) || values.indexOf('any') === -1) continue;
      const next = values.filter((v) => v !== 'any');
      await col.doc(doc._id).update({ data: { seekingGenders: next, updatedAt: db.serverDate() } });
      updated += 1;
      updatedIds.push(doc._id);
    }
  }

  return { scanned, updated, updatedIds };
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const action = event.action;
  const col = db.collection('heartProfiles');

  try {
    if (action === 'mine') {
      return { code: 0, data: await myProfile(OPENID) };
    }

    if (action === 'upsert') {
      const fields = pick(event.data, EDITABLE);
      const existing = await myProfile(OPENID);
      if (existing) {
        fields.updatedAt = db.serverDate();
        await col.doc(existing._id).update({ data: fields });
        return { code: 0, data: { _id: existing._id } };
      }
      const doc = Object.assign({
        _openid: OPENID, visible: true, flag: null, status: 'published',
        createdAt: db.serverDate(), updatedAt: db.serverDate(),
      }, fields);
      const r = await col.add({ data: doc });
      return { code: 0, data: { _id: r._id } };
    }

    if (action === 'delete') {
      const existing = await myProfile(OPENID);
      if (existing) await col.doc(existing._id).remove();
      return { code: 0, data: { deleted: !!existing } };
    }

    if (action === 'setVisibility') {
      const existing = await myProfile(OPENID);
      if (!existing) return { code: 404, msg: 'no_profile' };
      const patch = { visible: !!event.visible, updatedAt: db.serverDate() };
      if (patch.visible) patch.flag = null;
      await col.doc(existing._id).update({ data: patch });
      return { code: 0, data: { _id: existing._id, visible: patch.visible } };
    }

    if (action === 'browse') {
      const limit = Math.min(event.limit || 20, 50);
      const seen = await db.collection('likes')
        .where({ _openid: OPENID, status: 'active' }).limit(500).get();
      const excludeIds = seen.data.map((l) => l.toProfileId);
      const where = { visible: true, status: 'published', _openid: _.neq(OPENID) };
      if (excludeIds.length) where._id = _.nin(excludeIds);
      const r = await col.where(where).limit(limit).get();
      return { code: 0, data: r.data };
    }

    if (action === 'get') {
      const r = await col.doc(event.id).get().catch(() => null);
      if (!r || !r.data) return { code: 404, msg: 'not_found' };
      return { code: 0, data: r.data };
    }

    if (action === 'adminList') {
      if ((await getRole(OPENID)) !== 'admin') return { code: 403, msg: 'forbidden' };
      const r = await col.orderBy('createdAt', 'asc').limit(200).get();
      return { code: 0, data: r.data };
    }

    if (action === 'adminUpdate') {
      if ((await getRole(OPENID)) !== 'admin') return { code: 403, msg: 'forbidden' };
      if (!event.id) return { code: 400, msg: 'missing_id' };
      const patch = { updatedAt: db.serverDate() };
      if (event.visible !== undefined) patch.visible = !!event.visible;
      if (event.flag !== undefined) patch.flag = event.flag;
      await col.doc(event.id).update({ data: patch });
      return { code: 0, data: { _id: event.id } };
    }

    if (action === 'adminRemoveAnySeeking') {
      if ((await getRole(OPENID)) !== 'admin') return { code: 403, msg: 'forbidden' };
      return { code: 0, data: await removeAnySeeking(col) };
    }

    return { code: 400, msg: 'unknown_action' };
  } catch (e) {
    return { code: 500, msg: e.message || 'heartProfile_failed' };
  }
};
