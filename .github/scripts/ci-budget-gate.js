#!/usr/bin/env node
/* cspell:words lavamoat */

/**
 * Dynamic CI Duration & Runner-Cost Budget Gate (V2).
 *
 * Design intent:
 * Evaluates PRs touching CI/build/dependency infrastructure after `01-lint`
 * completes, compares actual dependency-install time, core wall-clock duration,
 * and weighted runner-minutes against recent `x`-targeting P50 baselines,
 * posts a concise cost bill comment for reviewers, and sets the
 * `ci-budget-gate` commit status (with `ci-budget-approved` label override).
 */

const COMMENT_MARKER = '<!-- onekey-ci-budget-gate -->';
const BYPASS_LABEL = 'ci-budget-approved';
const STATUS_CONTEXT = 'ci-budget-gate';

const INFRA_PATH_RE =
  /^(?:\.github\/|development\/(?:lavamoat|lint|rspack|scripts\/postinstall)|jest\.config|package\.json$|yarn\.lock$|\.yarnrc\.yml$|\.yarn\/)/u;

const LOCKFILE_OR_PATCH_PATH_RE =
  /^(?:yarn\.lock$|.+\/yarn\.lock$|\.yarnrc\.yml$|.+\/\.yarnrc\.yml$|\.yarn\/(?:releases|plugins|patches)\/|patches\/|.+\/patches\/)/u;

const INSTALL_STEP_NAME_RE =
  /\b(?:install\s+dependenc(?:y|ies)|mount\s+shared\s+dependency|yarn\s+install)\b/iu;

const BUDGET_LIMITS = {
  maxInstallSecWithoutLockChange: 180,
  maxLintWallSec: 600,
  maxLintRegressionRatio: 0.4,
  minLintRegressionDeltaSec: 120,
  maxWeightedRunnerMinutes: 90,
  maxRunnerMinutesRegressionRatio: 0.5,
  minRunnerMinutesDelta: 15,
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

function computeMedian(values) {
  const nums = values
    .filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
    .toSorted((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 === 1
    ? nums[mid]
    : Math.round((nums[mid - 1] + nums[mid]) / 2);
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
  limits = BUDGET_LIMITS,
}) {
  const checks = [];

  const installBreached =
    !lockfileChanged &&
    metrics.maxInstallSec > limits.maxInstallSecWithoutLockChange;
  checks.push({
    name: 'Max dependency install step',
    currentSec: metrics.maxInstallSec,
    baselineSec: baseline.installP50Sec ?? null,
    limitLabel: lockfileChanged
      ? 'Advisory (lockfile/patch changed)'
      : `<= ${formatDuration(limits.maxInstallSecWithoutLockChange)}`,
    breached: installBreached,
    detail: metrics.installStepLabel || '',
  });

  const lintBaseline = baseline.lintWallP50Sec ?? null;
  const lintOverCap = metrics.maxLintWallSec > limits.maxLintWallSec;
  const lintRegressed =
    lintBaseline !== null &&
    lintBaseline > 0 &&
    metrics.maxLintWallSec - lintBaseline >= limits.minLintRegressionDeltaSec &&
    (metrics.maxLintWallSec - lintBaseline) / lintBaseline >
      limits.maxLintRegressionRatio;
  checks.push({
    name: '01-lint wall clock',
    currentSec: metrics.maxLintWallSec,
    baselineSec: lintBaseline,
    limitLabel: `<= ${formatDuration(limits.maxLintWallSec)} and <= +${Math.round(limits.maxLintRegressionRatio * 100)}% (+${formatDuration(limits.minLintRegressionDeltaSec)}) vs P50`,
    breached: lintOverCap || lintRegressed,
    detail: '',
  });

  const runnerBaselineMin = baseline.weightedRunnerMinutesP50 ?? null;
  const runnerOverCap =
    metrics.weightedRunnerMinutes > limits.maxWeightedRunnerMinutes;
  const runnerRegressed =
    runnerBaselineMin !== null &&
    runnerBaselineMin > 0 &&
    metrics.weightedRunnerMinutes - runnerBaselineMin >=
      limits.minRunnerMinutesDelta &&
    (metrics.weightedRunnerMinutes - runnerBaselineMin) / runnerBaselineMin >
      limits.maxRunnerMinutesRegressionRatio;
  checks.push({
    name: 'Weighted PR runner-minutes',
    currentMin: metrics.weightedRunnerMinutes,
    baselineMin: runnerBaselineMin,
    limitLabel: `<= ${limits.maxWeightedRunnerMinutes}m and <= +${Math.round(limits.maxRunnerMinutesRegressionRatio * 100)}% (+${limits.minRunnerMinutesDelta}m) vs P50`,
    breached: runnerOverCap || runnerRegressed,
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

  const lines = [
    COMMENT_MARKER,
    heading,
    '',
    `Commit: \`${shortSha}\`${evaluation.lockfileChanged ? ' (lockfile/patch modified)' : ''}`,
    '',
    '| Metric | Current | Baseline P50 | Budget | Status |',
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
      '> **Action:** This PR touched CI/build/dependency configuration and exceeded the CI latency or runner-cost budget.',
      `> Optimize the regression or, if a \`@OneKeyHQ/big-fe-reviewer\` confirms the extra cost is intentional (or caused by a transient runner spike), add the **\`${BYPASS_LABEL}\`** label to pass this gate.`,
    );
  }

  return lines.join('\n');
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

  const bypassed = (pr.labels || []).some((l) => l?.name === BYPASS_LABEL);
  const lockfileChanged = hasLockfileChange(changedFiles);

  // Collect all PR workflow runs for this head SHA.
  const { data: runsData } = await github.rest.actions.listWorkflowRunsForRepo({
    owner,
    repo,
    head_sha: headSha,
    event: 'pull_request',
    per_page: 50,
  });
  const prRuns = (runsData.workflow_runs || []).filter(
    (r) => r.name !== 'CI Budget Gate',
  );
  const triggeredWorkflows = Array.from(
    new Set(prRuns.map((r) => r.name).filter(Boolean)),
  ).toSorted();

  const allJobs = [];
  for (const run of prRuns) {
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

  const metrics = extractMetricsFromJobs(allJobs);

  // Compute P50 baseline from recent successful 01-lint PR runs.
  const { data: recentLintRuns } = await github.rest.actions.listWorkflowRuns({
    owner,
    repo,
    workflow_id: 'lint.yml',
    event: 'pull_request',
    status: 'success',
    per_page: 15,
  });
  const baselineLintDurations = (recentLintRuns.workflow_runs || [])
    .filter((r) => r.head_sha !== headSha)
    .slice(0, 12)
    .map((r) =>
      parseDurationSec(r.run_started_at || r.created_at, r.updated_at),
    )
    .filter((sec) => sec > 0);

  const baseline = {
    lintWallP50Sec: computeMedian(baselineLintDurations),
    installP50Sec: null,
    weightedRunnerMinutesP50: null,
  };

  const evaluation = evaluateBudget({
    metrics,
    baseline,
    lockfileChanged,
    bypassed,
  });

  // Verify head SHA did not change while fetching runs.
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
  BUDGET_LIMITS,
  BYPASS_LABEL,
  COMMENT_MARKER,
  STATUS_CONTEXT,
  computeMedian,
  evaluateBudget,
  extractMetricsFromJobs,
  formatDuration,
  hasLockfileChange,
  isInfraPr,
  renderComment,
  runGate,
  runnerMultiplier,
};
