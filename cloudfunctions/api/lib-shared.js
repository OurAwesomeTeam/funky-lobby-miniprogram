// Whitelist field picker — copies only the listed keys that are defined on obj.
function pick(obj, keys) {
  const o = {};
  keys.forEach((k) => { if (obj && obj[k] !== undefined) o[k] = obj[k]; });
  return o;
}

module.exports = { pick };
