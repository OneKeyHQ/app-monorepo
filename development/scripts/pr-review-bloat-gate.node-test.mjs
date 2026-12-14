import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

import { parse } from 'yaml';

const workflow = parse(
  readFileSync(
    new URL(
      '../../.github/workflows/pr-review-bloat-gate.yml',
      import.meta.url,
    ),
    'utf8',
  ),
);
const analyzeSteps = workflow.jobs.analyze.steps;
const gateSteps = workflow.jobs['report-and-gate'].steps;
const labelScript = analyzeSteps.find((step) => step.id === 'label_check').with
  .script;
const enforceScript = gateSteps.find((step) => step.id === 'enforce').with
  .script;
const timestamp = (minute) =>
  new Date(Date.UTC(2026, 6, 1, 0, minute)).toISOString();
const marker = '<!-- onekey-pr-review-bloat-gate -->';
const failedMarker = '<!-- onekey-bloat-gate-state:failed -->';
const incomplete = { outcome: 'INCOMPLETE', verdict: 'PASS', skipped: true };
const pass = {
  outcome: 'PASS',
  verdict: 'PASS',
  skipped: false,
  preReviewSha: 'reviewedsha',
};
const skipped = { ...incomplete, outcome: 'NO_CODE_CHANGES' };

const pullRequest = {
  number: 42,
  created_at: timestamp(0),
  head: { sha: 'head', ref: 'work', repo: { full_name: 'onekey/app' } },
  user: { login: 'author' },
};

function run(id, options = {}) {
  return {
    id,
    created_at: timestamp(id),
    updated_at: timestamp(id + 10),
    head_repository: pullRequest.head.repo,
    pull_requests: [{ number: pullRequest.number }],
    status: 'completed',
    conclusion: 'success',
    run_attempt: 1,
    ...options,
  };
}

function job(id, minute, { conclusion = 'success', steps } = {}) {
  return {
    id,
    name: 'report-and-gate',
    status: 'completed',
    conclusion,
    completed_at: timestamp(minute),
    steps: steps ?? [
      { name: 'Update PR comment and enforce gate', conclusion },
    ],
  };
}

function comparison(id, minute, verdict, options = {}) {
  const {
    prNumber = pullRequest.number,
    conclusion = verdict === 'REFACTOR_REQUIRED' ? 'failure' : 'success',
    recordConclusion = 'success',
  } = options;
  return job(id, minute, {
    conclusion,
    steps: [
      {
        name: `Bloat comparison v1 for PR #${prNumber}: ${verdict}`,
        status: 'completed',
        conclusion: recordConclusion,
        completed_at: timestamp(minute),
      },
    ],
  });
}

function legacyFailure(id, minute) {
  return job(id, minute, {
    conclusion: 'failure',
    steps: [
      { name: 'Download bloat report artifact', conclusion: 'success' },
      { name: 'Update PR comment and enforce gate', conclusion: 'failure' },
    ],
  });
}

function failureComment(minute, body = `${marker}\n${failedMarker}`) {
  return {
    id: 999,
    user: { login: 'github-actions[bot]' },
    body,
    updated_at: timestamp(minute),
  };
}

const page = (key, items, total = items.length, next = false) => ({
  data: { [key]: items, total_count: total },
  headers: next ? { link: '<https://example.invalid/next>; rel="next"' } : {},
});

