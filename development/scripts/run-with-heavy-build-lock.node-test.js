const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const { spawn, spawnSync } = childProcess;
const { EventEmitter, once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { setTimeout: sleep } = require('node:timers/promises');

const {
  buildLimit,
  inspect,
  isStale,
  lockRoot,
  monitorBuild,
} = require('./run-with-heavy-build-lock');
const { getWorktreeHash } = require('./worktree-cache');

const script = require.resolve('./run-with-heavy-build-lock');
const args = (label, code) => [
  script,
  '--label',
  label,
  '--',
  process.execPath,
  '-e',
  code,
];

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'heavy build test-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const env = {
    ...process.env,
    TMPDIR: tmp,
    TEMP: tmp,
    TMP: tmp,
    CI: '',
    ONEKEY_ALLOW_PARALLEL_BUILDS: '',
    ONEKEY_HEAVY_BUILD_LOCK_HELD: '',
    ONEKEY_MAX_CONCURRENT_BUILDS: '2',
  };
  return { tmp, env, root: lockRoot(tmp) };
}

test('uses the memory threshold and accepts only positive integer overrides', () => {
  const threshold = 48 * 1024 ** 3;
  assert.equal(buildLimit(threshold - 1), 1);
  assert.equal(buildLimit(threshold), 2);
  assert.equal(buildLimit(threshold, '3'), 3);
  for (const value of ['0', '-1', '1.5', '3oops']) {
    assert.equal(buildLimit(threshold, value), 2);
  }
});

