const { LavaMoatRspackPlugin } = require('./plugin.cjs');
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
  wrapChunkAssets,
  DEFAULT_LOCKDOWN_OPTIONS,
};