function fixture({
  report = incomplete,
  comments = [],
  labelActor,
  attempt = '1',
  runs = () => page('workflow_runs', []),
  jobs = {},
  commentsError = false,
  commentWriteError = false,
  liveHead = pullRequest.head.sha,
} = {}) {
  const outputs = {};
  const writes = [];
  const jobRequests = [];
  const runRequests = [];
  const warnings = [];
  const info = [];
  const failures = [];
  const writeComment = ({ body }) => {
    if (commentWriteError) throw new Error('comment write forbidden');
    writes.push(body);
  };
  const github = {
    paginate: (method) => method(),
    rest: {
      pulls: {
        get: () => ({
          data: {
            ...pullRequest,
            head: { ...pullRequest.head, sha: liveHead },
            labels: labelActor ? [{ name: 'bloat-reviewed' }] : [],
          },
        }),
      },
      issues: {
        listComments: () => {
          if (commentsError) throw new Error('comments unavailable');
          return comments;
        },
        listEvents: () =>
          labelActor
            ? [
                {
                  event: 'labeled',
                  label: { name: 'bloat-reviewed' },
                  actor: { login: labelActor },
                },
              ]
            : [],
        updateComment: writeComment,
        createComment: writeComment,
      },
      actions: {
        listWorkflowRuns: (params) => {
          runRequests.push(params);
          return runs(params.page);
        },
        listJobsForWorkflowRun: ({ run_id }) => {
          const prefix = `${run_id}/`;
          const lastAttempt = Math.max(
            ...Object.keys(jobs)
              .filter((key) => key.startsWith(prefix))
              .map((key) => Number(key.slice(prefix.length))),
          );
          const response = jobs[`${run_id}/${lastAttempt}`] ?? [];
          return Array.isArray(response) ? page('jobs', response) : response(1);
        },
        listJobsForWorkflowRunAttempt: (params) => {
          jobRequests.push(params);
          const response = jobs[`${params.run_id}/${params.attempt_number}`];
          assert.ok(response, `unexpected attempt ${JSON.stringify(params)}`);
          return Array.isArray(response)
            ? page('jobs', response)
            : response(params.page);
        },
      },
    },
  };
  const execute = (script, env) =>
    runInNewContext(`(async () => {\n${script}\n})()`, {
      context: {
        payload: { pull_request: pullRequest },
        repo: { owner: 'onekey', repo: 'app' },
        runId: 999,
      },
      core: {
        setOutput: (key, value) => {
          outputs[key] = value;
        },
        setFailed: (message) => failures.push(message),
        warning: (message) => warnings.push(message),
        info: (message) => info.push(message),
      },
      github,
      process: { env },
      require: (name) => {
        assert.equal(name, 'fs');
        return {
          readFileSync: (path) => {
            assert.equal(path, '/tmp/bloat-report.json');
            assert.notEqual(env.BYPASSED, 'true');
            return JSON.stringify(report);
          },
        };
      },
    });
  return {
    outputs,
    writes,
    jobRequests,
    runRequests,
    warnings,
    failures,
    history: () => JSON.parse(info[0]),
    async enforce() {
      await execute(labelScript, {});
      await execute(enforceScript, {
        BYPASSED: outputs.bypassed,
        SELF_BYPASS_REJECTED: outputs.self_bypass_rejected,
        GITHUB_RUN_ATTEMPT: attempt,
      });
    },
  };
}

function assertRetainedFailure(result) {
  assert.match(result.failures[0], /Previous REFACTOR_REQUIRED verdict/);
  assert.match(result.writes[0], /onekey-bloat-gate-state:failed/);
  assert.equal(result.outputs.comparison, undefined);
}

function assertUnverified(result) {
  assert.equal(result.outputs.history_unverified, 'true');
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.writes, []);
}

test('ignores conclusively foreign PR history even when it shares the same head branch and repo', async () => {
  const result = fixture({
    runs: () =>
      page('workflow_runs', [
        run(3, { pull_requests: [{ number: 43 }] }),
        run(2, { conclusion: 'failure' }),
      ]),
    jobs: { '3/1': [job(31, 8)], '2/1': [legacyFailure(21, 6)] },
  });
  await result.enforce();
  assertRetainedFailure(result);
  assert.deepEqual(
    result.jobRequests.map(({ run_id }) => run_id),
    [2],
  );
});

test('keeps fork history without PR association or a scoped verdict unverified', async () => {
  const result = fixture({
    runs: () =>
      page('workflow_runs', [
        run(2, { pull_requests: [], head_repository: null }),
      ]),
    jobs: { '2/1': [job(21, 6)] },
  });
  await result.enforce();
  assertUnverified(result);
});

test('an explicitly scoped real PASS clears older failures and a stale failed comment', async () => {
  const result = fixture({
    comments: [failureComment(8)],
    runs: () => page('workflow_runs', [run(3), run(2, { pull_requests: [] })]),
    jobs: {
      '3/1': [comparison(31, 6, 'REFACTOR_REQUIRED')],
      '2/1': [comparison(21, 10, 'PASS')],
    },
  });
  await result.enforce();
  assert.equal(result.history().latestMatchedRunId, 2);
  assert.equal(result.history().latestMatchedVerdict, 'PASS');
  assert.deepEqual(result.failures, []);
  assert.equal(result.outputs.history_unverified, undefined);
  assert.match(result.writes[0], /Gate: Incomplete\n/);
});

test('uses step completion time to retain a newer failure from an older run', async () => {
  const result = fixture({
    runs: () => page('workflow_runs', [run(3), run(2, { run_attempt: 2 })]),
    jobs: {
      '3/1': [comparison(31, 8, 'PASS')],
      '2/2': [comparison(22, 9, 'REFACTOR_REQUIRED')],
      '2/1': [comparison(21, 6, 'NONE')],
    },
  });
  await result.enforce();
  assertRetainedFailure(result);
  assert.equal(result.history().latestMatchedAttempt, 2);
});