test('locks the complete production command and leaves long-running development scripts outside', () => {
  const scripts = {
    desktop: require('../../apps/desktop/package.json').scripts,
    ext: require('../../apps/ext/package.json').scripts,
    web: require('../../apps/web/package.json').scripts,
  };
  function locked(workspace, name) {
    const command = scripts[workspace][name];
    const prefix = `node ../../development/scripts/run-with-heavy-build-lock.js --label ${workspace}:${name} -- yarn exec '`;
    assert.ok(command.startsWith(prefix), `${workspace}:${name}`);
    assert.match(command.slice(prefix.length), /^[^']+'$/);
    return command.slice(prefix.length, -1);
  }
  for (const name of [
    'build',
    'build:mac',
    'build:mas',
    'build:win',
    'build:winms',
    'build:snap',
    'publish:all',
    'publish:winms',
  ]) {
    const command = locked('desktop', name);
    assert.match(
      command,
      /yarn clean:build .*yarn build:renderer .*yarn build:main .*yarn install-app-deps .*yarn build:electron/,
    );
    const publish = name.startsWith('publish:') ? 'always' : 'never';
    assert.ok(command.endsWith(`--publish ${publish}`));
  }
  assert.match(
    locked('desktop', 'build:main'),
    /^rimraf \.\/app\/dist && cross-env NODE_ENV=production node scripts\/build\.js$/,
  );
  for (const [name, command] of [
    ['build:electron', 'build -ml --config electron-builder.config.js'],
    ['build:electron:win', 'build -w --config electron-builder-win.config.js'],
    ['build:electron:winms', 'build -w --config electron-builder-ms.config.js'],
    ['build:electron:mac', 'build -m --config electron-builder.config.js'],
    ['build:electron:mas', 'build -m --config electron-builder-mas.config.js'],
    [
      'build:electron:snap',
      'build -l --config electron-builder-snap.config.js',
    ],
  ]) {
    const prepare =
      name === 'build:electron:mas' ? 'yarn build:revenuecat:macos && ' : '';
    assert.equal(
      locked('desktop', name),
      `${prepare}electron-builder ${command}`,
    );
  }
  assert.match(
    locked('ext', 'build:all:v3'),
    /yarn build:v3 .*node .*zip\.js$/,
  );
  assert.match(
    locked('web', 'build:webpack'),
    /yarn clean .*webpack build .*postbuild\.sh$/,
  );
  for (const workspace of Object.values(scripts)) {
    for (const [name, command] of Object.entries(workspace)) {
      if (
        /(^|:)(start|serve|dev)(:|$)/.test(name) ||
        command.includes(' serve ')
      ) {
        assert.doesNotMatch(command, /run-with-heavy-build-lock/);
      }
    }
  }
});

test('CI, explicit parallelism and nested invocations skip both locks', (t) => {
  const { tmp, root, env } = fixture(t);
  for (const flag of [
    'CI',
    'ONEKEY_ALLOW_PARALLEL_BUILDS',
    'ONEKEY_HEAVY_BUILD_LOCK_HELD',
  ]) {
    const result = spawnSync(
      process.execPath,
      args(
        'skip',
        'process.stdout.write(process.env.ONEKEY_HEAVY_BUILD_LOCK_HELD); process.exitCode = 23;',
      ),
      { cwd: tmp, env: { ...env, [flag]: '1' }, encoding: 'utf8' },
    );
    assert.equal(result.status, 23, result.stderr);
    assert.equal(
      result.stdout,
      flag === 'ONEKEY_HEAVY_BUILD_LOCK_HELD' ? '1' : '',
    );
    assert.equal(fs.existsSync(root), false);
  }
});

test('recovers a dead PID and releases locks on nonzero exit', (t) => {
  const { tmp, root, env } = fixture(t);
  const { pid } = spawnSync(process.execPath, ['-e', '']);
  const slot = path.join(root, 'slot-0');
  fs.mkdirSync(slot, { recursive: true });
  fs.writeFileSync(
    path.join(slot, 'owner.json'),
    JSON.stringify({ pid, startedAt: Date.now() }),
  );
  const result = spawnSync(
    process.execPath,
    args('build', 'process.exitCode = 17;'),
    {
      cwd: tmp,
      env: { ...env, ONEKEY_MAX_CONCURRENT_BUILDS: '1' },
      timeout: 8000,
    },
  );
  assert.equal(result.status, 17);
  assert.deepEqual(fs.readdirSync(root), []);
});

test('a nested wrapper can run inside the held worktree', (t) => {
  const { tmp, root, env } = fixture(t);
  const result = spawnSync(
    process.execPath,
    [
      script,
      '--label',
      'outer',
      '--',
      process.execPath,
      ...args('nested', 'process.exitCode = 19;'),
    ],
    { cwd: tmp, env, timeout: 8000 },
  );
  assert.equal(result.status, 19);
  assert.deepEqual(fs.readdirSync(root), []);
});

test('never reclaims a live PID even after more than 30s without a heartbeat', (t) => {
  const now = Date.now();
  const owner = { pid: process.pid, startedAt: now - 60_000 };
  assert.equal(isStale(undefined, now), false);
  assert.equal(isStale(owner, now), false);
  assert.equal(isStale(owner, now - 45_000), false);
  t.mock.method(process, 'kill', () => {
    throw Object.assign(new Error('not permitted'), { code: 'EPERM' });
  });
  assert.equal(isStale(owner, now - 45_000), false);
});

test('only ESRCH confirms a dead owner, regardless of the heartbeat', (t) => {
  const owner = { pid: process.pid };
  for (const code of ['EPERM', 'EACCES', 'ESRCH']) {
    const probe = t.mock.method(process, 'kill', () => {
      throw Object.assign(new Error(code), { code });
    });
    assert.equal(isStale(owner, Date.now()), code === 'ESRCH');
    assert.equal(isStale(owner, Date.now() - 60_000), code === 'ESRCH');
    probe.mock.restore();
  }
});

test('missing or malformed metadata gets a grace period, live owners do not expire', (t) => {
  const { tmp } = fixture(t);
  const dir = path.join(tmp, 'lock');
  const file = path.join(dir, 'owner.json');
  const old = new Date(Date.now() - 60_000);
  for (const data of [undefined, '{', '{"pid":0}', '{"pid":"unknown"}']) {
    fs.mkdirSync(dir);
    if (data) fs.writeFileSync(file, data);
    inspect(dir);
    assert.ok(fs.existsSync(dir));
    fs.utimesSync(data ? file : dir, old, old);
    inspect(dir);
    assert.ok(!fs.existsSync(dir));
  }
  fs.mkdirSync(dir);
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid }));
  fs.utimesSync(file, old, old);
  assert.equal(inspect(dir).pid, process.pid);
  assert.ok(fs.existsSync(file));
});

