#!/usr/bin/env node
const childProcess = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');

const { getWorktreeHash, shortHash } = require('./worktree-cache');

function buildLimit(memory, override) {
  const limit = Number(override);
  if (Number.isSafeInteger(limit) && limit > 0) return limit;
  return memory >= 48 * 1024 ** 3 ? 2 : 1;
}

function lockRoot(tmp) {
  const user = process.getuid?.() ?? os.userInfo().username;
  return path.join(tmp, `onekey-heavy-build-locks-${shortHash(String(user))}`);
}

function worktreeRoot(cwd) {
  // A worktree's .git can be a file. Yarn also sets PROJECT_CWD in archives.
  for (let dir = cwd; dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
  }
  return process.env.PROJECT_CWD || cwd;
}

function isGone(pid) {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    // EPERM means the process is alive. Only ESRCH proves it is gone.
    return error.code === 'ESRCH';
  }
}

function isStale(owner, mtimeMs) {
  const pid = owner?.pid;
  if (Number.isInteger(pid) && pid > 0 && pid <= 0x7f_ff_ff_ff) {
    return (
      isGone(pid) && (!owner.processGroupId || isGone(-owner.processGroupId))
    );
  }
  // The owner file can be missing or partial immediately after mkdir.
  return Date.now() - mtimeMs > 30_000;
}

function release({ dir, file }) {
  // Only unlink this owner's file. If two waiters saw a stale owner, the
  // second cannot unlink its successor. rmdir also requires an empty directory.
  try {
    if (file) fs.unlinkSync(file);
    fs.rmdirSync(dir);
  } catch (error) {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) {
      console.warn(`[heavy-build] Cannot release ${dir}: ${error.message}`);
    }
  }
}

function inspect(dir) {
  try {
    const [name] = fs.readdirSync(dir);
    const file = name && path.join(dir, name);
    const { mtimeMs, ino } = fs.statSync(file || dir);
    let owner;
    try {
      if (file) owner = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    if (isStale(owner, mtimeMs)) {
      const current = fs.statSync(file || dir);
      if (current.ino === ino && current.mtimeMs === mtimeMs) {
        release({ dir, file });
      }
      return undefined;
    }
    return owner;
  } catch (error) {
    // A busy or inaccessible owner is still holding the lock. Retry on
    // the next acquisition pass without touching its file.
    if (!['ENOENT', 'EPERM', 'EBUSY', 'EACCES'].includes(error.code)) {
      throw error;
    }
    return undefined;
  }
}

function tryAcquire(dir, owner) {
  try {
    fs.mkdirSync(dir);
  } catch (error) {
    if (error.code === 'EEXIST') return undefined;
    throw error;
  }
  const file = path.join(dir, `${randomUUID()}.json`);
  try {
    fs.writeFileSync(file, JSON.stringify(owner), { flag: 'wx' });
    return { dir, file, owner };
  } catch (error) {
    release({ dir, file });
    throw error;
  }
}

function recordProcessGroup({ dir, file, owner }, processGroupId) {
  // Stage outside the lock directory: inspect reads its only entry as owner.
  const temp = path.join(path.dirname(dir), `${path.basename(file)}.tmp`);
  try {
    fs.writeFileSync(temp, JSON.stringify({ ...owner, processGroupId }), {
      flag: 'wx',
    });
    fs.renameSync(temp, file);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
}

async function acquire(root, name, count, owner) {
  let nextLog = Date.now() + 3000;
  for (;;) {
    const waiting = [];
    for (let i = 0; i < count; i += 1) {
      const dir = path.join(root, name === 'slot' ? `slot-${i}` : name);
      const lock = tryAcquire(dir, owner);
      if (lock) return lock;
      const other = inspect(dir);
      if (other) {
        waiting.push(`pid=${other.pid} label=${other.label} cwd=${other.cwd}`);
      }
    }
    if (Date.now() >= nextLog) {
      console.error(
        `[heavy-build] ${owner.label} waiting for ${name}: ${waiting.join(' | ') || 'owner starting'}`,
      );
      nextLog = Date.now() + 10_000;
    }
    await sleep(500);
  }
}

async function waitForProcessGroup(pid, timeoutMs) {
  const deadline = performance.now() + timeoutMs;
  while (!isGone(-pid)) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) return false;
    await sleep(Math.min(40, remaining));
  }
  return true;
}

async function stopProcessGroup(pid, graceMs, killWaitMs) {
  if (await waitForProcessGroup(pid, graceMs)) return true;
  try {
    process.kill(-pid, 'SIGKILL');
  } catch (error) {
    if (error.code === 'ESRCH') return true;
    console.warn(
      `[heavy-build] Cannot kill process group ${pid}: ${error.message}`,
    );
  }
  // Sending SIGKILL does not imply the workers have exited or been reaped.
  return waitForProcessGroup(pid, killWaitMs);
}

function stopWindowsTree(child) {
  // Try the tree before killing the parent makes its descendants unreachable.
  try {
    const { status } = childProcess.spawnSync(
      'taskkill.exe',
      ['/PID', String(child.pid), '/T', '/F'],
      { stdio: 'ignore', windowsHide: true, timeout: 10_000 },
    );
    if (status === 0) return;
  } catch {
    // Starting the tree termination command can itself fail.
  }
  child.kill('SIGTERM');
}

