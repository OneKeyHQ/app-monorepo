#!/usr/bin/env node
/* cspell:words lavamoat trivy */

/**
 * Dynamic CI Duration & Runner-Cost Budget Gate (V2).
 *
 * Design intent:
 * Evaluates PRs touching CI/build/dependency infrastructure after `01-lint`
 * completes. Budgets are derived from the rolling 14-day average of identical
 * jobs on recent PRs targeting `x`, clamped between a floor (to avoid false
 * alarms on normal runner variance) and a ceiling (to prevent baseline drift),
 * posts a concise cost bill comment for reviewers, and sets the
 * `ci-budget-gate` commit status (with `ci-budget-approved` label override).
 */

const COMMENT_MARKER = '<!-- onekey-ci-budget-gate -->';
const BYPASS_LABEL = 'ci-budget-approved';
const STATUS_CONTEXT = 'ci-budget-gate';
const BASELINE_WINDOW_DAYS = 14;

const INFRA_PATH_RE =
  /^(?:\.github\/|development\/(?:lavamoat|lint|rspack|scripts\/postinstall)|lavamoat\/supply-chain\/|jest\.config|(?:.+\/)?package\.json$|(?:.+\/)?yarn\.lock$|(?:.+\/)?\.yarnrc\.yml$|\.yarn\/|(?:.+\/)?patches\/)/u;

const LOCKFILE_OR_PATCH_PATH_RE =
  /^(?:(?:.+\/)?yarn\.lock$|(?:.+\/)?\.yarnrc\.yml$|\.yarn\/(?:releases|plugins|patches)\/|(?:.+\/)?patches\/)/u;

const INSTALL_STEP_NAME_RE =
  /\b(?:install\s+dependenc(?:y|ies)|mount\s+shared\s+dependency|yarn\s+install)\b/iu;

// Dynamic budget policy anchored to the 14-day rolling mean of the same job,
// clamped by [floor, ceiling] so budgets are neither too tight nor too loose.
const BUDGET_POLICY = {
  install: {
    multiplier: 2.0,
    minDeltaSec: 90,
    floorSec: 180,
    ceilingSec: 420,
    fallbackLimitSec: 240,
  },
  lintWall: {
    multiplier: 1.35,
    minDeltaSec: 120,
    floorSec: 720,
    ceilingSec: 1200,
    fallbackLimitSec: 840,
  },
  weightedRunnerMinutes: {
    multiplier: 1.45,
    minDeltaMin: 15,
    floorMin: 45,
    ceilingMin: 150,
    fallbackLimitMin: 90,
  },
};

function isInfraPr(changedFiles) {
  return changedFiles.some((file) => INFRA_PATH_RE.test(file));
}

function hasLockfileChange(changedFiles) {
  return changedFiles.some((file) => LOCKFILE_OR_PATCH_PATH_RE.test(file));
}

function runnerMultiplier(labels = []) {
  const joined = (Array.isArray(labels) ? labels : [labels])
    .join(' ')
    .toLowerCase();
  if (joined.includes('macos')) return 10;
  if (joined.includes('windows')) return 2;
  return 1;
}

function parseDurationSec(startedAt, completedAt, nowMs = Date.now()) {
  if (!startedAt) return 0;
  const start = Date.parse(startedAt);
  const end = completedAt ? Date.parse(completedAt) : nowMs;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.round((end - start) / 1000);
}