test('retains attempt one after artifact expiry or infrastructure failure during a rerun', async () => {
  const result = fixture({
    runs: () =>
      page('workflow_runs', [
        run(2, { run_attempt: 2, conclusion: 'failure' }),
      ]),
    jobs: {
      '2/2': [
        job(22, 9, {
          conclusion: 'failure',
          steps: [
            { name: 'Download bloat report artifact', conclusion: 'failure' },
            {
              name: 'Update PR comment and enforce gate',
              conclusion: 'skipped',
            },
          ],
        }),
      ],
      '2/1': [legacyFailure(21, 6)],
    },
  });
  await result.enforce();
  assertRetainedFailure(result);
  assert.equal(result.history().latestMatchedAttempt, 1);
});

test('inspects earlier attempts of the current run and ignores current or active attempts', async () => {
  const result = fixture({
    attempt: '2',
    runs: () =>
      page('workflow_runs', [
        run(999, { run_attempt: 2 }),
        run(2, { run_attempt: 2, status: 'in_progress' }),
      ]),
    jobs: {
      '999/1': [legacyFailure(31, 8)],
      '2/1': [comparison(21, 6, 'NONE')],
    },
  });
  await result.enforce();
  assertRetainedFailure(result);
  assert.deepEqual(
    result.jobRequests.map(({ run_id, attempt_number }) => [
      run_id,
      attempt_number,
    ]),
    [
      [999, 1],
      [2, 1],
    ],
  );
});

test('reads every workflow run and job page before accepting a PASS', async () => {
  const result = fixture({
    runs: (currentPage) =>
      currentPage === 1
        ? page('workflow_runs', [run(3)], 2, true)
        : page('workflow_runs', [run(2)], 2),
    jobs: {
      '3/1': [comparison(31, 8, 'PASS')],
      '2/1': (currentPage) =>
        currentPage === 1
          ? page('jobs', [{ ...job(21, 9), name: 'analyze' }], 2, true)
          : page('jobs', [comparison(22, 9, 'REFACTOR_REQUIRED')], 2),
    },
  });
  await result.enforce();
  assertRetainedFailure(result);
  assert.equal(result.history().pagesScanned, 2);
});

test('does not turn a bypass or skipped report into a comparison or lose the failure on label removal', async () => {
  const bypass = fixture({
    comments: [failureComment(6)],
    labelActor: 'reviewer',
  });
  await bypass.enforce();
  assert.equal(bypass.outputs.bypassed, 'true');
  assert.equal(bypass.outputs.comparison, undefined);
  assert.deepEqual(bypass.failures, []);
  assert.deepEqual(bypass.runRequests, []);
  assert.match(bypass.writes[0], /Gate Bypassed/);

  const noChanges = fixture({
    comments: [failureComment(8, bypass.writes[0])],
    report: skipped,
  });
  await noChanges.enforce();
  assert.equal(noChanges.outputs.comparison, undefined);

  const newerIncomplete = fixture({
    comments: [failureComment(10, noChanges.writes[0])],
  });
  await newerIncomplete.enforce();
  assertRetainedFailure(newerIncomplete);
  assert.match(
    newerIncomplete.writes[0],
    new RegExp(`failed-at:${Date.parse(timestamp(6))}`),
  );
});

test('checks prior history when the PR author adds the bypass label', async () => {
  const result = fixture({
    labelActor: 'author',
    comments: [failureComment(6)],
  });
  await result.enforce();
  assert.equal(result.outputs.bypassed, 'false');
  assert.equal(result.outputs.self_bypass_rejected, 'true');
  assertRetainedFailure(result);
});

test('keeps the prior failure through completed attempts without a comparison', async () => {
  const result = fixture({
    runs: () => page('workflow_runs', [run(3), run(2)]),
    jobs: {
      '3/1': [comparison(31, 8, 'NONE')],
      '2/1': [comparison(21, 6, 'REFACTOR_REQUIRED')],
    },
  });
  await result.enforce();
  assertRetainedFailure(result);
});

test('distinguishes recognizable legacy failures from ambiguous legacy successes', async () => {
  const oldFailure = fixture({
    runs: () => page('workflow_runs', [run(3), run(2)]),
    jobs: { '3/1': [job(31, 8)], '2/1': [legacyFailure(21, 6)] },
  });
  await oldFailure.enforce();
  assertRetainedFailure(oldFailure);

  const oldSuccess = fixture({
    runs: () => page('workflow_runs', [run(3)]),
    jobs: { '3/1': [job(31, 8)] },
  });
  await oldSuccess.enforce();
  assertUnverified(oldSuccess);
});

