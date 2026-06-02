// Uniform response envelope. Success → { code: 0, data }; failure → { code, msg }.
// utils/cloud.js unwraps this: code 0 resolves with `data`, otherwise it throws.
function ok(data) { return { code: 0, data }; }
function fail(code, msg) { return { code, msg }; }

module.exports = { ok, fail };
