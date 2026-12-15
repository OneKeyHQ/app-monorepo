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
    if (pages) {
      fs.writeFileSync(
        path.join(cwd, 'commit-signatures.jsonl'),
        pages.map((page) => JSON.stringify(page)).join('\n'),
      );
    }
    return spawnSync(process.execPath, [script], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        RUNNER_TEMP: cwd,
        GITHUB_EVENT_NAME: pages ? 'pull_request' : '',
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
  assert.equal(run(merge, pages).status, 0);
  for (const invalid of [
    [page(head)],
    [page(head), page(head)],
    [page(base), page(first)],
  ]) {
    const result = run(merge, invalid);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Incomplete PR commit comparison/u);
  }
  pages[0].commits[0].verified = false;
  pages[0].commits[0].reason = 'unknown_key';
  const result = run(merge, pages);
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes(first.slice(0, 12)));
  assert.match(result.stderr, /unknown_key/u);
});
