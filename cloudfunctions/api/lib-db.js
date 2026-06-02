// Shared cloud + database handle for the gateway. cloud.init is idempotent but
// centralizing it here means each domain module just requires the handle.
//
// NOTE: this function is kept flat (no subdirectories) because the WeChat CLI's
// `--r` cloud deploy does not recurse into subfolders; hence the lib-/domain-
// filename prefixes instead of lib/ and domains/ directories.
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

module.exports = {
  cloud,
  db,
  _: db.command,
};
