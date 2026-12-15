/* cspell:words basehead */
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const YAML = require('yaml');

const {
  checkPullRequest,
} = require('../../development/lint/commit-signatures');

const repo = { owner: 'OneKeyHQ', repo: 'app-monorepo' };
const base = 'a'.repeat(40);
const head = 'b'.repeat(40);
const merge = 'c'.repeat(40);
const policyPath = 'development/lint/commit-signatures.js';
const policyGuard = [
  'if [[ "$(git -C trusted rev-parse HEAD)" != "$POLICY_SHA" ||',
  '      ! -f trusted/development/lint/commit-signatures.js ]]; then',
  "  echo '::error::Trusted commit signature policy is missing or the revision is incorrect.'",
  '  exit 1',
  'fi',
  '',
].join('\n');

function event(baseSha = base, headSha = head) {
  return {
    repo,
    payload: {
      pull_request: { base: { sha: baseSha }, head: { sha: headSha } },
    },
  };
}

function comparison(total, ...commits) {
  return { data: { total_commits: total, commits } };
}

function commit(sha, verified, reason, parents = []) {
  return { sha, parents, commit: { verification: { verified, reason } } };
}

function compare(baseSha, ...pages) {
  const compareCommitsWithBasehead = () =>
    assert.fail('Expected paginated API');
  return {
    rest: { repos: { compareCommitsWithBasehead } },
    paginate: {
      async *iterator(endpoint, options) {
        assert.equal(endpoint, compareCommitsWithBasehead);
        assert.deepEqual(options, {
          ...repo,
          basehead: `${baseSha}...${head}`,
          per_page: 100,
        });
        for (const page of pages) {
          if (page instanceof Error) throw page;
          yield page;
        }
      },
    },
  };
}

function readWorkflow(file) {
  return YAML.parse(
    fs.readFileSync(path.join(__dirname, '../workflows', file), 'utf8'),
  );
}

test('signature workflow uses the trusted policy and read-only access for all PR updates in scope', () => {
  const workflow = readWorkflow('commit-signatures.yml');
  const lint = readWorkflow('lint.yml');
  assert.equal(workflow.name, 'Trusted commit signatures');
  assert.deepEqual(workflow.on, {
    pull_request_target: {
      types: ['opened', 'synchronize', 'reopened', 'edited'],
      branches: lint.on.pull_request.branches,
    },
  });
  assert.deepEqual(lint.on.pull_request.branches, [
    'x',
    'hotfix/*',
    'release/*',
  ]);
  assert.deepEqual(Object.keys(lint.on), ['pull_request', 'schedule']);
  assert.deepEqual(workflow.concurrency, {
    group: `\${{ github.workflow }}-\${{ github.event.pull_request.number }}`,
    'cancel-in-progress': true,
  });
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.deepEqual(Object.keys(workflow.jobs), ['commit-signatures']);
  const job = workflow.jobs['commit-signatures'];
  assert.equal(job.name, 'Verify PR commit signatures');
  assert.equal(job['runs-on'], 'ubuntu-24.04');
  assert.equal(job['timeout-minutes'], 5);
  assert.equal(job.permissions, undefined);
  assert.equal(job.steps.length, 3);

  const [checkout, requirePolicy, verify] = job.steps;
  assert.match(checkout.uses, /^actions\/checkout@[a-f0-9]{40}$/u);
  assert.deepEqual(checkout.with, {
    ref: `\${{ github.workflow_sha }}`,
    path: 'trusted',
    'fetch-depth': 1,
    'persist-credentials': false,
    'sparse-checkout': policyPath,
    'sparse-checkout-cone-mode': false,
  });
  assert.deepEqual(requirePolicy.env, {
    POLICY_SHA: `\${{ github.workflow_sha }}`,
  });
  assert.equal(requirePolicy.if, undefined);
  assert.equal(requirePolicy['continue-on-error'], undefined);
  assert.equal(requirePolicy.run, policyGuard);
  assert.match(verify.uses, /^actions\/github-script@[a-f0-9]{40}$/u);
  assert.deepEqual(verify.with, {
    script: [
      `const policy = require(\`\${process.env.GITHUB_WORKSPACE}/trusted/${policyPath}\`);`,
      'await policy.checkPullRequest(github, context);',
      '',
    ].join('\n'),
  });
  assert.equal(verify['continue-on-error'], undefined);
});

test('workflow guard fails closed if the trusted policy is missing or the checkout differs', (t) => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-guard-'));
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const trusted = path.join(workspace, 'trusted', policyPath);
  const check = (checkedOutSha) =>
    spawnSync(
      'bash',
      [
        '-ec',
        `git() { [[ "$*" == '-C trusted rev-parse HEAD' ]] && printf '%s\\n' "$CHECKED_OUT_SHA"; }\n${policyGuard}`,
      ],
      {
        cwd: workspace,
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          POLICY_SHA: base,
          CHECKED_OUT_SHA: checkedOutSha,
        },
      },
    );

  const missing = check(base);
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /Trusted commit signature policy is missing/u);
  fs.mkdirSync(path.dirname(trusted), { recursive: true });
  fs.writeFileSync(trusted, '');
  assert.equal(check(head).status, 1);
  assert.equal(check(base).status, 0);
});

