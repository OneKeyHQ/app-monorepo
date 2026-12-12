/* eslint-disable onekey/no-raw-error */
const { validRange } = require('semver');
const { parse } = require('yaml');

const PACKAGE_SPECIFIER = /^(@[^/@]+\/[^/@]+|[^/@]+)(?:@(.+))?$/u;
const SCOPED_RESOLUTION = /^(@[^/@]+\/[^/@]+|[^/@]+)(?:@([^/]+))?\/(.+)$/u;
const BUILTIN_PATCH_PACKAGES = new Set(['fsevents', 'resolve', 'typescript']);
let lastLockIndex;

function lockError(message) {
  return new Error(`[devVendor] Native shell yarn.lock: ${message}`);
}

function normalizeRange(range) {
  // Yarn adds its default protocol to semver ranges and registry tags.
  if (range.includes(':')) return range;
  if (validRange(range) !== null || /^(?!v)[a-z0-9._-]+$/iu.test(range)) {
    return `npm:${range}`;
  }
  if (/^(?:\.\.?\/|\/)/u.test(range)) return `file:${range}`;
  return range;
}

function parseSpecifier(specifier) {
  const match = PACKAGE_SPECIFIER.exec(specifier);
  if (!match) throw lockError(`invalid specifier ${specifier}`);
  return { name: match[1], range: match[2] };
}

function readResolutionRules(resolutions) {
  const byName = new Map();
  for (const [pattern, reference] of Object.entries(resolutions || {})) {
    const scoped = SCOPED_RESOLUTION.exec(pattern);
    const { name, range } = parseSpecifier(scoped ? scoped[3] : pattern);
    const rules = byName.get(name) || [];
    rules.push({
      parentName: scoped?.[1],
      parentRange: scoped?.[2] && normalizeRange(scoped[2]),
      dependencyRange: range && normalizeRange(range),
      reference: normalizeRange(reference),
    });
    byName.set(name, rules);
  }
  return byName;
}

function indexLockfile(content) {
  // Cache only the last parsed lockfile, keyed by its exact text.
  if (lastLockIndex?.content === content) return lastLockIndex.index;
  const descriptors = new Map();
  const locators = new Map();
  for (const [key, entry] of Object.entries(
    parse(content, { schema: 'failsafe' }),
  )) {
    if (key !== '__metadata') {
      if (typeof entry?.resolution !== 'string') {
        throw lockError(`missing locator for ${key}`);
      }
      if (locators.has(entry.resolution)) {
        throw lockError(`duplicate locator ${entry.resolution}`);
      }
      locators.set(entry.resolution, entry);
      // Yarn serializes multiple descriptors as one quoted YAML key.
      for (const descriptor of key.split(/ *, */gu)) {
        if (descriptors.has(descriptor)) {
          throw lockError(`duplicate descriptor ${descriptor}`);
        }
        descriptors.set(descriptor, entry);
      }
    }
  }
  const index = { descriptors, locators };
  lastLockIndex = { content, index };
  return index;
}

function bindDescriptor(range, parentLocator) {
  const isLocal = /^(?:file|link|portal|exec):/u.test(range);
  const isRelativePatch =
    range.startsWith('patch:') &&
    range
      .split('#')[1]
      ?.split('::')[0]
      .split('&')
      .some((patch) => {
        const patchPath = decodeURIComponent(patch).split('!').at(-1);
        return !/^(?:builtin<[^>]+>$|~?\/)/u.test(patchPath);
      });
  if ((!isLocal && !isRelativePatch) || /(?:::|&)locator=/u.test(range)) {
    return range;
  }
  return `${range}${range.includes('::') ? '&' : '::'}locator=${encodeURIComponent(parentLocator)}`;
}

