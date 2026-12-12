const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../..');
function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

function skill(name, file = 'SKILL.md') {
  return read(`.skillshare/skills/1k-${name}/${file}`);
}

const gitWorkflow = skill('dev-commands', 'references/git-workflow.md');

describe('repository skill workflows', () => {
  it.each([
    ['create PR', skill('create-pr')],
    ['commit', read('.claude/commands/1k-commit.md')],
    ['git workflow', gitWorkflow],
    ['upgrade build', skill('app-upgrade-test')],
    [
      'upgrade instructions',
      skill('app-upgrade-test', 'references/rules/upgrade-test-version.md'),
    ],
  ])('%s preserves unrelated work', (_, instructions) => {
    expect(instructions).not.toMatch(
      /\bgit add (?:\.|-A|--all)(?=\s|`|$)|--no-verify|automatically stage all/,
    );
  });

  it('publishes a PR without updating or merging the branch', () => {
    const instructions = skill('create-pr');
    expect(instructions).toMatch(/gh pr create\b/);
    expect(instructions).not.toMatch(/gh pr (?:merge|update-branch)\b/);
    expect(instructions).toMatch(/explicit authorization/i);
  });

  it('checks readiness against the PR returned by creation', () => {
    const guide = skill('create-pr');
    const create = guide.indexOf('PR_URL=$(gh pr create --repo "$PR_REPO"');
    const verify = guide.indexOf('gh pr view "$PR_URL"');
    const gate = guide.indexOf('yarn agent:check --profile pr');
    expect(create).toBeGreaterThan(-1);
    expect(verify).toBeGreaterThan(create);
    expect(gate).toBeGreaterThan(verify);
    expect(guide.slice(verify, gate)).toMatch(/baseRefName.*headRefOid/);
    expect(guide.slice(verify, gate)).toContain(
      'test "$actual" = "$BASE $expected_sha" &&',
    );
    expect(guide).toContain(
      'GH_REPO="$PR_REPO" yarn agent:check --profile pr --pr "$PR_URL"',
    );
  });

  it('runs the commit gate on the intended index', () => {
    expect(gitWorkflow).toMatch(
      /git add -- [^\n]+[\s\S]+git diff --cached[\s\S]+yarn agent:check --profile commit[\s\S]+git commit -m/,
    );
    expect(read('.claude/commands/1k-commit.md')).toContain(
      'yarn agent:check --profile commit',
    );
  });

  it('keeps monitoring and review triage separate from write permissions', () => {
    const monitor = skill('monitor-pr-ci');
    expect(monitor).toMatch(/read-only by default/i);
    expect(monitor).not.toMatch(/auto-(?:fix without asking|reply)/i);
    expect(monitor).toContain('1k-address-pr-review/SKILL.md');
    expect(monitor).toContain('Needs Decision');
    expect(skill('address-pr-review')).toMatch(
      /reply and resolution as separate permissions/i,
    );
  });

  it('keeps existing local commits when branching for a PR', () => {
    const guide = skill('create-pr');
    expect(guide).toContain('git log --oneline "origin/$BASE"..HEAD');
    expect(guide).toMatch(/git switch -c \S+ HEAD/);
  });

  it('uses the selected PR repository even with a different local default', () => {
    const monitor = skill('monitor-pr-ci');
    const commands = monitor
      .split('\n')
      .filter((line) =>
        /gh (?:pr|run) view|yarn agent:(?:check --profile ci|review-thread)/.test(
          line,
        ),
      );
    expect(commands.length).toBeGreaterThan(0);
    for (const line of commands) {
      expect(line).toMatch(/(?:--repo |GH_REPO=)"\$PR_REPO"/);
    }
    expect(monitor).toContain('repos/$PR_REPO/pulls/$PR_NUMBER/comments/');
  });

  it('checks the pushed SHA before reporting or resolving a fix', () => {
    const monitor = skill('monitor-pr-ci');
    const steps = [
      'yarn agent:check --profile commit',
      'git push',
      'git rev-parse HEAD',
      'gh pr view "$PR_NUMBER" --repo "$PR_REPO" --json headRefOid',
      'test "$local_sha" = "$remote_sha"',
      'gh api --method POST',
      'resolveReviewThread(',
    ];
    let previous = -1;
    for (const step of steps) {
      const index = monitor.indexOf(step);
      expect(index).toBeGreaterThan(previous);
      previous = index;
    }
    expect(monitor).toMatch(/stop on validation or push failure/i);
    expect(monitor).toMatch(/leave it open on a failed reply/i);
  });

  it.each([
    skill('create-pr'),
    skill('bundle-release', 'references/rules/pr.md'),
    skill('bundle-release', 'references/rules/checkout.md'),
  ])('uses shared release branch selection in workflow %#', (instructions) => {
    expect(instructions).not.toContain('.env.version');
    expect(instructions).toContain('#release-branch-detection-shared');
  });

  it('reviews platform siblings for every PR type before cross-review', () => {
    const primary = skill('code-review-pr').split('**Codex Cross-Review**')[0];
    expect(primary).toMatch(/read[^.]*sibling platform implementations/i);
    expect(primary).toMatch(
      /which implementation each supported target loads/i,
    );
  });

  it('requires execution on every affected platform and reports gaps', () => {
    const guide = skill('cross-platform');
    expect(guide).toMatch(
      /run the changed behavior on every affected platform/i,
    );
    expect(guide).toMatch(/untested/i);
  });

  it('uses platform and storage entry points from the checkout', () => {
    const guide = skill('cross-platform');
    expect(guide).not.toMatch(
      /platformEnv\.is(?:IOS|Android)\b|@react-native-async-storage/,
    );
    expect(guide).toContain('/shared/src/platformEnv.ts)');
    expect(guide).toContain('/shared/src/storage/appStorage.ts)');
  });

  it('links to platform requirements without freezing tool versions', () => {
    const guide = skill(
      'cross-platform',
      'references/platform-requirements.md',
    );
    expect(guide).toContain('/apps/desktop/package.json)');
    expect(guide).toContain('/gradle.properties)');
    expect(guide).toContain('/Podfile.properties.json)');
    expect(guide).not.toMatch(/\b\d+\.\d+(?:\.\d+)?\b/);
  });

  it('links to the date formatter and hook instead of copying option types', () => {
    const guide = skill('coding-patterns', 'references/date-formatting.md');
    expect(guide).toContain('/shared/src/utils/dateUtils.ts)');
    expect(guide).toContain('/kit/src/hooks/useFormatDate.ts)');
    expect(guide).not.toMatch(/(?:interface|type) IFormatDateOptions\b/);
  });

  it('uses a targeted read-only Sentry diagnostic', () => {
    const instructions = skill('sentry', 'references/rules/ignoring-errors.md');
    expect(instructions).toMatch(/npx oxlint .*basicOptions\.ts/);
    expect(instructions).not.toMatch(/yarn eslint|--fix/);
  });

  it('points to existing Web, upgrade and commit entry points', () => {
    const scripts = JSON.parse(read('package.json')).scripts;
    const commands = skill('dev-commands').matchAll(/`yarn (app:[\w:-]+)`/g);
    const names = Array.from(commands, ([, name]) => name);
    expect(names).toContain('app:web');
    expect(names.filter((name) => !scripts[name])).toEqual([]);
    expect(skill('app-upgrade-test')).toContain('name: 1k-app-upgrade-test');
    expect(skill('code-quality')).not.toContain('/1k-test-version');
    expect(skill('jira-qa-handoff')).toContain(
      '1k-dev-commands/references/git-workflow.md',
    );
  });

  it.each([
    ['perf-optimizer', 'SKILL.md'],
    ['performance', 'references/rules/performance.md'],
  ])('uses the performance mark export in %s', (name, file) => {
    const guide = skill(name, file);
    expect(guide).toContain(
      "import { perfMark } from '@onekeyhq/shared/src/performance/mark'",
    );
  });

  it('links the instrumentation and chain registration examples to repository files', () => {
    const guides = [
      skill('perf-optimizer'),
      skill('feature-guides', 'references/rules/adding-chains.md'),
    ].join('\n');
    const paths = Array.from(
      guides.matchAll(/`(packages\/[\w./-]+\.ts)`/g),
      ([, file]) => file,
    );
    expect(paths).toContain('packages/shared/src/performance/mark.ts');
    expect(paths).toContain('packages/core/src/base/CoreChainApiHub.ts');
    expect(
      paths.filter((file) => !fs.existsSync(path.join(root, file))),
    ).toEqual([]);
  });

  it.each(['agent-device-rn', 'electron-cdp'])(
    'preserves read-only verification in %s',
    (backend) => {
      expect(skill('ui-verify')).toMatch(/read-only verification/i);
      const guide = skill('ui-verify', `references/rules/${backend}.md`);
      expect(guide).toContain('../../SKILL.md#workflow');
      expect(guide).not.toMatch(/`testID`, add one/i);
    },
  );

  it('preserves review gate and architecture evidence contracts without a mandatory report layout', () => {
    const guide = skill('code-review-pr');
    expect(guide).toContain('onekey-pr-arch-brief-evidence:pending');
    expect(guide).toContain('development/scripts/review-score-gate.js');
    expect(guide).toContain('publishPayload');
    expect(guide).not.toMatch(/follow (?:the|this) template exactly/i);
  });

  it('scopes Figma fixtures to prototypes and keeps the translation workflow for shipped UI', () => {
    const guide = skill('implementing-figma-designs');
    expect(guide).toMatch(/prototype/i);
    expect(guide).toContain('1k-i18n/SKILL.md');
    expect(guide).not.toContain('Skip i18n');
  });

  it('links the async hook alias to its actual module', () => {
    const guides = [
      'references/rules/react-components.md',
      'references/error-handling.md',
      'references/rules/error-handling.md',
    ]
      .map((file) => skill('coding-patterns', file))
      .join('\n');
    expect(guides).not.toContain('/hooks/useAsyncCall');
    expect(guides).toContain('@onekeyhq/kit/src/hooks/usePromiseResult');
  });

  it('reserves full lint for CI', () => {
    const lint = skill('code-quality');
    expect(lint).toContain('/.oxlintrc.json)');
    expect(lint).not.toMatch(/yarn lint 2>&1/);
  });

  it('leaves generated translations to the translation workflow', () => {
    expect(skill('coding-patterns')).toContain('1k-i18n/SKILL.md');
    expect(skill('i18n')).toContain('localeJsonMap.ts');
  });
});
