/* cspell:words lavamoat trivy */
const assert = require('node:assert/strict');
const test = require('node:test');

const {
  BYPASS_LABEL,
  COMMENT_MARKER,
  collectPrRunsAndJobs,
  computeAdaptiveBudget,
  computeMean,
  evaluateBudget,
  extractMetricsFromJobs,
  hasLockfileChange,
  isInfraPr,
  renderComment,
  runnerMultiplier,
} = require('./ci-budget-gate');

test('isInfraPr and hasLockfileChange cover workspace manifests, nested lockfiles, and patches', () => {
  assert.equal(isInfraPr(['packages/kit/src/views/Home.tsx']), false);
  assert.equal(isInfraPr(['.github/workflows/lint.yml']), true);
  assert.equal(isInfraPr(['development/lavamoat/supply-chain.cjs']), true);
  assert.equal(isInfraPr(['package.json']), true);
  assert.equal(isInfraPr(['apps/mobile/package.json']), true);
  assert.equal(isInfraPr(['apps/desktop/app/yarn.lock']), true);
  assert.equal(isInfraPr(['patches/foo+1.0.0.patch']), true);

  assert.equal(hasLockfileChange(['.github/workflows/lint.yml']), false);
  assert.equal(hasLockfileChange(['yarn.lock']), true);
  assert.equal(hasLockfileChange(['apps/desktop/app/yarn.lock']), true);
  assert.equal(hasLockfileChange(['patches/foo+1.0.0.patch']), true);
});

test('runnerMultiplier applies GitHub Actions OS billing weights', () => {
  assert.equal(runnerMultiplier(['ubuntu-24.04']), 1);
  assert.equal(runnerMultiplier(['windows-2025']), 2);
  assert.equal(runnerMultiplier(['macos-26']), 10);
});

