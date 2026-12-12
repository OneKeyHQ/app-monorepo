const { stringify } = require('yaml');

const { selectNativeShellGraph } = require('../nativeShellYarnLock');

function fixture() {
  return {
    rootManifest: { name: 'repo', resolutions: {} },
    mobileManifest: {
      name: 'mobile',
      dependencies: {
        'native-ios': '^1',
        'native-android': '^1',
        runtime: '^1',
      },
    },
    locks: {
      'repo@workspace:.': {
        resolution: 'repo@workspace:.',
        dependencies: { builder: 'npm:1.0.0', runtime: 'npm:2.0.0' },
      },
      'mobile@workspace:apps/mobile': {
        resolution: 'mobile@workspace:apps/mobile',
        dependencies: {
          'native-ios': 'npm:^1',
          'native-android': 'npm:^1',
          provider: 'npm:1.0.0',
          runtime: 'npm:^1',
        },
      },
      'builder@npm:1.0.0': { resolution: 'builder@npm:1.0.0' },
      'runtime@npm:^1, runtime@npm:~1.0': {
        resolution: 'runtime@npm:1.0.0',
        dependencies: { alias: 'npm:leaf@^1' },
        peerDependencies: { provider: '*' },
      },
      'runtime@npm:2.0.0': { resolution: 'runtime@npm:2.0.0' },
      'alias@npm:leaf@^1': {
        resolution: 'alias@npm:leaf@1.0.0',
        checksum: '10/selected',
      },
      'leaf@npm:^1': {
        resolution: 'leaf@npm:1.0.0',
        checksum: '10/unselected',
      },
      'leaf@npm:^2': {
        resolution: 'leaf@npm:2.0.0',
        checksum: '10/override',
      },
      'provider@npm:1.0.0': { resolution: 'provider@npm:1.0.0' },
      'native-ios@npm:^1': { resolution: 'native-ios@npm:1.0.0' },
      'native-android@npm:^1': { resolution: 'native-android@npm:1.0.0' },
    },
  };
}

function select({ locks, ...manifests }, platform = 'ios') {
  const otherPlatform = platform === 'ios' ? 'android' : 'ios';
  return selectNativeShellGraph({
    lockContent: typeof locks === 'string' ? locks : stringify(locks),
    nativeNames: ['runtime', `native-${platform}`],
    buildNames: ['builder'],
    excludedRuntimeNames: new Set([`native-${otherPlatform}`]),
    ...manifests,
  });
}

function contextsFor(graph, locator) {
  return Object.values(graph.nodes[locator].contexts);
}

