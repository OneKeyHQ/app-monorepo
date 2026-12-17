/* cspell:words COCOAPODS EMAS podspec podspecs */
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

jest.mock('child_process', () => ({
  ...jest.requireActual('child_process'),
  execFileSync: jest.fn(),
  spawnSync: jest.fn(),
}));

const yaml = require('yaml');

const devVendorConfig = require('../../dev-vendor.config');
const {
  assertIosProductionInfoPlistIsolated,
  getIosBuildSettings,
  getIosCompilationCacheSettings,
  getIosDevShellInfoPlistEntries,
  injectIosDevShellInfoPlist,
  packageIosSimulatorApp,
  withIosDerivedData,
} = require('../build-ios-dev-shell');
const { installIosPods, parseArgs } = require('../build-mobile-dev-shell');
const { refreshStaleIosPodspecs } = require('../install-ios-dev-shell-pods');
const {
  getNativeBuildEnvironment,
} = require('../mobile-dev-shell-build-utils');

describe('build-mobile-dev-shell', () => {
  const repoRoot = path.resolve(__dirname, '../../../..');

  beforeEach(() => {
    jest.resetAllMocks();
    execFileSync.mockImplementation(
      jest.requireActual('child_process').execFileSync,
    );
    spawnSync.mockReturnValue({ status: 0, stdout: '' });
  });

  describe('simulator DerivedData', () => {
    const iosDirectory = path.join(repoRoot, 'apps/mobile/ios');

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('keeps CI and same-volume builds in the worktree', async () => {
      const stat = jest.spyOn(fs, 'statSync');
      const build = jest.fn();
      await withIosDerivedData(build, { env: { CI: 'true' } });
      expect(stat).not.toHaveBeenCalled();
      stat.mockReturnValueOnce({ dev: 1 }).mockReturnValueOnce({ dev: 1 });
      await withIosDerivedData(build, { env: {} });
      expect(build).toHaveBeenCalledTimes(2);
      for (const [directory] of build.mock.calls) {
        expect(directory).toBe(path.join(iosDirectory, 'outputs'));
      }
    });

    it('isolates overlapping external builds and removes only their own output, even on failure', async () => {
      const buildRoot = fs.mkdtempSync(
        path.join(os.tmpdir(), 'onekey-derived-'),
      );
      const options = { buildRoot, env: {} };
      const stat = jest.spyOn(fs, 'statSync');
      const external = () =>
        stat.mockReturnValueOnce({ dev: 2 }).mockReturnValueOnce({ dev: 1 });
      try {
        external();
        await withIosDerivedData(async (outer) => {
          expect(path.dirname(outer)).toBe(path.join(buildRoot, 'DerivedData'));
          external();
          await expect(
            withIosDerivedData((inner) => {
              expect(inner).not.toBe(outer);
              fs.writeFileSync(path.join(inner, 'partial'), 'incomplete');
              fs.readFileSync(path.join(inner, 'missing.app'));
            }, options),
          ).rejects.toThrow('ENOENT');
          expect(fs.readdirSync(path.dirname(outer))).toEqual([
            path.basename(outer),
          ]);
        }, options);
        expect(fs.readdirSync(path.join(buildRoot, 'DerivedData'))).toEqual([]);
      } finally {
        fs.rmSync(buildRoot, { recursive: true, force: true });
      }
    });
  });

  describe('local iOS compiler cache', () => {
    it.each([{ CI: 'true' }, { ONEKEY_IOS_CAS: '0' }])(
      'leaves CI and opted-out builds unchanged (%p)',
      (env) => {
        expect(getIosCompilationCacheSettings(env)).toEqual([]);
        expect(spawnSync).not.toHaveBeenCalled();
      },
    );

    it.each(['Xcode 26.6', 'unknown'])(
      'skips unsupported versions (%s)',
      (stdout) => {
        spawnSync.mockReturnValueOnce({ status: 0, stdout });
        expect(getIosCompilationCacheSettings({})).toEqual([]);
      },
    );

    it.each([
      [
        {
          status: 1,
          stderr:
            'xcode-select: error: invalid active developer path (/private/example)',
        },
        'exit code 1, invalid active developer path',
      ],
      [{ status: null, signal: 'SIGTERM' }, 'signal SIGTERM'],
      [
        {
          status: null,
          error: Object.assign(new Error('PRIVATE_LAUNCH_DETAILS'), {
            code: 'ENOENT',
          }),
        },
        'launch error ENOENT',
      ],
      [{ status: 2, stderr: '   ' }, 'exit code 2'],
      [
        { status: 1, stderr: 'PRIVATE_ENV=value\n'.repeat(1000) },
        'exit code 1, unrecognized stderr',
      ],
    ])('reports a bounded Xcode probe failure (%#)', (result, details) => {
      spawnSync.mockReturnValueOnce(result);
      expect(() => getIosCompilationCacheSettings({})).toThrow(
        new Error(
          `[buildMobileDevShell] Command failed: xcodebuild -version (${details})`,
        ),
      );
    });

    it('shares only compiler outputs and maps sources above the iOS project', () => {
      spawnSync.mockReturnValue({
        status: 0,
        stdout: 'Xcode 27.2\nBuild version 27B52',
      });
      const settings = getIosCompilationCacheSettings({
        ONEKEY_IOS_CAS_DIR: '/Volumes/Build Cache/OneKey',
        ONEKEY_IOS_CAS_DIAGNOSTICS: '1',
      });
      expect(settings).toContain(
        'COMPILATION_CACHE_CAS_PATH=/Volumes/Build Cache/OneKey',
      );
      expect(settings).toContain('COMPILATION_CACHE_ENABLE_CACHING=YES');
      expect(settings).toContain(
        'COMPILATION_CACHE_ENABLE_DIAGNOSTIC_REMARKS=YES',
      );
      for (const compiler of ['SWIFT', 'CLANG']) {
        expect(settings).toContain(
          `${compiler}_ENABLE_PROJECT_PREFIX_MAPPING=YES`,
        );
        expect(settings).toContain(`${compiler}_ENABLE_PREFIX_MAPPING=YES`);
        expect(settings).toContain(
          `${compiler}_OTHER_PREFIX_MAPPINGS="${repoRoot}=/^onekey"`,
        );
      }
      expect(getIosCompilationCacheSettings({})).not.toContain(
        'COMPILATION_CACHE_ENABLE_DIAGNOSTIC_REMARKS=YES',
      );
    });
  });

  it.each([false, true])(
    'packages only the final signed simulator app (verification fails: %s)',
    (verificationFails) => {
      const directory = fs.mkdtempSync(
        path.join(os.tmpdir(), 'onekey-signed-package-test-'),
      );
      const appDirectory = path.join(directory, 'OneKeyWallet.app');
      const artifactPath = path.join(directory, 'shell.zip');
      fs.mkdirSync(appDirectory);
      fs.writeFileSync(
        path.join(appDirectory, 'Info.plist'),
        '<?xml version="1.0"?><plist/>',
      );
      let plistFinalized = false;
      spawnSync.mockImplementation((command, args) => {
        if (command === '/usr/bin/plutil' && args[0] === '-lint')
          plistFinalized = true;
        if (command === 'lipo') return { status: 0, stdout: 'arm64' };
        if (command === 'xcrun') {
          return {
            status: 0,
            stdout: 'sectname __entitlements\n  segname __TEXT\n',
          };
        }
        if (command === 'codesign') {
          expect(plistFinalized).toBe(true);
          expect(args).not.toContain('--entitlements');
          if (args.includes('--verify') && verificationFails)
            return { status: 1 };
        }
        return { status: 0 };
      });
      try {
        const pack = () =>
          packageIosSimulatorApp({
            appDirectory,
            artifactPath,
            nativeContractKey: 'a'.repeat(64),
          });
        if (verificationFails) {
          expect(pack).toThrow('Command failed: codesign');
          expect(
            spawnSync.mock.calls.some(([command]) => command === 'ditto'),
          ).toBe(false);
        } else {
          pack();
          expect(spawnSync.mock.calls.at(-1)).toEqual([
            'ditto',
            [
              '-c',
              '-k',
              '--sequesterRsrc',
              '--keepParent',
              appDirectory,
              artifactPath,
            ],
            expect.any(Object),
          ]);
          expect(spawnSync).toHaveBeenCalledWith(
            'codesign',
            ['--verify', '--deep', '--strict', appDirectory],
            expect.any(Object),
          );
        }
      } finally {
        fs.rmSync(directory, { force: true, recursive: true });
      }
    },
  );

  it('refreshes obsolete external podspec caches without changing dependency locks', () => {
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'onekey-podspec-test-'),
    );
    const specs = path.join(directory, 'Pods/Local Podspecs');
    fs.mkdirSync(specs, { recursive: true });
    const lock = `EXTERNAL SOURCES:
  hermes-engine:
    :podspec: ../../../node_modules/hermes-engine.podspec
  ReactNativeDependencies:
    :podspec: ../../../node_modules/ReactNativeDependencies.podspec
  LocalModule:
    :path: ../../../node_modules/local-module
SPEC CHECKSUMS:
  hermes-engine: current-hermes
  ReactNativeDependencies: current-dependencies
  LocalModule: current-local
`;
    fs.writeFileSync(path.join(directory, 'Podfile.lock'), lock);
    fs.writeFileSync(
      path.join(directory, 'Pods/Manifest.lock'),
      lock.replace('current-hermes', 'old-hermes'),
    );
    for (const name of [
      'hermes-engine',
      'ReactNativeDependencies',
      'LocalModule',
    ]) {
      fs.writeFileSync(path.join(specs, `${name}.podspec.json`), '{}');
    }
    try {
      refreshStaleIosPodspecs(directory);
      expect(
        fs.existsSync(path.join(specs, 'hermes-engine.podspec.json')),
      ).toBe(false);
      expect(
        fs.existsSync(path.join(specs, 'ReactNativeDependencies.podspec.json')),
      ).toBe(true);
      expect(fs.existsSync(path.join(specs, 'LocalModule.podspec.json'))).toBe(
        true,
      );
      expect(
        fs.readFileSync(path.join(directory, 'Podfile.lock'), 'utf8'),
      ).toBe(lock);
    } finally {
      fs.rmSync(directory, { force: true, recursive: true });
    }
  });

  it('parses one platform build without combining native targets', () => {
    expect(
      parseArgs([
        'build',
        '--platform',
        'ios',
        '--output',
        '/tmp/onekey-shell',
        '--result',
        '/tmp/onekey-shell-result.json',
        '--skip-pods',
      ]),
    ).toEqual({
      outputDirectory: '/tmp/onekey-shell',
      platform: 'ios',
      refreshGradleDependencies: false,
      resultPath: '/tmp/onekey-shell-result.json',
      skipPods: true,
    });
  });

  it('accepts a Gradle dependency refresh only for Android retries', () => {
    const retry = '--refresh-gradle-dependencies';
    expect(parseArgs(['build', '--platform', 'android', retry])).toMatchObject({
      platform: 'android',
      refreshGradleDependencies: true,
    });
    expect(() => parseArgs(['build', '--platform', 'ios', retry])).toThrow(
      '--refresh-gradle-dependencies requires --platform android',
    );
  });

  it('rejects a combined or unsupported platform', () => {
    expect(() => parseArgs(['build', '--platform', 'all'])).toThrow(
      '--platform must be android or ios',
    );
  });

  it('keeps dev shell builds neutral to caller native feature flags', () => {
    expect(
      getNativeBuildEnvironment({
        ANDROID_CHANNEL: 'googleplay',
        NODE_ENV: 'test',
        ONEKEY_DEV_BG_HMR: 'true',
        ONEKEY_DEV_VENDOR: 'true',
        ONEKEY_STARTUP_PROFILE: 'true',
      }),
    ).toEqual({
      ANDROID_CHANNEL: 'direct',
      ENABLE_NATIVE_BACKGROUND_THREAD: 'true',
      NODE_ENV: 'production',
      ONEKEY_DEV_BG_HMR: 'false',
      ONEKEY_DEV_SHELL: 'true',
      ONEKEY_DEV_VENDOR: 'false',
      ONEKEY_STARTUP_PROFILE: 'false',
      SENTRY_DISABLE_AUTO_UPLOAD: 'true',
    });
  });

  it('injects the iOS contract only into the built app Info.plist', () => {
    const temporaryDirectory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'onekey-ios-dev-shell-info-test-'),
    );
    try {
      const infoPlistPath = path.join(temporaryDirectory, 'Info.plist');
      fs.writeFileSync(infoPlistPath, '<?xml version="1.0"?><plist/>');
      const productionInfo = fs.readFileSync(
        path.join(repoRoot, 'apps/mobile/ios/OneKeyWallet/Info.plist'),
        'utf8',
      );
      const serviceExtensionInfo = fs.readFileSync(
        path.join(repoRoot, 'apps/mobile/ios/ServiceExtension/Info.plist'),
        'utf8',
      );

      assertIosProductionInfoPlistIsolated();
      const keys = [
        'ONEKEY_DEV_BG_HMR',
        'ONEKEY_DEV_VENDOR_SCHEMA_VERSION',
        'ONEKEY_DEV_VENDOR_STRATEGY_VERSION',
        'ONEKEY_NATIVE_CONTRACT_KEY',
      ];
      for (const key of keys) {
        expect(productionInfo).not.toContain(`<key>${key}</key>`);
      }
      expect(serviceExtensionInfo).toContain('<key>NSExtension</key>');
      expect(getIosBuildSettings()).toEqual([
        'SWIFT_ACTIVE_COMPILATION_CONDITIONS=$(inherited) DEBUG ONEKEY_DEV_SHELL',
        'CODE_SIGNING_ALLOWED=YES',
        'CODE_SIGN_IDENTITY=-',
      ]);
      expect(getIosDevShellInfoPlistEntries('a'.repeat(64))).toEqual([
        ['ONEKEY_DEV_BG_HMR', 'bool', 'false'],
        [
          'ONEKEY_DEV_VENDOR_SCHEMA_VERSION',
          'integer',
          String(devVendorConfig.SCHEMA_VERSION),
        ],
        [
          'ONEKEY_DEV_VENDOR_STRATEGY_VERSION',
          'integer',
          String(devVendorConfig.STRATEGY_VERSION),
        ],
        ['ONEKEY_NATIVE_CONTRACT_KEY', 'string', 'a'.repeat(64)],
      ]);

      injectIosDevShellInfoPlist({
        appDirectory: temporaryDirectory,
        nativeContractKey: 'a'.repeat(64),
      });
      expect(spawnSync).toHaveBeenCalledTimes(5);
      for (const call of spawnSync.mock.calls) {
        expect(call[1].at(-1)).toBe(infoPlistPath);
        expect(call[1].join(' ')).not.toContain('ServiceExtension');
      }
      expect(spawnSync).toHaveBeenLastCalledWith(
        '/usr/bin/plutil',
        ['-lint', infoPlistPath],
        expect.objectContaining({ stdio: 'inherit' }),
      );
      expect(() =>
        getIosDevShellInfoPlistEntries('<invalid-native-contract-key>'),
      ).toThrow('Invalid iOS native contract key');
    } finally {
      fs.rmSync(temporaryDirectory, { force: true, recursive: true });
    }
  });

  describe.each([
    ['android', 'android', 'arm64-v8a', 'apk'],
    ['ios', 'ios-simulator', 'arm64', 'zip'],
  ])(
    '%s dev shell queue',
    (platform, resourcePlatform, architecture, extension) => {
      const {
        resolveForCI,
      } = require('../../../../.github/scripts/resolve-mobile-dev-shell');
      const ref = 'refs/heads/x';
      const olderSha = '1'.repeat(40);
      const newerSha = '2'.repeat(40);
      const olderKey = 'a'.repeat(64);
      const newerKey = 'b'.repeat(64);
      const tagPrefix = `mobile-dev-shell-input-v3-${resourcePlatform}-${architecture}-`;
      const olderTag = tagPrefix + olderKey;
      const newerTag = tagPrefix + newerKey;
      const compatibility = {
        platform,
        resourcePlatform,
        architecture,
        artifactFile: `OneKeyWallet-DevShell-${resourcePlatform}-${architecture}.${extension}`,
        exactTag: newerTag,
        shellInputKey: newerKey,
        compatibilityTag: `mobile-dev-shell-contract-v3-${resourcePlatform}-${architecture}-${olderKey}`,
      };
      let workflow;
      let build;

      beforeAll(() => {
        workflow = yaml.parse(
          fs.readFileSync(
            path.join(
              repoRoot,
              '.github/workflows',
              `mobile-dev-shell-${resourcePlatform}.yml`,
            ),
            'utf8',
          ),
        );
        build = workflow.jobs[`build-${resourcePlatform}-dev-shell`];
      });

      const workflowGroup = (tag, sha) =>
        workflow.concurrency.group
          .replace(`\${{ github.ref }}`, ref)
          .replace(`\${{ inputs.resolved_tag || github.sha }}`, tag || sha);

      const recheck = (resolved, lookup) =>
        resolveForCI({
          platform,
          expectedTag: resolved.tag,
          compatibilityJson: JSON.stringify(resolved.compatibility),
          lookup,
        });

      // Actions keeps one active and one pending run in a default concurrency group.
      const scheduledTags = (tags) => {
        const groups = new Map([
          [workflowGroup(olderTag, olderSha), { running: null, pending: null }],
        ]);
        for (const tag of tags) {
          const group = workflowGroup(tag, newerSha);
          const queue = groups.get(group);
          if (queue) {
            queue.pending = tag;
          } else {
            groups.set(group, { running: tag, pending: null });
          }
        }
        return [...groups.values()].flatMap(({ running, pending }) =>
          [running, pending].filter(Boolean),
        );
      };

      it.each([
        ['commit order', [olderTag, newerTag]],
        ['reverse order', [newerTag, olderTag]],
      ])(
        'retains both exact tags in %s with an active build',
        (_order, tags) => {
          expect(scheduledTags(tags).toSorted()).toEqual([olderTag, newerTag]);
        },
      );

      it('coalesces repeated requests for the same exact tag', () => {
        expect(scheduledTags([olderTag, olderTag, newerTag])).toEqual([
          olderTag,
          newerTag,
        ]);
      });

      it('queues manual requests by SHA and both entry points by compatibility during builds', async () => {
        expect(workflowGroup('', olderSha)).not.toBe(
          workflowGroup('', newerSha),
        );
        expect(workflowGroup('', newerSha)).not.toBe(
          workflowGroup(newerTag, newerSha),
        );

        const published = new Set();
        const lookup = async ({ compatibility: { exactTag } }) => ({
          exists: published.has(exactTag),
          tag: exactTag,
        });
        const automatic = await resolveForCI({
          platform,
          expectedTag: newerTag,
          compatibilityJson: JSON.stringify(compatibility),
          lookup,
        });
        const manual = await resolveForCI({
          platform,
          computeCompatibility: () => compatibility,
          lookup,
        });
        expect(automatic.exists).toBe(false);
        expect(manual.exists).toBe(false);

        const buildGroup = (resolved) =>
          build.concurrency.group
            .replace(`\${{ github.ref }}`, ref)
            .replace(
              `\${{ fromJSON(needs.resolve.outputs.compatibility).compatibilityTag }}`,
              resolved.compatibility.compatibilityTag,
            );
        const group = buildGroup(automatic);
        expect(group).toBe(buildGroup(manual));
        expect(group).toBe(
          buildGroup({
            tag: olderTag,
            compatibility: {
              ...compatibility,
              exactTag: olderTag,
              shellInputKey: olderKey,
            },
          }),
        );
        expect(group).not.toBe(workflowGroup(newerTag, newerSha));
        expect(build.concurrency.queue).toBe('max');
        expect(build.concurrency['cancel-in-progress']).toBe(false);

        expect((await recheck(automatic, lookup)).exists).toBe(false);
        published.add(automatic.tag);
        expect((await recheck(manual, lookup)).exists).toBe(true);
      });

      it('fails the build recheck on a registry error', async () => {
        await expect(
          recheck({ tag: newerTag, compatibility }, () =>
            Promise.reject(new Error('registry unavailable')),
          ),
        ).rejects.toThrow('registry unavailable');
      });
    },
  );

  it('keeps publishing restricted to x while allowing direct branch dispatch', () => {
    const dispatchSource = fs.readFileSync(
      path.join(repoRoot, '.github/workflows/dev-artifacts-dispatch.yml'),
      'utf8',
    );
    const dispatchConfig = yaml.parse(dispatchSource);
    const {
      TARGET_PATHS,
    } = require('../../../../.github/scripts/detect-dev-artifacts');
    expect(dispatchSource).toContain('push:\n    branches:\n      - x');
    expect(dispatchConfig.on.push.paths).toBeUndefined();
    const dispatchSteps = dispatchConfig.jobs.detect.steps;
    for (const platform of ['android', 'ios']) {
      expect(dispatchSteps.findIndex(({ id }) => id === platform)).toBeLessThan(
        dispatchSteps.findIndex(({ id }) => id === 'oras'),
      );
      const workflow = platform === 'android' ? 'android' : 'ios-simulator';
      expect(dispatchConfig.jobs[`mobile-dev-shell-${workflow}`].if).toBe(
        `always() && !cancelled() && needs.detect.outputs.run_${platform} == 'true'`,
      );
    }

    for (const [platform, workflow, targetKey] of [
      ['android', 'mobile-dev-shell-android.yml', 'androidDevShell'],
      ['ios-simulator', 'mobile-dev-shell-ios-simulator.yml', 'iosDevShell'],
    ]) {
      const source = fs.readFileSync(
        path.join(repoRoot, '.github/workflows', workflow),
        'utf8',
      );
      const targetPaths = TARGET_PATHS[targetKey];
      const workflowConfig = yaml.parse(source);
      expect(workflowConfig.concurrency.group).toBe(
        `mobile-dev-shell-${platform}-${'$'}{{ github.ref }}-${'$'}{{ inputs.resolved_tag || github.sha }}`,
      );
      expect(dispatchSource).not.toContain(
        `group: mobile-dev-shell-${platform}-${'$'}{{ github.ref }}`,
      );
      expect(source).toContain('workflow_call:');
      expect(workflowConfig.concurrency['cancel-in-progress']).toBe(false);
      const resolveSteps = workflowConfig.jobs.resolve.steps;
      expect(resolveSteps.find(({ id }) => id === 'dependencies').if).toBe(
        "inputs.resolved_compatibility == ''",
      );
      expect(resolveSteps.find(({ id }) => id === 'shell').env).toEqual({
        EXPECTED_SHELL_TAG: `${'$'}{{ inputs.resolved_tag }}`,
        SHELL_COMPATIBILITY: `${'$'}{{ inputs.resolved_compatibility }}`,
      });
      expect(
        Object.values(workflowConfig.jobs).find(
          (job) => job.needs === 'resolve',
        ).if,
      ).toBe("needs.resolve.outputs.exists == 'false'");
      expect(targetPaths).toContain('apps/mobile/package.json');
      expect(targetPaths).toContain('apps/mobile/dev-vendor.config.js');
      expect(targetPaths).toContain('apps/mobile/native/mmkv/**');
      expect(targetPaths).toContain('development/onekey-icons/**');
      expect(targetPaths).toContain(
        'development/scripts/prepare-mmkv-source.js',
      );
      expect(targetPaths).toContain('packages/components/svg/**');
      expect(targetPaths).not.toContain('apps/web-embed/**');
      expect(targetPaths).not.toContain('packages/kit/**');
      expect(source).toContain("ONEKEY_FONTS_FORCE_FALLBACK: '1'");
      expect(targetPaths).toContain('patches/**');
      expect(targetPaths).toContain('yarn.lock');
      expect(source).not.toContain('workflow_run:');
      expect(targetPaths).toContain(
        platform === 'android'
          ? 'apps/mobile/android/**'
          : 'apps/mobile/ios/**',
      );
      expect(source).toContain("github.ref != 'refs/heads/x'");
      expect(source).toContain("github.event_name != 'workflow_dispatch'");
      expect(source).toContain(
        `- name: Publish ${platform === 'android' ? 'Android' : 'iOS Simulator'} dev shell to GHCR\n        if: ${'$'}{{ steps.shell.outputs.exists == 'false' && github.ref == 'refs/heads/x' }}`,
      );
      expect(source).toContain(
        `exact_tag: ${'$'}{{ needs.resolve.outputs.tag }}`,
      );
      expect(source).toContain('--expected-exact-tag "$EXPECTED_EXACT_TAG"');
      expect(source).toContain(
        `compatibility_tag: ${'$'}{{ steps.artifact.outputs.compatibility_tag }}`,
      );
      if (platform === 'ios-simulator') {
        expect(source).toContain(
          "installIosPods(path.resolve('apps/mobile/ios'), '1.17.0');",
        );
        const failFastIndex = source.indexOf(
          '- name: Verify iOS shell inputs unchanged after pod install',
        );
        const buildStepIndex = source.indexOf(
          '- name: Build and verify signed arm64 Simulator app',
        );
        expect(failFastIndex).toBeGreaterThan(-1);
        expect(failFastIndex).toBeLessThan(buildStepIndex);
      }

      const matchesPatterns = (patterns, filePath) =>
        patterns.some((pattern) => {
          const escaped = pattern
            .replace(/[.+^${}()|[\]\\]/gu, '\\$&')
            .replaceAll('**', '::DOUBLE_STAR::')
            .replaceAll('*', '[^/]*')
            .replaceAll('::DOUBLE_STAR::', '.*');
          return new RegExp(`^${escaped}$`, 'u').test(filePath);
        });
      const devVendorPlatform = platform === 'android' ? 'android' : 'ios';
      const requiredRuntimeScripts = [
        'apps/mobile/plugins/moduleIdRegistry.js',
        'apps/mobile/scripts/dev-cache-paths.js',
        'apps/mobile/scripts/metro-dev-prebundle.js',
        'apps/mobile/scripts/mobile-dev-shell-resource.js',
        'apps/mobile/scripts/native-dev-shell.js',
        'apps/mobile/scripts/oci-concurrent-download.js',
        'development/scripts/copy-injected.js',
        'development/scripts/font-file-utils.js',
        'development/scripts/fonts-sync.js',
        'development/scripts/postinstall.js',
      ];
      const allExpectedInputs = [
        ...new Set([
          ...devVendorConfig.shellInputFiles.shared,
          ...devVendorConfig.shellInputFiles[devVendorPlatform],
          ...devVendorConfig.shellInputDirectories.shared.map(
            (directoryPath) => `${directoryPath}/probe.txt`,
          ),
          ...devVendorConfig.shellInputDirectories[devVendorPlatform].map(
            (directoryPath) => `${directoryPath}/probe.txt`,
          ),
          ...devVendorConfig.nativeContractFiles.shared,
          ...devVendorConfig.nativeContractFiles[devVendorPlatform],
          ...devVendorConfig.nativeContractDirectories.shared.map(
            (directoryPath) => `${directoryPath}/probe.txt`,
          ),
          ...devVendorConfig.nativeContractDirectories[devVendorPlatform].map(
            (directoryPath) => `${directoryPath}/probe.txt`,
          ),
          ...requiredRuntimeScripts,
        ]),
      ];
      const uncoveredTargetInputs = allExpectedInputs.filter(
        (filePath) => !matchesPatterns(targetPaths, filePath),
      );
      expect(uncoveredTargetInputs).toEqual([]);
    }

    const action = fs.readFileSync(
      path.join(
        repoRoot,
        '.github/actions/publish-mobile-dev-shell/action.yml',
      ),
      'utf8',
    );
    expect(
      action.indexOf('artifact_manifest="$(oras manifest fetch'),
    ).toBeLessThan(action.indexOf('exact_manifest="$(oras manifest fetch'));
    expect(
      action.indexOf('exact_manifest="$(oras manifest fetch'),
    ).toBeLessThan(
      action.indexOf('compatibility_manifest="$(oras manifest fetch'),
    );
    expect(action).toContain('push_shell_manifest "$artifact_reference"');
    expect(action).toContain('oras tag "$artifact_reference" "$EXACT_TAG"');
    expect(action).toContain(
      'oras tag "$artifact_reference" "$COMPATIBILITY_TAG"',
    );
    expect(action).not.toContain('push_shell_manifest "$exact_reference"');
  });

  it('resolves public specs from trunk without restoring a full Git index', () => {
    const ios = path.join(repoRoot, 'apps/mobile/ios');
    const podfile = fs.readFileSync(path.join(ios, 'Podfile'), 'utf8');
    const lock = yaml.parse(
      fs.readFileSync(path.join(ios, 'Podfile.lock'), 'utf8'),
    );
    expect(podfile.match(/^source .+$/gmu)).toEqual([
      "source 'https://cdn.cocoapods.org/'",
    ]);
    expect(Object.keys(lock['SPEC REPOS'])).toEqual(['trunk']);
    const sdk = lock['CHECKOUT OPTIONS'].EMASCurl;
    expect(sdk[':commit']).toMatch(/^[a-f0-9]{40}$/u);
    expect(lock['EXTERNAL SOURCES'].EMASCurl).toEqual(sdk);
    const workflow = fs.readFileSync(
      path.join(
        repoRoot,
        '.github/workflows/mobile-dev-shell-ios-simulator.yml',
      ),
      'utf8',
    );
    expect(workflow).toContain('path: ~/.cocoapods/repos/trunk');
    expect(workflow).not.toContain('path: ~/.cocoapods/repos\n');
  });

  describe('installIosPods', () => {
    const checksumChange =
      '[!] There were changes to the lockfile in deployment mode:\nSPEC CHECKSUMS:\n  AppAuth:\n    New Lockfile: new\n    Old Lockfile: old\n';
    let directory;
    let repairLocks;
    let privacyFile;
    let projectFile;

    beforeEach(() => {
      directory = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-pods-test-'));
      const home = path.join(directory, 'home');
      jest.spyOn(os, 'homedir').mockReturnValue(home);
      repairLocks = path.join(
        home,
        'Library/Caches/OneKey/cocoapods-repair-locks',
      );
      projectFile = path.join(
        directory,
        'OneKeyWallet.xcodeproj/project.pbxproj',
      );
      privacyFile = path.join(directory, 'PrivacyInfo.xcprivacy');
      fs.mkdirSync(path.dirname(projectFile));
      fs.writeFileSync(projectFile, '{ setting = original; }');
      fs.writeFileSync(
        privacyFile,
        '<plist><dict><key>a</key><true/></dict></plist>',
      );
      fs.writeFileSync(
        path.join(directory, 'Podfile.lock'),
        `SPEC REPOS:
  trunk:
    - AppAuth
PODS:
  - AppAuth/Core (2.0.0)
EXTERNAL SOURCES:
  AesCrypto:
    :path: "../../../node_modules/react-native-aes-crypto"
SPEC CHECKSUMS:
  AesCrypto: current-local
  AppAuth: current-remote
`,
      );
      jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
      jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
      jest.spyOn(console, 'log').mockImplementation(() => undefined);
    });

    afterEach(() => {
      jest.restoreAllMocks();
      fs.rmSync(directory, { recursive: true, force: true });
    });

    const podArgs = () => spawnSync.mock.calls.map(([, args]) => args);

    function writeTrunkSpec(
      contents = '{"name":',
      repo = 'custom repo directory',
    ) {
      const trunk = path.join(directory, repo, 'trunk');
      const spec = path.join(
        trunk,
        'Specs/b/b/9/AppAuth/2.0.0/AppAuth.podspec.json',
      );
      fs.mkdirSync(path.dirname(spec), { recursive: true });
      fs.writeFileSync(
        path.join(trunk, 'CocoaPods-version.yml'),
        'prefix_lengths: ["1", "1", "1"]\n',
      );
      fs.writeFileSync(spec, contents);
      fs.writeFileSync(`${spec}.etag`, 'old validator');
      return { trunk, spec };
    }

    const parseFailure = (spec) => ({
      status: 1,
      stderr: `JSON::ParserError - Failed to parse JSON at file: '${spec}'.\n\nunexpected end of input`,
    });
    const repoList = (trunk) => ({
      status: 0,
      stdout: `\ntrunk\n- Type: CDN\n- URL:  https://cdn.cocoapods.org/\n- Path: ${trunk}\n\n1 repo\n`,
    });

    it('guards descriptor-relative repair against cache entry changes', () => {
      const result = execFileSync(
        '/usr/bin/python3',
        [
          '-I',
          '-S',
          '-B',
          path.join(__dirname, 'repair-ios-trunk-spec-test.py'),
        ],
        { encoding: 'utf8', stdio: 'pipe' },
      );
      expect(result).toBe('');
    });

    it.each([
      { retryFails: false, mode: 0o750 },
      { retryFails: true, mode: 0o770 },
    ])(
      'redownloads only the corrupted trunk spec and preserves directory permissions (retry fails: $retryFails)',
      async ({ retryFails, mode }) => {
        const { spec, trunk } = writeTrunkSpec();
        const versionDirectory = path.dirname(spec);
        fs.chmodSync(versionDirectory, mode);
        const lockPath = path.join(directory, 'Podfile.lock');
        const lock = fs.readFileSync(lockPath);
        const unrelated = path.join(
          path.dirname(spec),
          'unrelated.podspec.json',
        );
        fs.writeFileSync(unrelated, '{"name":"unrelated"}');
        spawnSync
          .mockReturnValueOnce(parseFailure(spec))
          .mockReturnValueOnce(repoList(trunk))
          .mockImplementationOnce(() => {
            expect(fs.statSync(versionDirectory).mode & 0o777).toBe(mode);
            expect(fs.existsSync(spec)).toBe(false);
            expect(fs.existsSync(`${spec}.etag`)).toBe(false);
            fs.writeFileSync(
              spec,
              retryFails ? '{"name":' : '{"name":"AppAuth"}',
            );
            fs.writeFileSync(`${spec}.etag`, 'current validator');
            return retryFails ? parseFailure(spec) : { status: 0 };
          });

        const installation = installIosPods(directory, '1.17.0');
        if (retryFails) {
          await expect(installation).rejects.toThrow(
            'Command failed: pod install',
          );
        } else {
          await installation;
        }
        expect(podArgs()).toEqual([
          ['_1.17.0_', 'install', '--deployment'],
          ['_1.17.0_', 'repo', 'list', '--no-ansi'],
          ['_1.17.0_', 'install', '--deployment'],
        ]);
        expect(fs.readFileSync(lockPath)).toEqual(lock);
        expect(fs.readFileSync(unrelated, 'utf8')).toBe('{"name":"unrelated"}');
        expect(fs.readFileSync(`${spec}.etag`, 'utf8')).toBe(
          'current validator',
        );
        expect(fs.statSync(versionDirectory).mode & 0o777).toBe(mode);
        expect(fs.readdirSync(versionDirectory).toSorted()).toEqual([
          'AppAuth.podspec.json',
          'AppAuth.podspec.json.etag',
          'unrelated.podspec.json',
        ]);
        expect(fs.statSync(repairLocks).mode & 0o777).toBe(0o700);
        expect(fs.readdirSync(repairLocks)).toEqual([]);
      },
    );

    it('shares one lock across overlapping worktrees using aliases for the same trunk', async () => {
      const { spec, trunk } = writeTrunkSpec();
      const versionDirectory = path.dirname(spec);
      fs.chmodSync(versionDirectory, 0o770);
      const otherWorktree = path.join(directory, 'other-worktree');
      fs.mkdirSync(otherWorktree);
      fs.copyFileSync(
        path.join(directory, 'Podfile.lock'),
        path.join(otherWorktree, 'Podfile.lock'),
      );
      const alias = path.join(directory, 'repo-alias');
      fs.symlinkSync(path.dirname(trunk), alias);
      const aliasTrunk = path.join(alias, 'trunk');
      const retryLocks = [];
      let installs = 0;
      let downloads = 0;
      spawnSync.mockImplementation((command, args, { cwd }) => {
        expect(command).toBe('pod');
        const activeTrunk = cwd === otherWorktree ? aliasTrunk : trunk;
        if (args[0] === 'repo') return repoList(activeTrunk);
        expect(args).toEqual(['install', '--deployment']);
        installs += 1;
        if (installs <= 2) {
          return parseFailure(
            path.join(activeTrunk, path.relative(trunk, spec)),
          );
        }
        expect(fs.statSync(versionDirectory).mode & 0o777).toBe(0o770);
        const locks = fs.readdirSync(repairLocks);
        expect(locks).toHaveLength(1);
        retryLocks.push(locks[0]);
        if (!fs.existsSync(spec)) {
          downloads += 1;
          fs.writeFileSync(spec, '{"name":"AppAuth"}');
          fs.writeFileSync(`${spec}.etag`, 'new validator');
        }
        expect(fs.readFileSync(spec, 'utf8')).toBe('{"name":"AppAuth"}');
        expect(fs.readFileSync(`${spec}.etag`, 'utf8')).toBe('new validator');
        return { status: 0 };
      });
      await Promise.all([
        installIosPods(directory),
        installIosPods(otherWorktree),
      ]);
      expect(installs).toBe(4);
      expect(downloads).toBe(1);
      expect(retryLocks[0]).toBe(retryLocks[1]);
      expect(fs.statSync(versionDirectory).mode & 0o777).toBe(0o770);
      expect(fs.readdirSync(repairLocks)).toEqual([]);
    });

    it('uses separate repair locks for specs at different paths', async () => {
      const readRepairLock = async (repo) => {
        const { spec, trunk } = writeTrunkSpec(undefined, repo);
        let activeLock;
        spawnSync
          .mockReturnValueOnce(parseFailure(spec))
          .mockReturnValueOnce(repoList(trunk))
          .mockImplementationOnce(() => {
            const locks = fs.readdirSync(repairLocks);
            expect(locks).toHaveLength(1);
            [activeLock] = locks;
            return { status: 0 };
          });
        await installIosPods(directory);
        expect(fs.readdirSync(repairLocks)).toEqual([]);
        return activeLock;
      };
      const firstLock = await readRepairLock('first repo');
      expect(await readRepairLock('second repo')).not.toBe(firstLock);
    });

    it.each([
      { refreshedDuringLookup: true, retryFails: false },
      { refreshedDuringLookup: false, retryFails: false },
      { refreshedDuringLookup: false, retryFails: true },
    ])(
      'reuses valid trunk cache (refreshed during repo lookup: $refreshedDuringLookup, retry fails: $retryFails)',
      async ({ refreshedDuringLookup, retryFails }) => {
        const validSpec = '{"name":"AppAuth"}';
        const { spec, trunk } = writeTrunkSpec(
          refreshedDuringLookup ? undefined : validSpec,
        );
        const validator = refreshedDuringLookup
          ? 'new validator'
          : 'old validator';
        const lockPath = path.join(directory, 'Podfile.lock');
        const lock = fs.readFileSync(lockPath);
        spawnSync
          .mockReturnValueOnce(parseFailure(spec))
          .mockImplementationOnce(() => {
            if (refreshedDuringLookup) {
              fs.writeFileSync(spec, validSpec);
              fs.writeFileSync(`${spec}.etag`, validator);
            }
            return repoList(trunk);
          })
          .mockImplementationOnce(() => {
            expect(fs.readFileSync(spec, 'utf8')).toBe(validSpec);
            expect(fs.readFileSync(`${spec}.etag`, 'utf8')).toBe(validator);
            return retryFails
              ? { status: 1, stderr: checksumChange }
              : { status: 0 };
          });

        const installation = installIosPods(directory, '1.17.0');
        if (retryFails) {
          await expect(installation).rejects.toThrow(
            'Command failed: pod install',
          );
        } else {
          await installation;
        }
        expect(podArgs()).toEqual([
          ['_1.17.0_', 'install', '--deployment'],
          ['_1.17.0_', 'repo', 'list', '--no-ansi'],
          ['_1.17.0_', 'install', '--deployment'],
        ]);
        expect(fs.readFileSync(spec, 'utf8')).toBe(validSpec);
        expect(fs.readFileSync(`${spec}.etag`, 'utf8')).toBe(validator);
        expect(fs.readFileSync(lockPath)).toEqual(lock);
      },
    );

    it('preserves a trunk spec and ETag in a version directory owned by another user', async () => {
      const { spec, trunk } = writeTrunkSpec();
      execFileSync
        .mockImplementationOnce(
          jest.requireActual('child_process').execFileSync,
        )
        .mockReturnValueOnce('"foreign-owner"');
      spawnSync
        .mockReturnValueOnce(parseFailure(spec))
        .mockReturnValueOnce(repoList(trunk));
      await expect(installIosPods(directory)).rejects.toThrow(
        'owned by another user',
      );
      expect(podArgs()).toEqual([
        ['install', '--deployment'],
        ['repo', 'list', '--no-ansi'],
      ]);
      expect(fs.readFileSync(spec, 'utf8')).toBe('{"name":');
      expect(fs.readFileSync(`${spec}.etag`, 'utf8')).toBe('old validator');
      expect(fs.readdirSync(repairLocks)).toEqual([]);
    });

    it('preserves cache entries when descriptor-relative repair is unavailable', async () => {
      const { spec, trunk } = writeTrunkSpec();
      spawnSync
        .mockReturnValueOnce(parseFailure(spec))
        .mockReturnValueOnce(repoList(trunk));
      execFileSync
        .mockImplementationOnce(
          jest.requireActual('child_process').execFileSync,
        )
        .mockImplementationOnce(() =>
          jest
            .requireActual('child_process')
            .execFileSync(path.join(directory, 'missing-python3')),
        );

      await expect(installIosPods(directory)).rejects.toThrow(
        'Command failed: pod install',
      );
      expect(podArgs()).toEqual([
        ['install', '--deployment'],
        ['repo', 'list', '--no-ansi'],
      ]);
      expect(fs.readFileSync(spec, 'utf8')).toBe('{"name":');
      expect(fs.readFileSync(`${spec}.etag`, 'utf8')).toBe('old validator');
      expect(fs.readdirSync(repairLocks)).toEqual([]);
    });

    it.each([
      'outside trunk',
      'different version',
      'spec symlink',
      'etag symlink',
      'ancestor symlink',
      'non-trunk repo',
      'local spec',
      'non-deployment',
    ])(
      'preserves cache files when the parse failure involves %s',
      async (scenario) => {
        const content = '{"name":';
        const { spec, trunk } = writeTrunkSpec(content);
        const lockPath = path.join(directory, 'Podfile.lock');
        const outside = path.join(directory, 'AppAuth.podspec.json');
        fs.writeFileSync(outside, 'outside cache');
        let reportedPath = spec;
        if (scenario === 'outside trunk' || scenario === 'different version') {
          reportedPath =
            scenario === 'outside trunk'
              ? path.join(directory, 'AppAuth/2.0.0/AppAuth.podspec.json')
              : spec.replace('/2.0.0/', '/1.7.6/');
          fs.mkdirSync(path.dirname(reportedPath), { recursive: true });
          fs.writeFileSync(reportedPath, 'unrelated invalid JSON');
        }
        if (scenario === 'spec symlink' || scenario === 'etag symlink') {
          const link = scenario === 'spec symlink' ? spec : `${spec}.etag`;
          fs.unlinkSync(link);
          fs.symlinkSync(outside, link);
        }
        if (scenario === 'ancestor symlink') {
          const parent = path.dirname(spec);
          const target = path.join(directory, 'linked-spec-version');
          fs.renameSync(parent, target);
          fs.symlinkSync(target, parent);
        }
        if (scenario === 'local spec' || scenario === 'non-trunk repo') {
          const lock = fs.readFileSync(lockPath, 'utf8');
          fs.writeFileSync(
            lockPath,
            scenario === 'local spec'
              ? lock.replace(
                  'EXTERNAL SOURCES:',
                  'EXTERNAL SOURCES:\n  AppAuth:\n    :path: ./AppAuth',
                )
              : lock.replace('  trunk:', '  private:'),
          );
        }
        const deployment = scenario !== 'non-deployment';
        spawnSync
          .mockReturnValueOnce(parseFailure(reportedPath))
          .mockReturnValueOnce(repoList(trunk));
        await expect(
          installIosPods(directory, undefined, { deployment }),
        ).rejects.toThrow('Command failed: pod install');
        const expectedArgs = [
          deployment ? ['install', '--deployment'] : ['install'],
        ];
        if (
          [
            'outside trunk',
            'spec symlink',
            'etag symlink',
            'ancestor symlink',
          ].includes(scenario)
        ) {
          expectedArgs.push(['repo', 'list', '--no-ansi']);
        }
        expect(podArgs()).toEqual(expectedArgs);
        expect(fs.readFileSync(outside, 'utf8')).toBe('outside cache');
        expect(fs.readFileSync(spec, 'utf8')).toBe(
          scenario === 'spec symlink' ? 'outside cache' : content,
        );
        expect(fs.readFileSync(`${spec}.etag`, 'utf8')).toBe(
          scenario === 'etag symlink' ? 'outside cache' : 'old validator',
        );
        if (reportedPath !== spec) {
          expect(fs.readFileSync(reportedPath, 'utf8')).toBe(
            'unrelated invalid JSON',
          );
        }
      },
    );

    it('installs once when the lockfile matches', async () => {
      await installIosPods(directory);
      expect(podArgs()).toEqual([['install', '--deployment']]);
      expect(spawnSync.mock.calls[0][2].env.COCOAPODS_CDN_MAX_CONCURRENCY).toBe(
        process.env.COCOAPODS_CDN_MAX_CONCURRENCY || '12',
      );
    });

    it.each([false, true])(
      'preserves semantic project changes from CocoaPods (%s)',
      async (changesSettings) => {
        const installedProject = changesSettings
          ? '{\n setting = generated;\n}'
          : '{\n setting = original;\n}';
        spawnSync.mockImplementation((command, args, options) => {
          if (command === 'pod') {
            expect(args).toEqual(['_1.17.0_', 'install', '--deployment']);
            fs.writeFileSync(projectFile, installedProject);
            return { status: 0 };
          }
          expect(command).toBe('/usr/bin/plutil');
          return {
            status: 0,
            stdout: JSON.stringify({
              setting: options.input.includes('generated')
                ? 'generated'
                : 'original',
            }),
          };
        });
        await installIosPods(directory, '1.17.0');
        expect(fs.readFileSync(projectFile, 'utf8')).toBe(
          changesSettings ? installedProject : '{ setting = original; }',
        );
        expect(spawnSync).toHaveBeenCalledTimes(3);
      },
    );

    it('restores semantically identical PrivacyInfo.xcprivacy rewrites and supports --no-deployment', async () => {
      const originalPrivacy = fs.readFileSync(privacyFile, 'utf8');
      spawnSync.mockImplementation((command, args) => {
        if (command === 'pod') {
          expect(args).toEqual(['install']);
          fs.writeFileSync(
            privacyFile,
            '<plist>\n  <dict><key>a</key><true/></dict>\n</plist>',
          );
          return { status: 0 };
        }
        expect(command).toBe('/usr/bin/plutil');
        return {
          status: 0,
          stdout: JSON.stringify({ a: true }),
        };
      });
      await installIosPods(directory, undefined, { deployment: false });
      expect(fs.readFileSync(privacyFile, 'utf8')).toBe(originalPrivacy);
      expect(parseArgs(['install-pods', '--no-deployment'])).toEqual({
        command: 'install-pods',
        deployment: false,
        podVersion: undefined,
      });
    });

    it.each([
      ['reorders', ['CA92.1', 'C56D.1', '1C8F.1'], true],
      ['adds a reason to', ['CA92.1', 'C56D.1', '1C8F.1', 'AC6B.1'], false],
      ['removes a reason from', ['CA92.1', 'C56D.1'], false],
    ])(
      'handles a pod install that %s the privacy manifest',
      async (_, reasons, restore) => {
        const userDefaults = {
          NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults',
          NSPrivacyAccessedAPITypeReasons: ['CA92.1', '1C8F.1', 'C56D.1'],
        };
        const diskSpace = {
          NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace',
          NSPrivacyAccessedAPITypeReasons: ['E174.1', '85F4.1'],
        };
        const original = JSON.stringify({
          NSPrivacyAccessedAPITypes: [diskSpace, userDefaults],
        });
        const installed = JSON.stringify({
          NSPrivacyAccessedAPITypes: [
            { ...userDefaults, NSPrivacyAccessedAPITypeReasons: reasons },
            diskSpace,
          ],
        });
        fs.writeFileSync(privacyFile, original);
        spawnSync.mockImplementation((command, args, options) => {
          if (command === 'pod') {
            fs.writeFileSync(privacyFile, installed);
            return { status: 0 };
          }
          expect(command).toBe('/usr/bin/plutil');
          return { status: 0, stdout: options.input.toString('utf8') };
        });

        await installIosPods(directory);

        expect(fs.readFileSync(privacyFile, 'utf8')).toBe(
          restore ? original : installed,
        );
      },
    );

    it('updates the spec repos and retries once after a spec checksum change', async () => {
      spawnSync
        .mockReturnValueOnce({ status: 1, stdout: '', stderr: checksumChange })
        .mockReturnValueOnce({ status: 0, stdout: '', stderr: '' });
      await installIosPods(directory);
      expect(podArgs()).toEqual([
        ['install', '--deployment'],
        ['install', '--deployment', '--repo-update'],
      ]);
    });

    it.each([
      '[!] CocoaPods could not find compatible versions for pod "AppAuth":\n  In snapshot (Podfile.lock):\n    AppAuth (= 1.7.6)',
      '[!] Unable to find a specification for `AppAuth/Core (= 1.7.6)`',
    ])(
      'updates the spec repos and retries once when a locked SPEC REPOS pod is missing (%s)',
      async (missingSpecError) => {
        spawnSync
          .mockReturnValueOnce({
            status: 1,
            stdout: '',
            stderr: missingSpecError,
          })
          .mockReturnValueOnce({ status: 0, stdout: '', stderr: '' });
        await installIosPods(directory);
        expect(podArgs()).toEqual([
          ['install', '--deployment'],
          ['install', '--deployment', '--repo-update'],
        ]);
      },
    );

    it('fails after one retry when the checksums still differ', async () => {
      spawnSync.mockReturnValue({
        status: 1,
        stdout: checksumChange,
        stderr: '',
      });
      await expect(installIosPods(directory)).rejects.toThrow(
        '[buildMobileDevShell] Command failed: pod install',
      );
      expect(spawnSync).toHaveBeenCalledTimes(2);
    });

    it('does not update the spec repos when only local podspec checksums differ', async () => {
      spawnSync.mockReturnValue({
        status: 1,
        stdout: checksumChange.replace('AppAuth', 'AesCrypto'),
        stderr: '',
      });
      await expect(installIosPods(directory)).rejects.toThrow(
        '[buildMobileDevShell] Command failed: pod install',
      );
      expect(spawnSync).toHaveBeenCalledTimes(1);
    });

    it('does not retry other install failures', async () => {
      spawnSync.mockReturnValue({
        status: 1,
        stdout: '',
        stderr: '[!] Unable to find a specification for `Missing`',
      });
      await expect(installIosPods(directory)).rejects.toThrow(
        '[buildMobileDevShell] Command failed: pod install',
      );
      expect(spawnSync).toHaveBeenCalledTimes(1);
    });
  });
});
