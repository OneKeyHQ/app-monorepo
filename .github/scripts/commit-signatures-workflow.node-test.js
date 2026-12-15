const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const YAML = require('yaml');

const { scripts } = require('../../package.json');

const workflows = path.join(__dirname, '../workflows');

test('only lint runs the commit signature policy', () => {
  const consumers = fs
    .readdirSync(workflows)
    .filter(
      (file) =>
        /\.ya?ml$/u.test(file) &&
        fs
          .readFileSync(path.join(workflows, file), 'utf8')
          .includes('commit-signatures'),
    );
  assert.deepEqual(consumers, ['lint.yml']);
  assert.equal(scripts.lint, 'yarn lint:project');
  assert.match(scripts['lint:project'], /^yarn lint:commit-signatures && /u);
});

test('lint reads the complete PR comparison before running project lint', () => {
  const lint = YAML.parse(
    fs.readFileSync(path.join(workflows, 'lint.yml'), 'utf8'),
  );
  assert.deepEqual(lint.on.pull_request.branches, [
    'x',
    'hotfix/*',
    'release/*',
  ]);
  const { steps } = lint.jobs.lint;
  const reads = steps.filter((step) =>
    step.run?.includes('commit-signatures.jsonl'),
  );
  assert.equal(reads.length, 1);
  const [read] = reads;
  assert.equal(read.if, "github.event_name == 'pull_request'");
  assert.equal(read.env.BASE_SHA, `\${{ github.event.pull_request.base.sha }}`);
  assert.equal(read.env.HEAD_SHA, `\${{ github.event.pull_request.head.sha }}`);
  assert.notEqual(read['continue-on-error'], true);
  assert.match(read.run, /set -euo pipefail/u);
  assert.ok(read.run.includes('verified: .commit.verification.verified'));
  assert.ok(
    read.run.includes(
      'gh api --paginate "repos/$GITHUB_REPOSITORY/compare/$BASE_SHA...$HEAD_SHA?per_page=100"',
    ),
  );
  assert.ok(
    steps.indexOf(read) <
      steps.findIndex((step) => step.run?.includes('yarn lint ')),
  );
});