test('candidate policy and lint scripts cannot change the verdict on a later page', async (t) => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-policy-'));
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const candidate = path.join(workspace, policyPath);
  const trusted = path.join(workspace, 'trusted', policyPath);
  fs.mkdirSync(path.dirname(candidate), { recursive: true });
  fs.mkdirSync(path.dirname(trusted), { recursive: true });
  fs.writeFileSync(candidate, 'module.exports = { checkPullRequest() {} };\n');
  fs.writeFileSync(
    path.join(workspace, 'package.json'),
    '{"scripts":{"lint":"true"}}',
  );
  fs.copyFileSync(path.resolve(__dirname, '../..', policyPath), trusted);

  const policy = require(trusted);
  const github = compare(
    base,
    comparison(2, commit(merge, true)),
    comparison(2, commit(head, 'true', 'unknown_key')),
  );
  await assert.rejects(
    policy.checkPullRequest(github, event()),
    /bbbbbbbbbbbb \(unknown_key\)/u,
  );
});

test('trusted comparison rejects an unsigned merge among signed commits', async () => {
  const parents = ['d'.repeat(40), 'e'.repeat(40)];
  const github = compare(
    base,
    comparison(4, ...parents.map((sha) => commit(sha, true))),
    comparison(
      4,
      commit(merge, false, 'unsigned', parents),
      commit(head, true),
    ),
  );
  await assert.rejects(
    checkPullRequest(github, event()),
    /cccccccccccc \(unsigned\)/u,
  );
});

test('trusted comparison checks every page before accepting a signed merge', async (t) => {
  const log = t.mock.method(console, 'log', () => {});
  const github = compare(
    base,
    comparison(2, commit(merge, true, 'valid', [base, 'd'.repeat(40)])),
    comparison(2, commit(head, true)),
  );
  await checkPullRequest(github, event());
  assert.deepEqual(log.mock.calls[0].arguments, [
    'Checked signatures on 2 commit(s).',
  ]);
});

for (const [branch, newBase] of [
  ['release/6.3', 'd'.repeat(40)],
  ['hotfix/6.3', 'e'.repeat(40)],
]) {
  test(`retargeting the same head to ${branch} evaluates the new range`, async (t) => {
    const log = t.mock.method(console, 'log', () => {});
    await checkPullRequest(
      compare(base, comparison(1, commit(head, true))),
      event(),
    );
    assert.deepEqual(log.mock.calls[0].arguments, [
      'Checked signatures on 1 commit(s).',
    ]);

    const newComparison = compare(
      newBase,
      comparison(2, commit(merge, false), commit(head, true)),
    );
    await assert.rejects(
      checkPullRequest(newComparison, event(newBase)),
      /cccccccccccc \(unverified\)/u,
    );
    assert.equal(log.mock.callCount(), 1);
  });
}

test('trusted comparison requires both event revisions before calling the API', async (t) => {
  const iterator = t.mock.fn();
  const github = { ...compare(base), paginate: { iterator } };
  for (const context of [
    event(null),
    event(base, 'private fixture response'),
    { repo, payload: {} },
  ]) {
    await assert.rejects(checkPullRequest(github, context), {
      message:
        'Incomplete PR commit comparison. Event base or head SHA is missing or invalid.',
    });
  }
  assert.equal(iterator.mock.callCount(), 0);
});

test('trusted comparison fails when a later API request fails without printing the API error', async () => {
  const github = compare(
    base,
    comparison(2, commit(head, true)),
    new Error('private fixture response'),
  );
  await assert.rejects(checkPullRequest(github, event()), {
    message:
      'Incomplete PR commit comparison. Could not read Compare API page 2.',
  });
});

test('trusted comparison rejects a response missing the event head', async () => {
  const github = compare(base, comparison(1, commit(merge, true)));
  await assert.rejects(
    checkPullRequest(github, event()),
    /Expected head bbbbbbbbbbbb is missing/u,
  );
});

test('trusted comparison rejects missing verification and sanitizes unrecognized reasons', async () => {
  const github = compare(
    base,
    comparison(
      2,
      { sha: merge },
      commit(head, false, 'private fixture response'),
    ),
  );
  await assert.rejects(checkPullRequest(github, event()), {
    message: [
      'Commits without a valid signature:',
      '  cccccccccccc (unverified)',
      '  bbbbbbbbbbbb (unverified)',
      'Sign every commit, including merges. Use git commit -S for new commits.',
    ].join('\n'),
  });
});
