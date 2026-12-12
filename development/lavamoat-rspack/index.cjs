const { LavaMoatRspackPlugin } = require('./plugin.cjs');
const {
  normalizeRspackPolicy,
  stringifyRspackPolicy,
  validateRspackPolicy,
  diffRspackPolicies,
} = require('./policy-utils.cjs');
const {
  buildCanonicalNameMap,
  analyzeRspackModules,
  generateRspackPolicy,
  loadRspackPolicy,
  generateIdentifierLookup,
} = require('./policy.cjs');
const { DEFAULT_LOCKDOWN_OPTIONS } = require('./runtime.cjs');
const { wrapChunkAssets } = require('./wrapAssets.cjs');

module.exports = {
  LavaMoatRspackPlugin,
  buildCanonicalNameMap,
  analyzeRspackModules,
  generateRspackPolicy,
  loadRspackPolicy,
  generateIdentifierLookup,
  normalizeRspackPolicy,
  stringifyRspackPolicy,
  validateRspackPolicy,
  diffRspackPolicies,
  wrapChunkAssets,
  DEFAULT_LOCKDOWN_OPTIONS,
};