test('computeMean and computeAdaptiveBudget clamp budgets between floor and ceiling', () => {
  assert.equal(computeMean([]), null);
  assert.equal(computeMean([300, 100, 200]), 200);

  // Normal 14d mean of 540s (9m) -> 540 * 1.35 = 729s (within [720, 1200])
  assert.equal(
    Math.round(
      computeAdaptiveBudget({
        mean: 540,
        multiplier: 1.35,
        minDelta: 120,
        floor: 720,
        ceiling: 1200,
        fallback: 840,
      }),
    ),
    729,
  );
  // Very low mean -> clamped up to floor (not too tight)
  assert.equal(
    computeAdaptiveBudget({
      mean: 300,
      multiplier: 1.35,
      minDelta: 120,
      floor: 720,
      ceiling: 1200,
      fallback: 840,
    }),
    720,
  );
  // Very high mean -> clamped down to ceiling (not too loose)
  assert.equal(
    computeAdaptiveBudget({
      mean: 1100,
      multiplier: 1.35,
      minDelta: 120,
      floor: 720,
      ceiling: 1200,
      fallback: 840,
    }),
    1200,
  );
  // No history -> fallback
  assert.equal(
    computeAdaptiveBudget({
      mean: null,
      multiplier: 1.35,
      minDelta: 120,
      floor: 720,
      ceiling: 1200,
      fallback: 840,
    }),
    840,
  );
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

test('evaluateBudget accepts normal 11m lint run and flags #14994-style regressions against 14d average', () => {
  const baseline = {
    lintWallMeanSec: 540, // 9m -> adaptive budget 12m 9s
    installMeanSec: 45, // 45s -> adaptive budget 3m (floor)
    weightedRunnerMinutesMean: 32, // 32m -> adaptive budget 47m
    sampleCount: 8,
  };

  // Normal routine lint (~11m) passes without false positive.
  const normal = evaluateBudget({
    metrics: {
      maxInstallSec: 55,
      installStepLabel: 'lint (24.x) / Install dependencies',
      maxLintWallSec: 660,
      weightedRunnerMinutes: 38,
      totalJobs: 8,
    },
    baseline,
    lockfileChanged: false,
    bypassed: false,
  });
  assert.equal(normal.verdict, 'PASS');

  // Severe regression breaches all 3 metrics.
  const failed = evaluateBudget({
    metrics: {
      maxInstallSec: 460,
      installStepLabel: 'lint (24.x) / Install dependencies',
      maxLintWallSec: 900,
      weightedRunnerMinutes: 75,
      totalJobs: 8,
    },
    baseline,
    lockfileChanged: false,
    bypassed: false,
  });
  assert.equal(failed.verdict, 'FAIL');
  assert.equal(failed.breachedCount, 3);

  // Label override passes with BYPASSED verdict.
  const approved = evaluateBudget({
    metrics: {
      maxInstallSec: 460,
      installStepLabel: 'lint (24.x) / Install dependencies',
      maxLintWallSec: 900,
      weightedRunnerMinutes: 75,
      totalJobs: 8,
    },
    baseline,
    lockfileChanged: false,
    bypassed: true,
  });
  assert.equal(approved.verdict, 'BYPASSED');

  // Lockfile PRs are exempt from the install-step cap.
  const lockfilePr = evaluateBudget({
    metrics: {
      maxInstallSec: 360,
      installStepLabel: 'lint (24.x) / Install dependencies',
      maxLintWallSec: 660,
      weightedRunnerMinutes: 40,
      totalJobs: 8,
    },
    baseline,
    lockfileChanged: true,
    bypassed: false,
  });
  assert.equal(lockfilePr.verdict, 'PASS');
});

test('renderComment includes marker, 14d average column, and bypass guidance on failure', () => {
  const evaluation = evaluateBudget({
    metrics: {
      maxInstallSec: 300,
      installStepLabel: 'lint (24.x) / Install dependencies',
      maxLintWallSec: 850,
      weightedRunnerMinutes: 65,
      totalJobs: 7,
    },
    baseline: {
      lintWallMeanSec: 540,
      installMeanSec: 45,
      weightedRunnerMinutesMean: 32,
      sampleCount: 8,
    },
    lockfileChanged: false,
    bypassed: false,
  });
  const body = renderComment({
    headSha: 'abcdef1234567890',
    evaluation,
    triggeredWorkflows: ['01-lint', '02-unittest', 'Trivy trusted PR gate'],
  });
  assert.ok(body.includes(COMMENT_MARKER));
  assert.ok(body.includes('14d Avg'));
  assert.ok(body.includes('14d baseline from 8 recent PR run(s)'));
  assert.ok(body.includes(BYPASS_LABEL));
  assert.ok(body.includes('`Trivy trusted PR gate`'));
});

test('collectPrRunsAndJobs attributes Trivy pull_request_target runs strictly by immutable run.head_sha', async () => {
  const currentSha = '48b6bfee7930d96065ad6c9ebe6c33f9e13cc8aa';
  const olderSha = '72c800b3986ecf3a7148a55b05a2b2b05b23212b';

  const github = {
    rest: {
      actions: {
        listWorkflowRunsForRepo: async () => ({
          data: {
            workflow_runs: [{ id: 101, name: '01-lint', head_sha: currentSha }],
          },
        }),
        listWorkflowRuns: async () => ({
          data: {
            workflow_runs: [
              // Older commit run whose mutable pull_requests[].head.sha advanced to currentSha.
              {
                id: 201,
                name: 'Trivy trusted PR gate',
                head_sha: olderSha,
                pull_requests: [{ number: 15_145, head: { sha: currentSha } }],
              },
              // Current commit run.
              {
                id: 202,
                name: 'Trivy trusted PR gate',
                head_sha: currentSha,
                pull_requests: [{ number: 15_145, head: { sha: currentSha } }],
              },
            ],
          },
        }),
        listJobsForWorkflowRun: async ({ run_id }) => ({
          data: {
            jobs: [
              {
                name: run_id === 101 ? 'lint (24.x)' : `trivy-${run_id}`,
                labels: ['ubuntu-24.04'],
                conclusion: 'success',
                started_at: '2026-12-10T10:00:00Z',
                completed_at: '2026-12-10T10:03:00Z',
                steps: [],
              },
            ],
          },
        }),
      },
    },
  };

  const { runs, metrics } = await collectPrRunsAndJobs({
    github,
    owner: 'OneKeyHQ',
    repo: 'app-monorepo',
    prNumber: 15_145,
    headSha: currentSha,
  });

  assert.deepEqual(
    runs.map((r) => r.id).toSorted((a, b) => a - b),
    [101, 202],
  );
  // 3m (lint) + 3m (current Trivy) = 6.0m; older Trivy run 201 must be excluded.
  assert.equal(metrics.weightedRunnerMinutes, 6);
});
