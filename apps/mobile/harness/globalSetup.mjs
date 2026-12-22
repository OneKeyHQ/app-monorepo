// Jest globalSetup for harness tests.
// Writes a harness-mode flag into the native layer so the boot-recovery
// check is skipped for the entire test session. Without this, the app's
// crash-recovery page blocks React Native from starting after a few
// app restarts (which are normal during harness testing).

import { execFileSync } from 'node:child_process';

import {
  resolveHarnessTargetConfig,
  resolveTargetPlatform,
} from './harnessTarget.mjs';

const MARKED_IOS_SIMULATORS_ENV = 'ONEKEY_HARNESS_IOS_SIMULATOR_UDIDS';

export { resolveTargetPlatform };

function runtimeMatchesIOSVersion(runtimeKey, version) {
  if (!version) {
    return false;
  }
  const normalized = version.trim().replace(/\./g, '-');
  return (
    runtimeKey === normalized ||
    runtimeKey.endsWith(`.iOS-${normalized}`) ||
    runtimeKey.endsWith(`iOS-${normalized}`)
  );
}

export function selectTargetIOSSimulator(devicesByRuntime, env = process.env) {
  const bootedDevices = [];
  for (const [runtimeKey, runtimeDevices] of Object.entries(
    devicesByRuntime || {},
  )) {
    if (Array.isArray(runtimeDevices)) {
      for (const device of runtimeDevices) {
        if (
          device &&
          device.state === 'Booted' &&
          typeof device.udid === 'string' &&
          device.udid.length > 0
        ) {
          bootedDevices.push({
            udid: device.udid,
            name: device.name,
            runtimeKey,
          });
        }
      }
    }
  }

  if (bootedDevices.length === 0) {
    return { device: null, reason: 'no_booted_simulators' };
  }

  const { iosDevice, iosVersion } = resolveHarnessTargetConfig(env);
  const exactMatches = bootedDevices.filter(
    (d) =>
      d.name === iosDevice &&
      runtimeMatchesIOSVersion(d.runtimeKey, iosVersion),
  );
  if (exactMatches.length === 1) {
    return { device: exactMatches[0], reason: 'runner_target' };
  }
  if (exactMatches.length > 1) {
    return { device: null, reason: 'ambiguous_runner_target' };
  }
  return { device: null, reason: 'target_not_booted' };
}

function setAndroidHarnessFlag() {
  // Create a marker file in the app's data directory.
  // MainApplication.java checks for this file and skips recovery.
  //
  // Split into two adb calls because `adb shell` concatenates all
  // arguments into a single string for the remote shell, which causes
  // `&&` to be interpreted as a command separator — breaking the
  // `run-as` scope.
  const adbOpts = { stdio: 'pipe', timeout: 5000 };
  execFileSync(
    'adb',
    ['shell', 'run-as', 'so.onekey.app.wallet', 'mkdir', '-p', 'files'],
    adbOpts,
  );
  execFileSync(
    'adb',
    ['shell', 'run-as', 'so.onekey.app.wallet', 'touch', 'files/harness_mode'],
    adbOpts,
  );
  console.log('[harness-globalSetup] Android harness_mode flag set');
}

/** @returns {boolean} true if the selected booted simulator was updated */
function setIOSHarnessFlag() {
  // Write a UserDefaults flag only on the selected iOS harness target.
  // AppDelegate.swift checks for this flag and skips recovery.
  delete process.env[MARKED_IOS_SIMULATORS_ENV];

  const out = execFileSync(
    'xcrun',
    ['simctl', 'list', 'devices', 'booted', '-j'],
    {
      encoding: 'utf8',
      timeout: 5000,
    },
  );
  const { devices } = JSON.parse(out);
  const { device, reason } = selectTargetIOSSimulator(devices, process.env);
  if (!device) {
    console.log(
      `[harness-globalSetup] iOS flag skipped (${reason}): no unique booted target simulator matched`,
    );
    return false;
  }

  try {
    execFileSync(
      'xcrun',
      [
        'simctl',
        'spawn',
        device.udid,
        'defaults',
        'write',
        'so.onekey.wallet',
        'onekey_harness_mode',
        '-bool',
        'YES',
      ],
      { stdio: 'pipe', timeout: 5000 },
    );
    process.env[MARKED_IOS_SIMULATORS_ENV] = JSON.stringify([device.udid]);
    console.log(
      `[harness-globalSetup] iOS harness_mode flag set on ${device.name} (${device.udid}, match=${reason})`,
    );
    return true;
  } catch (e) {
    console.log(
      `[harness-globalSetup] iOS flag failed on ${device.name} (${device.udid}): ${e.message}`,
    );
    return false;
  }
}

export default async function globalSetup() {
  // --harnessRunner (taking precedence over HARNESS_PLATFORM, matching
  // react-native-harness CLI) narrows which platform runs and MUST
  // succeed (set by platform-specific npm scripts, e.g. harness:test:android).
  const targetPlatform = resolveTargetPlatform(process.env, process.argv);
  delete process.env[MARKED_IOS_SIMULATORS_ENV];

  let androidOk = false;
  let iosOk = false;
  if (targetPlatform !== 'ios') {
    try {
      setAndroidHarnessFlag();
      androidOk = true;
    } catch (e) {
      // No Android device/emulator connected — expected on iOS runs
      console.log(`[harness-globalSetup] Android flag skipped: ${e.message}`);
    }
  }
  if (targetPlatform !== 'android') {
    try {
      iosOk = setIOSHarnessFlag();
    } catch (e) {
      // No booted iOS simulator — expected on Android runs
      console.log(`[harness-globalSetup] iOS flag skipped: ${e.message}`);
    }
  }
  console.log(
    `[harness-globalSetup] Result: Android=${androidOk ? 'ok' : 'skipped'}, iOS=${iosOk ? 'ok' : 'skipped'}`,
  );

  // When a specific platform is targeted, fail fast if it didn't succeed —
  // a success on the *other* platform must not mask the real failure.
  if (targetPlatform === 'android' && !androidOk) {
    throw new Error(
      '[harness-globalSetup] Android is the target runner but flag setup failed',
    );
  }
  if (targetPlatform === 'ios' && !iosOk) {
    throw new Error(
      '[harness-globalSetup] iOS is the target runner but flag setup failed',
    );
  }
  if (!targetPlatform && !androidOk && !iosOk) {
    console.warn(
      '[harness-globalSetup] WARNING: Failed to set harness flag on both platforms. ' +
        'Boot recovery may block test startup.',
    );
  }
}
