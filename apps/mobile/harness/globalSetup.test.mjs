/* cspell:words UDIDS */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  resolveTargetPlatform,
  selectTargetIOSSimulator,
} from './globalSetup.mjs';
import { clearIOSHarnessFlag } from './globalTeardown.mjs';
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

test('clearIOSHarnessFlag cleans marked shutdown simulator via offline metadata fallback without booting or touching unrelated devices', async () => {
  const prevEnv = process.env.ONEKEY_HARNESS_IOS_SIMULATOR_UDIDS;
  process.env.ONEKEY_HARNESS_IOS_SIMULATOR_UDIDS = JSON.stringify([
    'UDID-MARKED-SHUTDOWN',
  ]);
  const calls = [];
  const logs = [];
  const shutdownDataDir =
    '/sim/Devices/UDID-MARKED-SHUTDOWN/data/Containers/Data/Application/APP-ONEKEY';
  const shutdownPlist = `${shutdownDataDir}/Library/Preferences/so.onekey.wallet.plist`;
  let markerPresent = true;
  let listCount = 0;

  try {
    await clearIOSHarnessFlag({
      execFileSync(cmd, args) {
        calls.push([cmd, ...args]);
        if (cmd === 'xcrun' && args[0] === 'simctl' && args[1] === 'list') {
          listCount += 1;
          return JSON.stringify({
            devices: {
              'com.apple.CoreSimulator.SimRuntime.iOS-26-2': [
                {
                  udid: 'UDID-MARKED-SHUTDOWN',
                  name: 'iPhone 17 Pro',
                  state: listCount === 1 ? 'Shutting Down' : 'Shutdown',
                  dataPath: '/sim/Devices/UDID-MARKED-SHUTDOWN/data',
                },
                {
                  udid: 'UDID-UNRELATED-BOOTED',
                  name: 'iPhone 16',
                  state: 'Booted',
                },
                {
                  udid: 'UDID-UNRELATED-SHUTDOWN',
                  name: 'iPhone 15',
                  state: 'Shutdown',
                },
              ],
            },
          });
        }
        if (
          cmd === 'xcrun' &&
          args[0] === 'simctl' &&
          args[1] === 'get_app_container'
        ) {
          throw new Error('get_app_container unsupported while shutdown');
        }
        if (
          cmd === 'plutil' &&
          args[0] === '-extract' &&
          args[1] === 'MCMMetadataIdentifier'
        ) {
          return args[5].includes('APP-ONEKEY')
            ? 'so.onekey.wallet\n'
            : 'com.apple.Preferences\n';
        }
        if (
          cmd === 'plutil' &&
          args[0] === '-remove' &&
          args[1] === 'onekey_harness_mode'
        ) {
          markerPresent = false;
          return '';
        }
        if (cmd === 'plutil' && args[0] === '-lint') {
          return '';
        }
        if (
          cmd === 'plutil' &&
          args[0] === '-extract' &&
          args[1] === 'onekey_harness_mode'
        ) {
          if (markerPresent) {
            return '<true/>';
          }
          const err = new Error(
            'No value at that key path or invalid key path',
          );
          err.stderr = 'No value at that key path or invalid key path';
          throw err;
        }
        throw new Error(`Unexpected command: ${cmd} ${args.join(' ')}`);
      },
      existsSync(p) {
        return (
          p ===
            '/sim/Devices/UDID-MARKED-SHUTDOWN/data/Containers/Data/Application' ||
          p.endsWith('.com.apple.mobile_container_manager.metadata.plist') ||
          p === shutdownPlist
        );
      },
      readdirSync() {
        return ['APP-OTHER', 'APP-ONEKEY'];
      },
      log(msg) {
        logs.push(msg);
      },
    });

    assert.equal(markerPresent, false);
    assert.equal(listCount, 2);
    assert.ok(
      calls.some(
        (c) =>
          c[0] === 'xcrun' &&
          c[1] === 'simctl' &&
          c[2] === 'list' &&
          c[3] === 'devices' &&
          c[4] === '-j',
      ),
      'must enumerate all devices, not only booted',
    );
    assert.ok(
      !calls.some(
        (c) =>
          c.includes('boot') ||
          c.includes('spawn') ||
          c.includes('UDID-UNRELATED-BOOTED') ||
          c.includes('UDID-UNRELATED-SHUTDOWN'),
      ),
      'must never boot shutdown simulator or touch unrelated simulators',
    );
    assert.ok(
      logs.some((l) =>
        l.includes(
          'iOS cleanup done on iPhone 17 Pro (UDID-MARKED-SHUTDOWN) [state=Shutdown]',
        ),
      ),
      `expected done log, got: ${logs.join('; ')}`,
    );
  } finally {
    if (prevEnv === undefined) {
      delete process.env.ONEKEY_HARNESS_IOS_SIMULATOR_UDIDS;
    } else {
      process.env.ONEKEY_HARNESS_IOS_SIMULATOR_UDIDS = prevEnv;
    }
  }
});

test('clearIOSHarnessFlag logs partial failure if shutdown marker remains present after cleanup', async () => {
  const prevEnv = process.env.ONEKEY_HARNESS_IOS_SIMULATOR_UDIDS;
  process.env.ONEKEY_HARNESS_IOS_SIMULATOR_UDIDS = JSON.stringify([
    'UDID-SHUTDOWN-FAIL',
  ]);
  const logs = [];
  const dataDir =
    '/sim/Devices/UDID-SHUTDOWN-FAIL/data/Containers/Data/Application/APP-ONEKEY';
  const plistPath = `${dataDir}/Library/Preferences/so.onekey.wallet.plist`;

  try {
    await clearIOSHarnessFlag({
      execFileSync(cmd, args) {
        if (cmd === 'xcrun' && args[1] === 'list') {
          return JSON.stringify({
            devices: {
              'com.apple.CoreSimulator.SimRuntime.iOS-26-2': [
                {
                  udid: 'UDID-SHUTDOWN-FAIL',
                  name: 'iPhone 17 Pro',
                  state: 'Shutdown',
                },
              ],
            },
          });
        }
        if (cmd === 'xcrun' && args[1] === 'get_app_container') {
          return `${dataDir}\n`;
        }
        if (cmd === 'plutil' && args[0] === '-remove') {
          throw new Error('permission denied');
        }
        if (cmd === 'plutil' && args[0] === '-lint') {
          return '';
        }
        if (cmd === 'plutil' && args[0] === '-extract') {
          return '<true/>';
        }
        throw new Error(`Unexpected command: ${cmd} ${args.join(' ')}`);
      },
      existsSync(p) {
        return p === plistPath;
      },
      readdirSync() {
        return [];
      },
      log(msg) {
        logs.push(msg);
      },
    });

    assert.ok(
      logs.some((l) => l.includes('stage=verify_marker_absent')),
      `expected verify_marker_absent log, got: ${logs.join('; ')}`,
    );
    assert.ok(
      logs.some((l) =>
        l.includes(
          'iOS cleanup partial on iPhone 17 Pro (UDID-SHUTDOWN-FAIL) [state=Shutdown]',
        ),
      ),
      `expected partial log, got: ${logs.join('; ')}`,
    );
  } finally {
    if (prevEnv === undefined) {
      delete process.env.ONEKEY_HARNESS_IOS_SIMULATOR_UDIDS;
    } else {
      process.env.ONEKEY_HARNESS_IOS_SIMULATOR_UDIDS = prevEnv;
    }
  }
});
