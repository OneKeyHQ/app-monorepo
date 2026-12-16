const { spawn } = require('child_process');
const fs = require('fs');
const { setTimeout: delay } = require('node:timers/promises');
const os = require('os');
const path = require('path');

const PROCESS_TEST_TIMEOUT_MS = 30_000;

async function waitForFile(file) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
    await delay(20);
  }
  return fs.readFileSync(file, 'utf8');
}

describe('cross-volume simulator build cancellation', () => {
  let root;
  let child;
  let completion;
  let cli;
  let bin;
  let buildRoot;
  let scratch;
  let cas;
  let sibling;
  let result;
  let packageStarted;
  let stderr;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-ios-build-'));
    const mobile = path.join(root, 'apps/mobile');
    const scripts = path.join(mobile, 'scripts');
    cli = path.join(scripts, 'build-mobile-dev-shell.js');
    bin = path.join(root, 'bin');
    buildRoot = path.join(root, 'Library/Caches/OneKey/ios-dev-shell');
    scratch = path.join(buildRoot, 'DerivedData');
    cas = path.join(buildRoot, 'CompilationCache.noindex');
    sibling = path.join(scratch, 'simulator-other-build');
    result = path.join(root, 'result.json');
    packageStarted = path.join(root, 'package-started');
    child = undefined;
    completion = undefined;
    stderr = '';

    for (const directory of [
      bin,
      scripts,
      sibling,
      cas,
      path.join(mobile, 'ios/OneKeyWallet'),
      path.join(root, 'apps/web-embed/web-build'),
    ]) {
      fs.mkdirSync(directory, { recursive: true });
    }
    for (const name of [
      'build-mobile-dev-shell.js',
      'build-ios-dev-shell.js',
      'install-ios-dev-shell-pods.js',
      'mobile-dev-shell-build-utils.js',
    ]) {
      fs.copyFileSync(
        path.join(__dirname, '..', name),
        path.join(scripts, name),
      );
    }
    fs.writeFileSync(path.join(cas, 'shared'), 'cache');
    fs.writeFileSync(path.join(sibling, 'output'), 'unrelated build');
    fs.writeFileSync(
      path.join(mobile, 'ios/OneKeyWallet/Info.plist'),
      '<plist/>',
    );
    fs.writeFileSync(
      path.join(mobile, 'dev-vendor.config.js'),
      'module.exports = {};',
    );
    fs.writeFileSync(
      path.join(scripts, 'native-dev-shell.js'),
      `exports.getShellCompatibility = () => ({ nativeContractKey: '${'a'.repeat(64)}' });
       exports.getPlatformArtifact = () => ({ artifactFile: 'shell.zip' });`,
    );
    fs.writeFileSync(
      path.join(scripts, 'ios-simulator-signing.js'),
      `if (process.argv[2]?.endsWith('.app')) {
        require('fs').writeFileSync(${JSON.stringify(packageStarted)}, '');
      }`,
    );
    fs.writeFileSync(
      path.join(root, 'pretend-external-volume.cjs'),
      `const fs = require('fs');
       const root = ${JSON.stringify(root)};
       require('os').homedir = () => root;
       Object.defineProperty(process, 'platform', { value: 'darwin' });
       const stat = fs.statSync;
       fs.statSync = (file, ...options) => {
         const result = stat(file, ...options);
         if (file === root) result.dev += 1;
         return result;
       };`,
    );
  });

  afterEach(async () => {
    if (child) fs.writeFileSync(path.join(root, 'allow-exit'), '');
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
    }
    await completion;
    fs.rmSync(root, { recursive: true, force: true });
  });

  function start(mode) {
    const env = {
      ...process.env,
      CI: '',
      NODE_PATH: path.dirname(
        path.dirname(require.resolve('yaml/package.json')),
      ),
      ONEKEY_IOS_CAS: '0',
      ONEKEY_TEST_BUILD_MODE: mode,
      ONEKEY_TEST_BUILD_ROOT: root,
      PATH: [bin, path.dirname(process.execPath)].join(path.delimiter),
    };
    if (mode !== 'missing Xcode') {
      fs.writeFileSync(
        path.join(bin, 'xcodebuild'),
        `#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const root = process.env.ONEKEY_TEST_BUILD_ROOT;
const derived = process.argv[process.argv.indexOf('-derivedDataPath') + 1];
const mode = process.env.ONEKEY_TEST_BUILD_MODE;
if (mode === 'start build helper') {
  require('child_process').spawn(process.execPath, process.argv.slice(1), {
    env: {
      ...process.env,
      ONEKEY_TEST_BUILD_MODE: 'wait for cancellation',
      ONEKEY_TEST_BUILD_LEADER: String(process.pid),
    },
    stdio: 'inherit',
  });
} else if (mode === 'wait for cancellation') {
  const leader = Number(process.env.ONEKEY_TEST_BUILD_LEADER);
  let finishing = false;
  function notify(name, contents) {
    const file = path.join(root, name);
    fs.writeFileSync(file + '.tmp', contents);
    fs.renameSync(file + '.tmp', file);
  }
  const onSignal = (signal) => {
    if (finishing) return;
    finishing = true;
    notify('signal', signal);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  setInterval(() => {
    if (!fs.existsSync(root)) process.exit(19);
    if (leader && process.ppid !== leader) {
      fs.writeFileSync(path.join(root, 'leader-exited'), '');
    }
    if (fs.existsSync(path.join(root, 'allow-exit'))) {
      if (!finishing) process.exit(19);
      fs.writeFileSync(path.join(derived, 'child-can-still-write'), '');
      fs.writeFileSync(path.join(root, 'build-closed'), '');
      process.exit(0);
    }
  }, 20);
  setTimeout(() => process.exit(19), ${PROCESS_TEST_TIMEOUT_MS});
  notify('derived-path', derived);
}
`,
        { mode: 0o755 },
      );
    }
    child = spawn(
      process.execPath,
      [
        '--require',
        path.join(root, 'pretend-external-volume.cjs'),
        cli,
        'build',
        '--platform',
        'ios',
        '--skip-pods',
        '--output',
        path.join(root, 'output'),
        '--result',
        result,
      ],
      { env, stdio: ['ignore', 'ignore', 'pipe'] },
    );
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      stderr += chunk;
    });
    completion = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    });
  }

  function expectOnlySiblingRemains() {
    expect(fs.readdirSync(scratch)).toEqual([path.basename(sibling)]);
    expect(fs.readFileSync(path.join(sibling, 'output'), 'utf8')).toBe(
      'unrelated build',
    );
    expect(fs.readFileSync(path.join(cas, 'shared'), 'utf8')).toBe('cache');
    expect(fs.existsSync(result)).toBe(false);
    expect(fs.readdirSync(path.join(root, 'output'))).toEqual([]);
  }

  it.each([
    ['SIGINT', undefined],
    ['SIGTERM', undefined],
    ['SIGINT', 'SIGTERM'],
  ])(
    'waits for Xcode to finish after %s (repeated: %s)',
    async (signal, repeated) => {
      start('wait for cancellation');
      const derived = await waitForFile(path.join(root, 'derived-path'));
      child.kill(signal);
      expect(await waitForFile(path.join(root, 'signal'))).toBe(signal);
      if (repeated) child.kill(repeated);
      expect(fs.existsSync(derived)).toBe(true);
      expect(fs.existsSync(packageStarted)).toBe(false);
      fs.writeFileSync(path.join(root, 'allow-exit'), '');
      await expect(completion).resolves.toEqual({ code: null, signal });
      expect(fs.existsSync(path.join(root, 'build-closed'))).toBe(true);
      expect(fs.existsSync(packageStarted)).toBe(false);
      expectOnlySiblingRemains();
    },
    PROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'keeps DerivedData until a build helper closes after Xcode exits',
    async () => {
      start('start build helper');
      const derived = await waitForFile(path.join(root, 'derived-path'));
      child.kill('SIGTERM');
      expect(await waitForFile(path.join(root, 'signal'))).toBe('SIGTERM');
      await waitForFile(path.join(root, 'leader-exited'));
      expect(fs.existsSync(derived)).toBe(true);
      fs.writeFileSync(path.join(root, 'allow-exit'), '');
      await expect(completion).resolves.toEqual({
        code: null,
        signal: 'SIGTERM',
      });
      expect(fs.existsSync(path.join(root, 'build-closed'))).toBe(true);
      expect(fs.existsSync(packageStarted)).toBe(false);
      expectOnlySiblingRemains();
    },
    PROCESS_TEST_TIMEOUT_MS,
  );

  it.each([
    ['missing Xcode', 'ENOENT', false],
    ['missing app', 'OneKeyWallet.app', true],
  ])(
    'cleans its DerivedData when the build fails with %s',
    async (mode, message, packages) => {
      start(mode);
      await expect(completion).resolves.toEqual({ code: 1, signal: null });
      expect(stderr).toContain(message);
      expect(fs.existsSync(packageStarted)).toBe(packages);
      expectOnlySiblingRemains();
    },
    PROCESS_TEST_TIMEOUT_MS,
  );
});
