import assert from 'node:assert/strict';
import test from 'node:test';

import {
  resolveTargetPlatform,
  selectTargetIOSSimulator,
} from './globalSetup.mjs';
import {
  DEFAULT_HARNESS_RUNNER,
  DEFAULT_IOS_DEVICE,
  DEFAULT_IOS_VERSION,
  resolveHarnessTargetConfig,
} from './harnessTarget.mjs';

const multiBootedDevices = {
  'com.apple.CoreSimulator.SimRuntime.iOS-26-2': [
    { udid: 'UDID-17-PRO', name: 'iPhone 17 Pro', state: 'Booted' },
  ],
  'com.apple.CoreSimulator.SimRuntime.iOS-18-5': [
    { udid: 'UDID-16', name: 'iPhone 16', state: 'Booted' },
  ],
};

test('resolveTargetPlatform defaults to ios and honors --harnessRunner over HARNESS_PLATFORM', () => {
  assert.equal(
    resolveTargetPlatform({}, ['node', 'jest']),
    DEFAULT_HARNESS_RUNNER,
  );
  assert.equal(resolveTargetPlatform({}, ['node', 'jest']), 'ios');
  assert.equal(
    resolveTargetPlatform({ HARNESS_PLATFORM: 'android' }, []),
    'android',
  );
  assert.equal(resolveTargetPlatform({ HARNESS_PLATFORM: 'iOS' }, []), 'ios');
  assert.equal(
    resolveTargetPlatform({}, ['node', 'jest', '--harnessRunner', 'android']),
    'android',
  );
  assert.equal(
    resolveTargetPlatform({}, ['node', 'jest', '--harnessRunner=android']),
    'android',
  );
  // CLI --harnessRunner must win over conflicting HARNESS_PLATFORM in both forms
  // (matching @react-native-harness/jest setup.ts cliArgs.harnessRunner ?? config.defaultRunner).
  assert.equal(
    resolveTargetPlatform({ HARNESS_PLATFORM: 'ios' }, [
      'node',
      'jest',
      '--harnessRunner',
      'android',
    ]),
    'android',
  );
  assert.equal(
    resolveTargetPlatform({ HARNESS_PLATFORM: 'ios' }, [
      'node',
      'jest',
      '--harnessRunner=android',
    ]),
    'android',
  );
  assert.equal(
    resolveTargetPlatform({ HARNESS_PLATFORM: 'android' }, [
      'node',
      'jest',
      '--harnessRunner',
      'ios',
    ]),
    'ios',
  );
  assert.equal(
    resolveTargetPlatform({ HARNESS_PLATFORM: 'android' }, [
      'node',
      'jest',
      '--harnessRunner=ios',
    ]),
    'ios',
  );
  // Stop parsing options after `--` and fall back to env when CLI value is absent.
  assert.equal(
    resolveTargetPlatform({ HARNESS_PLATFORM: 'android' }, [
      'node',
      'jest',
      '--',
      '--harnessRunner=ios',
    ]),
    'android',
  );
  assert.equal(
    resolveTargetPlatform({ HARNESS_PLATFORM: 'android' }, [
      'node',
      'jest',
      '--harnessRunner=',
    ]),
    'android',
  );
  assert.equal(
    resolveTargetPlatform({ HARNESS_PLATFORM: 'android' }, [
      'node',
      'jest',
      '--harnessRunner',
      '--verbose',
    ]),
    'android',
  );
});

test('resolveHarnessTargetConfig provides shared defaults and env overrides', () => {
  assert.deepEqual(resolveHarnessTargetConfig({}), {
    iosDevice: DEFAULT_IOS_DEVICE,
    iosVersion: DEFAULT_IOS_VERSION,
    androidAvd: 'Pixel_7_API_35',
    androidApi: 35,
  });
  assert.deepEqual(
    resolveHarnessTargetConfig({
      HARNESS_IOS_DEVICE: 'iPhone 16',
      HARNESS_IOS_VERSION: '18.5',
    }),
    {
      iosDevice: 'iPhone 16',
      iosVersion: '18.5',
      androidAvd: 'Pixel_7_API_35',
      androidApi: 35,
    },
  );
});

test('selectTargetIOSSimulator selects only the exact runner target when multiple simulators are booted', () => {
  const result = selectTargetIOSSimulator(multiBootedDevices, {});
  assert.equal(result.reason, 'runner_target');
  assert.equal(result.device?.udid, 'UDID-17-PRO');
});