function waitForChildExit(child) {
  // A failed spawn has no PID and only emits an error. Once running, a
  // failed kill can also emit an error while the build is still alive.
  if (!child.pid) return once(child, 'exit');
  return new Promise((resolve) => {
    const reportError = (error) => {
      console.warn(`[heavy-build] Child process error: ${error.message}`);
    };
    child.on('error', reportError);
    child.once('exit', (code, signal) => {
      child.off('error', reportError);
      resolve([code, signal]);
    });
  });
}

function monitorBuild({
  windows,
  detached,
  signals = process,
  graceMs = 5000,
  killWaitMs = 5000,
}) {
  let child;
  let interrupted;
  let remainingGroup;
  const stopping = Promise.withResolvers();
  const stop = (signal) => {
    if (!child?.pid) process.exit(128 + os.constants.signals[signal]);
    if (!windows) interrupted ??= signal;
    try {
      if (windows) {
        stopWindowsTree(child);
      } else if (detached) {
        // Start the grace period even when the group leader ignores the signal.
        stopping.resolve([null, signal]);
        process.kill(-child.pid, signal);
      } else {
        child.kill(signal);
      }
    } catch (error) {
      // A signal can race the child's exit. Keep waiting for the exit event.
      if (error.code !== 'ESRCH') {
        console.warn(`[heavy-build] Cannot stop child: ${error.message}`);
      }
    }
  };
  const handlers = new Map();
  for (const signal of ['SIGINT', 'SIGTERM', windows ? 'SIGBREAK' : 'SIGHUP']) {
    const handler = () => stop(signal);
    handlers.set(signal, handler);
    signals.on(signal, handler);
  }
  return {
    stop,
    get remainingGroup() {
      return remainingGroup;
    },
    async waitForExit(build) {
      child = build;
      try {
        const exit = waitForChildExit(child);
        const result = detached
          ? await Promise.race([exit, stopping.promise])
          : await exit;
        if (detached && (interrupted || result[1])) {
          if (!(await stopProcessGroup(child.pid, graceMs, killWaitMs))) {
            remainingGroup = child.pid;
            child.unref();
            console.warn(
              `[heavy-build] Keeping locks for process group ${remainingGroup}`,
            );
          }
        }
        return interrupted
          ? [128 + os.constants.signals[interrupted], null]
          : result;
      } finally {
        for (const [signal, handler] of handlers) signals.off(signal, handler);
      }
    },
  };
}

async function run([flag, label, separator, command, ...args]) {
  if (flag !== '--label' || !label || separator !== '--' || !command) {
    throw new Error('Usage: --label <build> -- <command> [args...]');
  }
  const { env } = process;
  const bypass =
    env.CI ||
    env.ONEKEY_ALLOW_PARALLEL_BUILDS === '1' ||
    env.ONEKEY_HEAVY_BUILD_LOCK_HELD === '1';
  const windows = process.platform === 'win32';
  // A local outer build owns its own POSIX process group, including Yarn's
  // grandchildren. Nested builds stay in that group.
  const detached = !windows && !bypass;
  const monitor = monitorBuild({ windows, detached });
  const held = [];

  if (!bypass) {
    const root = lockRoot(os.tmpdir());
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    const stat = fs.lstatSync(root);
    if (!stat.isDirectory() || (!windows && stat.uid !== process.getuid())) {
      throw new Error(`Invalid lock directory: ${root}`);
    }
    const cwd = process.cwd();
    const owner = { pid: process.pid, cwd, label, startedAt: Date.now() };
    process.once('exit', () => {
      if (monitor.remainingGroup) return;
      for (const lock of held.toReversed()) release(lock);
    });
    // Keep the worktree alive while waiting for a global slot.
    const heartbeat = setInterval(() => {
      try {
        const now = new Date();
        for (const { file } of held) fs.utimesSync(file, now, now);
      } catch (error) {
        clearInterval(heartbeat);
        console.error(`[heavy-build] Lost lock: ${error.message}`);
        monitor.stop('SIGTERM');
      }
    }, 5000).unref();
    const hash = getWorktreeHash(worktreeRoot(cwd));
    held.push(await acquire(root, `wt-${hash}`, 1, owner));
    const slots = buildLimit(os.totalmem(), env.ONEKEY_MAX_CONCURRENT_BUILDS);
    held.push(await acquire(root, 'slot', slots, owner));
  }

  // Windows cannot spawn yarn.cmd directly. Use the pinned Yarn CLI and
  // let its portable shell parse the original workspace script.
  const useYarnCli = windows && command === 'yarn';
  if (useYarnCli) {
    const version = require('../../package.json').packageManager.split('@')[1];
    args.unshift(
      path.resolve(__dirname, '../../.yarn/releases', `yarn-${version}.cjs`),
    );
  }
  const child = childProcess.spawn(
    useYarnCli ? process.execPath : command,
    args,
    {
      env: bypass ? env : { ...env, ONEKEY_HEAVY_BUILD_LOCK_HELD: '1' },
      stdio: 'inherit',
      detached,
    },
  );
  const exit = monitor.waitForExit(child);
  if (detached && child.pid) {
    // SIGKILL skips the exit handler. Publish both leases before yielding.
    try {
      for (const lock of held) recordProcessGroup(lock, child.pid);
    } catch (error) {
      monitor.stop('SIGTERM');
      await exit;
      throw error;
    }
  }
  const [code, signal] = await exit;
  process.exitCode = code ?? 128 + os.constants.signals[signal];
}

if (require.main === module) {
  run(process.argv.slice(2)).catch((error) => {
    console.error('[heavy-build]', error.message);
    process.exitCode = 1;
  });
}

module.exports = { buildLimit, inspect, isStale, lockRoot, monitorBuild };