test('transient inspection failures leave the owner untouched', (t) => {
  const { tmp } = fixture(t);
  const file = path.join(tmp, 'owner.json');
  fs.writeFileSync(file, '{');
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(file, old, old);
  for (const method of ['readdirSync', 'statSync', 'readFileSync']) {
    for (const code of ['EPERM', 'EBUSY']) {
      const failed = t.mock.method(fs, method, () => {
        throw Object.assign(new Error(code), { code });
      });
      assert.doesNotThrow(() => inspect(tmp));
      failed.mock.restore();
      assert.ok(fs.existsSync(file));
    }
  }
});

test(
  'keeps both locks after SIGKILL of the wrapper until the detached build exits',
  { skip: process.platform === 'win32', timeout: 12_000 },
  async (t) => {
    const { tmp, root, env } = fixture(t);
    fs.mkdirSync(path.join(tmp, '.git'));
    const wrapper = spawn(
      process.execPath,
      args(
        'original',
        'setTimeout(() => process.exit(1), 10_000); process.stdout.write(String(process.pid));',
      ),
      { cwd: tmp, env },
    );
    const exited = once(wrapper, 'exit');
    const [ready] = await Promise.race([once(wrapper.stdout, 'data'), exited]);
    const group = Number(ready);
    assert.ok(group > 0);
    wrapper.kill('SIGKILL');
    assert.deepEqual(await exited, [null, 'SIGKILL']);
    const waiter = spawn(process.execPath, args('next', ''), { cwd: tmp, env });
    const done = once(waiter, 'exit');
    try {
      const [message] = await Promise.race([once(waiter.stderr, 'data'), done]);
      assert.match(String(message), /waiting for wt-.*label=original/);
      process.kill(-group, 0);
      for (const name of ['slot-0', `wt-${getWorktreeHash(tmp)}`]) {
        assert.equal(inspect(path.join(root, name))?.processGroupId, group);
      }
    } finally {
      process.kill(group, 'SIGTERM');
    }
    assert.deepEqual(await done, [0, null]);
    assert.throws(() => process.kill(-group, 0), { code: 'ESRCH' });
    assert.deepEqual(fs.readdirSync(root), []);
  },
);

test(
  'forwards SIGHUP and holds both locks until the child finishes cleanup',
  { skip: process.platform === 'win32', timeout: 10_000 },
  async (t) => {
    const { tmp, root, env } = fixture(t);
    const child = spawn(
      process.execPath,
      args(
        'hangup',
        'process.on("SIGHUP", () => process.stdout.write("closing")); process.stdin.resume(); process.stdout.write("ready");',
      ),
      { cwd: tmp, env },
    );
    const exited = once(child, 'exit');
    try {
      await once(child.stdout, 'data');
      const closing = once(child.stdout, 'data');
      child.kill('SIGHUP');
      const [message] = await Promise.race([closing, exited]);
      assert.equal(String(message), 'closing');
      assert.equal(fs.readdirSync(root).length, 2);
      child.stdin.end();
      assert.deepEqual(await exited, [128 + os.constants.signals.SIGHUP, null]);
      assert.deepEqual(fs.readdirSync(root), []);
    } finally {
      child.stdin.end();
    }
  },
);

