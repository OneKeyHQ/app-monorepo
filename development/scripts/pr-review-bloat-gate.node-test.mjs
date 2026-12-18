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
const head = 'a'.repeat(40);
const nextHead = 'b'.repeat(40);
const latestHead = 'c'.repeat(40);
const incomplete = { outcome: 'INCOMPLETE', verdict: 'PASS', skipped: true };
const pass = {
  outcome: 'PASS',
  verdict: 'PASS',
  skipped: false,
  preReviewSha: 'reviewedsha',
  targetRef: head,
};
const failure = {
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
};
const skipped = { ...incomplete, outcome: 'NO_CODE_CHANGES' };

const pullRequest = {
  number: 42,
  created_at: timestamp(0),
  head: { sha: head, ref: 'work', repo: { full_name: 'onekey/app' } },
  user: { login: 'author' },
};

function run(id, options = {}) {
  return {
    id,
    created_at: timestamp(id),
    updated_at: timestamp(id + 10),
    head_repository: pullRequest.head.repo,
    head_sha: head,
    pull_requests: [{ number: pullRequest.number }],
    status: 'completed',
    conclusion: 'success',
    run_attempt: 1,
    run_number: id,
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
    sha = head,
    runNumber = Math.trunc(id / 10),
    legacy = false,
  } = options;
  return job(id, minute, {
    conclusion,
    steps: [
      {
        name: legacy
          ? `Bloat comparison v1 for PR #${prNumber}: ${verdict}`
          : `Bloat comparison v2 for PR #${prNumber}: ${verdict}${verdict === 'NONE' ? '' : ` ${sha} ${runNumber} ${Date.parse(timestamp(minute))}`}`,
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

function scopedFailureComment(minute, sha, runNumber) {
  return failureComment(
    minute,
    [
      marker,
      failedMarker,
      `<!-- onekey-bloat-gate-failed-at:${Date.parse(timestamp(minute))} -->`,
      `<!-- onekey-bloat-gate-failed-comparison:${sha} ${runNumber} -->`,
    ].join('\n'),
  );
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
  eventHead = head,
  liveHead = eventHead,
  headRepo = pullRequest.head.repo,
  runNumber = 999,
  now = 10,
  compare = (range) => ({
    status: range === `${head}...${nextHead}` ? 'ahead' : 'behind',
    merge_base_commit: { sha: head },
  }),
} = {}) {
  const eventPr = {
    ...pullRequest,
    head: { ...pullRequest.head, sha: eventHead, repo: headRepo },
  };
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
    request: (route, params) => {
      assert.equal(route, 'GET /repos/{owner}/{repo}/compare/{basehead}');
      return { data: compare(params['basehead']) };
    },
    paginate: (method) => method(),
    rest: {
      pulls: {
        get: () => ({
          data: {
            ...eventPr,
            head: { ...eventPr.head, sha: liveHead },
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
        payload: { pull_request: eventPr },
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
      Date: class extends Date {
        static now() {
          return Date.parse(timestamp(now));
        }
      },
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
        GITHUB_RUN_NUMBER: String(runNumber),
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

const forkRepo = { id: 123, full_name: 'fork/app', fork: true };
const forkRun = (options = {}) =>
  run(2, {
    pull_requests: [],
    head_branch: pullRequest.head.ref,
    head_repository: forkRepo,
    event: 'pull_request',
    ...options,
  });

function interruptedAnalysis(conclusion = 'cancelled') {
  const skippedStep = (name) => ({
    name,
    status: 'completed',
    conclusion: 'skipped',
  });
  return [
    {
      ...job(31, 8, {
        conclusion: 'cancelled',
        steps: [
          {
            ...skippedStep('Run review-fix bloat analysis (read-only)'),
            conclusion,
          },
          skippedStep(`Bloat comparison v2 for PR #${pullRequest.number}: `),
          skippedStep('Upload bloat report artifact'),
        ],
      }),
      name: 'analyze',
    },
    {
      ...job(32, 8, { conclusion: 'cancelled', steps: [] }),
      runner_id: null,
      runner_name: null,
    },
  ];
}

function assertIncompleteOnly(result) {
  assert.equal(result.outputs.history_unverified, undefined);
  assert.equal(result.outputs.comparison, undefined);
  assert.equal(result.history().latestMatchedVerdict, null);
  assert.deepEqual(result.failures, []);
  assert.match(result.writes[0], /Gate: Incomplete\n/);
}

test('#15310: cancellation before upload between NONE comparisons leaves no verdict', async () => {
  const result = fixture({
    headRepo: forkRepo,
    runs: () =>
      page('workflow_runs', [
        forkRun({ id: 4, run_number: 4, conclusion: 'failure' }),
        forkRun({ id: 3, run_number: 3, conclusion: 'cancelled' }),
        forkRun(),
      ]),
    jobs: {
      '4/1': [comparison(41, 10, 'NONE', { conclusion: 'failure' })],
      '3/1': interruptedAnalysis().toReversed(),
      '2/1': [comparison(21, 6, 'NONE')],
    },
  });
  await result.enforce();
  assertIncompleteOnly(result);
  assert.equal(result.history().interruptedAttempts, 1);
});

const cleanForkJobs = () => [
  { ...comparison(21, 6, 'PASS'), name: 'analyze' },
  job(22, 6, { conclusion: 'skipped' }),
];

test('#15280: a matching fork PASS and cancelled setup leave an incomplete comparison neutral', async () => {
  const result = fixture({
    headRepo: forkRepo,
    runs: () =>
      page('workflow_runs', [forkRun(), run(1, { conclusion: 'cancelled' })]),
    jobs: { '2/1': cleanForkJobs(), '1/1': interruptedAnalysis('skipped') },
  });
  await result.enforce();
  assertIncompleteOnly(result);
  assert.equal(result.history().interruptedAttempts, 1);
  assert.equal(result.history().unlinkedForkPasses, 1);
});

test('a matching fork PASS cannot clear a failure or an unknown attempt', async () => {
  for (const previous of [comparison(11, 4, 'REFACTOR_REQUIRED'), job(11, 4)]) {
    const result = fixture({
      headRepo: forkRepo,
      runs: () => page('workflow_runs', [forkRun(), run(1)]),
      jobs: { '2/1': cleanForkJobs(), '1/1': [previous] },
    });
    await result.enforce();
    if (previous.conclusion === 'failure') assertRetainedFailure(result);
    else assertUnverified(result);
  }
});

test('missing or inconsistent fork identity never authenticates an unlinked PASS', async () => {
  for (const overrides of [
    { head_repository: { ...forkRepo, id: 456 } },
    { head_branch: 'other' },
    { head_sha: nextHead },
    { run_number: 8 },
    { pull_requests: null },
    { pull_requests: [{ number: 42 }, { number: 43 }] },
  ]) {
    const result = fixture({
      headRepo: forkRepo,
      runs: () => page('workflow_runs', [forkRun(overrides)]),
      jobs: { '2/1': cleanForkJobs() },
    });
    await result.enforce();
    assertUnverified(result);
  }
});

test('cancellation needs evidence of interrupted analysis and an unstarted report in the same attempt', async () => {
  const [analysis, report] = interruptedAnalysis();
  for (const jobs of [
    [report],
    [analysis, { ...report, runner_id: 10 }],
    [analysis, { ...report, steps: undefined }],
    [analysis, { ...report, steps: [{ name: 'Set up job' }] }],
    interruptedAnalysis('success'),
    [{ ...analysis, steps: analysis.steps.slice(0, 2) }, report],
  ]) {
    const result = fixture({
      runs: () => page('workflow_runs', [run(3, { conclusion: 'cancelled' })]),
      jobs: { '3/1': jobs },
    });
    await result.enforce();
    assertUnverified(result);
  }
});

test('a cancelled retry cannot hide failure evidence on a partially read earlier attempt', async () => {
  const result = fixture({
    runs: () =>
      page('workflow_runs', [
        run(2, { run_attempt: 2, conclusion: 'cancelled' }),
      ]),
    jobs: {
      '2/2': interruptedAnalysis(),
      '2/1': (currentPage) => {
        if (currentPage > 1) throw new Error('missing page');
        return page('jobs', [comparison(21, 6, 'REFACTOR_REQUIRED')], 2, true);
      },
    },
  });
  await result.enforce();
  assertRetainedFailure(result);
  assert.equal(result.history().historyComplete, false);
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

test('excludes unassociated runs from a different fork before reading their attempts', async () => {
  const result = fixture({
    headRepo: { full_name: 'fork/app' },
    runs: () =>
      page('workflow_runs', [
        run(4, {
          pull_requests: [],
          head_repository: { full_name: 'other-fork/app' },
        }),
        run(3, {
          head_sha: nextHead,
          pull_requests: [],
          head_repository: { full_name: 'FORK/App' },
        }),
        run(2, { head_repository: { full_name: 'previous-fork/app' } }),
      ]),
    jobs: {
      '4/1': [job(41, 12)],
      '3/1': [comparison(31, 10, 'PASS', { sha: nextHead })],
      '2/1': [comparison(21, 8, 'REFACTOR_REQUIRED')],
    },
  });
  await result.enforce();
  assert.deepEqual(
    result.jobRequests.map(({ run_id }) => run_id),
    [3, 2],
  );
  assertRetainedFailure(result);
  assert.equal(result.history().latestMatchedRunId, 2);
});

test('keeps unassociated history when the current head repository is unavailable', async () => {
  const result = fixture({
    headRepo: null,
    runs: () => page('workflow_runs', [run(2, { pull_requests: [] })]),
    jobs: { '2/1': [job(21, 6)] },
  });
  await result.enforce();
  assertUnverified(result);
  assert.equal(result.jobRequests[0].run_id, 2);
});

test('an exclusive PASS on the same head clears a stale failure comment', async () => {
  const result = fixture({
    comments: [scopedFailureComment(8, head, 3)],
    runs: () => page('workflow_runs', [run(3), run(2)]),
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

for (const legacy of [true, false]) {
  const version = legacy ? 'v1' : 'v2';
  test(`a shared ${version} PASS cannot clear this PR's failure`, async () => {
    const result = fixture({
      comments: [scopedFailureComment(8, head, 2)],
      runs: () =>
        page('workflow_runs', [
          run(3, {
            head_sha: head,
            pull_requests: [{ number: 43 }, { number: pullRequest.number }],
          }),
          run(2),
        ]),
      jobs: {
        '3/1': [comparison(31, 10, 'PASS', { legacy })],
        '2/1': [comparison(21, 6, 'REFACTOR_REQUIRED')],
      },
    });
    await result.enforce();
    assertRetainedFailure(result);
  });

  for (const [relationship, sha] of [
    ['same-head', head],
    ['cross-head', nextHead],
  ]) {
    test(`an unassociated ${version} PASS cannot clear a ${relationship} failure`, async () => {
      const result = fixture({
        runs: () =>
          page('workflow_runs', [
            run(3, { pull_requests: [], head_sha: sha }),
            run(2, { head_sha: head }),
          ]),
        jobs: {
          '3/1': [comparison(31, 9, 'PASS', { legacy, sha })],
          '2/1': [comparison(21, 8, 'REFACTOR_REQUIRED')],
        },
      });
      await result.enforce();
      assertRetainedFailure(result);
      assert.equal(result.history().latestMatchedRunId, 2);
    });
  }

  test(`an unassociated ${version} PASS alone leaves history unverified`, async () => {
    const result = fixture({
      runs: () => page('workflow_runs', [run(2, { pull_requests: [] })]),
      jobs: { '2/1': [comparison(21, 8, 'PASS', { legacy })] },
    });
    await result.enforce();
    assertUnverified(result);
    assert.equal(result.history().latestMatchedVerdict, null);
    assert.equal(result.history().historyComplete, true);
  });

  test(`a ${version} PASS from an earlier attempt of the current run can clear a failure`, async () => {
    const result = fixture({
      attempt: '2',
      runNumber: 3,
      runs: () => page('workflow_runs', [run(2)]),
      jobs: {
        '999/1': [comparison(91, 9, 'PASS', { legacy, runNumber: 3 })],
        '2/1': [comparison(21, 8, 'REFACTOR_REQUIRED')],
      },
    });
    await result.enforce();
    assert.equal(result.history().latestMatchedRunId, 999);
    assert.equal(result.history().latestMatchedAttempt, 1);
    assert.equal(result.history().latestMatchedVerdict, 'PASS');
    assert.deepEqual(result.failures, []);
    assert.equal(result.outputs.history_unverified, undefined);
  });
}

test('an unassociated PASS cannot raise the run order of an associated PASS on the same head', async () => {
  const result = fixture({
    runs: () =>
      page('workflow_runs', [
        run(4, { pull_requests: [] }),
        run(3, { head_sha: nextHead }),
        run(2),
      ]),
    jobs: {
      '4/1': [comparison(41, 7, 'PASS')],
      '3/1': [comparison(31, 8, 'REFACTOR_REQUIRED', { sha: nextHead })],
      '2/1': [comparison(21, 9, 'PASS')],
    },
  });
  await result.enforce();
  assertRetainedFailure(result);
  assert.equal(result.history().latestMatchedRunId, 3);
});

for (const [scanOrder, pages] of [
  ['in ascending order', [[2, 3, 4]]],
  ['in descending order', [[4, 3, 2]]],
  ['out of order across pages', [[4, 2], [3]]],
]) {
  test(`retains the cross-head failure when scanning runs ${scanOrder}`, async () => {
    const runs = {
      2: run(2),
      3: run(3, { head_sha: nextHead }),
      4: run(4, { pull_requests: [] }),
    };
    const result = fixture({
      runs: (currentPage) =>
        page(
          'workflow_runs',
          pages[currentPage - 1].map((id) => runs[id]),
          3,
          currentPage < pages.length,
        ),
      jobs: {
        '2/1': [comparison(21, 9, 'PASS')],
        '3/1': [comparison(31, 8, 'REFACTOR_REQUIRED', { sha: nextHead })],
        '4/1': [comparison(41, 7, 'REFACTOR_REQUIRED')],
      },
    });
    await result.enforce();
    assertRetainedFailure(result);
    assert.equal(result.history().latestMatchedRunId, 3);
    assert.equal(result.history().pagesScanned, pages.length);
    assert.ok(result.writes[0].includes(`failed-comparison:${nextHead} 3`));
  });
}

test('a sticky failure preserves its identity without raising an associated PASS run order', async () => {
  const original = fixture({
    runs: () => page('workflow_runs', [run(4, { pull_requests: [] })]),
    jobs: { '4/1': [comparison(41, 7, 'REFACTOR_REQUIRED')] },
  });
  await original.enforce();
  assertRetainedFailure(original);
  assert.equal(original.history().latestMatchedRunId, 4);
  assert.ok(original.writes[0].includes(`failed-comparison:${head} 4`));

  const later = fixture({
    comments: [failureComment(10, original.writes[0])],
    runs: () => page('workflow_runs', [run(3, { head_sha: nextHead }), run(2)]),
    jobs: {
      '2/1': [comparison(21, 9, 'PASS')],
      '3/1': [comparison(31, 8, 'REFACTOR_REQUIRED', { sha: nextHead })],
    },
  });
  await later.enforce();
  assertRetainedFailure(later);
  assert.equal(later.history().latestMatchedRunId, 3);
  assert.ok(later.writes[0].includes(`failed-comparison:${nextHead} 3`));
});

for (const [timing, failureMinute] of [
  ['earlier', 7],
  ['at the same time', 8],
  ['later', 9],
]) {
  test(`uses comparison time for an unassociated same-head failure that completes ${timing}`, async () => {
    const result = fixture({
      runs: () =>
        page('workflow_runs', [run(3, { pull_requests: [] }), run(2)]),
      jobs: {
        '2/1': [comparison(21, 8, 'PASS')],
        '3/1': [comparison(31, failureMinute, 'REFACTOR_REQUIRED')],
      },
    });
    await result.enforce();
    if (timing === 'earlier') {
      assert.deepEqual(result.failures, []);
      assert.equal(result.outputs.history_unverified, undefined);
      assert.equal(result.history().latestMatchedVerdict, 'PASS');
      assert.match(result.writes[0], /Gate: Incomplete\n/);
    } else {
      assertRetainedFailure(result);
      assert.equal(result.history().latestMatchedRunId, 3);
    }
  });
}

test('an associated PASS on a newer head clears an unassociated failure from an older run', async () => {
  const result = fixture({
    runs: () =>
      page('workflow_runs', [
        run(3, { head_sha: nextHead }),
        run(2, { pull_requests: [] }),
      ]),
    jobs: {
      '2/1': [comparison(21, 9, 'REFACTOR_REQUIRED')],
      '3/1': [comparison(31, 8, 'PASS', { sha: nextHead })],
    },
  });
  await result.enforce();
  assert.deepEqual(result.failures, []);
  assert.equal(result.outputs.history_unverified, undefined);
  assert.equal(result.history().latestMatchedRunId, 3);
  assert.equal(result.history().latestMatchedVerdict, 'PASS');
  assert.match(result.writes[0], /Gate: Incomplete\n/);
});

test('a late PASS from an older head cannot clear a newer head failure', async () => {
  const result = fixture({
    runs: () =>
      page('workflow_runs', [
        run(3, { head_sha: nextHead }),
        run(2, { run_attempt: 2 }),
      ]),
    jobs: {
      '3/1': [comparison(31, 8, 'REFACTOR_REQUIRED', { sha: nextHead })],
      '2/2': [comparison(22, 9, 'PASS')],
      '2/1': [comparison(21, 6, 'NONE')],
    },
  });
  await result.enforce();
  assertRetainedFailure(result);
  assert.equal(result.history().latestMatchedRunId, 3);
});

test('a late failure from an older head cannot restore a failure cleared by a newer PASS', async () => {
  const result = fixture({
    comments: [scopedFailureComment(9, head, 2)],
    runs: () =>
      page('workflow_runs', [
        run(3, { head_sha: nextHead }),
        run(2, { run_attempt: 2 }),
      ]),
    jobs: {
      '3/1': [comparison(31, 8, 'PASS', { sha: nextHead })],
      '2/2': [comparison(22, 9, 'REFACTOR_REQUIRED')],
      '2/1': [comparison(21, 6, 'REFACTOR_REQUIRED')],
    },
  });
  await result.enforce();
  assert.equal(result.history().latestMatchedRunId, 3);
  assert.equal(result.outputs.history_unverified, undefined);
  assert.deepEqual(result.failures, []);
  assert.match(result.writes[0], /Gate: Incomplete\n/);
});

test('a PASS cannot borrow a later failure’s run number across pages', async () => {
  const result = fixture({
    runs: (currentPage) =>
      currentPage === 1
        ? page(
            'workflow_runs',
            [run(2), run(3, { head_sha: nextHead })],
            3,
            true,
          )
        : page('workflow_runs', [run(4)], 3),
    jobs: {
      '2/1': [comparison(21, 10, 'PASS')],
      '3/1': [comparison(31, 8, 'REFACTOR_REQUIRED', { sha: nextHead })],
      '4/1': [comparison(41, 9, 'REFACTOR_REQUIRED')],
    },
  });
  await result.enforce();
  assertRetainedFailure(result);
  assert.equal(result.history().latestMatchedRunId, 3);
});

for (const source of ['unassociated', 'sticky']) {
  test(`an intervening PASS cannot clear a later ${source} failure after returning to the same head`, async () => {
    const sticky = source === 'sticky';
    const result = fixture({
      comments: sticky ? [scopedFailureComment(9, head, 2)] : [],
      runs: () =>
        page('workflow_runs', [
          run(4),
          run(3, { head_sha: nextHead }),
          ...(sticky ? [] : [run(2, { pull_requests: [] })]),
        ]),
      jobs: {
        '2/1': [comparison(21, 9, 'REFACTOR_REQUIRED')],
        '3/1': [comparison(31, 7, 'PASS', { sha: nextHead })],
        '4/1': [comparison(41, 8, 'PASS')],
      },
    });
    await result.enforce();
    assertRetainedFailure(result);
    assert.ok(result.writes[0].includes(`failed-comparison:${head} 2`));
  });
}

for (const status of ['behind', 'diverged', 'unavailable']) {
  test(`a higher run number cannot clear a failure when the passing revision is ${status}`, async () => {
    const result = fixture({
      runs: () =>
        page('workflow_runs', [run(4), run(3, { head_sha: nextHead })]),
      jobs: {
        '3/1': [comparison(31, 8, 'REFACTOR_REQUIRED', { sha: nextHead })],
        '4/1': [comparison(41, 9, 'PASS')],
      },
      compare: () => {
        if (status === 'unavailable') throw new Error('comparison unavailable');
        return { status, merge_base_commit: { sha: head } };
      },
    });
    await result.enforce();
    assertRetainedFailure(result);
  });
}

test('keeps a same-head failure when a PASS has the same comparison time', async () => {
  const result = fixture({
    runs: () => page('workflow_runs', [run(2), run(3)]),
    jobs: {
      '2/1': [comparison(21, 8, 'REFACTOR_REQUIRED')],
      '3/1': [comparison(31, 8, 'PASS')],
    },
  });
  await result.enforce();
  assertRetainedFailure(result);
});

test('uses same-head comparison time to retain a newer failure from an older run', async () => {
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

test('orders earlier attempts of the current rerun against other heads', async () => {
  const result = fixture({
    attempt: '2',
    runNumber: 2,
    runs: () => page('workflow_runs', [run(3, { head_sha: nextHead })]),
    jobs: {
      '999/1': [comparison(91, 9, 'REFACTOR_REQUIRED', { runNumber: 2 })],
      '3/1': [comparison(31, 8, 'PASS', { sha: nextHead })],
    },
  });
  await result.enforce();
  assert.equal(result.history().latestMatchedRunId, 3);
  assert.equal(result.outputs.history_unverified, undefined);
  assert.deepEqual(result.failures, []);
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

test('uses the GitHub run SHA to order legacy evidence and keeps unknown revisions blocked', async () => {
  const runs = () => page('workflow_runs', [run(3), run(2)]);
  const legacyRun = comparison(21, 8, 'REFACTOR_REQUIRED', { legacy: true });
  const cleared = fixture({
    runs,
    jobs: { '2/1': [legacyRun], '3/1': [comparison(31, 9, 'PASS')] },
  });
  await cleared.enforce();
  assert.deepEqual(cleared.failures, []);
  assert.equal(cleared.outputs.history_unverified, undefined);

  const ambiguous = fixture({
    runs,
    jobs: { '2/1': [legacyRun], '3/1': [comparison(31, 7, 'PASS')] },
  });
  await ambiguous.enforce();
  assertRetainedFailure(ambiguous);

  const unknownRevision = fixture({
    runs: () => page('workflow_runs', [run(3), run(2, { head_sha: null })]),
    jobs: { '2/1': [legacyRun], '3/1': [comparison(31, 9, 'PASS')] },
  });
  await unknownRevision.enforce();
  assertRetainedFailure(unknownRevision);

  const unscopedComment = fixture({
    comments: [failureComment(6)],
    runs: () => page('workflow_runs', [run(3)]),
    jobs: { '3/1': [comparison(31, 9, 'PASS')] },
  });
  await unscopedComment.enforce();
  assertRetainedFailure(unscopedComment);
});

test('an ambiguous legacy PASS cannot restore a failed head already covered by a proven PASS', async () => {
  const result = fixture({
    runs: () =>
      page('workflow_runs', [
        run(4, { head_sha: null }),
        run(3, { head_sha: nextHead }),
        run(2),
      ]),
    jobs: {
      '4/1': [comparison(41, 7, 'PASS', { legacy: true })],
      '3/1': [comparison(31, 8, 'PASS', { sha: nextHead })],
      '2/1': [comparison(21, 10, 'REFACTOR_REQUIRED')],
    },
  });
  await result.enforce();
  assert.deepEqual(result.failures, []);
  assert.equal(result.outputs.history_unverified, undefined);
  assert.match(result.writes[0], /Gate: Incomplete\n/);
});

test('does not attribute a legacy failure to comparison markers embedded in rendered text', async () => {
  const comment = scopedFailureComment(6, head, 2);
  const result = fixture({
    comments: [
      failureComment(
        6,
        `${marker}\n${failedMarker}\n\nRendered report\n${comment.body}`,
      ),
    ],
    runs: () => page('workflow_runs', [run(3, { head_sha: nextHead })]),
    jobs: { '3/1': [comparison(31, 9, 'PASS', { sha: nextHead })] },
  });
  await result.enforce();
  assertRetainedFailure(result);
});

test('keeps malformed or inconsistent comparison identities unverified', async () => {
  for (const invalid of [{ sha: 'invalid' }, { runNumber: 1 }]) {
    const result = fixture({
      runs: () => page('workflow_runs', [run(2)]),
      jobs: { '2/1': [comparison(21, 8, 'PASS', invalid)] },
    });
    await result.enforce();
    assertUnverified(result);
  }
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
    liveHead: nextHead,
    comments: [failureComment(6)],
  });
  await stale.enforce();
  assert.equal(stale.outputs.comparison, 'PASS');
  assert.deepEqual(stale.writes, []);
});

test('records REFACTOR_REQUIRED independently of comment writes for later attempts', async () => {
  const result = fixture({
    report: failure,
    runNumber: 2,
    commentWriteError: true,
  });
  await result.enforce();
  assert.match(result.warnings[0], /comment write forbidden/);
  assert.equal(result.outputs.comparison, 'REFACTOR_REQUIRED');

  const recordStep = gateSteps.find((step) =>
    step.name?.startsWith('Bloat comparison v2'),
  );
  const name = recordStep.name
    .replace(
      /\$\{\{ github\.event\.pull_request\.number \}\}/,
      String(pullRequest.number),
    )
    .replace(
      /\$\{\{ steps\.enforce\.outputs\.comparison_record \|\| 'NONE' \}\}/,
      result.outputs.comparison_record,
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

test('inherits failure identity through bypass and skips, then clears it from a newer head', async () => {
  const failed = fixture({ report: failure, now: 10, runNumber: 2 });
  await failed.enforce();
  const bypass = fixture({
    comments: [failureComment(10, failed.writes[0])],
    eventHead: nextHead,
    labelActor: 'reviewer',
  });
  await bypass.enforce();
  const noChanges = fixture({
    comments: [failureComment(11, bypass.writes[0])],
    eventHead: nextHead,
    report: skipped,
  });
  await noChanges.enforce();
  assert.ok(noChanges.writes[0].includes(`failed-comparison:${head} 2`));
  assert.ok(
    noChanges.writes[0].includes(`failed-at:${Date.parse(timestamp(10))}`),
  );

  const result = fixture({
    comments: [failureComment(12, noChanges.writes[0])],
    eventHead: latestHead,
    runs: () => page('workflow_runs', [run(3, { head_sha: nextHead })]),
    jobs: { '3/1': [comparison(31, 8, 'PASS', { sha: nextHead })] },
  });
  await result.enforce();
  assert.deepEqual(result.failures, []);
  assert.equal(result.outputs.history_unverified, undefined);
  assert.match(result.writes[0], /Gate: Incomplete\n/);
});

test('preserves clean comparisons when the report job is skipped', async () => {
  const script = analyzeSteps
    .find((step) => step.id === 'bloat')
    .run.split("<<'NODE'\n")[1]
    .split('\nNODE')[0];
  const analyze = (report, hasExisting = false) => {
    const outputs = {};
    runInNewContext(script, {
      Date: { now: () => Date.parse(timestamp(10)) },
      process: {
        env: {
          PR_HEAD: head,
          GITHUB_RUN_NUMBER: '3',
          HAS_EXISTING_COMMENT: String(hasExisting),
        },
      },
      require: () => ({ readFileSync: () => JSON.stringify(report) }),
      console: {
        log: (line) => {
          const [key, value] = line.split('=');
          outputs[key] = value;
        },
      },
    });
    return outputs;
  };
  assert.deepEqual(analyze(skipped), { needs_report: 'false' });
  for (const report of [failure, incomplete]) {
    assert.deepEqual(analyze(report), { needs_report: 'true' });
  }
  assert.deepEqual(analyze(pass, true), { needs_report: 'true' });
  assert.throws(
    () => analyze({ ...pass, targetRef: nextHead }),
    /Invalid bloat comparison/,
  );
  const clean = analyze(pass);
  assert.equal(clean.needs_report, 'false');
  const record = analyzeSteps.find((step) =>
    step.name?.startsWith('Bloat comparison v2'),
  );
  const name = record.name
    .replace(
      /\$\{\{ github\.event\.pull_request\.number \}\}/,
      String(pullRequest.number),
    )
    .replace(
      /\$\{\{ steps\.bloat\.outputs\.comparison_record \}\}/,
      clean.comparison_record,
    );
  const result = fixture({
    runs: () => page('workflow_runs', [run(3), run(2)]),
    jobs: {
      '3/1': [
        {
          ...job(31, 10, {
            steps: [{ name, status: 'completed', conclusion: 'success' }],
          }),
          name: 'analyze',
        },
        job(32, 10, { conclusion: 'skipped' }),
      ],
      '2/1': [comparison(21, 8, 'REFACTOR_REQUIRED')],
    },
  });
  await result.enforce();
  assert.deepEqual(result.failures, []);
  assert.equal(result.history().latestMatchedVerdict, 'PASS');
  assert.equal(result.outputs.history_unverified, undefined);
});

test('a PASS must match the revision GitHub recorded for its run', async () => {
  for (const sha of [null, nextHead]) {
    const result = fixture({
      runs: () => page('workflow_runs', [run(3, { head_sha: sha }), run(2)]),
      jobs: {
        '3/1': [comparison(31, 9, 'PASS')],
        '2/1': [comparison(21, 8, 'REFACTOR_REQUIRED')],
      },
    });
    await result.enforce();
    assertRetainedFailure(result);
  }
});

test('rejects PASS artifacts with a missing or different checked head', async () => {
  for (const targetRef of [undefined, nextHead]) {
    const result = fixture({ report: { ...pass, targetRef } });
    await assert.rejects(() => result.enforce(), /comparison head/);
    assert.equal(result.outputs.comparison_record, undefined);
    assert.deepEqual(result.writes, []);
  }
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
