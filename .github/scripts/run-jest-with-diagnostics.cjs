// cspell:words statfs bavail
const { execFileSync, spawn } = require('node:child_process');
const {
  appendFileSync,
  createWriteStream,
  readFileSync,
  statfsSync,
  writeFileSync,
} = require('node:fs');
const {
  constants: { signals },
} = require('node:os');
const { basename, join } = require('node:path');

const heartbeatMs = 60_000;
const terminateGraceMs = 5000;
const killGraceMs = 2000;

function readOptional(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EACCES') {
      return '';
    }
    throw error;
  }
}

function readProgress(timelinePath, now) {
  const pending = new Map();
  let completed = 0;
  let phase = 'startup';
  let total;
  let lastEventAt;
  // The reporter is the sole writer. Ignore an incomplete line during an append.
  const lines = readFileSync(timelinePath, 'utf8').split('\n').slice(0, -1);
  for (const line of lines) {
    const entry = JSON.parse(line);
    lastEventAt = entry.at;
    switch (entry.event) {
      case 'run-start':
        phase = 'running';
        total = entry.total;
        break;
      case 'suite-dispatch':
        pending.set(entry.path, entry.at);
        break;
      case 'suite-result':
        completed += 1;
        pending.delete(entry.path);
        break;
      case 'finalization-start':
        phase = 'finalizing';
        break;
    }
  }
  return {
    phase,
    total,
    completed,
    lastEventAt,
    pending: Array.from(pending, ([path, dispatchedAt]) => ({
      path,
      dispatchedAt,
      pendingMs: now - dispatchedAt,
    })),
  };
}

function groupProcesses(groupId) {
  if (!groupId) return [];
  const output = execFileSync(
    'ps',
    ['-axo', 'pid=,ppid=,pgid=,comm=,stat=,time=,rss='],
    { encoding: 'utf8', timeout: 3000 },
  );
  return output.split('\n').flatMap((line) => {
    const match = line.match(
      /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+?)\s+(\S+)\s+([\d.:-]+)\s+(\d+)\s*$/,
    );
    if (!match) return [];
    const [, pid, ppid, group, comm, state, time, rss] = match;
    if (Number(group) !== groupId) return [];
    const [hoursAndBelow, days] = time.split('-').toReversed();
    const cpuSeconds = hoursAndBelow
      .split(':')
      .reduce((seconds, field) => seconds * 60 + Number(field), 0);
    return [
      {
        pid: Number(pid),
        ppid: Number(ppid),
        comm: basename(comm),
        state,
        cpuSeconds: Number(days || 0) * 86_400 + cpuSeconds,
        rssKiB: Number(rss),
      },
    ];
  });
}

function hostResources() {
  const memory = readOptional('/proc/meminfo').match(/^MemAvailable:\s+(\d+)/m);
  const cgroup = readOptional('/proc/self/cgroup').match(/^0::(.*)$/m);
  const cgroupPaths = cgroup && cgroup[1] !== '/' ? [cgroup[1], '/'] : ['/'];
  const memoryEvents = cgroupPaths
    .map((path) => {
      const counters = readOptional(
        join('/sys/fs/cgroup', path, 'memory.events'),
      ).matchAll(/^(oom|oom_kill|oom_group_kill) (\d+)$/gm);
      return {
        path,
        counters: Object.fromEntries(
          Array.from(counters, ([, name, count]) => [name, Number(count)]),
        ),
      };
    })
    .filter(({ counters }) => Object.keys(counters).length);
  const { bavail, bsize } = statfsSync(process.cwd());
  return {
    memAvailableKiB: memory ? Number(memory[1]) : undefined,
    diskAvailableBytes: bavail * bsize,
    memoryEvents,
  };
}

function collect(read) {
  try {
    return read();
  } catch (error) {
    return { error: error.code || error.name };
  }
}

function signalGroup(groupId, signal) {
  if (!groupId) return false;
  try {
    // A negative PID targets the process group created by detached spawn.
    process.kill(-groupId, signal);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    throw error;
  }
}

