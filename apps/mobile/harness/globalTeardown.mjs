/* cspell:words SharedPrefs shared_prefs cfprefsd launchctl */

// Jest globalTeardown for harness tests.
// Clears the harness-mode flags written by globalSetup.mjs so that
// reused emulators/simulators return to normal boot-recovery behavior
// after the test session ends.

import { execFileSync as defaultExecFileSync } from 'node:child_process';
import {
  existsSync as defaultExistsSync,
  readdirSync as defaultReaddirSync,
} from 'node:fs';
import { homedir as defaultHomedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { resolveTargetPlatform } from './harnessTarget.mjs';

const MARKED_IOS_SIMULATORS_ENV = 'ONEKEY_HARNESS_IOS_SIMULATOR_UDIDS';
const IOS_BUNDLE_ID = 'so.onekey.wallet';
const SIMULATOR_CFPREFSD_TARGETS = [
  'user/foreground/com.apple.cfprefsd.xpc.daemon',
  'system/com.apple.cfprefsd.xpc.daemon',
];

function readMarkedIOSSimulatorIds() {
  const raw = process.env[MARKED_IOS_SIMULATORS_ENV];
  if (!raw) {
    return new Set();
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return new Set();
    }
    return new Set(
      parsed.filter((item) => typeof item === 'string' && item.length > 0),
    );
  } catch {
    return new Set();
  }
}

function invalidateSimulatorCfprefsd(udid, deviceName, deps) {
  let lastError;
  for (const serviceTarget of SIMULATOR_CFPREFSD_TARGETS) {
    try {
      deps.execFileSync(
        'xcrun',
        [
          'simctl',
          'spawn',
          udid,
          'launchctl',
          'kickstart',
          '-k',
          '-p',
          serviceTarget,
        ],
        { stdio: 'pipe', timeout: 5000 },
      );
      deps.log(
        `[harness-globalTeardown] iOS cfprefsd invalidated (${serviceTarget}) on ${deviceName} (${udid})`,
      );
      return true;
    } catch (e) {
      lastError = e;
    }
  }
  deps.log(
    `[harness-globalTeardown] iOS cfprefsd invalidation failed on ${deviceName} (${udid}): ${lastError?.message ?? 'unknown error'}`,
  );
  return false;
}

function verifyHarnessKeyAbsent(containerPlist, key, deviceName, deps) {
  try {
    deps.execFileSync('plutil', ['-lint', '-s', containerPlist], {
      stdio: 'pipe',
      timeout: 5000,
    });
  } catch {
    deps.log(
      `[harness-globalTeardown] iOS cleanup partial (stage=verify_plist_valid) on ${deviceName}`,
    );
    return false;
  }
  try {
    deps.execFileSync(
      'plutil',
      ['-extract', key, 'xml1', '-o', '/dev/null', containerPlist],
      { encoding: 'utf8', stdio: 'pipe', timeout: 5000 },
    );
    deps.log(
      `[harness-globalTeardown] iOS cleanup partial (stage=verify_marker_absent) on ${deviceName}: key=${key} still present`,
    );
    return false;
  } catch (e) {
    const output = [e?.stderr, e?.stdout, e?.message]
      .filter(Boolean)
      .map((part) => String(part))
      .join('\n');
    if (output.includes('No value at that key path or invalid key path')) {
      return true;
    }
    deps.log(
      `[harness-globalTeardown] iOS cleanup partial (stage=verify_marker_extract) on ${deviceName}: key=${key}`,
    );
    return false;
  }
}

function findOfflineSimulatorAppDataDir(device, deps) {
  const deviceDataPath =
    device.dataPath ||
    join(
      deps.homedir(),
      'Library',
      'Developer',
      'CoreSimulator',
      'Devices',
      device.udid,
      'data',
    );
  const appsDir = join(deviceDataPath, 'Containers', 'Data', 'Application');
  if (!deps.existsSync(appsDir)) {
    return '';
  }
  let entries;
  try {
    entries = deps.readdirSync(appsDir);
  } catch {
    return '';
  }
  for (const entry of entries) {
    const candidateDir = join(appsDir, entry);
    const metadataPlist = join(
      candidateDir,
      '.com.apple.mobile_container_manager.metadata.plist',
    );
    if (deps.existsSync(metadataPlist)) {
      try {
        const bundleId = String(
          deps.execFileSync(
            'plutil',
            [
              '-extract',
              'MCMMetadataIdentifier',
              'raw',
              '-o',
              '-',
              metadataPlist,
            ],
            { encoding: 'utf8', stdio: 'pipe', timeout: 5000 },
          ),
        ).trim();
        if (bundleId === IOS_BUNDLE_ID) {
          return candidateDir;
        }
      } catch {
        // Ignore unreadable or unrelated metadata files.
      }
    }
  }
  return '';
}

