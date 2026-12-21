/* cspell:words SharedPrefs shared_prefs cfprefsd launchctl */

// Jest globalTeardown for harness tests.
// Clears the harness-mode flags written by globalSetup.mjs so that
// reused emulators/simulators return to normal boot-recovery behavior
// after the test session ends.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

import { resolveTargetPlatform } from './harnessTarget.mjs';

const MARKED_IOS_SIMULATORS_ENV = 'ONEKEY_HARNESS_IOS_SIMULATOR_UDIDS';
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

function invalidateSimulatorCfprefsd(udid, deviceName) {
  let lastError;
  for (const serviceTarget of SIMULATOR_CFPREFSD_TARGETS) {
    try {
      execFileSync(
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
      console.log(
        `[harness-globalTeardown] iOS cfprefsd invalidated (${serviceTarget}) on ${deviceName} (${udid})`,
      );
      return true;
    } catch (e) {
      lastError = e;
    }
  }
  console.log(
    `[harness-globalTeardown] iOS cfprefsd invalidation failed on ${deviceName} (${udid}): ${lastError?.message ?? 'unknown error'}`,
  );
  return false;
}

function verifyHarnessKeyAbsent(containerPlist, key, deviceName) {
  try {
    execFileSync('plutil', ['-lint', '-s', containerPlist], {
      stdio: 'pipe',
      timeout: 5000,
    });
  } catch {
    console.log(
      `[harness-globalTeardown] iOS cleanup partial (stage=verify_plist_valid) on ${deviceName}`,
    );
    return false;
  }
  try {
    execFileSync(
      'plutil',
      ['-extract', key, 'xml1', '-o', '/dev/null', containerPlist],
      { encoding: 'utf8', stdio: 'pipe', timeout: 5000 },
    );
    console.log(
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
    console.log(
      `[harness-globalTeardown] iOS cleanup partial (stage=verify_marker_extract) on ${deviceName}: key=${key}`,
    );
    return false;
  }
}

function clearAndroidHarnessFlag() {
  execFileSync(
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
    execFileSync(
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

function clearIOSHarnessFlag() {
  const markedDeviceIds = readMarkedIOSSimulatorIds();
  delete process.env[MARKED_IOS_SIMULATORS_ENV];
  if (markedDeviceIds.size === 0) {
    console.log(
      '[harness-globalTeardown] iOS cleanup skipped: no harness-marked simulators recorded',
    );
    return;
  }

  const out = execFileSync(
    'xcrun',
    ['simctl', 'list', 'devices', 'booted', '-j'],
    {
      encoding: 'utf8',
      timeout: 5000,
    },
  );
  const { devices } = JSON.parse(out);
  // Only clear the harness marker; preserve both production ledger files
  // (Application Support + Caches fallback) and the legacy UserDefaults mirror.
  const iosHarnessKeys = ['onekey_harness_mode'];
  for (const runtime of Object.values(devices)) {
    for (const device of runtime) {
      if (device.state === 'Booted' && markedDeviceIds.has(device.udid)) {
        let cleanupOk = true;
        // Terminate only OneKey first so in-memory UserDefaults does not flush
        // a stale harness marker back to the container plist after cleanup.
        try {
          execFileSync(
            'xcrun',
            ['simctl', 'terminate', device.udid, 'so.onekey.wallet'],
            { stdio: 'pipe', timeout: 5000 },
          );
        } catch {
          // App may not be running
        }
        for (const key of iosHarnessKeys) {
          try {
            execFileSync(
              'xcrun',
              [
                'simctl',
                'spawn',
                device.udid,
                'defaults',
                'delete',
                'so.onekey.wallet',
                key,
              ],
              { stdio: 'pipe', timeout: 5000 },
            );
          } catch (e) {
            // "Domain not found" or "key not found" are expected when key was never set
            console.log(
              `[harness-globalTeardown] iOS ${key} delete skipped on ${device.name}: ${e.message}`,
            );
          }
        }
        let containerPlist = '';
        try {
          const dataDir = execFileSync(
            'xcrun',
            [
              'simctl',
              'get_app_container',
              device.udid,
              'so.onekey.wallet',
              'data',
            ],
            { encoding: 'utf8', stdio: 'pipe', timeout: 5000 },
          ).trim();
          if (dataDir) {
            containerPlist = `${dataDir}/Library/Preferences/so.onekey.wallet.plist`;
            if (existsSync(containerPlist)) {
              for (const key of iosHarnessKeys) {
                try {
                  // Route through simulator `defaults` first so cfprefsd drops its cached entry
                  // for the container plist path without touching unrelated simulator/app prefs.
                  execFileSync(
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
                  // Key may not exist in container plist
                }
                try {
                  execFileSync('plutil', ['-remove', key, containerPlist], {
                    stdio: 'pipe',
                    timeout: 5000,
                  });
                } catch {
                  // Already absent after defaults delete
                }
              }
            }
          }
        } catch (e) {
          console.log(
            `[harness-globalTeardown] iOS container cleanup failed on ${device.name}: ${e.message}`,
          );
          cleanupOk = false;
        }
        // Invalidate only this marked simulator's cfprefsd daemon so the next launch
        // does not resurrect the deleted harness marker from cfprefsd's in-memory cache.
        if (!invalidateSimulatorCfprefsd(device.udid, device.name)) {
          cleanupOk = false;
        }
        // Verify on-disk marker absence after cfprefsd invalidation so any cached flush-back
        // or corrupt container plist is surfaced as a partial cleanup.
        if (containerPlist && existsSync(containerPlist)) {
          for (const key of iosHarnessKeys) {
            if (!verifyHarnessKeyAbsent(containerPlist, key, device.name)) {
              cleanupOk = false;
            }
          }
        }
        console.log(
          `[harness-globalTeardown] iOS cleanup ${cleanupOk ? 'done' : 'partial'} on ${device.name} (${device.udid})`,
        );
      }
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
    clearIOSHarnessFlag();
  } catch (e) {
    // No booted iOS simulator — expected on Android runs
    console.log(`[harness-globalTeardown] iOS cleanup skipped: ${e.message}`);
  }
}