for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM']) {
  test(
    `holds both locks through grandchild cleanup after ${signal} makes the parent exit`,
    { skip: process.platform === 'win32', timeout: 10_000 },
    async (t) => {
      const { tmp, root, env } = fixture(t);
      const grandchild = `
        const fs = require('node:fs');
        process.on('${signal}', () => setTimeout(() => {
          const locks = fs.readdirSync(${JSON.stringify(root)});
          fs.writeFileSync('cleanup.json', JSON.stringify(locks));
          process.exit(0);
        }, 400));
        setTimeout(() => process.exit(2), 6000);
        process.stdout.write('ready');
      `;
      const parent = `
        process.on('${signal}', () => process.exit(0));
        require('node:child_process').spawn(
          process.execPath, ['-e', ${JSON.stringify(grandchild)}], { stdio: 'inherit' },
        );
      `;
      const wrapper = spawn(process.execPath, args('tree', parent), {
        cwd: tmp,
        env,
      });
      const closed = once(wrapper, 'close');
      const [ready] = await Promise.race([
        once(wrapper.stdout, 'data'),
        closed,
      ]);
      assert.equal(String(ready), 'ready');
      const locks = fs.readdirSync(root);
      assert.equal(locks.length, 2);
      wrapper.kill(signal);
      assert.deepEqual(await closed, [
        128 + os.constants.signals[signal],
        null,
      ]);
      assert.deepEqual(
        JSON.parse(fs.readFileSync(path.join(tmp, 'cleanup.json'), 'utf8')),
        locks,
      );
      assert.deepEqual(fs.readdirSync(root), []);
    },
  );
}

test(
  'kills a grandchild that outlasts the grace period before releasing either lock',
  { skip: process.platform === 'win32', timeout: 12_000 },
  async (t) => {
    const { tmp, root, env } = fixture(t);
    const grandchild = `
      const fs = require('node:fs');
      process.on('SIGTERM', () => {
        fs.writeFileSync('forwarded', 'yes');
        setInterval(() => {
          if (fs.readdirSync(${JSON.stringify(root)}).length !== 2)
            fs.writeFileSync('unlocked', 'yes');
        }, 20);
      });
      setTimeout(() => {
        fs.writeFileSync('survived', 'yes');
        process.exit(0);
      }, 6500);
      process.stdout.write(JSON.stringify([process.ppid, process.pid]));
    `;
    const parent = `
      process.on('SIGTERM', () => process.exit(0));
      require('node:child_process').spawn(
        process.execPath, ['-e', ${JSON.stringify(grandchild)}], { stdio: 'inherit' },
      );
    `;
    const wrapper = spawn(process.execPath, args('stubborn', parent), {
      cwd: tmp,
      env,
    });
    // Inherited stdio can keep 'close' pending well past a premature unlock.
    const exited = once(wrapper, 'exit');
    const [ready] = await Promise.race([once(wrapper.stdout, 'data'), exited]);
    const [group, worker] = JSON.parse(String(ready));
    assert.equal(fs.readdirSync(root).length, 2);
    wrapper.kill('SIGTERM');
    const result = await exited;
    assert.ok(fs.existsSync(path.join(tmp, 'forwarded')));
    assert.throws(() => process.kill(-group, 0), { code: 'ESRCH' });
    assert.throws(() => process.kill(worker, 0), { code: 'ESRCH' });
    assert.equal(fs.existsSync(path.join(tmp, 'survived')), false);
    assert.equal(fs.existsSync(path.join(tmp, 'unlocked')), false);
    assert.deepEqual(fs.readdirSync(root), []);
    assert.deepEqual(result, [143, null]);
  },
);

