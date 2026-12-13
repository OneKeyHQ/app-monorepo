const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../..');

function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

function skill(name, file = 'SKILL.md') {
  return read(`.skillshare/skills/1k-${name}/${file}`);
}

function expectOrderedTokens(source, tokens) {
  let cursor = 0;
  for (const token of tokens) {
    const index = source.indexOf(token, cursor);
    expect(index).toBeGreaterThanOrEqual(cursor);
    cursor = index + token.length;
  }
}

describe('repository skill workflow invariants', () => {
  it('keeps 1k-create-pr from merging or updating the branch', () => {
    const instructions = skill('create-pr');
    expect(instructions).toMatch(/gh pr create\b/);
    expect(instructions).not.toMatch(/gh pr (?:merge|update-branch)\b/);
  });

  it('creates and verifies the PR before running the PR readiness gate', () => {
    expectOrderedTokens(skill('create-pr'), [
      'gh pr create',
      'gh pr view',
      'headRefOid',
      'yarn agent:check --profile pr',
    ]);
  });

  it('runs the commit gate before committing', () => {
    expectOrderedTokens(skill('dev-commands', 'references/git-workflow.md'), [
      'yarn agent:check --profile commit',
      'git commit',
    ]);
    expect(read('.claude/commands/1k-commit.md')).toContain(
      'yarn agent:check --profile commit',
    );
  });

  it('validates, pushes to the verified PR head ref, and verifies remote SHA before replying or resolving threads', () => {
    const monitor = skill('monitor-pr-ci');
    expectOrderedTokens(monitor, [
      'yarn agent:check --profile commit',
      'git push',
      'HEAD:refs/heads/',
      'headRefOid',
      'gh api --method POST',
      'resolveReviewThread',
    ]);
    expect(monitor).not.toMatch(/\bgit push\s*(?:&&|$)/m);
    expect(monitor).not.toMatch(/\bgit push\b[^\n]*--force/);
  });

  it.each([
    skill('create-pr'),
    skill('bundle-release', 'references/rules/pr.md'),
    skill('bundle-release', 'references/rules/checkout.md'),
  ])('avoids the removed .env.version file in release workflow %#', (guide) => {
    expect(guide).not.toContain('.env.version');
  });

  it('prevents deprecated platform/storage APIs and frozen semver versions in 1k-cross-platform', () => {
    expect(skill('cross-platform')).not.toMatch(
      /platformEnv\.is(?:IOS|Android)\b|@react-native-async-storage/,
    );
    expect(
      skill('cross-platform', 'references/platform-requirements.md'),
    ).not.toMatch(/\b\d+\.\d+(?:\.\d+)?\b/);
  });

  it('keeps 1k-sentry diagnostics read-only without legacy eslint flags', () => {
    const instructions = skill('sentry', 'references/rules/ignoring-errors.md');
    expect(instructions).not.toMatch(/yarn eslint|--fix/);
  });

  it('preserves machine-consumed review gate and architecture evidence tokens', () => {
    const guide = skill('code-review-pr');
    expect(guide).toContain('onekey-pr-arch-brief-evidence:pending');
    expect(guide).toContain('development/scripts/review-score-gate.js');
    expect(guide).toContain('publishPayload');
  });
});
