/* eslint-disable onekey/no-raw-error -- standalone build validation script */
const fs = require('node:fs');
const path = require('node:path');

const {
  loadRspackPolicy,
  validateRspackPolicy,
} = require('../../../development/lavamoat-rspack/index.cjs');

const REPO_ROOT = path.resolve(__dirname, '../../..');
const DEFAULT_POLICY_LOCATION = path.join(REPO_ROOT, 'lavamoat/rspack/web');

function readJsonFile(filePath, label) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing ${label}: ${filePath}`);
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `Invalid JSON in ${label} (${filePath}): ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

function validateOverrideReasons(overridePolicy) {
  const errors = [];
  const resources = overridePolicy?.resources || {};
  for (const [resourceId, entry] of Object.entries(resources)) {
    const reason = entry?.meta?.reason;
    if (typeof reason !== 'string' || reason.trim().length === 0) {
      errors.push(
        `policy-override.json resource "${resourceId}" must document a non-empty meta.reason`,
      );
    }
  }
  return errors;
}

function validateWebLavaMoatPolicy({
  policyLocation = DEFAULT_POLICY_LOCATION,
  overrideOnly = false,
} = {}) {
  const overridePath = path.join(policyLocation, 'policy-override.json');
  const overridePolicy = readJsonFile(overridePath, 'policy-override.json');
  const overrideResult = validateRspackPolicy(overridePolicy);
  const reasonErrors = validateOverrideReasons(overridePolicy);

  if (!overrideResult.valid || reasonErrors.length > 0) {
    const allErrors = [...overrideResult.errors, ...reasonErrors];
    throw new Error(
      `Invalid Web policy-override.json:\n- ${allErrors.join('\n- ')}`,
    );
  }

  if (overrideOnly) {
    return {
      overrideResourceCount: Object.keys(overridePolicy.resources).length,
      policyResourceCount: 0,
      mergedResourceCount: 0,
    };
  }

  const policyPath = path.join(policyLocation, 'policy.json');
  const policy = readJsonFile(policyPath, 'policy.json');
  const policyResult = validateRspackPolicy(policy);
  if (!policyResult.valid) {
    throw new Error(
      `Invalid Web policy.json:\n- ${policyResult.errors.join('\n- ')}`,
    );
  }

  const policyResourceCount = Object.keys(policy.resources).length;
  if (policyResourceCount === 0) {
    throw new Error(
      `Web policy.json has zero resources; regenerate with "yarn workspace @onekeyhq/web lavamoat:policy".`,
    );
  }

  const mergedPolicy = loadRspackPolicy({ policyLocation });
  const mergedResult = validateRspackPolicy(mergedPolicy);
  if (!mergedResult.valid) {
    throw new Error(
      `Merged Web LavaMoat policy is invalid:\n- ${mergedResult.errors.join('\n- ')}`,
    );
  }

  return {
    overrideResourceCount: Object.keys(overridePolicy.resources).length,
    policyResourceCount,
    mergedResourceCount: Object.keys(mergedPolicy.resources).length,
  };
}

if (require.main === module) {
  const overrideOnly = process.argv.includes('--override-only');
  try {
    const summary = validateWebLavaMoatPolicy({ overrideOnly });
    process.stdout.write(
      `[lavamoat:web] Policy validation passed (policy resources: ${summary.policyResourceCount}, overrides: ${summary.overrideResourceCount}, merged: ${summary.mergedResourceCount}).\n`,
    );
  } catch (error) {
    process.stderr.write(
      `[lavamoat:web] ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(1);
  }
}

module.exports = {
  DEFAULT_POLICY_LOCATION,
  validateOverrideReasons,
  validateWebLavaMoatPolicy,
};
