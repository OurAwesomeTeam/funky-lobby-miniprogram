const api = require('../../../utils/api.js');
const overlayRouter = require('../../../utils/overlay-router.js');
const heartDetail = require('../../../utils/heart-detail.js');
const realtime = require('../../../utils/realtime.js');

// Converted from a Page to a Component: one of the views hosted by
// pages/home/home, toggled with `hidden`.
Component({
  options: { styleIsolation: 'apply-shared' },
  data: {
    profiles: [], hiddenCount: 0, visibleCount: 0,
    totalLikes: 0, totalMatches: 0, matchPairs: [],
  },

  methods: {
    // Called by the host when this view becomes visible. Refresh each time (as
    // the old onShow did); load() sets data only after the fetch resolves and
    // the list uses a stable wx:key, so switching back does not blank or flash.
    activate() {
      this._active = true;
      this.load();
      this.startHeartProfilesWatch();
    },

    deactivate() {
      this._active = false;
      this.stopHeartProfilesWatch();
    },

    load() {
      Promise.all([
        api.adminListHeartProfiles().catch(() => []),
        api.adminHeartRecent().catch(() => ({ totalLikes: 0, totalMatches: 0, matchPairs: [] })),
      ]).then(([list, r]) => {
        const matchByProfileId = {};
        const pairs = (r.matchPairs || []).map((m) => ({
          id: m.id, when: m.when,
          a: Object.assign({}, m.a, { icon: heartDetail.genderIcon(m.a.gender) }),
          b: Object.assign({}, m.b, { icon: heartDetail.genderIcon(m.b.gender) }),
        }));
        pairs.forEach((m) => {
          matchByProfileId[m.a.profileId] = (matchByProfileId[m.a.profileId] || 0) + 1;
          matchByProfileId[m.b.profileId] = (matchByProfileId[m.b.profileId] || 0) + 1;
        });
        const profiles = (list || []).map((p) => ({
          id: p.id, photo: (p.photos && p.photos[0]) || '',
          displayName: p.displayName, gender: p.gender, icon: heartDetail.genderIcon(p.gender), city: p.city,
          receivedLikes: p.receivedLikes || 0, matches: matchByProfileId[p.id] || 0,
          visible: p.visible, flag: p.flag,
        }));
        const hiddenCount = profiles.filter((p) => !p.visible).length;
        this.setData({ profiles, hiddenCount, visibleCount: profiles.length - hiddenCount });
        this.setData({ totalLikes: r.totalLikes || 0, totalMatches: r.totalMatches || 0, matchPairs: pairs });
      });
    },

    openProfile(e) { overlayRouter.open('/pages/admin-heart-profile/admin-heart-profile?id=' + e.currentTarget.dataset.id); },

    startHeartProfilesWatch() {
      if (this._heartProfilesWatcher) return;
      this._heartProfilesWatcher = realtime.startCollectionWatch({
        collection: 'heartProfiles',
        where: { visible: true, status: 'published' },
        debounceMs: 350,
        onRefresh: () => {
          if (this._active) this.load();
        },
        onError: () => this.stopHeartProfilesWatch(),
      });
    },

    stopHeartProfilesWatch() {
      if (this._heartProfilesWatcher && this._heartProfilesWatcher.close) this._heartProfilesWatcher.close();
      this._heartProfilesWatcher = null;
    },
  },

  lifetimes: {
    detached() {
      this.stopHeartProfilesWatch();
    },
  },
});
