/* cspell:words lavamoat */
const assert = require('node:assert/strict');
const test = require('node:test');

const {
  BYPASS_LABEL,
  COMMENT_MARKER,
  computeMedian,
  evaluateBudget,
  extractMetricsFromJobs,
  hasLockfileChange,
  isInfraPr,
  renderComment,
  runnerMultiplier,
} = require('./ci-budget-gate');

test('isInfraPr and hasLockfileChange classify PR file sets accurately', () => {
  assert.equal(isInfraPr(['packages/kit/src/views/Home.tsx']), false);
  assert.equal(isInfraPr(['.github/workflows/lint.yml']), true);
  assert.equal(isInfraPr(['development/lavamoat/supply-chain.cjs']), true);
  assert.equal(isInfraPr(['package.json']), true);

  assert.equal(hasLockfileChange(['.github/workflows/lint.yml']), false);
  assert.equal(hasLockfileChange(['yarn.lock']), true);
  assert.equal(hasLockfileChange(['patches/foo+1.0.0.patch']), true);
});

test('runnerMultiplier applies GitHub Actions OS billing weights', () => {
  assert.equal(runnerMultiplier(['ubuntu-24.04']), 1);
  assert.equal(runnerMultiplier(['windows-2025']), 2);
  assert.equal(runnerMultiplier(['macos-26']), 10);
});

test('computeMedian returns P50 for odd, even, and empty arrays', () => {
  assert.equal(computeMedian([]), null);
  assert.equal(computeMedian([300, 100, 200]), 200);
  assert.equal(computeMedian([100, 200, 300, 400]), 250);
});

test('extractMetricsFromJobs sums weighted runner minutes and extracts max install and lint times', () => {
  const jobs = [
    {
      name: 'lint (24.x)',
      labels: ['ubuntu-24.04'],
      conclusion: 'success',
      started_at: '2026-12-10T10:00:00Z',
      completed_at: '2026-12-10T10:08:00Z',
      steps: [
        {
          name: 'Install dependencies',
          started_at: '2026-12-10T10:00:10Z',
          completed_at: '2026-12-10T10:01:00Z',
        },
      ],
    },
    {
      name: 'Skipped job',
      labels: ['macos-26'],
      conclusion: 'skipped',
      started_at: '2026-12-10T10:00:00Z',
      completed_at: '2026-12-10T10:10:00Z',
      steps: [],
    },
    {
      name: 'macOS build',
      labels: ['macos-26'],
      conclusion: 'success',
      started_at: '2026-12-10T10:00:00Z',
      completed_at: '2026-12-10T10:02:00Z',
      steps: [],
    },
  ];

  const metrics = extractMetricsFromJobs(jobs);
  assert.equal(metrics.maxInstallSec, 50);
  assert.equal(metrics.maxLintWallSec, 480);
  assert.equal(metrics.totalJobs, 2);
  // 8m * 1x + 2m * 10x = 28.0 weighted runner-minutes
  assert.equal(metrics.weightedRunnerMinutes, 28);
});

test('evaluateBudget flags #14994-style install regressions when yarn.lock is unchanged', () => {
  const metrics = {
    maxInstallSec: 460,
    installStepLabel: 'lint (24.x) / Install dependencies',
    maxLintWallSec: 720,
    weightedRunnerMinutes: 64,
    totalJobs: 8,
  };
  const baseline = {
    lintWallP50Sec: 420,
    installP50Sec: 40,
    weightedRunnerMinutesP50: 25,
  };

  const failed = evaluateBudget({
    metrics,
    baseline,
    lockfileChanged: false,
    bypassed: false,
  });
  assert.equal(failed.verdict, 'FAIL');
  assert.equal(failed.breachedCount, 3);

  const approved = evaluateBudget({
    metrics,
    baseline,
    lockfileChanged: false,
    bypassed: true,
  });
  assert.equal(approved.verdict, 'BYPASSED');

  // Lockfile PRs are exempt from the install-step hard cap.
  const lockfilePr = evaluateBudget({
    metrics: {
      maxInstallSec: 360,
      installStepLabel: 'lint (24.x) / Install dependencies',
      maxLintWallSec: 520,
      weightedRunnerMinutes: 30,
      totalJobs: 8,
    },
    baseline,
    lockfileChanged: true,
    bypassed: false,
  });
  assert.equal(lockfilePr.verdict, 'PASS');
});

test('renderComment includes marker, metrics table, and bypass guidance on failure', () => {
  const evaluation = evaluateBudget({
    metrics: {
      maxInstallSec: 300,
      installStepLabel: 'lint (24.x) / Install dependencies',
      maxLintWallSec: 650,
      weightedRunnerMinutes: 45,
      totalJobs: 7,
    },
    baseline: { lintWallP50Sec: 400 },
    lockfileChanged: false,
    bypassed: false,
  });
  const body = renderComment({
    headSha: 'abcdef1234567890',
    evaluation,
    triggeredWorkflows: ['01-lint', '02-unittest'],
  });
  assert.ok(body.includes(COMMENT_MARKER));
  assert.ok(body.includes('abcdef1234'));
  assert.ok(body.includes(BYPASS_LABEL));
  assert.ok(body.includes('`01-lint`'));
});