function run() {
  const [startedAtArg, deadlineArg, diagnosticsDir, logPath, command, ...args] =
    process.argv.slice(2);
  const startedAt = Number(startedAtArg);
  const deadline = Number(deadlineArg);
  if (
    !Number.isSafeInteger(startedAt) ||
    !Number.isSafeInteger(deadline) ||
    startedAt <= 0 ||
    deadline <= startedAt ||
    !diagnosticsDir ||
    !logPath ||
    !command
  ) {
    console.error(
      'Usage: node run-jest-with-diagnostics.cjs <job-start-ms> <deadline-ms> <diagnostics-dir> <log-path> <command> [args...]',
    );
    process.exitCode = 1;
    return;
  }

  const timelinePath = join(diagnosticsDir, 'jest-timeline.jsonl');
  const heartbeatPath = join(diagnosticsDir, 'jest-heartbeat.jsonl');
  writeFileSync(timelinePath, '');
  writeFileSync(heartbeatPath, '');
  const log = createWriteStream(logPath);
  const child =
    Date.now() < deadline
      ? spawn(command, args, {
          detached: true,
          env: { ...process.env, JEST_TIMELINE_PATH: timelinePath },
          stdio: ['inherit', 'pipe', 'pipe'],
        })
      : undefined;
  let stopping = false;
  let finished = false;
  let escalation;
  let forceExit;

  function print(line) {
    console.log(line);
    if (!log.destroyed) log.write(`${line}\n`);
  }

  function snapshot(reason, exitCode) {
    const at = Date.now();
    const progress = collect(() => readProgress(timelinePath, at));
    const data = {
      at,
      reason,
      exitCode,
      jobElapsedMs: at - startedAt,
      deadline,
      progress,
      processes: collect(() => groupProcesses(child?.pid)),
      host: collect(hostResources),
    };
    try {
      appendFileSync(heartbeatPath, `${JSON.stringify(data)}\n`);
    } catch (error) {
      print(
        `[jest-diagnostics] Could not write heartbeat: ${error.code || error.name}`,
      );
    }
    const pending = progress.pending || [];
    const tasks = pending.map(
      ({ path, pendingMs }) =>
        `${JSON.stringify(path)} (${Math.floor(pendingMs / 1000)}s)`,
    );
    const processes = Array.isArray(data.processes) ? data.processes : [];
    const rssKiB = processes.reduce((sum, process) => sum + process.rssKiB, 0);
    const cpuSeconds = processes.reduce(
      (sum, process) => sum + process.cpuSeconds,
      0,
    );
    const oomKills = (data.host.memoryEvents || [])
      .map(({ counters }) => counters.oom_kill)
      .join('/');
    print(
      `[jest-diagnostics] ${reason}: phase=${progress.phase || 'timeline-unavailable'} ` +
        `jobElapsed=${Math.floor(data.jobElapsedMs / 1000)}s ` +
        `completed=${progress.completed ?? '?'}/${progress.total ?? '?'} pending=${pending.length}${
          tasks.length ? ` [${tasks.join(', ')}]` : ''
        }${
          exitCode === undefined ? '' : ` exit=${exitCode}`
        } processes=${data.processes.error ? 'unavailable' : processes.length}` +
        ` rssKiB=${data.processes.error ? '?' : rssKiB} survivingGroupCpuSeconds=${data.processes.error ? '?' : cpuSeconds.toFixed(1)}` +
        ` memAvailableKiB=${data.host.memAvailableKiB ?? '?'} cgroupOomKills=${oomKills || '?'}`,
    );
  }

  function finish(code) {
    if (finished) return;
    finished = true;
    clearInterval(heartbeat);
    clearTimeout(timeout);
    clearTimeout(escalation);
    clearTimeout(forceExit);
    process.exitCode = code;
    log.end();
  }

  function stop(reason, code, signal) {
    if (stopping || finished) return;
    stopping = true;
    clearInterval(heartbeat);
    clearTimeout(timeout);
    snapshot(reason, code);
    if (!signalGroup(child?.pid, signal)) {
      finish(code);
      return;
    }
    escalation = setTimeout(() => {
      signalGroup(child.pid, 'SIGKILL');
      // A descendant outside the group may still hold the stdio pipes open.
      forceExit = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        child.unref();
        finish(code);
      }, killGraceMs);
    }, terminateGraceMs);
    child.once('close', () => {
      if (!signalGroup(child.pid, 0)) finish(code);
    });
  }

  const heartbeat = child
    ? setInterval(() => snapshot('heartbeat'), heartbeatMs)
    : undefined;
  const timeout = child
    ? setTimeout(
        () => stop('deadline', 124, 'SIGTERM'),
        Math.max(0, deadline - Date.now()),
      )
    : undefined;
  process.on('SIGINT', () => stop('cancelled', 130, 'SIGINT'));
  process.on('SIGTERM', () => stop('cancelled', 143, 'SIGTERM'));
  log.on('error', (error) => {
    console.error(
      `[jest-diagnostics] Could not write Jest output: ${error.code || error.name}`,
    );
    stop('log-error', 1, 'SIGTERM');
  });
  if (!child) {
    stop('deadline', 124, 'SIGTERM');
    return;
  }

  for (const stream of [child.stdout, child.stderr]) {
    stream.pipe(process.stdout, { end: false });
    stream.pipe(log, { end: false });
  }
  child.once('error', (error) => {
    console.error(
      `[jest-diagnostics] Could not start Jest: ${error.code || error.name}`,
    );
    stop('spawn-error', 1, 'SIGTERM');
  });
  child.once('close', (code, signal) => {
    if (stopping || finished) return;
    if (Date.now() >= deadline) {
      stop('deadline', 124, 'SIGTERM');
      return;
    }
    const signalNumber = signals[signal];
    const exitCode = code ?? (signalNumber ? 128 + signalNumber : 1);
    snapshot('exit', exitCode);
    if (signalGroup(child.pid, 'SIGTERM')) {
      clearInterval(heartbeat);
      clearTimeout(timeout);
      escalation = setTimeout(() => {
        signalGroup(child.pid, 'SIGKILL');
        finish(exitCode);
      }, terminateGraceMs);
      return;
    }
    finish(exitCode);
  });
  snapshot('start');
}

run();
