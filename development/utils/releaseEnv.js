const { resolveCommitSha } = require('./resolveCommitSha.js');

// Values that change between releases but must not invalidate unchanged modules.
// Keep compile-time feature flags in DefinePlugin so dead code elimination works.
/** @type {readonly ['VERSION', 'BUNDLE_VERSION', 'BUILD_NUMBER', 'BUILD_TIME', 'GITHUB_SHA', 'WORKFLOW_GITHUB_SHA']} */
const RELEASE_ENV_KEYS = [
  'VERSION',
  'BUNDLE_VERSION',
  'BUILD_NUMBER',
  'BUILD_TIME',
  'GITHUB_SHA',
  'WORKFLOW_GITHUB_SHA',
];

function getReleaseEnvValue(key) {
  return key === 'GITHUB_SHA' ? resolveCommitSha() : process.env[key];
}

function getReleaseEnvSource() {
  const values = Object.fromEntries(
    RELEASE_ENV_KEYS.map((key) => [key, getReleaseEnvValue(key)]),
  );
  return `globalThis.__ONEKEY_RELEASE_ENV__=${JSON.stringify(values)};`;
}

module.exports = {
  RELEASE_ENV_KEYS,
  getReleaseEnvValue,
  getReleaseEnvSource,
};