test('selectTargetIOSSimulator honors HARNESS_IOS_DEVICE and HARNESS_IOS_VERSION and rejects version mismatch', () => {
  const matched = selectTargetIOSSimulator(multiBootedDevices, {
    HARNESS_IOS_DEVICE: 'iPhone 16',
    HARNESS_IOS_VERSION: '18.5',
  });
  assert.equal(matched.reason, 'runner_target');
  assert.equal(matched.device?.udid, 'UDID-16');

  const wrongVersion = selectTargetIOSSimulator(multiBootedDevices, {
    HARNESS_IOS_DEVICE: 'iPhone 16',
  });
  assert.equal(wrongVersion.device, null);
  assert.equal(wrongVersion.reason, 'target_not_booted');
});

test('selectTargetIOSSimulator rejects a mismatched sole booted simulator instead of guessing', () => {
  const soleUnrelated = {
    'com.apple.CoreSimulator.SimRuntime.iOS-18-5': [
      { udid: 'UDID-16', name: 'iPhone 16', state: 'Booted' },
    ],
  };
  const result = selectTargetIOSSimulator(soleUnrelated, {});
  assert.equal(result.device, null);
  assert.equal(result.reason, 'target_not_booted');
});

test('selectTargetIOSSimulator rejects ambiguous duplicate booted targets', () => {
  const duplicateBooted = {
    'com.apple.CoreSimulator.SimRuntime.iOS-26-2': [
      { udid: 'UDID-A', name: 'iPhone 17 Pro', state: 'Booted' },
      { udid: 'UDID-B', name: 'iPhone 17 Pro', state: 'Booted' },
    ],
  };
  const result = selectTargetIOSSimulator(duplicateBooted, {});
  assert.equal(result.device, null);
  assert.equal(result.reason, 'ambiguous_runner_target');
});

test('rn-harness.config.mjs defaultRunner consumes resolveTargetPlatform with CLI precedence and env fallback', async (t) => {
  const { registerHooks } = await import('node:module');
  if (typeof registerHooks !== 'function') {
    t.skip('node:module registerHooks is unavailable in this Node.js version');
    return;
  }
  const stubModules = new Map([
    [
      '@react-native-harness/platform-android',
      'export const androidEmulator = (avd, opts) => ({ avd, opts }); export const androidPlatform = (cfg) => cfg;',
    ],
    [
      '@react-native-harness/platform-apple',
      'export const appleSimulator = (device, version) => ({ device, version }); export const applePlatform = (cfg) => cfg;',
    ],
  ]);

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (stubModules.has(specifier)) {
        return {
          shortCircuit: true,
          url: `harness-stub:${specifier}`,
        };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url.startsWith('harness-stub:')) {
        const specifier = url.slice('harness-stub:'.length);
        return {
          format: 'module',
          shortCircuit: true,
          source: stubModules.get(specifier),
        };
      }
      return nextLoad(url, context);
    },
  });

  const originalPlatform = process.env.HARNESS_PLATFORM;
  const originalArgv = process.argv;
  const configUrl = new URL('../rn-harness.config.mjs', import.meta.url);

  const loadConfig = async (caseName, envPlatform, argv) => {
    if (envPlatform === undefined) {
      delete process.env.HARNESS_PLATFORM;
    } else {
      process.env.HARNESS_PLATFORM = envPlatform;
    }
    process.argv = argv;
    const mod = await import(`${configUrl.href}?case=${caseName}`);
    return mod.default;
  };

  try {
    const defaultCfg = await loadConfig('default', undefined, ['node', 'jest']);
    assert.equal(defaultCfg.defaultRunner, DEFAULT_HARNESS_RUNNER);

    const envAndroidCfg = await loadConfig('env-android', 'android', [
      'node',
      'jest',
    ]);
    assert.equal(envAndroidCfg.defaultRunner, 'android');

    const cliOverEnvAndroidCfg = await loadConfig(
      'cli-over-env-android',
      'ios',
      ['node', 'jest', '--harnessRunner', 'android'],
    );
    assert.equal(cliOverEnvAndroidCfg.defaultRunner, 'android');

    const cliEqOverEnvIosCfg = await loadConfig(
      'cli-eq-over-env-ios',
      'android',
      ['node', 'jest', '--harnessRunner=ios'],
    );
    assert.equal(cliEqOverEnvIosCfg.defaultRunner, 'ios');

    const afterSeparatorCfg = await loadConfig('after-separator', 'android', [
      'node',
      'jest',
      '--',
      '--harnessRunner=ios',
    ]);
    assert.equal(afterSeparatorCfg.defaultRunner, 'android');
  } finally {
    hooks.deregister();
    if (originalPlatform === undefined) {
      delete process.env.HARNESS_PLATFORM;
    } else {
      process.env.HARNESS_PLATFORM = originalPlatform;
    }
    process.argv = originalArgv;
  }
});
