const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const YAML = require('yaml');

const workflowsDir = path.join(__dirname, '../workflows');

function loadWorkflow(file) {
  return YAML.parse(fs.readFileSync(path.join(workflowsDir, file), 'utf8'));
}

test('required x branch status checks listen for merge_group checks_requested', () => {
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
    assert.ok(
      Array.isArray(doc.on.merge_group.branches) &&
        doc.on.merge_group.branches.includes('x'),
      `${file}: on.merge_group.branches must include x`,
    );
  }
});

test('lint avoids publishing tsc-buildinfo cache on merge_group and scopes diff via merge_group.base_sha', () => {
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

  const runLintStep = steps.find((step) => step.name === 'Run lint');
  assert.equal(
    runLintStep?.env?.ONEKEY_CSPELL_DIFF_BASE,
    `\${{ steps.lint-scope.outputs.cspell_diff_base }}`,
  );
});

test('startup-graph-budget checks out and scopes diffs for merge_group', () => {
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
});