describe('native shell Yarn resolutions', () => {
  it('uses the mobile locator and ignores unused ranges, versions and aliases', () => {
    const input = fixture();
    const baseline = select(input);
    expect(Object.keys(baseline.nodes).toSorted()).toEqual([
      'alias@npm:leaf@1.0.0',
      'builder@npm:1.0.0',
      'native-ios@npm:1.0.0',
      'provider@npm:1.0.0',
      'runtime@npm:1.0.0',
    ]);
    const grouped = 'runtime@npm:^1, runtime@npm:~1.0';
    input.locks[`${grouped}, runtime@npm:^0`] = input.locks[grouped];
    delete input.locks[grouped];
    input.locks['runtime@npm:2.0.0'].checksum = '10/changed';
    input.locks['leaf@npm:^1'].checksum = '10/changed';
    expect(select(input)).toEqual(baseline);
    input.locks['alias@npm:leaf@^1'].checksum = '10/changed';
    expect(select(input)).not.toEqual(baseline);
  });

  it('selects the first matching scoped resolution using normalized ranges', () => {
    const input = fixture();
    input.rootManifest.resolutions = {
      'runtime@2.0.0/alias': 'npm:leaf@9.0.0',
      'runtime@1.0.0/alias@npm:leaf@^1': 'npm:leaf@^2',
      alias: 'npm:leaf@8.0.0',
    };
    input.locks['alias@npm:leaf@^2'] = {
      resolution: 'alias@npm:leaf@2.0.0',
      checksum: '10/override',
    };
    const graph = select(input);
    expect(contextsFor(graph, 'runtime@npm:1.0.0')[0].edges.alias.locator).toBe(
      'alias@npm:leaf@2.0.0',
    );
    expect(graph.nodes).not.toHaveProperty(['alias@npm:leaf@1.0.0']);
  });

  it('retains an opposite-platform package when a selected edge reaches it', () => {
    const input = fixture();
    const ios = select(input);
    const android = select(input, 'android');
    input.locks['native-android@npm:^1'].checksum = '10/changed';
    expect(select(input)).toEqual(ios);
    expect(select(input, 'android')).not.toEqual(android);
    input.locks['native-ios@npm:^1'].dependencies = {
      'native-android': 'npm:^1',
    };
    const shared = select(input);
    expect(shared.nodes).toHaveProperty(['native-android@npm:1.0.0']);
    expect(Object.keys(shared.seeds)).not.toContain('native-android');
  });

  it('includes both a builtin compatibility patch and its exact base archive', () => {
    const input = fixture();
    const base = 'resolve@npm:1.0.0';
    const locator =
      'resolve@patch:resolve@npm%3A1.0.0#optional!builtin<compat/resolve>::version=1.0.0&hash=111';
    input.locks['builder@npm:1.0.0'].dependencies = { resolve: 'npm:^1' };
    input.locks['resolve@npm:^1'] = { resolution: base, checksum: '10/base' };
    input.locks[
      'resolve@patch:resolve@npm%3A^1#optional!builtin<compat/resolve>'
    ] = {
      resolution: locator,
      checksum: '10/patch',
    };
    const graph = select(input);
    expect(graph.nodes[locator].patchSource).toBe(base);
    expect(graph.nodes[base].metadata.checksum).toBe('10/base');
    input.locks['resolve@npm:^1'].checksum = '10/changed';
    expect(select(input)).not.toEqual(graph);
  });

  it('looks up Git, workspace and parent-bound file dependencies exactly', () => {
    const input = fixture();
    const git = 'git:https://example.com/owner/package.git#commit=abcd';
    const mobile = 'mobile@workspace:apps/mobile';
    const root = 'repo@workspace:.';
    input.locks[mobile].dependencies.archive = 'file:../../archive.tgz';
    input.locks[mobile].dependencies.local = 'workspace:*';
    input.locks[mobile].dependencies.git = git;
    input.mobileManifest.dependencies.archive = 'file:../../archive.tgz';
    input.mobileManifest.dependencies.local = 'workspace:*';
    input.mobileManifest.dependencies.git = git;
    input.locks['local@workspace:*, local@workspace:packages/local'] = {
      resolution: 'local@workspace:packages/local',
    };
    input.locks[`git@${git}`] = { resolution: `git@${git}` };
    const mobileFile = `archive@file:../../archive.tgz::locator=${encodeURIComponent(mobile)}`;
    const rootFile = `archive@file:archive.tgz::locator=${encodeURIComponent(root)}`;
    input.locks[mobileFile] = { resolution: mobileFile };
    input.locks[rootFile] = { resolution: rootFile };
    expect(select(input).nodes).toHaveProperty([mobileFile]);
    input.rootManifest.resolutions.archive = 'file:archive.tgz';
    expect(select(input).nodes).toHaveProperty([rootFile]);
    expect(select(input).nodes).not.toHaveProperty([mobileFile]);
  });

  it('selects the same cycle when lock entries and checkout line endings change', () => {
    const input = fixture();
    input.locks['provider@npm:1.0.0'].dependencies = { runtime: 'npm:^1' };
    const baseline = select(input);
    expect(
      contextsFor(baseline, 'provider@npm:1.0.0')[0].edges.runtime.locator,
    ).toBe('runtime@npm:1.0.0');
    const reversedEntries = Object.entries(input.locks).toReversed();
    const windowsLock = stringify(
      Object.fromEntries(reversedEntries),
    ).replaceAll('\n', '\r\n');
    expect(select({ ...input, locks: windowsLock })).toEqual(baseline);
  });

  it('retains optional dependencies, peer metadata and conditions', () => {
    const input = fixture();
    const builder = input.locks['builder@npm:1.0.0'];
    builder.dependencies = { leaf: 'npm:^1' };
    builder.dependenciesMeta = { leaf: { optional: true } };
    builder.peerDependencies = { unprovided: 'npm:^2' };
    builder.peerDependenciesMeta = { unprovided: { optional: true } };
    const leaf = input.locks['leaf@npm:^1'];
    leaf.conditions = 'os=darwin';
    const baseline = select(input);
    expect(
      contextsFor(baseline, builder.resolution)[0].edges.leaf.locator,
    ).toBe(leaf.resolution);
    expect(contextsFor(baseline, builder.resolution)[0].peers).toEqual({
      unprovided: null,
    });
    expect(
      baseline.nodes[builder.resolution].metadata.peerDependenciesMeta,
    ).toEqual({
      unprovided: { optional: 'true' },
    });
    leaf.conditions = 'os=linux';
    expect(select(input)).not.toEqual(baseline);
  });

  it('retains different providers for a dependency shared by root and mobile', () => {
    const input = fixture();
    input.locks['repo@workspace:.'].dependencies.provider = 'npm:2.0.0';
    input.locks['provider@npm:2.0.0'] = { resolution: 'provider@npm:2.0.0' };
    const builder = input.locks['builder@npm:1.0.0'];
    builder.dependencies = { consumer: 'npm:1.0.0' };
    builder.peerDependencies = { provider: '*' };
    input.locks['runtime@npm:^1, runtime@npm:~1.0'].dependencies.consumer =
      'npm:1.0.0';
    const consumer = 'consumer@npm:1.0.0';
    input.locks[consumer] = {
      resolution: consumer,
      peerDependencies: { provider: '*' },
    };
    const graph = select(input);
    expect(contextsFor(graph, builder.resolution)[0].peers).toEqual({
      provider: 'provider@npm:2.0.0',
    });
    expect(contextsFor(graph, consumer)).toEqual(
      expect.arrayContaining([
        { edges: {}, peers: { provider: 'provider@npm:1.0.0' } },
        { edges: {}, peers: { provider: 'provider@npm:2.0.0' } },
      ]),
    );
    expect(contextsFor(graph, consumer)).toHaveLength(2);
    input.locks['provider@npm:2.0.0'].checksum = '10/changed';
    expect(select(input)).not.toEqual(graph);
  });

  it('uses the parent itself as a peer provider and falls back to its own dependencies', () => {
    const input = fixture();
    const builder = input.locks['builder@npm:1.0.0'];
    builder.dependencies = { consumer: 'npm:1.0.0' };
    const consumer = 'consumer@npm:1.0.0';
    input.locks[consumer] = {
      resolution: consumer,
      dependencies: { leaf: 'npm:^1' },
      peerDependencies: { builder: '*', leaf: '*' },
    };
    const graph = select(input);
    expect(contextsFor(graph, consumer)).toEqual([
      {
        peers: { builder: 'builder@npm:1.0.0' },
        edges: { leaf: { locator: 'leaf@npm:1.0.0', requested: 'npm:^1' } },
      },
    ]);
  });

  it('retains workspace peer bindings even when both selected versions are reachable', () => {
    const input = fixture();
    const root = 'repo@workspace:.';
    const mobile = 'mobile@workspace:apps/mobile';
    Object.assign(input.locks[root].dependencies, {
      provider: 'npm:1.0.0',
      leaf: 'npm:*',
    });
    input.locks['builder@npm:1.0.0'].peerDependencies = { provider: '*' };
    input.locks['provider@npm:1.0.0'].peerDependencies = { leaf: '*' };
    for (const [name, range] of [
      ['left', 'npm:^1'],
      ['right', 'npm:^2'],
    ]) {
      input.mobileManifest.dependencies[name] = '1.0.0';
      input.locks[mobile].dependencies[name] = 'npm:1.0.0';
      const resolution = `${name}@npm:1.0.0`;
      input.locks[resolution] = {
        resolution,
        dependencies: { provider: 'npm:1.0.0', leaf: range },
      };
    }
    const first = 'leaf@npm:^1';
    const second = 'leaf@npm:^2';
    const initial = {
      ...input.locks,
      [`${first}, leaf@npm:*`]: input.locks[first],
    };
    delete initial[first];
    const updated = {
      ...input.locks,
      [`${second}, leaf@npm:*`]: input.locks[second],
    };
    delete updated[second];
    const before = select({ ...input, locks: initial });
    const after = select({ ...input, locks: updated });

    expect(after.nodes).toEqual(before.nodes);
    expect(before.workspacePeerBindings[root].leaf.locator).toBe(
      'leaf@npm:1.0.0',
    );
    expect(after.workspacePeerBindings[root].leaf.locator).toBe(
      'leaf@npm:2.0.0',
    );
  });

  it('requires a named edge descriptor even when a matching locator exists', () => {
    const input = fixture();
    input.locks['builder@npm:1.0.0'].dependencies = { leaf: 'npm:1.0.0' };
    expect(() => select(input)).toThrow(
      'cannot resolve leaf@npm:1.0.0 from builder@npm:1.0.0',
    );
  });

  it('fails on an unresolved reachable dependency or a duplicate descriptor', () => {
    const input = fixture();
    delete input.locks['alias@npm:leaf@^1'];
    expect(() => select(input)).toThrow(
      'cannot resolve alias@npm:leaf@^1 from runtime@npm:1.0.0',
    );
    input.locks['runtime@npm:^1'] = { resolution: 'runtime@npm:9.0.0' };
    expect(() => select(input)).toThrow('duplicate descriptor runtime@npm:^1');
  });
});
