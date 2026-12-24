/* cspell:words gpgsig */
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const script = path.join(__dirname, 'commit-signatures.js');

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-signatures-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const git = (args, input = '') =>
    execFileSync('git', args, { cwd, input, encoding: 'utf8' }).trim();
  git(['init', '-q']);
  const tree = git(['mktree']);
  // Local lint only reads headers. Avoid depending on a developer's signing keys.
  const signature =
    'gpgsig -----BEGIN SSH SIGNATURE-----\n fixture\n -----END SSH SIGNATURE-----';
  function commit(parents, signed) {
    const identity = 'Fixture <test@example.com> 1735689600 +0000';
    const contents = [
      `tree ${tree}`,
      ...parents.map((parent) => `parent ${parent}`),
      `author ${identity}`,
      `committer ${identity}`,
      ...(signed ? [signature] : []),
      '',
      // A signature in the message must never count as a signed commit.
      signature,
      '',
    ].join('\n');
    return git(['hash-object', '-t', 'commit', '-w', '--stdin'], contents);
  }
  function run(head, pages) {
    git(['update-ref', 'HEAD', head]);
    if (pages !== undefined && pages !== null) {
      fs.writeFileSync(
        path.join(cwd, 'commit-signatures.jsonl'),
        typeof pages === 'string'
          ? pages
          : pages.map((page) => JSON.stringify(page)).join('\n'),
      );
    }
    return spawnSync(process.execPath, [script], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        RUNNER_TEMP: cwd,
        GITHUB_EVENT_NAME: pages === undefined ? '' : 'pull_request',
        ONEKEY_SIGNATURE_BASE: 'origin/x',
      },
    });
  }
  const base = commit([], false);
  git(['update-ref', 'refs/remotes/origin/x', base]);
  return { base, commit, run, cwd };
}

test('local lint excludes the base and checks every parent and merge', (t) => {
  const { base, commit, run } = fixture(t);
  const first = commit([base], false);
  const signed = commit([base], true);
  const merge = commit([signed, first], false);
  const result = run(commit([merge], true));
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes(first.slice(0, 12)));
  assert.ok(result.stderr.includes(merge.slice(0, 12)));
  assert.ok(!result.stderr.includes(base.slice(0, 12)));
  assert.equal(run(signed).status, 0);
  assert.equal(run(base).status, 0);
});

test('local lint fails if a shallow boundary hides branch history', (t) => {
  const { base, commit, run, cwd } = fixture(t);
  const head = commit([base], true);
  fs.writeFileSync(path.join(cwd, '.git/shallow'), `${head}\n`);
  const result = run(head);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Incomplete commit history/u);
});

test('PR lint checks all pages against the actual PR head, excluding the test merge', (t) => {
  const { base, commit, run } = fixture(t);
  const first = commit([base], true);
  const head = commit([first], true);
  const merge = commit([base, head], false);
  const page = (sha) => ({ total: 2, commits: [{ sha, verified: true }] });
  const pages = [page(first), page(head)];
  const success = run(merge, pages);
  assert.equal(success.status, 0);
  assert.match(success.stdout, /Checked signatures on 2 commit\(s\)/u);
  pages[0].commits[0].verified = false;
  pages[0].commits[0].reason = 'unknown_key';
  const result = run(merge, pages);
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes(first.slice(0, 12)));
  assert.match(result.stderr, /unknown_key/u);
});

const invalidData = 'private fixture response';

test('PR lint rejects missing verification and hides unknown reasons', (t) => {
  const { base, commit, run } = fixture(t);
  const first = commit([base], true);
  const head = commit([first], true);
  const result = run(commit([base, head], false), [
    {
      total: 2,
      commits: [
        { sha: first },
        { sha: head, verified: false, reason: invalidData },
      ],
    },
  ]);
  assert.equal(result.status, 1);
  for (const sha of [first, head]) {
    assert.ok(result.stderr.includes(`${sha.slice(0, 12)} (unverified)`));
  }
  assert.ok(!result.stderr.includes(invalidData));
});

const page = (total, ...shas) => ({
  total,
  commits: shas.map((sha) => ({ sha, verified: true })),
});

for (const [name, input, message] of [
  ['missing file', () => null, 'Could not read the comparison file.'],
  ['empty file', () => ' \n', 'The comparison file is empty.'],
  [
    'invalid JSON',
    (head) => `${JSON.stringify(page(2, head))}\n${invalidData}`,
    'Invalid JSON on page 2.',
  ],
  ['empty comparison', () => [page(0)], 'The comparison returned no commits.'],
  [
    'invalid total',
    (head) => [page(invalidData, head)],
    'Page 1 has an invalid total.',
  ],
  [
    'inconsistent totals',
    (head, base) => [page(2, head), page(3, base)],
    'Page 2 declares 3 commit(s). Page 1 declares 2.',
  ],
  [
    'missing commits',
    (head) => [page(2, head)],
    'Expected 2 commit(s), received 1.',
  ],
  [
    'invalid commit list',
    () => [{ total: 1, commits: invalidData }],
    'Page 1 has an invalid commit list.',
  ],
  [
    'duplicate SHA',
    (head) => [page(2, head), page(2, head)],
    (head) => `Duplicate commit SHA ${head.slice(0, 12)}.`,
  ],
  [
    'invalid SHA',
    (head) => [page(2, head), page(2, invalidData)],
    'Commit 2 has an invalid SHA.',
  ],
  [
    'missing expected head',
    (_head, base) => [page(1, base)],
    (head) => `Expected head ${head.slice(0, 12)} is missing.`,
  ],
]) {
  test(`PR lint gives a safe diagnostic for ${name}`, (t) => {
    const { base, commit, run } = fixture(t);
    const head = commit([base], true);
    const merge = commit([base, head], false);
    const result = run(merge, input(head, base));
    const detail = typeof message === 'function' ? message(head) : message;
    assert.equal(result.status, 1);
    assert.equal(
      result.stderr.trim(),
      `Incomplete PR commit comparison. ${detail}`,
    );
  });
}

test('scheduled lint skips the PR comparison and local history', () => {
  const result = spawnSync(process.execPath, [script], {
    cwd: os.tmpdir(),
    encoding: 'utf8',
    env: { ...process.env, GITHUB_EVENT_NAME: 'schedule' },
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /No PR commits to check on scheduled runs/u);
});

test('merge_group lint skips the PR comparison and local history', () => {
  const result = spawnSync(process.execPath, [script], {
    cwd: os.tmpdir(),
    encoding: 'utf8',
    env: { ...process.env, GITHUB_EVENT_NAME: 'merge_group' },
  });
  assert.equal(result.status, 0);
  assert.match(
    result.stdout,
    /Skipping commit signature check on merge_group runs/u,
  );
});