test('escalates even if the leader ignores SIGINT and waits for ESRCH after SIGKILL', async (t) => {
  const signals = new EventEmitter();
  const child = Object.assign(new EventEmitter(), { pid: 123 });
  const killed = Promise.withResolvers();
  let gone = false;
  const kill = t.mock.method(process, 'kill', (pid, signal) => {
    assert.equal(pid, -child.pid);
    if (gone) throw Object.assign(new Error('gone'), { code: 'ESRCH' });
    if (signal === 'SIGKILL') {
      child.emit('exit', null, 'SIGKILL');
      killed.resolve();
    }
    return true;
  });
  const monitor = monitorBuild({
    windows: false,
    detached: true,
    signals,
    graceMs: 0,
  });
  const done = monitor.waitForExit(child);
  signals.emit('SIGINT');
  await killed.promise;
  assert.equal(await Promise.race([done, sleep(0, 'held')]), 'held');
  gone = true;
  assert.deepEqual(await done, [130, null]);
  assert.deepEqual(
    kill.mock.calls.map((call) => call.arguments[1]).filter(Boolean),
    ['SIGINT', 'SIGKILL'],
  );
  assert.equal(monitor.remainingGroup, undefined);
  assert.equal(signals.listenerCount('SIGINT'), 0);
});

test('keeps locks recoverable only after an unresponsive group disappears', async (t) => {
  const signals = new EventEmitter();
  const child = Object.assign(new EventEmitter(), {
    pid: 123,
    unref: t.mock.fn(),
  });
  let gone = false;
  t.mock.method(console, 'warn', () => {});
  t.mock.method(process, 'kill', (pid) => {
    const code = pid === -child.pid && !gone ? 'EPERM' : 'ESRCH';
    throw Object.assign(new Error(code), { code });
  });
  const monitor = monitorBuild({
    windows: false,
    detached: true,
    signals,
    graceMs: 0,
    killWaitMs: 0,
  });
  const done = monitor.waitForExit(child);
  signals.emit('SIGHUP');
  assert.deepEqual(await done, [129, null]);
  assert.equal(child.unref.mock.callCount(), 1);
  assert.equal(monitor.remainingGroup, child.pid);
  const owner = { pid: 456, processGroupId: monitor.remainingGroup };
  assert.equal(isStale(owner, Date.now() - 60_000), false);
  gone = true;
  assert.equal(isStale(owner, Date.now()), true);
});

test('Windows interruptions terminate the tree and wait for child exit even on fallback', async (t) => {
  for (const [signal, outcome] of [
    ['SIGBREAK', 'success'],
    ['SIGINT', 'throw'],
    ['SIGTERM', 'failure'],
  ]) {
    const signals = new EventEmitter();
    const child = Object.assign(new EventEmitter(), {
      pid: 123,
      kill: t.mock.fn(),
    });
    const terminate = t.mock.method(childProcess, 'spawnSync', () => {
      if (outcome === 'throw') throw new Error('taskkill unavailable');
      return { status: outcome === 'success' ? 0 : 1 };
    });
    const monitor = monitorBuild({ windows: true, signals });
    const done = monitor.waitForExit(child);
    signals.emit(signal);
    assert.equal(terminate.mock.callCount(), 1);
    const [command, flags] = terminate.mock.calls[0].arguments;
    assert.match(command, /^taskkill(\.exe)?$/i);
    assert.deepEqual(flags, ['/PID', String(child.pid), '/T', '/F']);
    assert.equal(child.kill.mock.callCount(), outcome === 'success' ? 0 : 1);
    if (outcome !== 'success') {
      assert.deepEqual(child.kill.mock.calls[0].arguments, ['SIGTERM']);
    }
    assert.equal(await Promise.race([done, sleep(0, 'held')]), 'held');
    child.emit('exit', 1, null);
    assert.deepEqual(await done, [1, null]);
    terminate.mock.restore();
  }
});

