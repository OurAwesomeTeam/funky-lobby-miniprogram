// seed — one-time bootstrap. Promotes the caller to admin, ensures required
// collections exist, and populates demo heart profiles plus app settings.
//
// Idempotent: skips inserting docs whose _id / _openid already exist, so it is
// safe to re-run. Pass { resetHeartData: true } only after confirming that old
// heartProfiles / attitudes should be deleted and rebuilt from the new seed shape.
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const seed = require('./seedData.js');

const COLLECTIONS = ['users', 'events', 'registrations', 'heartProfiles', 'attitudes', 'settings'];

// Create the collections if they don't exist yet. createCollection throws
// when the collection already exists (error -501007 / ResourceUnavailable);
// that's expected on re-runs, so it's swallowed.
async function ensureCollections() {
  const created = [];
  for (const name of COLLECTIONS) {
    try {
      await db.createCollection(name);
      created.push(name);
    } catch (e) {
      // already exists — fine
    }
  }
  return created;
}

async function ensureUserAdmin(openid) {
  const users = db.collection('users');
  const found = await users.doc(openid).get().catch(() => null);
  if (found && found.data) {
    await users.doc(openid).update({ data: { role: 'admin', updatedAt: db.serverDate() } });
  } else {
    await users.add({
      data: {
        _id: openid, role: 'admin', onboarded: true, nickName: '',
        avatar: null, initial: 'A', createdAt: db.serverDate(), updatedAt: db.serverDate(),
      },
    });
  }
}

async function clearCollection(name) {
  const col = db.collection(name);
  let removed = 0;
  while (true) {
    const res = await col.limit(100).get().catch(() => ({ data: [] }));
    const docs = res.data || [];
    if (!docs.length) break;
    for (const doc of docs) {
      await col.doc(doc._id).remove();
      removed += 1;
    }
  }
  return removed;
}

async function clearHeartData() {
  return {
    heartProfiles: await clearCollection('heartProfiles'),
    attitudes: await clearCollection('attitudes'),
  };
}

async function seedEvents() {
  // Real events are now managed in the cloud admin UI. Keep this loop for
  // backward-compatible response shape; seed.EVENTS is intentionally empty.
  const col = db.collection('events');
  let inserted = 0;
  for (const ev of seed.EVENTS) {
    const exists = await col.doc(ev._id).get().catch(() => null);
    if (exists && exists.data) continue;
    await col.add({ data: Object.assign({}, ev, { createdAt: db.serverDate(), updatedAt: db.serverDate() }) });
    inserted += 1;
  }
  return inserted;
}

async function seedProfiles() {
  const col = db.collection('heartProfiles');
  let inserted = 0;
  for (const p of seed.HEART_PROFILES) {
    const dup = await col.where({ _openid: p._openid }).count();
    if (dup.total > 0) continue;
    await col.add({ data: Object.assign({}, p, { createdAt: db.serverDate(), updatedAt: db.serverDate() }) });
    inserted += 1;
  }
  return inserted;
}

async function seedSettings() {
  const col = db.collection('settings');
  const exists = await col.doc('venue').get().catch(() => null);
  if (exists && exists.data) return false;
  await col.add({ data: Object.assign({}, seed.VENUE_SETTINGS, { updatedAt: db.serverDate() }) });
  return true;
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { code: 401, msg: 'no_openid' };
  try {
    const collections = await ensureCollections();
    await ensureUserAdmin(OPENID);
    const removed = event.resetHeartData ? await clearHeartData() : null;
    const events = await seedEvents();
    const profiles = await seedProfiles();
    const settings = await seedSettings();
    return {
      code: 0,
      data: {
        admin: OPENID,
        collectionsCreated: collections,
        heartDataRemoved: removed,
        eventsInserted: events,
        profilesInserted: profiles,
        settingsInserted: settings,
      },
    };
  } catch (e) {
    return { code: 500, msg: e.message || 'seed_failed' };
  }
};
