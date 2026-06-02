// heart domain — CRUD for the heartProfiles collection (心动 Lobby resumes).
// One profile per user (keyed by _openid).
const { db, _ } = require('./lib-db');
const { ok, fail } = require('./lib-respond');
const { getRole, requireAdmin } = require('./lib-auth');
const { pick } = require('./lib-shared');
const { myProfile, canActOnProfile } = require('./lib-heart');

const col = db.collection('heartProfiles');

const EDITABLE = [
  'displayName', 'gender', 'seekingGenders', 'ageRange', 'city', 'occupation',
  'incomeRange', 'tagline', 'bio', 'photos', 'photoTint', 'roomNo',
];

async function removeAnySeeking() {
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

async function mine(event, ctx) {
  return ok(await myProfile(ctx.OPENID));
}

async function upsert(event, ctx) {
  const fields = pick(event.data, EDITABLE);
  const existing = await myProfile(ctx.OPENID);
  if (existing) {
    fields.updatedAt = db.serverDate();
    await col.doc(existing._id).update({ data: fields });
    return ok({ _id: existing._id });
  }
  const doc = Object.assign({
    _openid: ctx.OPENID, visible: true, flag: null, status: 'published',
    createdAt: db.serverDate(), updatedAt: db.serverDate(),
  }, fields);
  const r = await col.add({ data: doc });
  return ok({ _id: r._id });
}

async function remove(event, ctx) {
  const existing = await myProfile(ctx.OPENID);
  if (existing) await col.doc(existing._id).remove();
  return ok({ deleted: !!existing });
}

async function setVisibility(event, ctx) {
  const existing = await myProfile(ctx.OPENID);
  if (!existing) return fail(404, 'no_profile');
  const patch = { visible: !!event.visible, updatedAt: db.serverDate() };
  if (patch.visible) patch.flag = null;
  await col.doc(existing._id).update({ data: patch });
  return ok({ _id: existing._id, visible: patch.visible });
}

async function browse(event, ctx) {
  const limit = Math.min(event.limit || 20, 50);
  const me = await myProfile(ctx.OPENID);
  if (!me) return fail(409, 'no_profile');
  if (!Array.isArray(me.seekingGenders) || !me.seekingGenders.length) return ok([]);

  const seen = await db.collection('likes')
    .where({ _openid: ctx.OPENID, status: 'active' }).limit(500).get();
  const excludeIds = seen.data.map((l) => l.toProfileId);
  const where = {
    visible: true,
    status: 'published',
    _openid: _.neq(ctx.OPENID),
    gender: _.in(me.seekingGenders),
  };
  if (excludeIds.length) where._id = _.nin(excludeIds);

  const candidates = [];
  let scanned = 0;
  while (candidates.length < limit) {
    const r = await col.where(where).skip(scanned).limit(50).get();
    const docs = r.data || [];
    if (!docs.length) break;
    scanned += docs.length;
    docs.forEach((doc) => {
      // where already filters visible/published/not-me; only mutual gender left
      if (candidates.length < limit && canActOnProfile(me, doc, { requireVisible: false })) candidates.push(doc);
    });
  }
  return ok(candidates);
}

async function get(event, ctx) {
  const r = await col.doc(event.id).get().catch(() => null);
  if (!r || !r.data) return fail(404, 'not_found');
  if ((await getRole(ctx.OPENID)) === 'admin' || r.data._openid === ctx.OPENID) return ok(r.data);
  const me = await myProfile(ctx.OPENID);
  if (!me) return fail(409, 'no_profile');
  if (!canActOnProfile(me, r.data, { requireVisible: false })) return fail(403, 'forbidden');
  return ok(r.data);
}

async function adminList(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  const r = await col.orderBy('createdAt', 'asc').limit(200).get();
  return ok(r.data);
}

async function adminUpdate(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  if (!event.id) return fail(400, 'missing_id');
  const patch = { updatedAt: db.serverDate() };
  if (event.visible !== undefined) patch.visible = !!event.visible;
  if (event.flag !== undefined) patch.flag = event.flag;
  await col.doc(event.id).update({ data: patch });
  return ok({ _id: event.id });
}

async function adminRemoveAnySeeking(event, ctx) {
  const denied = await requireAdmin(ctx.OPENID);
  if (denied) return denied;
  return ok(await removeAnySeeking());
}

module.exports = {
  actions: {
    mine,
    upsert,
    delete: remove,
    setVisibility,
    browse,
    get,
    adminList,
    adminUpdate,
    adminRemoveAnySeeking,
  },
};