test('does not accept a PASS record from a failed job or failed recording step', async () => {
  const result = fixture({
    runs: () => page('workflow_runs', [run(4), run(3), run(2)]),
    jobs: {
      '4/1': [comparison(41, 10, 'PASS', { conclusion: 'failure' })],
      '3/1': [comparison(31, 8, 'PASS', { recordConclusion: 'failure' })],
      '2/1': [comparison(21, 6, 'REFACTOR_REQUIRED')],
    },
  });
  await result.enforce();
  assertRetainedFailure(result);
});

test('reports unavailable history without clearing a cached failure', async () => {
  const runs = () => {
    throw new Error('API unavailable');
  };
  const unknown = fixture({ runs });
  await unknown.enforce();
  assertUnverified(unknown);
  assert.match(unknown.warnings[0], /API unavailable/);

  const failed = fixture({ runs, comments: [failureComment(6)] });
  await failed.enforce();
  assertRetainedFailure(failed);
});

test('does not accept a PASS when workflow or job pagination is truncated', async () => {
  const runs = fixture({
    runs: (currentPage) =>
      page('workflow_runs', [run(currentPage + 1)], 4, true),
    jobs: {
      '2/1': [comparison(21, 6, 'PASS')],
      '3/1': [comparison(31, 8, 'NONE')],
      '4/1': [comparison(41, 10, 'NONE')],
    },
  });
  await runs.enforce();
  assertUnverified(runs);
  assert.equal(runs.history().latestMatchedVerdict, 'PASS');
  assert.equal(runs.history().historyComplete, false);

  const jobs = fixture({
    runs: () => page('workflow_runs', [run(2)]),
    jobs: {
      '2/1': (currentPage) =>
        page(
          'jobs',
          [
            currentPage === 1
              ? comparison(21, 6, 'PASS')
              : { ...job(21 + currentPage, 6), name: 'analyze' },
          ],
          4,
          true,
        ),
    },
  });
  await jobs.enforce();
  assertUnverified(jobs);
  assert.equal(jobs.history().historyComplete, false);
});

test('records a real comparison despite missing comment write permission and respects head changes', async () => {
  const fork = fixture({
    report: pass,
    commentWriteError: true,
    comments: [failureComment(6)],
  });
  await fork.enforce();
  assert.equal(fork.outputs.comparison, 'PASS');
  assert.match(fork.warnings[0], /comment write forbidden/);

  const stale = fixture({
    report: pass,
    liveHead: 'new-head',
    comments: [failureComment(6)],
  });
  await stale.enforce();
  assert.equal(stale.outputs.comparison, 'PASS');
  assert.deepEqual(stale.writes, []);
});

test('records REFACTOR_REQUIRED independently of comment writes for later attempts', async () => {
  const result = fixture({
    report: {
      ...pass,
      outcome: 'REFACTOR_REQUIRED',
      verdict: 'REFACTOR_REQUIRED',
      amplification: {
        origNet: 100,
        fixNet: 200,
        fixAdded: 200,
        fixDeleted: 0,
        amplificationRatio: 2,
        deletionRatio: 0,
        triggered: true,
      },
      stateFlags: { netStateFlags: 0 },
      thresholds: {
        maxAmplificationRatio: 0.5,
        minDeletionRatio: 0.25,
        minFixNetLines: 100,
        maxNetStateFlags: 6,
      },
    },
    commentWriteError: true,
  });
  await result.enforce();
  assert.match(result.warnings[0], /comment write forbidden/);
  assert.equal(result.outputs.comparison, 'REFACTOR_REQUIRED');

  const recordStep = gateSteps.find((step) =>
    step.name?.startsWith('Bloat comparison v1'),
  );
  const name = recordStep.name
    .replace(
      /\$\{\{ github\.event\.pull_request\.number \}\}/,
      String(pullRequest.number),
    )
    .replace(
      /\$\{\{ steps\.enforce\.outputs\.comparison \|\| 'NONE' \}\}/,
      result.outputs.comparison,
    );
  const later = fixture({
    runs: () => page('workflow_runs', [run(2, { pull_requests: [] })]),
    jobs: {
      '2/1': [
        job(21, 6, {
          conclusion: 'failure',
          steps: [
            {
              name,
              status: 'completed',
              conclusion: 'success',
              completed_at: timestamp(6),
            },
          ],
        }),
      ],
    },
  });
  await later.enforce();
  assertRetainedFailure(later);
});

test('distinguishes an empty readable history from unavailable sticky comments', async () => {
  const empty = fixture();
  await empty.enforce();
  assert.match(empty.writes[0], /Gate: Incomplete\n/);
  assert.equal(empty.outputs.history_unverified, undefined);

  const unreadable = fixture({ commentsError: true });
  await unreadable.enforce();
  assertUnverified(unreadable);
});