function resolveSimulatorAppDataDir(device, deps) {
  try {
    const dataDir = String(
      deps.execFileSync(
        'xcrun',
        ['simctl', 'get_app_container', device.udid, IOS_BUNDLE_ID, 'data'],
        { encoding: 'utf8', stdio: 'pipe', timeout: 5000 },
      ),
    ).trim();
    if (dataDir) {
      return dataDir;
    }
  } catch (e) {
    if (device.state === 'Booted') {
      throw e;
    }
  }
  if (device.state !== 'Booted') {
    return findOfflineSimulatorAppDataDir(device, deps);
  }
  return '';
}

function clearAndroidHarnessFlag() {
  defaultExecFileSync(
    'adb',
    [
      'shell',
      'run-as',
      'so.onekey.app.wallet',
      'rm',
      '-f',
      'files/harness_mode',
    ],
    { stdio: 'pipe', timeout: 5000 },
  );
  // Reset boot-fail counter so harness restarts don't trigger recovery
  // on the next normal launch. SharedPrefs file: onekey_recovery.xml,
  // key: consecutive_boot_fail_count.
  try {
    const key = 'consecutive_boot_fail_count';
    const sedCmd = `sed -i 's/${key}" value="[0-9]*/${key}" value="0/' shared_prefs/onekey_recovery.xml`;
    defaultExecFileSync(
      'adb',
      ['shell', 'run-as', 'so.onekey.app.wallet', 'sh', '-c', sedCmd],
      { stdio: 'pipe', timeout: 5000 },
    );
  } catch (e) {
    console.log(
      `[harness-globalTeardown] Android boot-fail counter reset failed: ${e.message}`,
    );
  }
  console.log('[harness-globalTeardown] Android harness_mode flag cleared');
}

function listIOSDevices(deps) {
  const out = deps.execFileSync('xcrun', ['simctl', 'list', 'devices', '-j'], {
    encoding: 'utf8',
    timeout: 5000,
  });
  return Object.values(JSON.parse(out).devices).flat();
}

async function waitForStableDevice(device, deps) {
  // A simulator can still be shutting down when teardown starts. Never edit
  // its container directly until CoreSimulator reports the Shutdown state.
  const deadline = Date.now() + 5000;
  let current = device;
  while (
    current &&
    current.state !== 'Booted' &&
    current.state !== 'Shutdown' &&
    Date.now() < deadline
  ) {
    await delay(250);
    current = listIOSDevices(deps).find((entry) => entry.udid === device.udid);
  }
  return current;
}

function removeHarnessMarkerFromContainer(device, deps, booted) {
  const key = 'onekey_harness_mode';
  let containerPlist = '';
  let cleanupOk = true;
  try {
    const dataDir = resolveSimulatorAppDataDir(device, deps);
    if (!dataDir) {
      throw new Error('app container unavailable');
    }
    containerPlist = join(
      dataDir,
      'Library',
      'Preferences',
      `${IOS_BUNDLE_ID}.plist`,
    );
    if (deps.existsSync(containerPlist)) {
      if (booted) {
        try {
          deps.execFileSync(
            'xcrun',
            [
              'simctl',
              'spawn',
              device.udid,
              'defaults',
              'delete',
              containerPlist,
              key,
            ],
            { stdio: 'pipe', timeout: 5000 },
          );
        } catch {
          // Key may be absent; verify the file after removal.
        }
      }
      try {
        deps.execFileSync('plutil', ['-remove', key, containerPlist], {
          stdio: 'pipe',
          timeout: 5000,
        });
      } catch {
        // Key may already be absent; verify afterward.
      }
    }
  } catch (e) {
    deps.log(
      `[harness-globalTeardown] iOS container cleanup failed on ${device.name}: ${e.message}`,
    );
    cleanupOk = false;
  }
  if (booted && !invalidateSimulatorCfprefsd(device.udid, device.name, deps)) {
    cleanupOk = false;
  }
  if (
    containerPlist &&
    deps.existsSync(containerPlist) &&
    !verifyHarnessKeyAbsent(containerPlist, key, device.name, deps)
  ) {
    cleanupOk = false;
  }
  return cleanupOk;
}