test('a failed Windows fallback kill does not count as child exit', async (t) => {
  const signals = new EventEmitter();
  const child = Object.assign(new EventEmitter(), {
    pid: 123,
    kill: () => child.emit('error', new Error('access denied')),
  });
  t.mock.method(childProcess, 'spawnSync', () => ({ status: null }));
  const warn = t.mock.method(console, 'warn', () => {});
  const monitor = monitorBuild({ windows: true, signals });
  const done = monitor.waitForExit(child);
  signals.emit('SIGBREAK');
  assert.equal(await Promise.race([done, sleep(0, 'held')]), 'held');
  assert.equal(warn.mock.callCount(), 1);
  child.emit('exit', 1, null);
  assert.deepEqual(await done, [1, null]);
  assert.equal(signals.listenerCount('SIGBREAK'), 0);
  assert.equal(child.listenerCount('error'), 0);
});

test('a spawn failure without a PID releases the monitor', async () => {
  const signals = new EventEmitter();
  const child = new EventEmitter();
  const monitor = monitorBuild({ windows: false, detached: true, signals });
  const done = monitor.waitForExit(child);
  child.emit('error', new Error('spawn failed'));
  await assert.rejects(done, /spawn failed/);
  assert.equal(signals.listenerCount('SIGHUP'), 0);
});

test(
  'renews both leases and releases them on SIGTERM',
  {
    skip: process.platform === 'win32', // Windows forcibly terminates a PID on child.kill().
    timeout: 15_000,
  },
  async (t) => {
    const { tmp, root, env } = fixture(t);
    fs.mkdirSync(path.join(tmp, '.git'));
    const child = spawn(
      process.execPath,
      args(
        'heartbeat',
        'process.stdout.write("ready"); process.stdin.resume();',
      ),
      { cwd: tmp, env },
    );
    const exited = once(child, 'exit');
    try {
      await once(child.stdout, 'data');
      const dirs = ['slot-0', `wt-${getWorktreeHash(tmp)}`];
      const files = dirs.map((name) => {
        const dir = path.join(root, name);
        return path.join(dir, fs.readdirSync(dir)[0]);
      });
      const before = files.map((file) => fs.statSync(file).mtimeMs);
      await sleep(5500);
      files.forEach((file, i) =>
        assert.ok(fs.statSync(file).mtimeMs > before[i]),
      );
      child.kill('SIGTERM');
      assert.deepEqual(await exited, [143, null]);
      assert.deepEqual(fs.readdirSync(root), []);
    } finally {
      child.stdin.end();
    }
  },
);

test(
  'serializes workspaces in one worktree and queues a third worktree behind two slots',
  { timeout: 20_000 },
  async (t) => {
    const { tmp, root, env } = fixture(t);
    const children = [];
    function start(tree, label) {
      const cwd = path.join(tmp, tree, 'apps', label);
      fs.mkdirSync(cwd, { recursive: true });
      fs.writeFileSync(path.join(tmp, tree, '.git'), 'gitdir: test');
      const child = spawn(
        process.execPath,
        args(
          label,
          'process.stdout.write(process.env.ONEKEY_HEAVY_BUILD_LOCK_HELD); process.stdin.resume();',
        ),
        { cwd, env },
      );
      children.push(child);
      return {
        ready: once(child.stdout, 'data').then(([data]) =>
          assert.equal(data.toString(), '1'),
        ),
        waiting: once(child.stderr, 'data').then(([data]) => data.toString()),
        done: once(child, 'exit'),
        stop: () => child.stdin.end(),
      };
    }
    try {
      const web = start('one', 'web');
      await web.ready;
      const desktop = start('one', 'desktop');
      const ext = start('two', 'ext');
      await ext.ready;
      const queued = start('three', 'queued');
      assert.match(await desktop.waiting, /pid=\d+.*label=web.*cwd=/);
      assert.match(await queued.waiting, /pid=\d+.*label=ext.*cwd=/);
      ext.stop();
      await queued.ready;
      web.stop();
      await desktop.ready;
      desktop.stop();
      queued.stop();
      for (const build of [web, ext, desktop, queued]) {
        assert.deepEqual(await build.done, [0, null]);
      }
      assert.deepEqual(fs.readdirSync(root), []);
    } finally {
      for (const child of children) child.stdin.end();
    }
  },
);