function computeMean(values) {
  const nums = values.filter(
    (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0,
  );
  if (!nums.length) return null;
  const sum = nums.reduce((acc, v) => acc + v, 0);
  return sum / nums.length;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function computeAdaptiveBudget({
  mean,
  multiplier,
  minDelta,
  floor,
  ceiling,
  fallback,
}) {
  if (
    mean === null ||
    mean === undefined ||
    !Number.isFinite(mean) ||
    mean <= 0
  ) {
    return fallback;
  }
  const scaled = Math.max(mean * multiplier, mean + minDelta);
  return clamp(scaled, floor, ceiling);
}

function extractMetricsFromJobs(jobs, nowMs = Date.now()) {
  let maxInstallSec = 0;
  let installStepLabel = '';
  let maxLintWallSec = 0;
  let weightedRunnerSeconds = 0;
  let totalJobs = 0;

  for (const job of jobs) {
    if (job.conclusion === 'skipped') {
      // Skipped jobs consume zero runner minutes.
    } else {
      totalJobs += 1;
      const jobSec = parseDurationSec(job.started_at, job.completed_at, nowMs);
      const multiplier = runnerMultiplier(job.labels || []);
      weightedRunnerSeconds += jobSec * multiplier;

      if (
        typeof job.name === 'string' &&
        /lint\s*\(/iu.test(job.name) &&
        jobSec > maxLintWallSec
      ) {
        maxLintWallSec = jobSec;
      }

      for (const step of job.steps || []) {
        if (
          typeof step.name === 'string' &&
          INSTALL_STEP_NAME_RE.test(step.name)
        ) {
          const stepSec = parseDurationSec(
            step.started_at,
            step.completed_at,
            nowMs,
          );
          if (stepSec > maxInstallSec) {
            maxInstallSec = stepSec;
            installStepLabel = `${job.name} / ${step.name}`;
          }
        }
      }
    }
  }

  return {
    maxInstallSec,
    installStepLabel,
    maxLintWallSec,
    weightedRunnerMinutes: Number((weightedRunnerSeconds / 60).toFixed(1)),
    totalJobs,
  };
}

function evaluateBudget({
  metrics,
  baseline = {},
  lockfileChanged = false,
  bypassed = false,
  policy = BUDGET_POLICY,
}) {
  const checks = [];

  const installMeanSec =
    typeof baseline.installMeanSec === 'number'
      ? Math.round(baseline.installMeanSec)
      : null;
  const installBudgetSec = Math.round(
    computeAdaptiveBudget({
      mean: installMeanSec,
      multiplier: policy.install.multiplier,
      minDelta: policy.install.minDeltaSec,
      floor: policy.install.floorSec,
      ceiling: policy.install.ceilingSec,
      fallback: policy.install.fallbackLimitSec,
    }),
  );
  const installBreached =
    !lockfileChanged && metrics.maxInstallSec > installBudgetSec;
  checks.push({
    name: 'Max dependency install step',
    currentSec: metrics.maxInstallSec,
    baselineSec: installMeanSec,
    limitLabel: lockfileChanged
      ? 'Advisory (lockfile/patch changed)'
      : `<= ${formatDuration(installBudgetSec)} (14d avg x${policy.install.multiplier}, clamped ${formatDuration(policy.install.floorSec)}–${formatDuration(policy.install.ceilingSec)})`,
    breached: installBreached,
    detail: metrics.installStepLabel || '',
  });

  const lintMeanSec =
    typeof baseline.lintWallMeanSec === 'number'
      ? Math.round(baseline.lintWallMeanSec)
      : null;
  const lintBudgetSec = Math.round(
    computeAdaptiveBudget({
      mean: lintMeanSec,
      multiplier: policy.lintWall.multiplier,
      minDelta: policy.lintWall.minDeltaSec,
      floor: policy.lintWall.floorSec,
      ceiling: policy.lintWall.ceilingSec,
      fallback: policy.lintWall.fallbackLimitSec,
    }),
  );
  checks.push({
    name: '01-lint wall clock',
    currentSec: metrics.maxLintWallSec,
    baselineSec: lintMeanSec,
    limitLabel: `<= ${formatDuration(lintBudgetSec)} (14d avg x${policy.lintWall.multiplier}, clamped ${formatDuration(policy.lintWall.floorSec)}–${formatDuration(policy.lintWall.ceilingSec)})`,
    breached: metrics.maxLintWallSec > lintBudgetSec,
    detail: '',
  });

  const runnerMeanMin =
    typeof baseline.weightedRunnerMinutesMean === 'number'
      ? Number(baseline.weightedRunnerMinutesMean.toFixed(1))
      : null;
  const runnerBudgetMin = Number(
    computeAdaptiveBudget({
      mean: runnerMeanMin,
      multiplier: policy.weightedRunnerMinutes.multiplier,
      minDelta: policy.weightedRunnerMinutes.minDeltaMin,
      floor: policy.weightedRunnerMinutes.floorMin,
      ceiling: policy.weightedRunnerMinutes.ceilingMin,
      fallback: policy.weightedRunnerMinutes.fallbackLimitMin,
    }).toFixed(1),
  );
  checks.push({
    name: 'Weighted PR runner-minutes',
    currentMin: metrics.weightedRunnerMinutes,
    baselineMin: runnerMeanMin,
    limitLabel: `<= ${runnerBudgetMin.toFixed(1)}m (14d avg x${policy.weightedRunnerMinutes.multiplier}, clamped ${policy.weightedRunnerMinutes.floorMin}m–${policy.weightedRunnerMinutes.ceilingMin}m)`,
    breached: metrics.weightedRunnerMinutes > runnerBudgetMin,
    detail: `${metrics.totalJobs} active job(s)`,
  });

  const breachedChecks = checks.filter((c) => c.breached);
  let verdict = 'PASS';
  if (breachedChecks.length > 0) {
    verdict = bypassed ? 'BYPASSED' : 'FAIL';
  }

  return {
    verdict,
    bypassed,
    lockfileChanged,
    checks,
    breachedCount: breachedChecks.length,
    sampleCount: baseline.sampleCount || 0,
  };
}

function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return 'N/A';
  const total = Math.max(0, Math.round(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

function renderComment({ headSha, evaluation, triggeredWorkflows = [] }) {
  const shortSha = (headSha || '').slice(0, 10);
  let heading = '### ✅ CI Cost & Duration Budget: Passed';
  if (evaluation.verdict === 'FAIL') {
    heading = '### ⚠️ CI Cost & Duration Budget: Exceeded';
  } else if (evaluation.verdict === 'BYPASSED') {
    heading = `### ✅ CI Cost & Duration Budget: Approved via \`${BYPASS_LABEL}\``;
  }

  const sampleNote =
    evaluation.sampleCount > 0
      ? ` · ${BASELINE_WINDOW_DAYS}d baseline from ${evaluation.sampleCount} recent PR run(s)`
      : '';

  const lines = [
    COMMENT_MARKER,
    heading,
    '',
    `Commit: \`${shortSha}\`${evaluation.lockfileChanged ? ' (lockfile/patch modified)' : ''}${sampleNote}`,
    '',
    '| Metric | Current | 14d Avg | Allowed Budget | Status |',
    '|---|---|---|---|---|',
  ];

  for (const check of evaluation.checks) {
    const isMinutes = typeof check.currentMin === 'number';
    const currentText = isMinutes
      ? `${check.currentMin.toFixed(1)}m${check.detail ? ` (${check.detail})` : ''}`
      : `${formatDuration(check.currentSec)}${check.detail ? ` (${check.detail})` : ''}`;
    let baselineText = formatDuration(check.baselineSec);
    if (isMinutes) {
      baselineText =
        check.baselineMin === null ? 'N/A' : `${check.baselineMin.toFixed(1)}m`;
    }
    let statusIcon = '✅';
    if (check.breached) {
      statusIcon = evaluation.bypassed ? '⚠️ (approved)' : '❌';
    }
    lines.push(
      `| ${check.name} | ${currentText} | ${baselineText} | ${check.limitLabel} | ${statusIcon} |`,
    );
  }

  if (triggeredWorkflows.length > 0) {
    lines.push(
      '',
      `Triggered PR workflows (${triggeredWorkflows.length}): ${triggeredWorkflows.map((w) => `\`${w}\``).join(', ')}`,
    );
  }

  if (evaluation.verdict === 'FAIL') {
    lines.push(
      '',
      '> **Action:** This PR touched CI/build/dependency configuration and exceeded the 14-day adaptive CI latency or runner-cost budget.',
      `> Optimize the regression or, if a \`@OneKeyHQ/big-fe-reviewer\` confirms the extra cost is intentional (or caused by a transient runner spike), add the **\`${BYPASS_LABEL}\`** label to pass this gate.`,
    );
  }

  return lines.join('\n');
}

async function collectPrRunsAndJobs({
  github,
  owner,
  repo,
  prNumber,
  headSha,
}) {
  const { data: runsData } = await github.rest.actions.listWorkflowRunsForRepo({
    owner,
    repo,
    head_sha: headSha,
    event: 'pull_request',
    per_page: 50,
  });

  const runById = new Map();
  for (const run of runsData.workflow_runs || []) {
    if (run.name !== 'CI Budget Gate') {
      runById.set(run.id, run);
    }
  }

  // Also include trusted `pull_request_target` checks (e.g. Trivy PR gate)
  // scoped strictly to the immutable `run.head_sha === headSha` so older pushes
  // on the same PR (whose mutable `pull_requests[].head.sha` advances to the
  // latest PR head) are never double-counted into this commit's bill.
  try {
    const { data: trivyRuns } = await github.rest.actions.listWorkflowRuns({
      owner,
      repo,
      workflow_id: 'trivy-pr-gate.yml',
      event: 'pull_request_target',
      head_sha: headSha,
      per_page: 25,
    });
    for (const run of trivyRuns.workflow_runs || []) {
      const prs = run.pull_requests || [];
      const matchesPr =
        prNumber === null ||
        prs.length === 0 ||
        prs.some((p) => p.number === prNumber);
      if (run.head_sha === headSha && matchesPr) {
        runById.set(run.id, run);
      }
    }
  } catch {
    // Best-effort inclusion; do not abort gate if trivy-pr-gate history lookup fails.
  }

  const runs = Array.from(runById.values());
  const allJobs = [];
  for (const run of runs) {
    const { data: jobsData } = await github.rest.actions.listJobsForWorkflowRun(
      {
        owner,
        repo,
        run_id: run.id,
        per_page: 100,
      },
    );
    allJobs.push(...(jobsData.jobs || []));
  }

  return {
    runs,
    jobs: allJobs,
    metrics: extractMetricsFromJobs(allJobs),
  };
}

async function collectFourteenDayBaseline({
  github,
  owner,
  repo,
  excludeHeadSha,
}) {
  const cutoffIso = new Date(
    Date.now() - BASELINE_WINDOW_DAYS * 24 * 60 * 60 * 1000,
  )
    .toISOString()
    .slice(0, 10);

  const { data: recentLintRuns } = await github.rest.actions.listWorkflowRuns({
    owner,
    repo,
    workflow_id: 'lint.yml',
    event: 'pull_request',
    status: 'success',
    created: `>=${cutoffIso}`,
    per_page: 30,
  });

  // Sample up to 8 distinct recent PR head SHAs targeting `x` over the last 14 days
  // to stay well within GitHub API budgets while computing real job/step means.
  const seenShas = new Set([excludeHeadSha]);
  const sampleRuns = [];
  for (const run of recentLintRuns.workflow_runs || []) {
    const baseBranch = run.pull_requests?.[0]?.base?.ref;
    if (
      run.head_sha &&
      !seenShas.has(run.head_sha) &&
      (!baseBranch || baseBranch === 'x')
    ) {
      seenShas.add(run.head_sha);
      sampleRuns.push(run);
      if (sampleRuns.length >= 8) break;
    }
  }

  const lintWalls = [];
  const installSecs = [];
  const weightedMins = [];

  for (const sample of sampleRuns) {
    try {
      const prNum = sample.pull_requests?.[0]?.number ?? null;
      const { metrics } = await collectPrRunsAndJobs({
        github,
        owner,
        repo,
        prNumber: prNum,
        headSha: sample.head_sha,
      });
      if (metrics.maxLintWallSec > 0) lintWalls.push(metrics.maxLintWallSec);
      if (metrics.maxInstallSec > 0) installSecs.push(metrics.maxInstallSec);
      if (metrics.weightedRunnerMinutes > 0) {
        weightedMins.push(metrics.weightedRunnerMinutes);
      }
    } catch {
      // Ignore individual transient API errors while sampling baseline runs.
    }
  }

  return {
    lintWallMeanSec: computeMean(lintWalls),
    installMeanSec: computeMean(installSecs),
    weightedRunnerMinutesMean: computeMean(weightedMins),
    sampleCount: lintWalls.length,
  };
}

async function runGate({ github, context, core }) {
  const { owner, repo } = context.repo;
  const eventName = context.eventName;

  let prNumber = null;
  let headSha = null;

  if (eventName === 'pull_request_target' || eventName === 'pull_request') {
    prNumber = context.payload.pull_request?.number;
    headSha = context.payload.pull_request?.head?.sha;
  } else if (eventName === 'workflow_run') {
    const run = context.payload.workflow_run;
    if (!run || run.event !== 'pull_request') {
      core.info('Skipping non-PR workflow_run event.');
      return;
    }
    headSha = run.head_sha;
    prNumber = run.pull_requests?.[0]?.number ?? null;
    if (!prNumber && headSha) {
      const { data: prs } =
        await github.rest.repos.listPullRequestsAssociatedWithCommit({
          owner,
          repo,
          commit_sha: headSha,
        });
      const matched = prs.find(
        (p) => p.state === 'open' && p.base?.ref === 'x',
      );
      prNumber = matched?.number ?? null;
    }
  }

  if (!prNumber) {
    core.info('No open PR targeting x matched this event; skipping.');
    return;
  }

  const { data: pr } = await github.rest.pulls.get({
    owner,
    repo,
    pull_number: prNumber,
  });

  if (pr.base?.ref !== 'x') {
    core.info(`PR #${prNumber} targets ${pr.base?.ref}, not x; skipping.`);
    return;
  }

  headSha = headSha || pr.head?.sha;
  if (pr.head?.sha !== headSha) {
    core.info(
      `PR #${prNumber} moved to ${pr.head?.sha}; skipping stale evaluation for ${headSha}.`,
    );
    return;
  }

  const files = await github.paginate(github.rest.pulls.listFiles, {
    owner,
    repo,
    pull_number: prNumber,
    per_page: 100,
  });
  const changedFiles = files.map((f) => f.filename);
  const existingComments = await github.paginate(
    github.rest.issues.listComments,
    {
      owner,
      repo,
      issue_number: prNumber,
      per_page: 100,
    },
  );
  const existing = existingComments.find(
    (c) =>
      c.user?.login === 'github-actions[bot]' &&
      (c.body || '').includes(COMMENT_MARKER),
  );

  if (!isInfraPr(changedFiles)) {
    core.info(
      `PR #${prNumber} does not touch CI/build/dependency paths; skipping.`,
    );
    if (existing) {
      await github.rest.issues.updateComment({
        owner,
        repo,
        comment_id: existing.id,
        body: `${COMMENT_MARKER}\n### ✅ CI Cost & Duration Budget: Not Applicable\n\nLatest changes no longer modify CI/build/dependency configuration.`,
      });
      await github.rest.repos.createCommitStatus({
        owner,
        repo,
        sha: headSha,
        state: 'success',
        context: STATUS_CONTEXT,
        description: 'No CI/build/dependency files modified',
      });
    }
    return;
  }

  const lockfileChanged = hasLockfileChange(changedFiles);

  const { runs, metrics } = await collectPrRunsAndJobs({
    github,
    owner,
    repo,
    prNumber,
    headSha,
  });
  const triggeredWorkflows = Array.from(
    new Set(runs.map((r) => r.name).filter(Boolean)),
  ).toSorted();

  const baseline = await collectFourteenDayBaseline({
    github,
    owner,
    repo,
    excludeHeadSha: headSha,
  });

  // Re-fetch PR immediately before writing comment/status so both head SHA and
  // the `ci-budget-approved` label reflect the latest state.
  const { data: latestPr } = await github.rest.pulls.get({
    owner,
    repo,
    pull_number: prNumber,
  });
  if (latestPr.head?.sha !== headSha) {
    core.info(
      'PR head changed during evaluation; skipping comment and status.',
    );
    return;
  }

  const bypassed = (latestPr.labels || []).some(
    (l) => l?.name === BYPASS_LABEL,
  );
  const evaluation = evaluateBudget({
    metrics,
    baseline,
    lockfileChanged,
    bypassed,
  });

  const commentBody = renderComment({
    headSha,
    evaluation,
    triggeredWorkflows,
  });

  if (existing) {
    await github.rest.issues.updateComment({
      owner,
      repo,
      comment_id: existing.id,
      body: commentBody,
    });
  } else {
    await github.rest.issues.createComment({
      owner,
      repo,
      issue_number: prNumber,
      body: commentBody,
    });
  }

  const state = evaluation.verdict === 'FAIL' ? 'failure' : 'success';
  let description = `01-lint ${formatDuration(metrics.maxLintWallSec)}, install ${formatDuration(metrics.maxInstallSec)}, ${metrics.weightedRunnerMinutes}m weighted`;
  if (evaluation.verdict === 'FAIL') {
    description = `CI budget exceeded (${evaluation.breachedCount} metric(s)); optimize or add ${BYPASS_LABEL}`;
  } else if (evaluation.verdict === 'BYPASSED') {
    description = `CI budget approved via ${BYPASS_LABEL} label`;
  }

  await github.rest.repos.createCommitStatus({
    owner,
    repo,
    sha: headSha,
    state,
    context: STATUS_CONTEXT,
    description: description.slice(0, 140),
  });

  if (evaluation.verdict === 'FAIL') {
    core.setFailed(description);
  }
}

module.exports = {
  BASELINE_WINDOW_DAYS,
  BUDGET_POLICY,
  BYPASS_LABEL,
  COMMENT_MARKER,
  STATUS_CONTEXT,
  collectFourteenDayBaseline,
  collectPrRunsAndJobs,
  computeAdaptiveBudget,
  computeMean,
  evaluateBudget,
  extractMetricsFromJobs,
  formatDuration,
  hasLockfileChange,
  isInfraPr,
  renderComment,
  runGate,
  runnerMultiplier,
};
