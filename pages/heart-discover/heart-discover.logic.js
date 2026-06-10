const api = require('../../utils/api.js');
const overlayRouter = require('../../utils/overlay-router.js');
const heartDetail = require('../../utils/heart-detail.js');
const realtime = require('../../utils/realtime.js');

const DECK_LIMIT = 30;

module.exports = {
  data: { people: [], loading: true, error: false },

  onLoad() { this.load(); },
  onShow() { this.startHeartProfileWatch(); },
  onHide() { this.stopHeartProfileWatch(); },
  onUnload() { this.stopHeartProfileWatch(); },

  load() {
    this.setData({ loading: true, error: false });
    return api.browseHeartProfiles(DECK_LIMIT)
      .then((list) => {
        const people = (list || []).map((doc) => heartDetail.decorateProfile(doc));
        this.setData({ people, loading: false, error: false });
      })
      .catch((e) => {
        // OpenID-only: browse needs the caller's own profile. no_profile here is
        // not an error — just an empty deck (the create gate lives on the heart tab).
        const noProfile = e && e.msg === 'no_profile';
        this.setData({ people: [], loading: false, error: !noProfile });
      });
  },

  openCandidate(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    overlayRouter.open('/pages/candidate/candidate?id=' + id + '&from=heart-discover');
  },

  startHeartProfileWatch() {
    if (this._heartProfileWatcher) return;
    this._heartProfileWatcher = realtime.startCollectionWatch({
      collection: 'heartProfiles',
      where: { visible: true, status: 'published' },
      debounceMs: 350,
      onRefresh: () => this.load(),
      onError: () => this.stopHeartProfileWatch(),
    });
  },

  stopHeartProfileWatch() {
    if (this._heartProfileWatcher && this._heartProfileWatcher.close) this._heartProfileWatcher.close();
    this._heartProfileWatcher = null;
  },
};