function selectNativeShellGraph({
  lockContent,
  rootManifest,
  mobileManifest,
  nativeNames,
  buildNames,
  excludedRuntimeNames,
}) {
  const { descriptors, locators } = indexLockfile(lockContent);
  const root = locators.get(`${rootManifest.name}@workspace:.`);
  const mobile = locators.get(`${mobileManifest.name}@workspace:apps/mobile`);
  if (!root || !mobile) throw lockError('missing root or mobile workspace');
  const rules = readResolutionRules(rootManifest.resolutions);

  function selectDependency(name, requested, parentLocator) {
    const range = normalizeRange(requested);
    const override = rules
      .get(name)
      ?.find(({ dependencyRange, parentName, parentRange }) => {
        if (dependencyRange && dependencyRange !== range) return false;
        if (!parentName) return true;
        const parent = parseSpecifier(parentLocator);
        return (
          parentName === parent.name &&
          (!parentRange || parentRange === parent.range)
        );
      });
    let selectedRange = override
      ? bindDescriptor(override.reference, root.resolution)
      : range;
    if (BUILTIN_PATCH_PACKAGES.has(name)) {
      // Yarn's compat plugin wraps the exact source descriptor after overrides.
      selectedRange = `patch:${name}@${selectedRange.replace(/[%:#]/gu, encodeURIComponent)}#optional!builtin<compat/${name}>`;
    }
    const descriptor = `${name}@${bindDescriptor(selectedRange, parentLocator)}`;
    const entry = descriptors.get(descriptor);
    if (!entry) {
      throw lockError(`cannot resolve ${descriptor} from ${parentLocator}`);
    }
    return entry;
  }

  function workspaceContext(entry) {
    return {
      entry,
      ranges: dependencyRanges(entry),
      peers: new Map(),
      selectedPeerBindings: new Map(),
      key: '',
    };
  }

  const nodes = new Map();
  const reachedNames = new Set();
  const pending = [];
  const visitedBindings = new Set();

  function nodeFor(entry) {
    const { resolution, dependencies, optionalDependencies, ...metadata } =
      entry;
    if (!nodes.has(resolution)) {
      const node = {
        metadata,
        optional: Object.keys(optionalDependencies || {}).toSorted(),
        contexts: new Map(),
      };
      nodes.set(resolution, node);
      // A patch consumes the exact base archive recorded in its locator.
      const reference = parseSpecifier(resolution).range;
      if (reference.startsWith('patch:')) {
        const sourceLocator = decodeURIComponent(
          reference.slice('patch:'.length).split('#')[0],
        );
        const source = locators.get(sourceLocator);
        if (!source)
          throw lockError(
            `cannot find patch source ${sourceLocator} from ${resolution}`,
          );
        node.patchSource = sourceLocator;
        nodeFor(source);
      }
    }
    return nodes.get(resolution);
  }

  function dependencyBinding(name, parent) {
    if (parent.peers.has(name)) return parent.peers.get(name);
    if (!Object.hasOwn(parent.ranges, name)) return null;
    const requested = parent.ranges[name];
    return {
      entry: selectDependency(name, requested, parent.entry.resolution),
      parent,
      requested,
    };
  }

  function queueBinding(name, binding) {
    reachedNames.add(name);
    reachedNames.add(parseSpecifier(binding.entry.resolution).name);
    pending.push(binding);
    return binding.entry.resolution;
  }

  function contextFor(binding) {
    const { entry, parent } = binding;
    const ranges = dependencyRanges(entry);
    const peers = new Map();
    const parentIdent = parseSpecifier(parent.entry.resolution).name;
    for (const name of Object.keys(entry.peerDependencies || {}).toSorted()) {
      let provider = dependencyBinding(name, parent);
      if (provider) {
        parent.selectedPeerBindings?.set(name, {
          locator: provider.entry.resolution,
          metadata: parent.entry.dependenciesMeta?.[name],
        });
      }
      if (!provider && parentIdent === name) {
        provider = { entry: parent.entry, context: parent };
      }
      // Yarn retains a package's own dependency if no parent provides its peer.
      if (provider || !Object.hasOwn(ranges, name)) peers.set(name, provider);
    }
    const peerLocators = Object.fromEntries(
      [...peers].map(([name, provider]) => [
        name,
        provider?.entry.resolution ?? null,
      ]),
    );
    return {
      entry,
      ranges,
      peers,
      peerLocators,
      key: JSON.stringify(peerLocators),
    };
  }

  const mobileContext = workspaceContext(mobile);
  const rootContext = workspaceContext(root);
  const runtimeNames = new Set(
    Object.keys({
      ...mobileManifest.dependencies,
      ...mobileManifest.optionalDependencies,
    }).filter(
      (name) =>
        !name.startsWith('@onekeyhq/') && !excludedRuntimeNames.has(name),
    ),
  );
  const seeds = new Map();
  const missingConfigured = [];
  for (const name of new Set([
    ...nativeNames,
    ...buildNames,
    ...runtimeNames,
  ])) {
    const parent =
      runtimeNames.has(name) || Object.hasOwn(mobileContext.ranges, name)
        ? mobileContext
        : rootContext;
    const binding = dependencyBinding(name, parent);
    if (binding) {
      seeds.set(name, {
        parent: parent.entry.resolution,
        requested: binding.requested,
        locator: queueBinding(name, binding),
        metadata: parent.entry.dependenciesMeta?.[name],
      });
    } else if (runtimeNames.has(name)) {
      throw lockError(`mobile workspace dependency ${name} is missing`);
    } else {
      missingConfigured.push(name);
    }
  }

  function visitContext(context) {
    const { entry, peers, ranges, key } = context;
    const node = nodeFor(entry);
    if (!node.contexts.has(key)) {
      const edges = new Map();
      for (const name of Object.keys(ranges)) {
        if (!peers.has(name)) {
          const child = dependencyBinding(name, context);
          edges.set(name, {
            requested: child.requested,
            locator: queueBinding(name, child),
          });
        }
      }
      node.contexts.set(key, {
        edges: Object.fromEntries(edges),
        peers: context.peerLocators || {},
      });
    }
    // Even if a locator already has this peer set, each binding may have
    // obtained those providers through a different parent context.
    for (const [name, provider] of peers) {
      if (provider && provider.context !== context)
        queueBinding(name, provider);
    }
  }

  while (pending.length > 0) {
    const binding = pending.pop();
    if (binding.context) {
      visitContext(binding.context);
    } else {
      const incoming = JSON.stringify([
        binding.entry.resolution,
        binding.parent.entry.resolution,
        binding.parent.key,
      ]);
      if (!visitedBindings.has(incoming)) {
        visitedBindings.add(incoming);
        visitContext(contextFor(binding));
      }
    }
  }

  for (const name of missingConfigured) {
    if (!reachedNames.has(name)) {
      throw lockError(`configured dependency ${name} is unreachable`);
    }
  }
  return {
    seeds: Object.fromEntries(seeds),
    // A workspace can supply a peer that was already reached through another
    // path. Keep the actual binding even when the selected package set agrees.
    workspacePeerBindings: Object.fromEntries(
      [rootContext, mobileContext].map(({ entry, selectedPeerBindings }) => [
        entry.resolution,
        Object.fromEntries(selectedPeerBindings),
      ]),
    ),
    nodes: Object.fromEntries(
      [...nodes].map(([locator, node]) => [
        locator,
        { ...node, contexts: Object.fromEntries(node.contexts) },
      ]),
    ),
  };
}

function dependencyRanges({ resolution, dependencies, optionalDependencies }) {
  for (const [name, range] of Object.entries(optionalDependencies || {})) {
    if (
      Object.hasOwn(dependencies || {}, name) &&
      dependencies[name] !== range
    ) {
      throw lockError(`conflicting ranges for ${name} in ${resolution}`);
    }
  }
  return { ...dependencies, ...optionalDependencies };
}

module.exports = { selectNativeShellGraph };
