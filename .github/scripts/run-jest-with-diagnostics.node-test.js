const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');

function runWrapper(t, code, budgetMs) {
  const dir = mkdtempSync(join(tmpdir(), 'jest-nightly-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const startedAt = Date.now();
  const logPath = join(dir, 'jest.log');
  const result = spawnSync(
    process.execPath,
    [
      join(__dirname, 'run-jest-with-diagnostics.cjs'),
      String(startedAt),
      String(startedAt + budgetMs),
      dir,
      logPath,
      process.execPath,
      '-e',
      code,
    ],
    { encoding: 'utf8', timeout: 20_000 },
  );
  assert.ifError(result.error);
  const snapshots = readFileSync(join(dir, 'jest-heartbeat.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  return {
    result,
    final: snapshots.at(-1),
    log: readFileSync(logPath, 'utf8'),
  };
}

test('keeps Jest output and its exit code', (t) => {
  const { result, final, log } = runWrapper(
    t,
    'console.error("assertion failed"); process.exitCode = 7;',
    10_000,
  );
  assert.equal(result.status, 7);
  assert.match(result.stdout, /assertion failed/);
  assert.match(log, /assertion failed/);
  assert.equal(final.reason, 'exit');
  assert.equal(final.exitCode, 7);
});

test('snapshots the pending suite and kills a TERM-resistant descendant', (t) => {
  const { result, final } = runWrapper(
    t,
    `
      const { appendFileSync } = require('node:fs');
      const { spawn } = require('node:child_process');
      const child = spawn(process.execPath, [
        '-e',
        'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);',
      ], { stdio: 'ignore' });
      console.log('worker=' + child.pid);
      for (const entry of [
        { event: 'run-start', total: 1 },
        { event: 'suite-dispatch', path: 'packages/hang.test.ts' },
      ]) {
        appendFileSync(
          process.env.JEST_TIMELINE_PATH,
          JSON.stringify({ ...entry, at: Date.now() }) + '\\n',
        );
      }
      setInterval(() => {}, 1000);
    `,
    4500,
  );
  assert.equal(result.status, 124);
  assert.match(result.stdout, /packages\/hang\.test\.ts/);
  assert.equal(final.reason, 'deadline');
  assert.equal(final.exitCode, 124);
  assert.equal(final.progress.pending[0]?.path, 'packages/hang.test.ts');
  const [, pid] = result.stdout.match(/worker=(\d+)/);
  assert.ok(final.processes.some((process) => process.pid === Number(pid)));
  const worker = spawnSync('ps', ['-p', pid, '-o', 'stat='], {
    encoding: 'utf8',
  });
  assert.ifError(worker.error);
  assert.ok(worker.status === 1 || worker.stdout.trim().startsWith('Z'));
});
