#!/usr/bin/env node

const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '../..');
const MOCK_PORT = Number(process.env.ONEKEY_MOCK_PORT || 18_080);
const MOCK_HOST = '127.0.0.1';
const MOCK_URL = `http://${MOCK_HOST}:${MOCK_PORT}`;

function resolveAdb() {
  const candidates = [
    process.env.ADB_PATH,
    process.env.ANDROID_HOME &&
      path.join(process.env.ANDROID_HOME, 'platform-tools', 'adb'),
    path.join(
      os.homedir(),
      'Library',
      'Android',
      'sdk',
      'platform-tools',
      'adb',
    ),
    'adb',
  ].filter(Boolean);

  for (const bin of candidates) {
    if (bin === 'adb' || fs.existsSync(bin)) {
      return bin;
    }
  }
  throw new Error('adb binary not found. Set ANDROID_HOME or ADB_PATH.');
}

function resolveJavaHome() {
  const candidates = [
    process.env.JAVA_HOME,
    '/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home',
    '/usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home',
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'bin', 'java'))) {
      return dir;
    }
  }
  return undefined;
}

function getConnectedDevices(adb) {
  const out = execFileSync(adb, ['devices'], { encoding: 'utf8' });
  return out
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim())
    .filter((line) => line && line.endsWith('	device'))
    .map((line) => line.split(/\s+/)[0]);
}

function parseDeviceArg(argv) {
  const idx = argv.indexOf('--device');
  if (idx >= 0 && argv[idx + 1]) {
    return argv[idx + 1];
  }
  return undefined;
}

function waitForMockHealth(url, timeoutMs = 15_000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(`${url}/__mock/state`, (res) => {
        res.resume();
        if (res.statusCode === 200) {
          resolve();
          return;
        }
        retry();
      });
      req.on('error', retry);
    };
    const retry = () => {
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error(`Timed out waiting for mock server at ${url}`));
        return;
      }
      setTimeout(attempt, 200);
    };
    attempt();
  });
}

async function main() {
  const adb = resolveAdb();
  const androidHome =
    process.env.ANDROID_HOME ||
    path.join(os.homedir(), 'Library', 'Android', 'sdk');
  const javaHome = resolveJavaHome();

  const devices = getConnectedDevices(adb);
  if (devices.length === 0) {
    throw new Error('No online Android device/emulator found via adb devices.');
  }
  const targetSerial = parseDeviceArg(process.argv.slice(2)) || devices[0];
  // eslint-disable-next-line no-console
  console.log(`[android-mock] Target device: ${targetSerial}`);

  execFileSync(
    adb,
    ['-s', targetSerial, 'reverse', `tcp:${MOCK_PORT}`, `tcp:${MOCK_PORT}`],
    { stdio: 'inherit' },
  );
  // eslint-disable-next-line no-console
  console.log(`[android-mock] Configured adb reverse tcp:${MOCK_PORT}`);

  const mockProc = spawn(
    process.execPath,
    [path.join(REPO_ROOT, 'development', 'demo-mock-server', 'index.js')],
    {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      env: {
        ...process.env,
        ONEKEY_MOCK_PORT: String(MOCK_PORT),
        ONEKEY_MOCK_HOST: MOCK_HOST,
      },
    },
  );

  const cleanup = () => {
    if (!mockProc.killed) {
      mockProc.kill('SIGTERM');
    }
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  await waitForMockHealth(MOCK_URL);
  // eslint-disable-next-line no-console
  console.log(`[android-mock] Mock server ready at ${MOCK_URL}`);

  const extraArgs = process.argv.slice(2);
  if (!extraArgs.includes('--device')) {
    extraArgs.push('--device', targetSerial);
  }

  const env = {
    ...process.env,
    ANDROID_HOME: androidHome,
    ...(javaHome ? { JAVA_HOME: javaHome } : {}),
    PATH: [
      path.join(androidHome, 'platform-tools'),
      javaHome ? path.join(javaHome, 'bin') : null,
      process.env.PATH,
    ]
      .filter(Boolean)
      .join(path.delimiter),
    ONEKEY_DEMO_MOCK: 'true',
    ONEKEY_MOCK_HARDWARE: 'true',
    ONEKEY_MOCK_SERVER_URL: MOCK_URL,
  };

  const devProc = spawn('yarn', ['app:android:device', ...extraArgs], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    env,
  });

  devProc.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[android-mock] Failed:', err.message || err);
  process.exit(1);
});
