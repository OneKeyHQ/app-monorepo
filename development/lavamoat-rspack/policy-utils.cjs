/* eslint-disable no-continue, onekey/no-raw-error -- standalone build tooling */
const { jsonStringifySortedPolicy } = require('lavamoat-core');

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_RESOURCE_FIELDS = new Set([
  'globals',
  'packages',
  'builtin',
  'native',
  'env',
  'meta',
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidGlobalAccess(value) {
  return (
    value === true || value === false || value === 'read' || value === 'write'
  );
}

function globalPrivilegeRank(value) {
  if (value === 'write') {
    return 2;
  }
  if (value === true || value === 'read') {
    return 1;
  }
  return 0;
}

function normalizeBooleanMap(input) {
  if (!isPlainObject(input)) {
    return undefined;
  }
  const entries = Object.keys(input)
    .filter((key) => !FORBIDDEN_KEYS.has(key) && input[key] === true)
    .toSorted();
  if (entries.length === 0) {
    return undefined;
  }
  const normalized = {};
  for (const key of entries) {
    normalized[key] = true;
  }
  return normalized;
}

function normalizeGlobalsMap(input) {
  if (!isPlainObject(input)) {
    return undefined;
  }
  const entries = Object.keys(input)
    .filter((key) => {
      if (FORBIDDEN_KEYS.has(key)) {
        return false;
      }
      const val = input[key];
      return val === true || val === 'read' || val === 'write';
    })
    .toSorted();
  if (entries.length === 0) {
    return undefined;
  }
  const normalized = {};
  for (const key of entries) {
    normalized[key] = input[key];
  }
  return normalized;
}

function normalizeResourceEntry(entry) {
  if (!isPlainObject(entry)) {
    return {};
  }
  const normalized = {};
  const builtin = normalizeBooleanMap(entry.builtin);
  if (builtin) {
    normalized.builtin = builtin;
  }
  if (typeof entry.env === 'string' && entry.env.length > 0) {
    normalized.env = entry.env;
  }
  const globals = normalizeGlobalsMap(entry.globals);
  if (globals) {
    normalized.globals = globals;
  }
  if (entry.native === true) {
    normalized.native = true;
  }
  const packages = normalizeBooleanMap(entry.packages);
  if (packages) {
    normalized.packages = packages;
  }
  return normalized;
}

function normalizeRspackPolicy(policy) {
  const resourcesInput =
    isPlainObject(policy) && isPlainObject(policy.resources)
      ? policy.resources
      : {};
  const sortedNames = Object.keys(resourcesInput)
    .filter((name) => !FORBIDDEN_KEYS.has(name))
    .toSorted();

  const resources = {};
  for (const name of sortedNames) {
    resources[name] = normalizeResourceEntry(resourcesInput[name]);
  }
  return { resources };
}

function stringifyRspackPolicy(policy) {
  return jsonStringifySortedPolicy(normalizeRspackPolicy(policy));
}

function validateBooleanMap(map, label, errors) {
  if (!isPlainObject(map)) {
    errors.push(`${label} must be an object`);
    return;
  }
  for (const key of Object.keys(map)) {
    if (!key || FORBIDDEN_KEYS.has(key)) {
      errors.push(`${label} contains forbidden or empty key "${key}"`);
      continue;
    }
    if (typeof map[key] !== 'boolean') {
      errors.push(`${label}["${key}"] must be a boolean`);
    }
  }
}

function validateRspackPolicy(policy) {
  const errors = [];
  if (!isPlainObject(policy)) {
    return { valid: false, errors: ['policy must be a plain object'] };
  }
  if (!isPlainObject(policy.resources)) {
    return {
      valid: false,
      errors: ['policy.resources must be a plain object'],
    };
  }

  for (const resourceId of Object.keys(policy.resources)) {
    if (!resourceId || FORBIDDEN_KEYS.has(resourceId)) {
      errors.push(
        `policy.resources contains forbidden or empty key "${resourceId}"`,
      );
      continue;
    }
    const entry = policy.resources[resourceId];
    if (!isPlainObject(entry)) {
      errors.push(`policy.resources["${resourceId}"] must be a plain object`);
      continue;
    }

    for (const field of Object.keys(entry)) {
      if (FORBIDDEN_KEYS.has(field) || !ALLOWED_RESOURCE_FIELDS.has(field)) {
        errors.push(
          `policy.resources["${resourceId}"] has unsupported field "${field}"`,
        );
      }
    }

    if (entry.globals !== undefined) {
      if (!isPlainObject(entry.globals)) {
        errors.push(
          `policy.resources["${resourceId}"].globals must be an object`,
        );
      } else {
        for (const globalKey of Object.keys(entry.globals)) {
          if (!globalKey || FORBIDDEN_KEYS.has(globalKey)) {
            errors.push(
              `policy.resources["${resourceId}"].globals contains forbidden or empty key "${globalKey}"`,
            );
            continue;
          }
          if (!isValidGlobalAccess(entry.globals[globalKey])) {
            errors.push(
              `policy.resources["${resourceId}"].globals["${globalKey}"] must be boolean | "read" | "write"`,
            );
          }
        }
      }
    }

    if (entry.packages !== undefined) {
      validateBooleanMap(
        entry.packages,
        `policy.resources["${resourceId}"].packages`,
        errors,
      );
    }

    if (entry.builtin !== undefined) {
      validateBooleanMap(
        entry.builtin,
        `policy.resources["${resourceId}"].builtin`,
        errors,
      );
    }

    if (entry.native !== undefined && typeof entry.native !== 'boolean') {
      errors.push(`policy.resources["${resourceId}"].native must be a boolean`);
    }

    if (entry.env !== undefined && typeof entry.env !== 'string') {
      errors.push(`policy.resources["${resourceId}"].env must be a string`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

function diffBooleanMap(baseMap = {}, nextMap = {}) {
  const baseKeys = new Set(Object.keys(baseMap));
  const nextKeys = new Set(Object.keys(nextMap));
  const added = [...nextKeys].filter((k) => !baseKeys.has(k)).toSorted();
  const removed = [...baseKeys].filter((k) => !nextKeys.has(k)).toSorted();
  if (added.length === 0 && removed.length === 0) {
    return null;
  }
  return { added, removed };
}

function diffGlobalsMap(baseGlobals = {}, nextGlobals = {}) {
  const allKeys = Array.from(
    new Set([...Object.keys(baseGlobals), ...Object.keys(nextGlobals)]),
  ).toSorted();
  const added = {};
  const removed = {};
  const changed = {};
  let escalated = false;

  for (const key of allKeys) {
    const hasBase = Object.hasOwn(baseGlobals, key);
    const hasNext = Object.hasOwn(nextGlobals, key);
    if (!hasBase && hasNext) {
      added[key] = nextGlobals[key];
      escalated = true;
    } else if (hasBase && !hasNext) {
      removed[key] = baseGlobals[key];
    } else if (baseGlobals[key] !== nextGlobals[key]) {
      changed[key] = { before: baseGlobals[key], after: nextGlobals[key] };
      if (
        globalPrivilegeRank(nextGlobals[key]) >
        globalPrivilegeRank(baseGlobals[key])
      ) {
        escalated = true;
      }
    }
  }

  const hasDiff =
    Object.keys(added).length > 0 ||
    Object.keys(removed).length > 0 ||
    Object.keys(changed).length > 0;

  return hasDiff ? { diff: { added, removed, changed }, escalated } : null;
}

function resourceHasAnyPrivilege(entry) {
  return Boolean(
    entry &&
    (entry.native === true ||
      (entry.globals && Object.keys(entry.globals).length > 0) ||
      (entry.packages && Object.keys(entry.packages).length > 0) ||
      (entry.builtin && Object.keys(entry.builtin).length > 0)),
  );
}

function diffRspackPolicies(basePolicy, nextPolicy) {
  const normalizedBase = normalizeRspackPolicy(basePolicy);
  const normalizedNext = normalizeRspackPolicy(nextPolicy);
  const baseResources = normalizedBase.resources;
  const nextResources = normalizedNext.resources;

  const baseNames = new Set(Object.keys(baseResources));
  const nextNames = new Set(Object.keys(nextResources));

  const addedResources = [...nextNames]
    .filter((n) => !baseNames.has(n))
    .toSorted();
  const removedResources = [...baseNames]
    .filter((n) => !nextNames.has(n))
    .toSorted();

  let hasPrivilegeEscalation = addedResources.some((name) =>
    resourceHasAnyPrivilege(nextResources[name]),
  );

  const changedResources = {};
  const sharedNames = [...nextNames].filter((n) => baseNames.has(n)).toSorted();

  for (const name of sharedNames) {
    const baseEntry = baseResources[name];
    const nextEntry = nextResources[name];
    const entryDiff = {};

    const globalsResult = diffGlobalsMap(baseEntry.globals, nextEntry.globals);
    if (globalsResult) {
      entryDiff.globals = globalsResult.diff;
      if (globalsResult.escalated) {
        hasPrivilegeEscalation = true;
      }
    }

    const packagesDiff = diffBooleanMap(baseEntry.packages, nextEntry.packages);
    if (packagesDiff) {
      entryDiff.packages = packagesDiff;
      if (packagesDiff.added.length > 0) {
        hasPrivilegeEscalation = true;
      }
    }

    const builtinDiff = diffBooleanMap(baseEntry.builtin, nextEntry.builtin);
    if (builtinDiff) {
      entryDiff.builtin = builtinDiff;
      if (builtinDiff.added.length > 0) {
        hasPrivilegeEscalation = true;
      }
    }

    const baseNative = Boolean(baseEntry.native);
    const nextNative = Boolean(nextEntry.native);
    if (baseNative !== nextNative) {
      entryDiff.native = { before: baseNative, after: nextNative };
      if (nextNative) {
        hasPrivilegeEscalation = true;
      }
    }

    if (Object.keys(entryDiff).length > 0) {
      changedResources[name] = entryDiff;
    }
  }

  const hasChanges =
    addedResources.length > 0 ||
    removedResources.length > 0 ||
    Object.keys(changedResources).length > 0;

  return {
    addedResources,
    removedResources,
    changedResources,
    hasChanges,
    hasPrivilegeEscalation,
  };
}

module.exports = {
  normalizeRspackPolicy,
  stringifyRspackPolicy,
  validateRspackPolicy,
  diffRspackPolicies,
};