async function clearMarkedIOSDevice(device, deps) {
  const stableDevice = await waitForStableDevice(device, deps);
  if (!stableDevice || !['Booted', 'Shutdown'].includes(stableDevice.state)) {
    deps.log(
      `[harness-globalTeardown] iOS cleanup partial (stage=device_state) on ${device.name} (${device.udid})`,
    );
    return;
  }
  const booted = stableDevice.state === 'Booted';
  if (booted) {
    // Terminate only OneKey so in-memory UserDefaults cannot flush the marker back.
    try {
      deps.execFileSync(
        'xcrun',
        ['simctl', 'terminate', stableDevice.udid, IOS_BUNDLE_ID],
        { stdio: 'pipe', timeout: 5000 },
      );
    } catch {
      // App may not be running.
    }
    try {
      deps.execFileSync(
        'xcrun',
        [
          'simctl',
          'spawn',
          stableDevice.udid,
          'defaults',
          'delete',
          IOS_BUNDLE_ID,
          'onekey_harness_mode',
        ],
        { stdio: 'pipe', timeout: 5000 },
      );
    } catch (e) {
      deps.log(
        `[harness-globalTeardown] iOS onekey_harness_mode delete skipped on ${stableDevice.name}: ${e.message}`,
      );
    }
  }
  const cleanupOk = removeHarnessMarkerFromContainer(
    stableDevice,
    deps,
    booted,
  );
  deps.log(
    `[harness-globalTeardown] iOS cleanup ${cleanupOk ? 'done' : 'partial'} on ${stableDevice.name} (${stableDevice.udid}) [state=${stableDevice.state}]`,
  );
}

export async function clearIOSHarnessFlag(overrides = {}) {
  const deps = {
    execFileSync: overrides.execFileSync ?? defaultExecFileSync,
    existsSync: overrides.existsSync ?? defaultExistsSync,
    readdirSync: overrides.readdirSync ?? defaultReaddirSync,
    homedir: overrides.homedir ?? defaultHomedir,
    log: overrides.log ?? console.log,
  };
  const markedDeviceIds = readMarkedIOSSimulatorIds();
  delete process.env[MARKED_IOS_SIMULATORS_ENV];
  if (markedDeviceIds.size === 0) {
    deps.log(
      '[harness-globalTeardown] iOS cleanup skipped: no harness-marked simulators recorded',
    );
    return;
  }

  // Only clear the harness marker. Preserve the production ledger and legacy mirror.
  const devices = listIOSDevices(deps);
  for (const udid of markedDeviceIds) {
    const device = devices.find((entry) => entry.udid === udid);
    if (device) {
      await clearMarkedIOSDevice(device, deps);
    } else {
      deps.log(
        `[harness-globalTeardown] iOS cleanup partial (stage=device_not_found) for marked simulator ${udid}`,
      );
    }
  }
}

export default async function globalTeardown() {
  const targetPlatform = resolveTargetPlatform(process.env, process.argv);
  if (targetPlatform !== 'ios') {
    try {
      clearAndroidHarnessFlag();
    } catch (e) {
      // No Android device/emulator — expected on iOS runs
      console.log(
        `[harness-globalTeardown] Android cleanup skipped: ${e.message}`,
      );
    }
  }
  if (targetPlatform === 'android') {
    delete process.env[MARKED_IOS_SIMULATORS_ENV];
    console.log(
      '[harness-globalTeardown] iOS cleanup skipped: Android-only harness run',
    );
    return;
  }
  try {
    await clearIOSHarnessFlag();
  } catch (e) {
    // No booted iOS simulator — expected on Android runs
    console.log(`[harness-globalTeardown] iOS cleanup skipped: ${e.message}`);
  }
}
