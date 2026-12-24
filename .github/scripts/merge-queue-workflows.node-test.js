const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const YAML = require('yaml');

const workflowsDir = path.join(__dirname, '../workflows');

function loadWorkflow(file) {
  return YAML.parse(fs.readFileSync(path.join(workflowsDir, file), 'utf8'));
}

test('required x branch status checks listen for valid merge_group triggers without branch filters', () => {
  const requiredWorkflows = [
    'lint.yml',
    'unittest.yml',
    'startup-graph-budget.yml',
  ];

  for (const file of requiredWorkflows) {
    const doc = loadWorkflow(file);
    assert.ok(
      doc.on?.merge_group,
      `${file}: missing on.merge_group trigger required for GitHub Merge Queue`,
    );
    assert.ok(
      Array.isArray(doc.on.merge_group.types) &&
        doc.on.merge_group.types.includes('checks_requested'),
      `${file}: on.merge_group.types must include checks_requested`,
    );
    assert.equal(
      doc.on.merge_group.branches,
      undefined,
      `${file}: on.merge_group must not specify invalid branches filters`,
    );
    assert.equal(
      doc.on.merge_group['branches-ignore'],
      undefined,
      `${file}: on.merge_group must not specify invalid branches-ignore filters`,
    );
  }
});

test('lint avoids publishing tsc-buildinfo cache on merge_group and scopes diff without SIGPIPE', () => {
  const lint = loadWorkflow('lint.yml');
  const { steps } = lint.jobs.lint;

  const saveStep = steps.find(
    (step) => step.name === 'Save TypeScript build info',
  );
  assert.ok(saveStep, 'lint.yml: missing Save TypeScript build info step');
  assert.match(
    saveStep.if || '',
    /github\.event_name\s*!=\s*'merge_group'/u,
    'lint.yml: Save TypeScript build info must skip merge_group to avoid ephemeral cache churn',
  );

  const scopeStep = steps.find((step) => step.id === 'lint-scope');
  assert.ok(scopeStep, 'lint.yml: missing lint-scope step');
  assert.equal(
    scopeStep.env?.MERGE_GROUP_BASE_SHA,
    `\${{ github.event.merge_group.base_sha }}`,
  );
  assert.ok(scopeStep.run?.includes('cspell_diff_base='));
  assert.ok(
    scopeStep.run?.includes('grep -Eq "$1" <<< "$changed"'),
    'lint.yml: match() must use a here-string to avoid SIGPIPE under pipefail on large merge groups',
  );

  const runLintStep = steps.find((step) => step.name === 'Run lint');
  assert.equal(
    runLintStep?.env?.ONEKEY_CSPELL_DIFF_BASE,
    `\${{ steps.lint-scope.outputs.cspell_diff_base }}`,
  );

  // Verify the here-string match helper does not suffer SIGPIPE on large inputs.
  // Pass via stdin to stay under Linux's 128 KiB per-env-entry (MAX_ARG_STRLEN) limit.
  const largeChanged = [
    'apps/cli/src/index.ts',
    ...Array.from(
      { length: 4000 },
      (_, i) => `packages/kit/src/views/Module${i}/index.tsx`,
    ),
  ].join('\n');
  const result = spawnSync(
    'bash',
    [
      '-euo',
      'pipefail',
      '-c',
      'changed=$(cat); match() { if grep -Eq "$1" <<< "$changed"; then echo "true"; else echo "false"; fi; }; match "^(apps/cli/)"',
    ],
    {
      encoding: 'utf8',
      input: largeChanged,
    },
  );
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), 'true');
});

test('startup-graph-budget scopes diffs for merge_group and fails closed when detect-changes fails', () => {
  const doc = loadWorkflow('startup-graph-budget.yml');
  const { steps } = doc.jobs['detect-changes'];

  const checkoutStep = steps.find(
    (step) => step.name === 'Checkout repository for diff detection',
  );
  assert.ok(checkoutStep);
  assert.match(
    checkoutStep.if || '',
    /github\.event_name\s*==\s*'merge_group'/u,
  );

  const filterStep = steps.find((step) => step.id === 'filter');
  assert.ok(filterStep);
  assert.equal(
    filterStep.env?.MERGE_GROUP_BASE_SHA,
    `\${{ github.event.merge_group.base_sha }}`,
  );
  assert.ok(filterStep.run?.includes('"$DIFF_BASE" HEAD'));

  const platformJobs = [
    ['native-startup-graph-budget', 'run_native'],
    ['web-startup-graph-budget', 'run_web'],
    ['desktop-startup-budget', 'run_desktop'],
    ['ext-build-budget', 'run_ext'],
  ];

  for (const [jobId, flag] of platformJobs) {
    const job = doc.jobs[jobId];
    assert.ok(job, `startup-graph-budget.yml: missing job ${jobId}`);
    assert.match(
      job.if || '',
      /always\(\)\s*&&\s*!cancelled\(\)\s*&&\s*needs\.detect-changes\.result\s*!=\s*'cancelled'/u,
      `${jobId}: must evaluate when detect-changes fails while staying skipped when cancelled`,
    );
    assert.ok(
      (job.if || '').includes(
        `needs.detect-changes.result != 'success' || needs.detect-changes.outputs.${flag} == 'true'`,
      ),
      `${jobId}: must run on detect-changes failure or when ${flag} is true`,
    );
    const guardStep = job.steps?.[0];
    assert.equal(guardStep?.name, 'Verify platform detection succeeded');
    assert.equal(guardStep?.if, "needs.detect-changes.result != 'success'");
    assert.match(guardStep?.run || '', /\bexit 1\b/u);
  }
});
