const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const { createHash } = require('node:crypto');
const os = require('os');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const releaseTools = '.skillshare/skills/1k-bundle-release/scripts';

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

function temporaryDirectory(prefix, run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    return run(directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function associatedPr(head, ref, baseRef, base = 'upstream/app', number = 42) {
  return {
    number,
    state: 'OPEN',
    repository: { nameWithOwner: base },
    headRepository: { nameWithOwner: head },
    headRefName: ref,
    baseRefName: baseRef,
  };
}

function runWithOfflineCommands(group, script, args, fixture) {
  return temporaryDirectory('onekey-workflow-', (directory) => {
    const shim = `#!/bin/sh
exec "$WORKFLOW_NODE" "$WORKFLOW_FIXTURE/commands.cjs" "\${0##*/}" "$@"
`;
    for (const command of ['git', 'gh']) {
      fs.writeFileSync(path.join(directory, command), shim, { mode: 0o700 });
    }
    fs.symlinkSync(process.execPath, path.join(directory, 'node'));
    fs.writeFileSync(
      path.join(directory, 'fixture.json'),
      JSON.stringify(fixture),
    );
    fs.writeFileSync(
      path.join(directory, 'commands.cjs'),
      `
      const fs = require('node:fs');
      const [tool, cmd, ...args] = process.argv.slice(2);
      const fixture = JSON.parse(fs.readFileSync(process.env.WORKFLOW_FIXTURE + '/fixture.json', 'utf8'));
      const log = process.env.WORKFLOW_FIXTURE + '/log';
      const previous = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
      fs.appendFileSync(log, JSON.stringify([tool, cmd, ...args]) + '\\n');
      if (tool === 'gh' && cmd === 'pr') {
        const afterPush = previous.includes('["git","push",');
        if (!args.includes('state,headRepositoryOwner,headRepository,headRefName,headRefOid')) process.exit(96);
        const response = afterPush ? fixture.after : fixture.before;
        if (response === null) process.exit(7);
        process.stdout.write(response);
        if (!afterPush && fixture.advancedLocalHead) {
          fs.writeFileSync(process.env.WORKFLOW_FIXTURE + '/head', fixture.advancedLocalHead);
        }
      } else if (tool === 'gh' && cmd === 'api' && args[0] === 'graphql') {
        if (!args.includes('github.com')) process.exit(95);
        if (fixture.lookupStatus) process.exit(fixture.lookupStatus);
        const value = (key) => args.find((arg) => arg.startsWith(key + '='))?.slice(key.length + 1);
        const query = value('query');
        if (!query.includes('ref(qualifiedName: $ref)') ||
            !query.includes('associatedPullRequests(first: 100, after: $cursor, states: [OPEN])')) process.exit(94);
        const head = value('owner') + '/' + value('name');
        const ref = value('ref').slice('refs/heads/'.length);
        const page = fixture.pages ? fixture.pages[value('cursor') || 'first'] : null;
        if (fixture.pages && !page) process.exit(93);
        const nodes = page?.nodes || (fixture.openPrs || '').split('\\n').filter(Boolean).map((entry) => {
          const [nameWithOwner, headRefName, baseRefName, url] = entry.split('\\t');
          const [, base, id] = url.match(/github.com\\/(.+)\\/pull\\/(\\d+)$/);
          return {
            number: Number(id), state: 'OPEN', repository: { nameWithOwner: base },
            headRepository: { nameWithOwner }, headRefName, baseRefName,
          };
        });
        console.log(JSON.stringify({
          errors: page?.errors,
          data: { repository: {
            nameWithOwner: fixture.responseRepo || head, visibility: fixture.visibility || 'PUBLIC',
            ref: fixture.missingRef ? null : {
              prefix: 'refs/heads/', name: fixture.responseRef || ref, target: { oid: fixture.validated },
              associatedPullRequests: {
                nodes, totalCount: page?.totalCount ?? nodes.length,
                pageInfo: { hasNextPage: Boolean(page?.next), endCursor: page?.next ?? null },
              },
            },
          } },
        }));
        if (fixture.advancedLocalHead) {
          fs.writeFileSync(process.env.WORKFLOW_FIXTURE + '/head', fixture.advancedLocalHead);
        }
      } else if (tool === 'gh' && cmd === 'api' && args[1] === 'GET') {
        process.stdout.write(fixture.openPrs || '');
        if (fixture.advancedLocalHead) {
          fs.writeFileSync(process.env.WORKFLOW_FIXTURE + '/head', fixture.advancedLocalHead);
        }
        process.exit(fixture.lookupStatus || 0);
      } else if (tool === 'git') {
        switch (cmd) {
          case 'branch': console.log(fixture.current || 'feat/work'); break;
          case 'check-ref-format': break;
          case 'rev-parse': {
            const headFile = process.env.WORKFLOW_FIXTURE + '/head';
            console.log(fs.existsSync(headFile) ? fs.readFileSync(headFile, 'utf8') : fixture.validated);
            if (fixture.advanceAfterRevParse) fs.writeFileSync(headFile, fixture.advanceAfterRevParse);
            break;
          }
          case 'remote': console.log(fixture.urls.join('\\n')); break;
          case 'push': {
            if (fixture.advancedLocalHead || fixture.advanceAfterRevParse) {
              const source = args.at(-1).split(':')[0];
              const sha = source === 'HEAD'
                ? fs.readFileSync(process.env.WORKFLOW_FIXTURE + '/head', 'utf8') : source;
              if (sha !== fixture.validated) process.exit(99);
            }
            break;
          }
          case 'ls-remote': {
            const [remote, pattern] = args.slice(args.indexOf('--') + 1);
            if (remote === fixture.pushUrl) {
              if (args.includes('--refs') && fixture.missingRemoteRef) process.exit(2);
              console.log((fixture.remoteSha || fixture.validated) + '\\t' + pattern);
              break;
            }
            const refs = fixture.remotes[remote] || [];
            const matching = refs.filter((ref) => pattern.endsWith('*')
              ? ref.startsWith(pattern.slice(0, -1)) : ref === pattern);
            if (!matching.length) process.exit(2);
            for (const ref of matching) console.log('fixture-sha\\t' + ref);
            break;
          }
          default: process.exit(97);
        }
      } else process.exit(98);
    `,
    );
    const result = spawnSync(
      '/bin/bash',
      [
        path.join(root, `.skillshare/skills/1k-${group}/scripts/${script}`),
        ...args,
        ...(group === 'monitor-pr-ci'
          ? [path.join(root, releaseTools, 'check-branch-push.cjs')]
          : []),
      ],
      {
        encoding: 'utf8',
        env: {
          PATH: `${directory}:/usr/bin:/bin`,
          WORKFLOW_FIXTURE: directory,
          WORKFLOW_NODE: process.execPath,
        },
      },
    );
    if (result.error) throw result.error;
    const log = path.join(directory, 'log');
    const calls = fs.existsSync(log)
      ? fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse)
      : [];
    return { ...result, calls };
  });
}

describe('repository skill workflow invariants', () => {
  it('requires passing logic and regression tests from the root instructions', () => {
    const verification = read('AGENTS.md')
      .split('## Verification\n')[1]
      .split('\n## ')[0];
    expect(verification).toMatch(/for logic changes, apply/i);
    expect(verification).toMatch(
      /\]\(\.skillshare\/skills\/1k-retrospective\/references\/self-testing\.md\)/,
    );
    expect(verification).toMatch(/happy path and applicable edge cases/);
    expect(verification).toMatch(/original bug in a regression test/);
    expect(verification).toMatch(
      /require passing targeted tests before reporting completion/,
    );
    const selfTesting = skill('retrospective', 'references/self-testing.md');
    for (const guide of [verification, selfTesting]) {
      expect(guide).toMatch(
        /before reporting non-trivial code changes complete/i,
      );
      expect(guide).toMatch(/passing applicable lint and TypeScript checks/);
      expect(guide).toMatch(/including unstaged and new files/);
      expect(guide).toMatch(/when auto-fixes are prohibited/i);
      expect(guide).toMatch(/read-only/i);
      expect(guide).toMatch(/verification gap/i);
    }
    expect(selfTesting).toContain('For fixes, reproduce the original bug');
    expect(selfTesting).toContain('repository gates');
  });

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
    const workflow = skill('dev-commands', 'references/git-workflow.md');
    expectOrderedTokens(workflow, [
      'If the original index contains unrelated staged',
      'assemble,\nvalidate and commit',
      'unstaged or untracked content could affect',
      'git diff --cached --binary',
      'git apply --index',
      'yarn agent:check --profile commit',
      'Recreate the snapshot and rerun validation whenever',
      'still match the validated snapshot',
      'git commit',
      'from the worktree whose `HEAD`',
      '"$RELEASE_TOOLS_DIR/publish-release-branch.sh"',
      '"$HEAD_BRANCH"',
      '"$expected_sha"',
      'only after its remote SHA',
    ]);
    expect(read('.claude/commands/1k-commit.md')).toContain(
      'yarn agent:check --profile commit',
    );
    expect(read('.claude/commands/1k-commit.md')).toContain(
      'assemble the intended index in an isolated worktree',
    );
    expect(skill('create-pr')).toContain(
      'assemble the intended\nhunks in an isolated worktree',
    );
  });

  it('validates, pushes to the verified PR head ref, and verifies remote SHA before replying or resolving threads', () => {
    const monitor = skill('monitor-pr-ci');
    expectOrderedTokens(monitor, [
      'yarn agent:check --profile commit',
      'unique local remote with a single effective push URL',
      'git push',
      'VALIDATED_SHA:refs/heads/',
      'headRefOid',
      'gh api --method POST',
      'resolveReviewThread',
    ]);
    expect(monitor).not.toMatch(/\bgit push\s*(?:&&|$)/m);
    expect(monitor).not.toMatch(/\bgit push\b[^\n]*--force/);
    const helper = skill('monitor-pr-ci', 'scripts/publish-review-fix.sh');
    expectOrderedTokens(helper, [
      'git check-ref-format "$ref"',
      'git remote get-url --push --all',
      'before=$(read_pr_head)',
      'node "$authorization_tool"',
      'git push --no-follow-tags -- "$push_remote" "$validated_sha:$ref"',
      'after=$(read_pr_head)',
    ]);
    expect(helper.match(/^\s*git push\b.*$/gm)).toEqual([
      'git push --no-follow-tags -- "$push_remote" "$validated_sha:$ref"',
    ]);
    expect(helper).not.toMatch(/\bgit push\b[^\n]*--force/);
  });

  it('uses the verified base for release comparisons and the verified head for pushing', () => {
    const create = skill('create-pr');
    expectOrderedTokens(create, [
      'unique\nfetch remote (`BASE_REMOTE`)',
      'shared release branch detection',
      'git fetch -- "$BASE_REMOTE"',
      'git diff "$BASE_REF"...HEAD',
      'git log --oneline "$BASE_REF"..HEAD',
      'including other base branches',
      '"$RELEASE_TOOLS_DIR/publish-release-branch.sh" \\',
      '"$PR_REPO" "$BASE" "$HEAD_REPO" "$HEAD_BRANCH" "$PUSH_REMOTE" "$PUBLISH_MODE"',
      '"$expected_sha" "$PUSH_URL"',
      'use `owner:branch` for a fork',
    ]);
    const release = skill('bundle-release', 'references/rules/pr.md');
    expectOrderedTokens(release, [
      'git fetch -- "$BASE_REMOTE"',
      'expected_sha=$(git rev-parse --verify HEAD)',
      'git merge-base --is-ancestor "$BASE_REF" "$expected_sha"',
      '`PUBLISH_MODE=push` for an unpublished or ahead branch only with authorization',
      '"$RELEASE_TOOLS_DIR/publish-release-branch.sh" \\',
      '"$PR_REPO" "$RELEASE_BRANCH" "$HEAD_REPO" "$current_branch" "$PUSH_REMOTE" "$PUBLISH_MODE"',
      '"$expected_sha" "$PUSH_URL"',
      'qualified as `owner:branch` for a fork',
      '--repo "$PR_REPO" --base "$RELEASE_BRANCH" --head "$PR_HEAD"',
    ]);
    for (const guide of [create, release]) {
      expect(guide).not.toMatch(/^\s*git push\b/m);
    }
  });

  it('uses fully qualified base refs throughout the bundle subcommands', () => {
    const bundle = skill('bundle-release');
    const fetchRelease =
      'git fetch -- "$BASE_REMOTE" "refs/heads/$RELEASE_BRANCH:$BASE_REF"';
    const fetchX = '"refs/heads/x:$X_REF"';
    expect(bundle).toContain(
      'BASE_REF="refs/remotes/$BASE_REMOTE/$RELEASE_BRANCH"',
    );
    expect(bundle).toContain('X_REF="refs/remotes/$BASE_REMOTE/x"');
    expect(bundle).toContain(
      'git fetch --no-tags -- "$BASE_REMOTE" "refs/tags/v$VERSION"',
    );
    const commands = {
      checkout: [fetchRelease, 'git checkout -b <branch-name> "$BASE_REF"'],
      prepare: [
        fetchRelease,
        'BASE_SHA=$(git rev-parse --verify "$BASE_REF^{commit}")',
        'prepare-release-branch.sh" check "$RELEASE_BRANCH" "$BASE_SHA"',
        '## Step 2: Write to .env.version',
        'APPROVED_BLOB=$(git hash-object',
        'Do NOT proceed without explicit user confirmation.',
        'prepare-release-branch.sh" publish "$RELEASE_BRANCH"',
      ],
      pr: [
        fetchRelease,
        'git merge-base --is-ancestor "$BASE_REF" "$expected_sha"',
      ],
      'diff-check': [
        `${fetchRelease} ${fetchX}`,
        'git show "$BASE_REF:RELEASES.json"',
        'git log "$tag_sha..$BASE_REF"',
        'git diff --stat "$tag_sha..$BASE_REF"',
        'git log "$last_release_sha..$BASE_REF"',
        'git diff --stat "$last_release_sha..$BASE_REF"',
        'repo_url="https://github.com/$PR_REPO"',
        'git cherry "$X_REF" "$BASE_REF"',
      ],
      audit: [
        fetchRelease,
        'git show "$BASE_REF:RELEASES.json"',
        'git diff --name-status "$tag_sha..$BASE_REF"',
      ],
      sync: [
        `${fetchRelease} ${fetchX}`,
        'git show "$BASE_REF:RELEASES.json"',
        'git checkout -b "$SYNC_BRANCH" "$X_REF"',
        'git cherry "$X_REF" "$BASE_REF"',
        'git checkout -b temp-rebase "$BASE_REF"',
        'git diff --name-only --diff-filter=A "$X_REF"..HEAD',
        '"$PR_REPO" x "$HEAD_REPO" "$SYNC_BRANCH" "$PUSH_REMOTE" "$PUBLISH_MODE"',
      ],
      publish: [
        fetchRelease,
        'git rev-parse --verify "$BASE_REF^{commit}"',
        'resolve-publish-baseline.cjs',
        '"$commit_sha" "$BASE_REMOTE" "$RELEASE_BRANCH"',
        '"$PR_REPO" "$RELEASE_BRANCH" "$HEAD_REPO" "$release_branch_name" "$PUSH_REMOTE" "$PUBLISH_MODE"',
      ],
    };
    for (const [subcommand, tokens] of Object.entries(commands)) {
      const guide = skill(
        'bundle-release',
        `references/rules/${subcommand}.md`,
      );
      expectOrderedTokens(guide, tokens);
      expect(guide).not.toMatch(
        /\bgit (?:fetch|push).*origin\b|\bgit (?:log|diff|show|cherry|merge-base).*origin\//,
      );
    }
    expect(skill('bundle-release', 'references/rules/prepare.md')).not.toMatch(
      /git (?:switch|checkout|push)\b/,
    );
  });

  it('resolves pinned helpers before switching branches or committing', () => {
    const bundle = skill('bundle-release');
    expectOrderedTokens(bundle, [
      'trusted bundle-release skill installation pinned to a',
      'independent of the target checkout',
      'Stop if',
      'test -r "$RELEASE_TOOLS_DIR/resolve-release-branch.sh"',
      'test -r "$RELEASE_TOOLS_DIR/publish-release-branch.sh"',
      'bash "$RELEASE_TOOLS_DIR/resolve-release-branch.sh"',
    ]);
    const monitor = skill('monitor-pr-ci');
    expectOrderedTokens(monitor, [
      'complete the pinned tool preflight below before switching',
      'verify_monitor_publish_tools',
      '### 3b.',
      'verify_monitor_publish_tools &&',
      'bash "$MONITOR_PUBLISH_TOOL"',
      '"$SHARED_PUSH_TOOL"',
      '### 3c.',
    ]);
    expect(monitor).not.toMatch(/bash \.skillshare\//);
    expect(bundle).toContain('in `diff-check` and `audit`, fetch the tag');
    for (const name of ['diff-check', 'audit']) {
      expect(skill('bundle-release', `references/rules/${name}.md`)).toContain(
        '$tag_sha..$BASE_REF',
      );
    }
    expect(
      skill('bundle-release', 'references/rules/publish.md'),
    ).not.toContain('refs/tags/');
    for (const [name, mutation] of [
      ['checkout', 'git checkout -b'],
      ['pr', '"$RELEASE_TOOLS_DIR/publish-release-branch.sh"'],
      ['publish', 'git checkout -b'],
      ['sync', 'git checkout -b'],
    ]) {
      const guide = skill('bundle-release', `references/rules/${name}.md`);
      expectOrderedTokens(guide, [
        '#release-branch-detection-shared',
        mutation,
      ]);
      expect(guide).not.toContain('bash .skillshare/');
    }
    expectOrderedTokens(skill('create-pr'), [
      '#release-tools-shared',
      'git switch -c',
      '"$RELEASE_TOOLS_DIR/publish-release-branch.sh"',
    ]);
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

describe('offline PR workflow verification', () => {
  const baseRepo = 'upstream/app';
  const headRepo = 'fork/app';
  const branch = 'feat/work';
  const previous = 'a'.repeat(40);
  const validated = 'b'.repeat(40);
  const head = (repo, sha, state = 'OPEN') =>
    `${state}:${repo}:${branch}:${sha}`;
  const sshAlias = 'git@github-work:fork/app.git';
  const https = 'https://github.com/fork/app.git';

  it.each([
    [
      'SSH alias with a dedicated push URL',
      'fork',
      sshAlias,
      [sshAlias],
      head(headRepo, previous),
      head(headRepo, validated),
      0,
      true,
    ],
    [
      'HTTPS fork',
      'origin',
      https,
      [https],
      head(headRepo, previous),
      head(headRepo, validated),
      0,
      true,
    ],
    [
      'wrong repository push URL',
      'origin',
      https,
      ['https://github.com/upstream/app.git'],
      head(headRepo, previous),
      head(headRepo, validated),
      1,
      false,
    ],
    [
      'multiple push URLs',
      'fork',
      sshAlias,
      [sshAlias, https],
      head(headRepo, previous),
      head(headRepo, validated),
      1,
      false,
    ],
    [
      'a multiline input equal to the remote push URL list',
      'fork',
      [sshAlias, https].join('\n'),
      [sshAlias, https],
      head(headRepo, previous),
      head(headRepo, validated),
      1,
      false,
    ],
    [
      'a second empty push URL entry',
      'fork',
      sshAlias,
      [sshAlias, ''],
      head(headRepo, previous),
      head(headRepo, validated),
      1,
      false,
    ],
    [
      'PR head advanced',
      'fork',
      sshAlias,
      [sshAlias],
      head(headRepo, 'c'.repeat(40)),
      head(headRepo, validated),
      1,
      false,
    ],
    [
      'PR head repository changed',
      'fork',
      sshAlias,
      [sshAlias],
      head(baseRepo, previous),
      head(headRepo, validated),
      1,
      false,
    ],
    ...['CLOSED', 'MERGED', ''].map((state) => [
      `PR state ${state || 'missing'} with the same head`,
      'fork',
      sshAlias,
      [sshAlias],
      head(headRepo, previous, state),
      head(headRepo, validated),
      1,
      false,
    ]),
    [
      'PR query failed',
      'fork',
      sshAlias,
      [sshAlias],
      null,
      head(headRepo, validated),
      7,
      false,
    ],
    [
      'PR closed after the push',
      'fork',
      sshAlias,
      [sshAlias],
      head(headRepo, previous),
      head(headRepo, validated, 'CLOSED'),
      1,
      true,
    ],
    [
      'PR query failed after the push',
      'fork',
      sshAlias,
      [sshAlias],
      head(headRepo, previous),
      null,
      1,
      true,
    ],
    [
      'published SHA could not be verified',
      'fork',
      sshAlias,
      [sshAlias],
      head(headRepo, previous),
      head(headRepo, previous),
      1,
      true,
    ],
  ])(
    'publishes only a verified destination and head for %s',
    (_case, remote, url, urls, before, after, status, pushed) => {
      const result = runWithOfflineCommands(
        'monitor-pr-ci',
        'publish-review-fix.sh',
        [baseRepo, '42', headRepo, branch, previous, validated, remote, url],
        {
          urls,
          before,
          after,
          validated,
          pages: { first: { nodes: [associatedPr(headRepo, branch, 'x')] } },
        },
      );
      expect(result.status).toBe(status);
      const push = result.calls.filter(([, cmd]) => cmd === 'push');
      expect(push).toEqual(
        pushed
          ? [
              [
                'git',
                'push',
                '--no-follow-tags',
                '--',
                remote,
                `${validated}:refs/heads/${branch}`,
              ],
            ]
          : [],
      );
      expect(
        result.calls.filter(
          ([tool, cmd, endpoint]) =>
            tool === 'gh' && cmd === 'api' && endpoint !== 'graphql',
        ),
      ).toEqual([]);
      if (pushed) {
        expect(result.calls.slice(-5).map(([, cmd]) => cmd)).toEqual([
          'pr',
          'api',
          'remote',
          'push',
          'pr',
        ]);
        if (status !== 0)
          expect(result.stderr).toContain(`Pushed ${validated}`);
      }
    },
  );

  it('pushes the verified commit when local HEAD moves during the preflight', () => {
    const result = runWithOfflineCommands(
      'monitor-pr-ci',
      'publish-review-fix.sh',
      [baseRepo, '42', headRepo, branch, previous, validated, 'fork', sshAlias],
      {
        urls: [sshAlias],
        before: head(headRepo, previous),
        after: head(headRepo, validated),
        validated,
        advancedLocalHead: 'd'.repeat(40),
        pages: { first: { nodes: [associatedPr(headRepo, branch, 'x')] } },
      },
    );
    expect(result.status).toBe(0);
    expect(result.calls.slice(-5).map(([, cmd]) => cmd)).toEqual([
      'pr',
      'api',
      'remote',
      'push',
      'pr',
    ]);
  });

  const releaseBranch = 'release/v6.12.0';
  const existingPrUrl = 'https://github.com/upstream/app/pull/42';
  const openPr = (repo, ref, base, number = 42) =>
    [repo, ref, base, `https://github.com/${baseRepo}/pull/${number}`].join(
      '\t',
    );
  const publish = ({
    base = releaseBranch,
    mode = 'push',
    repo = headRepo,
    allowedPr = '',
    ...fixture
  } = {}) =>
    runWithOfflineCommands(
      'bundle-release',
      'publish-release-branch.sh',
      [
        baseRepo,
        base,
        repo,
        branch,
        'fork',
        mode,
        validated,
        sshAlias,
        allowedPr,
      ],
      { validated, pushUrl: sshAlias, urls: [sshAlias], ...fixture },
    );

  it.each([
    ['authorized new branch', 'push', '', 0, 0, true],
    ['check only', 'check', '', 0, 0, false],
    [
      'existing PR with create-only authorization',
      'push',
      openPr(headRepo, branch, releaseBranch),
      0,
      1,
      false,
    ],
    [
      'existing PR on the already published branch',
      'check',
      openPr(headRepo, branch, releaseBranch),
      0,
      1,
      false,
    ],
    [
      'another base that would receive the push',
      'push',
      openPr(headRepo, branch, 'x'),
      0,
      1,
      false,
    ],
    [
      'same branch on another fork or another head ref',
      'push',
      [
        openPr(baseRepo, branch, releaseBranch),
        openPr('FoRk/App', 'feat/Work', releaseBranch, 43),
      ].join('\n'),
      0,
      0,
      true,
    ],
    ['failed lookup', 'push', '', 7, 1, false],
  ])(
    'checks existing PRs before publishing for %s',
    (_case, mode, openPrs, lookupStatus, status, pushed) => {
      const result = publish({ mode, openPrs, lookupStatus });
      expect(result.status).toBe(status);
      expect(result.calls.map(([, cmd]) => cmd)).toEqual(
        status === 0
          ? [
              'check-ref-format',
              'api',
              'rev-parse',
              'remote',
              ...(pushed ? ['push'] : []),
              'ls-remote',
            ]
          : ['check-ref-format', 'api'],
      );
      if (mode === 'check') {
        expect(result.calls[1].slice(0, 12)).toEqual([
          'gh',
          'api',
          '--method',
          'GET',
          '--paginate',
          `repos/${baseRepo}/pulls`,
          '--hostname',
          'github.com',
          '-f',
          'state=open',
          '-f',
          `head=fork:${branch}`,
        ]);
      } else {
        expect(result.calls[1]).toContain(`ref=refs/heads/${branch}`);
      }
      if (status === 1 && !lookupStatus)
        expect(result.stderr).toContain(existingPrUrl);
      if (pushed)
        expect(result.calls.find(([, cmd]) => cmd === 'push')).toEqual([
          'git',
          'push',
          '--no-follow-tags',
          '--',
          'fork',
          `${validated}:refs/heads/${branch}`,
        ]);
      if (status === 0)
        expect(result.calls.at(-1)).toEqual([
          'git',
          'ls-remote',
          '--exit-code',
          '--heads',
          '--',
          sshAlias,
          `refs/heads/${branch}`,
        ]);
    },
  );

  it('blocks publishing when local and API repository casing differ', () => {
    const result = publish({
      repo: 'fOrK/aPP',
      openPrs: openPr('FoRk/App', branch, releaseBranch),
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(existingPrUrl);
    expect(result.calls.map(([, cmd]) => cmd)).toEqual([
      'check-ref-format',
      'api',
    ]);
    expect(result.calls[1]).toContain('owner=fOrK');
  });

  it.each([
    ['1k-create-pr', 'x'],
    ['1k-bundle-release pr', releaseBranch],
  ])(
    '%s blocks other bases and pins the validated revision',
    (_entry, base) => {
      const existingBase = base === 'x' ? releaseBranch : 'x';
      const blocked = publish({
        base,
        openPrs: openPr(headRepo, branch, existingBase),
      });
      expect(blocked.status).toBe(1);
      expect(blocked.calls.map(([, cmd]) => cmd)).toEqual([
        'check-ref-format',
        'api',
      ]);

      const movedDuringLookup = publish({ base, advancedLocalHead: previous });
      expect(movedDuringLookup.status).toBe(1);
      expect(movedDuringLookup.calls.map(([, cmd]) => cmd)).toEqual([
        'check-ref-format',
        'api',
        'rev-parse',
      ]);

      const movedAfterCheck = publish({ base, advanceAfterRevParse: previous });
      expect(movedAfterCheck.status).toBe(0);
      expect(
        movedAfterCheck.calls.find(([, cmd]) => cmd === 'push').at(-1),
      ).toBe(`${validated}:refs/heads/${branch}`);
    },
  );

  it('allows an explicitly verified matching PR update and retains the cross-base safeguard', () => {
    const matching = openPr(headRepo, branch, releaseBranch);
    expect(
      publish({ openPrs: matching, allowedPr: existingPrUrl }).status,
    ).toBe(0);
    const other = openPr(headRepo, branch, 'x', 43);
    const result = publish({
      openPrs: [matching, other].join('\n'),
      allowedPr: existingPrUrl,
    });
    expect(result.status).toBe(1);
    expect(result.calls.some(([, cmd]) => cmd === 'push')).toBe(false);
  });

  const exactPr = associatedPr(headRepo, branch, releaseBranch);
  const crossRepoPr = associatedPr(
    headRepo,
    branch,
    releaseBranch,
    'sibling/app',
  );
  it.each([
    [
      'another base branch',
      {
        first: {
          nodes: [exactPr, associatedPr(headRepo, branch, 'x', baseRepo, 43)],
        },
      },
    ],
    [
      'another base repository with the same PR number',
      { first: { nodes: [exactPr, crossRepoPr] } },
    ],
    [
      'another repository on page two',
      {
        first: { nodes: [exactPr], totalCount: 2, next: 'next' },
        next: { nodes: [crossRepoPr], totalCount: 2 },
      },
    ],
    ['authorized PR absent', { first: { nodes: [] } }],
    [
      'page two unavailable',
      { first: { nodes: [exactPr], totalCount: 2, next: 'next' } },
    ],
    [
      'pagination count mismatch',
      { first: { nodes: [exactPr], totalCount: 2 } },
    ],
    [
      'partial permissions response',
      { first: { nodes: [exactPr], errors: [{ type: 'FORBIDDEN' }] } },
    ],
    [
      'unverifiable head repository identity',
      { first: { nodes: [{ ...exactPr, headRepository: null }] } },
    ],
    [
      'duplicate page',
      {
        first: { nodes: [exactPr], totalCount: 2, next: 'next' },
        next: { nodes: [exactPr], totalCount: 2 },
      },
    ],
  ])('blocks both publishing entry points on %s', (_case, pages) => {
    const result = publish({ pages, allowedPr: existingPrUrl });
    const monitor = runWithOfflineCommands(
      'monitor-pr-ci',
      'publish-review-fix.sh',
      [baseRepo, '42', headRepo, branch, previous, validated, 'fork', sshAlias],
      {
        urls: [sshAlias],
        before: head(headRepo, previous),
        after: head(headRepo, validated),
        validated,
        pages,
      },
    );
    for (const outcome of [result, monitor]) {
      expect(outcome.status).toBe(1);
      expect(
        outcome.calls.filter(
          ([, cmd, endpoint]) =>
            cmd === 'push' || (cmd === 'api' && endpoint !== 'graphql'),
        ),
      ).toEqual([]);
      if (pages.next)
        expect(outcome.calls.some((call) => call.includes('cursor=next'))).toBe(
          true,
        );
    }
  });

  it.each([
    [
      'confirmed new public branch',
      { missingRef: true, missingRemoteRef: true },
      0,
    ],
    ['existing branch hidden from the lookup', { missingRef: true }, 1],
    ['network with incomplete visibility', { visibility: 'PRIVATE' }, 1],
    ['incorrect repository identity', { responseRepo: baseRepo }, 1],
    ['incorrect ref casing', { responseRef: 'feat/Work' }, 1],
  ])('handles the coverage check for %s', (_case, fixture, status) => {
    const result = publish(fixture);
    expect(result.status).toBe(status);
    expect(result.calls.some(([, cmd]) => cmd === 'push')).toBe(status === 0);
  });

  it('keeps check mode scoped to the requested base and read-only', () => {
    const result = publish({
      mode: 'check',
      openPrs: openPr(headRepo, branch, 'x'),
      visibility: 'PRIVATE',
    });
    expect(result.status).toBe(0);
    expect(result.calls.filter(([, cmd]) => cmd === 'push')).toEqual([]);
    expect(result.calls[1]).toContain('GET');
  });

  it('stops on a changed push URL or mismatched published SHA', () => {
    const changedUrl = publish({ urls: [https] });
    expect(changedUrl.status).toBe(1);
    expect(changedUrl.calls.some(([, cmd]) => cmd === 'push')).toBe(false);
    const mismatchedHead = publish({ remoteSha: previous });
    expect(mismatchedHead.status).toBe(1);
    expect(mismatchedHead.calls.at(-1)[1]).toBe('ls-remote');
  });

  const releases = [
    'release/v99.0.0-mock',
    'release/v6.12.0',
    'release/v6.2.0',
  ].map((value) => `refs/heads/${value}`);
  it.each([
    [
      'fork without release branches',
      'upstream',
      '',
      branch,
      [],
      'release/v6.12.0',
    ],
    [
      'explicit release',
      'upstream',
      'release/v6.2.0',
      branch,
      [],
      'release/v6.2.0',
    ],
    ['current release', 'upstream', '', 'release/v6.2.0', [], 'release/v6.2.0'],
    [
      'missing explicit release',
      'upstream',
      'release/v5.0.0',
      branch,
      ['refs/heads/release/v5.0.0'],
      '',
    ],
    ['missing current release', 'upstream', '', 'release/v5.0.0', [], ''],
    [
      'same-named fork branch',
      'upstream',
      '',
      branch,
      [releases[1]],
      'release/v6.12.0',
    ],
    ['non-fork', 'origin', '', branch, releases, 'release/v6.12.0'],
    ['non-release explicit branch', 'upstream', 'x', branch, [], ''],
  ])(
    'detects the release on the verified remote for %s',
    (_case, remote, requested, current, originReleases, expected) => {
      const result = runWithOfflineCommands(
        'bundle-release',
        'resolve-release-branch.sh',
        [remote, requested],
        {
          current,
          remotes: {
            upstream: releases,
            origin: ['refs/heads/x', `refs/heads/${branch}`, ...originReleases],
          },
        },
      );
      expect(result.stdout.trim()).toBe(expected);
      expect(result.status === 0).toBe(Boolean(expected));
      const reads = result.calls.filter(([, cmd]) => cmd === 'ls-remote');
      if (requested !== 'x') expect(reads).toHaveLength(1);
      expect(
        reads.every((args) => args[args.indexOf('--') + 1] === remote),
      ).toBe(true);
    },
  );
});

describe('commit validation scope with an isolated index fixture', () => {
  const importLine = 'import { value } from "./dependency";\n';
  const callLine = 'const result: number = value;\n';
  const caller = importLine + callLine;
  const previousDependency = 'export const value = "old";\n';
  const updatedDependency = 'export const value = 42;\n';
  const baseBinary = Buffer.from([0, 1, 2, 3]);
  const reviewedBinary = Buffer.from([0, 4, 5, 6]);
  const unstagedBinary = Buffer.from([0, 7, 8, 9]);
  const patchArgs = [
    'diff',
    '--cached',
    '--binary',
    '--full-index',
    '--no-ext-diff',
    '--no-textconv',
    '--no-renames',
    'HEAD',
    '--',
  ];

  function writeFiles(directory, files) {
    for (const [file, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(directory, file), content);
    }
  }

  const fixtureIdentity = {
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Snapshot Fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.test',
    GIT_COMMITTER_NAME: 'Snapshot Fixture',
    GIT_COMMITTER_EMAIL: 'fixture@example.test',
  };

  function createIndexFixture(directory, baseFiles) {
    const worktree = path.join(directory, 'original');
    fs.mkdirSync(worktree);
    const git = (cwd, args, input) =>
      execFileSync('git', args, {
        cwd,
        input,
        env: {
          PATH: process.env.PATH,
          ...fixtureIdentity,
        },
      });
    const original = (args, input) => git(worktree, args, input);
    original(['init', '--quiet']);
    writeFiles(worktree, {
      ...baseFiles,
      'asset.bin': baseBinary,
      'tsconfig.json': JSON.stringify({
        compilerOptions: { noEmit: true, strict: true, types: [] },
        files: ['caller.ts'],
      }),
    });
    original(['add', '--all']);
    original(['commit', '--quiet', '-m', 'Fixture baseline']);
    const head = original(['rev-parse', 'HEAD']).toString().trim();

    function detached(name) {
      const snapshot = path.join(directory, name);
      original(['worktree', 'add', '--quiet', '--detach', snapshot, head]);
      return snapshot;
    }

    return {
      worktree,
      git: original,
      gitIn: git,
      detached,
      snapshot(name, patch = original(patchArgs)) {
        const snapshot = detached(name);
        if (patch.length) git(snapshot, ['apply', '--index'], patch);
        expect(git(snapshot, patchArgs)).toEqual(patch);
        expect(git(snapshot, ['diff', '--exit-code'])).toHaveLength(0);
        return snapshot;
      },
    };
  }

  function localReleaseFixture(directory) {
    const tools = path.join(directory, 'pinned tool installation');
    const bin = path.join(directory, 'offline-bin');
    const log = path.join(directory, 'pushed');
    fs.cpSync(path.join(root, releaseTools), tools, { recursive: true });
    fs.mkdirSync(bin);
    fs.symlinkSync(process.execPath, path.join(bin, 'node'));
    fs.copyFileSync(
      path.join(
        root,
        '.skillshare/skills/1k-monitor-pr-ci/scripts/publish-review-fix.sh',
      ),
      path.join(tools, 'publish-review-fix.sh'),
    );
    fs.writeFileSync(
      path.join(bin, 'gh'),
      '#!/bin/sh\nexec node "$FIXTURE_HOST" "$@"\n',
      { mode: 0o700 },
    );
    const host = path.join(bin, 'host.cjs');
    fs.writeFileSync(
      host,
      `
      const fs = require('node:fs');
      const { execFileSync } = require('node:child_process');
      const [cmd, endpoint, ...args] = process.argv.slice(2);
      const git = (...params) => execFileSync('/usr/bin/git', params, { encoding: 'utf8' }).trim();
      const repo = 'upstream/app';
      if (cmd === 'pr' && endpoint === 'view' && process.env.FIXTURE_PR_HEAD) {
        const head = fs.existsSync(process.env.FIXTURE_PUSH_LOG) ? git('rev-parse', 'HEAD') : process.env.FIXTURE_PR_HEAD;
        console.log('OPEN:' + repo + ':' + git('branch', '--show-current') + ':' + head);
      } else if (cmd === 'api' && endpoint === 'graphql') {
        const ref = args.find((arg) => arg.startsWith('ref=')).slice(4);
        const url = git('remote', 'get-url', '--push', process.env.FIXTURE_REMOTE || 'upstream');
        const line = git('ls-remote', '--refs', '--', url, ref);
        const branch = ref.slice('refs/heads/'.length);
        const field = (key) => args.find((arg) => arg.startsWith(key + '=')).slice(key.length + 1);
        const head = { nameWithOwner: field('owner') + '/' + field('name') };
        const nodes = process.env.FIXTURE_AFFECTED_PR ? [{
          number: 42, state: 'OPEN', repository: head, baseRefName: 'x',
          headRepository: head, headRefName: branch,
        }] : [];
        console.log(JSON.stringify({ data: { repository: {
          ...head, visibility: 'PUBLIC', ref: line ? {
            prefix: 'refs/heads/', name: branch, target: { oid: line.split('\\t')[0] },
            associatedPullRequests: { nodes, totalCount: nodes.length, pageInfo: { hasNextPage: false } },
          } : null,
        } } }));
      } else {
        fs.appendFileSync(process.env.FIXTURE_PUSH_LOG, 'unexpected GitHub operation: ' + cmd + '\\n');
        process.exit(1);
      }
    `,
    );
    fs.writeFileSync(
      path.join(bin, 'git'),
      `#!/bin/bash
test "$PWD" = "$FIXTURE_TARGET" || exit 98
if [ "$1" = push ]; then
  printf '%s\\n' "\${@: -1}" >> "$FIXTURE_PUSH_LOG"
fi
if [ -n "$FIXTURE_MOVE_HEAD" ] && [[ "$*" == 'rev-parse --verify refs/heads/release/v'*'^{commit}' ]]; then
  /usr/bin/git "$@" && /usr/bin/git switch --quiet --detach "$FIXTURE_MOVE_HEAD"
else
  exec /usr/bin/git "$@"
fi
`,
      { mode: 0o700 },
    );
    function runCommand(command, cwd, args, overrides = {}) {
      const result = spawnSync(command, args, {
        cwd,
        encoding: 'utf8',
        env: {
          PATH: `${bin}:/usr/bin:/bin`,
          ...fixtureIdentity,
          FIXTURE_TARGET: fs.realpathSync(cwd),
          FIXTURE_PUSH_LOG: log,
          FIXTURE_HOST: host,
          ...overrides,
        },
      });
      if (result.error) throw result.error;
      return result;
    }
    return {
      tools,
      pushed: () =>
        fs.existsSync(log)
          ? fs.readFileSync(log, 'utf8').trim().split('\n')
          : [],
      runCommand,
      run(script, cwd, args, moveHead = '', overrides = {}) {
        const command = script.endsWith('.cjs')
          ? process.execPath
          : '/bin/bash';
        return runCommand(command, cwd, [path.join(tools, script), ...args], {
          FIXTURE_MOVE_HEAD: moveHead,
          FIXTURE_REMOTE:
            script === 'publish-release-branch.sh' ? args[4] : 'upstream',
          ...overrides,
        });
      },
    };
  }

  const release = 'release/v6.12.0';
  const envVersion = 'VERSION=6.12.0\n\n# Keep the final blank line.\n\n';
  const buildNumber = '2026031801';
  const preparedEnv = envVersion.replace(
    '# Keep',
    `BUILD_NUMBER=${buildNumber}\n# Keep`,
  );

  function preparedReleaseFixture(directory) {
    const local = createIndexFixture(directory, {
      'caller.ts': 'export {};\n',
      '.env.version': envVersion,
    });
    const { git } = local;
    git(['switch', '--quiet', '-c', release]);
    const remote = path.join(directory, 'release.git');
    git(['clone', '--quiet', '--bare', '.', remote]);
    git(['remote', 'add', 'upstream', remote]);
    const base = git(['rev-parse', 'HEAD']).toString().trim();
    return { ...local, remote, base, ...localReleaseFixture(directory) };
  }

  it.each([
    'wrong branch at the same SHA',
    'detached HEAD',
    'ahead',
    'behind',
    'diverged',
    'dirty',
  ])('stops prepare before editing on %s', (scenario) => {
    temporaryDirectory('onekey-prepare-gate-', (directory) => {
      const { git, worktree, base, run, pushed } =
        preparedReleaseFixture(directory);
      let fetched = base;
      if (scenario === 'wrong branch at the same SHA')
        git(['switch', '--quiet', '-c', 'feat/declined-switch']);
      if (scenario === 'detached HEAD')
        git(['switch', '--quiet', '--detach', base]);
      if (scenario === 'dirty')
        writeFiles(worktree, { 'untracked.txt': 'unreviewed\n' });
      if (['ahead', 'behind', 'diverged'].includes(scenario)) {
        git(['commit', '--quiet', '--allow-empty', '-m', 'Local change']);
        const local = git(['rev-parse', 'HEAD']).toString().trim();
        if (scenario === 'behind') {
          fetched = local;
          git(['reset', '--hard', base]);
        } else if (scenario === 'diverged') {
          const tree = git(['rev-parse', `${base}^{tree}`])
            .toString()
            .trim();
          fetched = git([
            'commit-tree',
            tree,
            '-p',
            base,
            '-m',
            'Remote change',
          ])
            .toString()
            .trim();
        }
      }
      const originalBranch = git(['branch', '--show-current']);
      expect(
        run('prepare-release-branch.sh', worktree, ['check', release, fetched])
          .status,
      ).not.toBe(0);
      expect(git(['branch', '--show-current'])).toEqual(originalBranch);
      expect(fs.readFileSync(path.join(worktree, '.env.version'), 'utf8')).toBe(
        envVersion,
      );
      expect(pushed()).toEqual([]);
    });
  });

  it.each([
    ['failed commit', 'exit 1', false, false],
    [
      'commit hook adds an extra file',
      'printf changed > unexpected.txt\ngit add -- unexpected.txt',
      false,
      false,
    ],
    ['approved file also changes VERSION', '', false, false],
    ['validated release commit', '', true, false],
    ['HEAD moves after recording the release commit', '', true, true],
    ['release head is shared with an open PR', '', false, false],
  ])(
    'publishes only the approved build-number commit for %s',
    (scenario, hook, success, moveHead) => {
      temporaryDirectory('onekey-prepare-publish-', (directory) => {
        const { git, worktree, remote, base, run, pushed } =
          preparedReleaseFixture(directory);
        expect(
          run('prepare-release-branch.sh', worktree, ['check', release, base])
            .status,
        ).toBe(0);
        const content = scenario.includes('VERSION')
          ? preparedEnv.replace('6.12.0', '6.12.1')
          : preparedEnv;
        writeFiles(worktree, { '.env.version': content });
        const blob = git(['hash-object', '.env.version']).toString().trim();
        if (hook)
          fs.writeFileSync(
            path.join(worktree, '.git/hooks/pre-commit'),
            `#!/bin/sh\n${hook}\n`,
            { mode: 0o700 },
          );
        const result = run(
          'prepare-release-branch.sh',
          worktree,
          [
            'publish',
            release,
            base,
            buildNumber,
            blob,
            'upstream',
            remote,
            'upstream/app',
          ],
          moveHead ? base : '',
          { FIXTURE_AFFECTED_PR: scenario.includes('open PR') ? 'yes' : '' },
        );
        expect(result.status === 0).toBe(success);
        const remoteSha = git([
          'ls-remote',
          '--heads',
          remote,
          `refs/heads/${release}`,
        ])
          .toString()
          .split('\t')[0];
        if (!success) {
          expect(pushed()).toEqual([]);
          expect(remoteSha).toBe(base);
          return;
        }
        expect(pushed()).toEqual([`${remoteSha}:refs/heads/${release}`]);
        expect(
          git(['show', '-s', '--format=%P', remoteSha]).toString().trim(),
        ).toBe(base);
        expect(git(['show', `${remoteSha}:.env.version`]).toString()).toBe(
          preparedEnv,
        );
        if (moveHead)
          expect(git(['rev-parse', 'HEAD']).toString().trim()).toBe(base);
      });
    },
  );

  it.each([
    ['bundle pr', release],
    ['bundle publish', release],
    ['bundle sync', 'x'],
    ['create-pr', 'x'],
  ])(
    'uses pinned helpers after checking out old history for %s',
    (workflow, prBase) => {
      temporaryDirectory('onekey-pinned-tools-', (directory) => {
        const { base, git, pushed, remote, run, tools, worktree } =
          preparedReleaseFixture(directory);
        git(['switch', '--quiet', '-c', 'feat/pre-checkout']);
        expect(
          run('resolve-release-branch.sh', worktree, [
            'upstream',
            release,
          ]).stdout.trim(),
        ).toBe(release);
        git(['switch', '--quiet', release]);
        expect(fs.existsSync(path.join(worktree, releaseTools))).toBe(false);
        expect(
          run('resolve-release-branch.sh', worktree, [
            'upstream',
          ]).stdout.trim(),
        ).toBe(release);
        const branch = `reviewed/${workflow.replace(' ', '-')}`;
        git(['switch', '--quiet', '-c', branch]);
        const args = [
          'upstream/app',
          prBase,
          'upstream/app',
          branch,
          'upstream',
          'push',
          base,
          remote,
        ];
        expect(run('publish-release-branch.sh', worktree, args).status).toBe(0);
        expect(pushed()).toEqual([`${base}:refs/heads/${branch}`]);
        fs.unlinkSync(path.join(tools, 'publish-release-branch.sh'));
        expect(
          run('publish-release-branch.sh', worktree, args).status,
        ).not.toBe(0);
        expect(pushed()).toHaveLength(1);
        expect(git(['rev-list', '--count', 'HEAD']).toString().trim()).toBe(
          '1',
        );
      });
    },
  );

  it.each([
    'old branch without a helper',
    'branch containing a different helper',
    'pinned helper symlink into the checkout',
    'pinned directory inside the checkout',
    'missing pinned helper',
    'changed pinned helper',
    'missing pinned authorization dependency',
  ])('verifies monitor tools before publication on an %s', (scenario) => {
    temporaryDirectory('onekey-monitor-tools-', (directory) => {
      const { base, git, pushed, remote, runCommand, tools, worktree } =
        preparedReleaseFixture(directory);
      const monitor = skill('monitor-pr-ci');
      const [preflight, publish] = [
        ...monitor.matchAll(/```bash\n([\s\S]+?)```/g),
      ]
        .map(([, body]) => body)
        .filter((body) => body.includes('verify_monitor_publish_tools'));
      const helper = path.join(tools, 'publish-review-fix.sh');
      const dependency = path.join(tools, 'check-branch-push.cjs');
      const digest = (file) =>
        createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      const monitorHash = digest(helper);
      const dependencyHash = digest(dependency);

      // The pre-edit remote branch is present, but its tree has no trusted tools.
      expect(fs.existsSync(path.join(worktree, '.skillshare'))).toBe(false);
      let monitorTools = tools;
      if (
        scenario.includes('different helper') ||
        scenario.includes('checkout')
      ) {
        const target = path.join(
          worktree,
          '.skillshare/skills/1k-monitor-pr-ci/scripts',
        );
        fs.mkdirSync(target, { recursive: true });
        const candidate = path.join(target, 'publish-review-fix.sh');
        if (scenario.includes('symlink into')) {
          fs.copyFileSync(helper, candidate);
          fs.unlinkSync(helper);
          fs.symlinkSync(candidate, helper);
        } else if (scenario.includes('directory inside')) {
          fs.symlinkSync(helper, candidate);
          monitorTools = target;
        } else {
          fs.writeFileSync(candidate, 'git push should-never-run\n');
        }
      }
      git(['commit', '--allow-empty', '-qm', 'Validated review fix']);
      const validated = git(['rev-parse', 'HEAD']).toString().trim();
      const env = {
        MONITOR_TOOLS_DIR: monitorTools,
        RELEASE_TOOLS_DIR: tools,
        MONITOR_PUBLISH_SHA256: monitorHash,
        SHARED_PUSH_SHA256: dependencyHash,
        PR_REPO: 'upstream/app',
        PR_NUMBER: '42',
        PR_HEAD_REPO: 'upstream/app',
        PR_HEAD_BRANCH: release,
        PRE_EDIT_HEAD_SHA: base,
        VALIDATED_SHA: validated,
        PR_PUSH_REMOTE: 'upstream',
        PR_PUSH_URL: remote,
        FIXTURE_PR_HEAD: base,
        FIXTURE_AFFECTED_PR: 'yes',
      };
      const preflightOnly = runCommand(
        '/bin/bash',
        worktree,
        ['-c', preflight],
        env,
      );
      expect(preflightOnly.status).toBe(scenario.includes('checkout') ? 1 : 0);
      if (scenario === 'missing pinned helper') fs.unlinkSync(helper);
      if (scenario === 'changed pinned helper')
        fs.appendFileSync(helper, '# changed\n');
      if (scenario.includes('dependency')) fs.unlinkSync(dependency);

      const result = runCommand(
        '/bin/bash',
        worktree,
        ['-ec', `${preflight}\n${publish}`],
        env,
      );
      const passed =
        scenario.startsWith('old branch') ||
        scenario.includes('different helper');
      expect(result.status).toBe(passed ? 0 : 1);
      expect(pushed()).toEqual(
        passed ? [`${validated}:refs/heads/${release}`] : [],
      );
    });
  });

  it.each([
    ['recorded', 'recorded', false, true],
    ['missing record, verified tag', undefined, true, true],
    ['empty array, verified tag', '[]', true, true],
    ['missing tag', undefined, false, false],
    ['cached tag only', undefined, false, false],
    ['malformed JSON despite remote tag', '[', true, false],
    [
      'invalid sequence despite remote tag',
      '[{"seq":0,"commit":"invalid"}]',
      true,
      false,
    ],
    ['missing recorded commit despite remote tag', 'unresolved', true, false],
    ['recorded commit outside branch history', 'diverged', true, false],
    ['verified release cut', 'cut', false, true],
    ['unverified sibling', 'sibling', false, false],
    ['changed cut tip', 'moved', false, false],
  ])(
    'selects the publish baseline for %s',
    (scenario, record, remoteTag, passed) => {
      temporaryDirectory('onekey-publish-baseline-', (directory) => {
        const { base, git, gitIn, remote, run, worktree } =
          preparedReleaseFixture(directory);
        const versionTag = 'v6.12.0';
        if (remoteTag) gitIn(remote, ['tag', versionTag, base]);
        if (scenario.includes('cached')) git(['tag', versionTag, base]);
        git(['commit', '--allow-empty', '-qm', 'Second release commit']);
        const recent = git(['rev-parse', 'HEAD']).toString().trim();
        let sequence = 1;
        let baseline = base;
        let records = record;
        if (record === 'recorded') {
          sequence = 4;
          baseline = recent;
          records = JSON.stringify([
            { seq: 3, commit: recent },
            { seq: 1, commit: base },
          ]);
        }
        if (record === 'unresolved')
          records = JSON.stringify([{ seq: 1, commit: '1'.repeat(40) }]);
        if (['cut', 'sibling', 'moved'].includes(record)) {
          const cut = `${release}-${base.slice(0, 7)}`;
          const build = gitIn(remote, [
            'commit-tree',
            `${base}^{tree}`,
            '-p',
            base,
            '-m',
            'Cut build',
          ])
            .toString()
            .trim();
          if (record !== 'sibling') {
            gitIn(remote, [
              'update-ref',
              `refs/heads/${cut}`,
              record === 'cut' ? build : base,
            ]);
          }
          records = JSON.stringify([{ seq: 1, commit: build }]);
          sequence = 2;
          baseline = build;
        }
        if (record === 'diverged') {
          const tree = git(['rev-parse', `${base}^{tree}`])
            .toString()
            .trim();
          const unrelated = git([
            'commit-tree',
            tree,
            '-m',
            'No release parent',
          ])
            .toString()
            .trim();
          records = JSON.stringify([{ seq: 1, commit: unrelated }]);
        }
        if (records !== undefined) {
          writeFiles(worktree, { 'RELEASES.json': records });
          git(['add', 'RELEASES.json']);
          git(['commit', '-qm', 'Release record']);
        }
        const tip = git(['rev-parse', 'HEAD']).toString().trim();
        // Working tree data cannot replace records from the pinned release tip.
        writeFiles(worktree, { 'RELEASES.json': 'not the pinned record' });
        const result = run('resolve-publish-baseline.cjs', worktree, [
          tip,
          'upstream',
          release,
        ]);
        if (passed) {
          expect(result.status).toBe(0);
          expect(result.stdout.trim()).toBe(`${baseline} ${sequence}`);
        } else {
          expect(result.status).toBe(1);
          expect(result.stderr).toContain('Cannot verify the release baseline');
        }
      });
    },
  );

  function typeCheck(directory) {
    // This compilation is limited to the synthetic repository's caller and dependency.
    const result = spawnSync(
      process.execPath,
      [
        path.join(
          path.dirname(require.resolve('typescript/package.json')),
          'bin/tsc',
        ),
        '-p',
        'tsconfig.json',
      ],
      { cwd: directory, encoding: 'utf8' },
    );
    if (result.error) throw result.error;
    return result;
  }

  function expectPassingTypeCheck(directory) {
    const result = typeCheck(directory);
    expect(result.stdout).toBe('');
    expect(result.status).toBe(0);
  }

  it('compares release history against the verified base with missing, stale and non-fork remotes', () => {
    temporaryDirectory('onekey-release-refs-', (directory) => {
      const {
        worktree: upstream,
        git,
        gitIn,
      } = createIndexFixture(directory, {
        'caller.ts': caller,
        'dependency.ts': updatedDependency,
      });
      const branchName = 'release/v6.12.0';
      const fork = path.join(directory, 'fork');
      const local = path.join(directory, 'local');
      const nonFork = path.join(directory, 'non-fork');
      git(['branch', 'x']);
      git(['clone', '--quiet', upstream, fork]);
      gitIn(fork, ['branch', 'x']);
      git(['clone', '--quiet', fork, local]);
      gitIn(local, ['branch', branchName]);
      writeFiles(upstream, { 'RELEASES.json': '[{"seq":1}]\n' });
      git(['add', '--', 'RELEASES.json']);
      git(['commit', '--quiet', '-m', 'Verified upstream release']);
      git(['branch', branchName]);
      const releaseSha = git(['rev-parse', 'HEAD']).toString().trim();
      git(['clone', '--quiet', upstream, nonFork]);
      gitIn(nonFork, ['branch', branchName, 'refs/remotes/origin/x']);

      const verify = (checkout, remote, config = []) => {
        const baseRef = `refs/remotes/${remote}/${branchName}`;
        const xRef = `refs/remotes/${remote}/x`;
        const localGit = (...args) => gitIn(checkout, args).toString().trim();
        localGit(
          ...config,
          'fetch',
          '--quiet',
          '--',
          remote,
          `refs/heads/${branchName}:${baseRef}`,
          `refs/heads/x:${xRef}`,
        );
        expect(localGit('rev-parse', baseRef)).toBe(releaseSha);
        expect(localGit('rev-parse', `refs/heads/${branchName}`)).not.toBe(
          releaseSha,
        );
        expect(localGit('show', `${baseRef}:RELEASES.json`)).toBe(
          '[{"seq":1}]',
        );
        expect(localGit('log', '--format=%s', `${xRef}..${baseRef}`)).toBe(
          'Verified upstream release',
        );
        expect(localGit('diff', '--name-status', `${xRef}..${baseRef}`)).toBe(
          'A\tRELEASES.json',
        );
        expect(localGit('cherry', xRef, baseRef)).toBe(`+ ${releaseSha}`);
        expect(localGit('merge-base', '--is-ancestor', xRef, baseRef)).toBe('');
      };

      const upstreamConfig = ['-c', `remote.upstream.url=${upstream}`];
      expect(gitIn(fork, ['branch', '--list', branchName]).toString()).toBe('');
      verify(local, 'upstream', upstreamConfig);
      gitIn(fork, ['branch', branchName]);
      expect(gitIn(fork, ['rev-parse', branchName]).toString().trim()).not.toBe(
        releaseSha,
      );
      verify(local, 'upstream', upstreamConfig);
      verify(nonFork, 'origin');
    });
  });

  function expectTypeError(directory, diagnostic) {
    const result = typeCheck(directory);
    expect(result.status).not.toBe(0);
    expect(result.stdout).toMatch(diagnostic);
  }

  const emptyCaller = 'export {};\n';
  it.each([
    [
      'tracked dependency with unstaged changes',
      { 'caller.ts': emptyCaller, 'dependency.ts': previousDependency },
      { 'caller.ts': caller },
      { 'dependency.ts': updatedDependency },
      /TS2322/,
    ],
    [
      'untracked dependency',
      { 'caller.ts': emptyCaller },
      { 'caller.ts': caller },
      { 'dependency.ts': updatedDependency },
      /TS2307/,
    ],
    [
      'related hunks split across files',
      { 'caller.ts': emptyCaller, 'dependency.ts': previousDependency },
      {
        'caller.ts': caller,
        'dependency.ts': 'export const value: string | number = "old";\n',
      },
      { 'dependency.ts': updatedDependency },
      /TS2322/,
    ],
    [
      'staged call with its import unstaged in the same file',
      { 'caller.ts': emptyCaller, 'dependency.ts': updatedDependency },
      { 'caller.ts': callLine },
      { 'caller.ts': caller },
      /TS2304/,
    ],
  ])(
    'fails the reviewed snapshot when the worktree masks a %s',
    (_case, base, staged, unstaged, diagnostic) => {
      temporaryDirectory('onekey-index-', (directory) => {
        const { worktree, git, snapshot } = createIndexFixture(directory, base);
        writeFiles(worktree, { ...staged, 'asset.bin': reviewedBinary });
        git(['add', '--', ...Object.keys(staged), 'asset.bin']);
        writeFiles(worktree, { ...unstaged, 'asset.bin': unstagedBinary });
        const reviewedPatch = git(patchArgs);
        const worktreeDiff = git(['diff', '--binary']);
        const status = git(['status', '--porcelain']);
        expect(reviewedPatch.toString()).toContain('GIT binary patch');
        expectPassingTypeCheck(worktree);

        const incomplete = snapshot('reviewed');
        expectTypeError(incomplete, diagnostic);
        expect(fs.readFileSync(path.join(incomplete, 'asset.bin'))).toEqual(
          reviewedBinary,
        );
        expect(git(patchArgs)).toEqual(reviewedPatch);
        expect(git(['diff', '--binary'])).toEqual(worktreeDiff);
        expect(git(['status', '--porcelain'])).toEqual(status);
        for (const [file, content] of Object.entries(unstaged)) {
          expect(fs.readFileSync(path.join(worktree, file), 'utf8')).toBe(
            content,
          );
        }

        git(['add', '--', ...Object.keys(unstaged)]);
        const restagedPatch = git(patchArgs);
        expect(restagedPatch).not.toEqual(reviewedPatch);
        const complete = snapshot('restaged');
        expectPassingTypeCheck(complete);
        expect(fs.readFileSync(path.join(complete, 'asset.bin'))).toEqual(
          reviewedBinary,
        );
        expect(fs.readFileSync(path.join(worktree, 'asset.bin'))).toEqual(
          unstagedBinary,
        );
        expect(git(patchArgs)).toEqual(restagedPatch);
      });
    },
  );

  it('revalidates a changed index after an approved fix and accepts a clean match', () => {
    temporaryDirectory('onekey-index-', (directory) => {
      const { worktree, git, snapshot } = createIndexFixture(directory, {
        'caller.ts': caller,
        'dependency.ts': updatedDependency,
      });
      expect(git(['status', '--porcelain'])).toHaveLength(0);
      expectPassingTypeCheck(worktree);
      expectPassingTypeCheck(snapshot('clean'));

      writeFiles(worktree, { 'dependency.ts': previousDependency });
      git(['add', '--', 'dependency.ts']);
      const reviewedPatch = git(patchArgs);
      const reviewed = snapshot('reviewed');
      expectTypeError(reviewed, /TS2322/);

      const fixedDependency = 'export const value = 43;\n';
      writeFiles(reviewed, { 'dependency.ts': fixedDependency });
      expectPassingTypeCheck(reviewed);
      expect(git(patchArgs)).toEqual(reviewedPatch);
      expect(
        fs.readFileSync(path.join(worktree, 'dependency.ts'), 'utf8'),
      ).toBe(previousDependency);

      writeFiles(worktree, {
        'dependency.ts': fs.readFileSync(path.join(reviewed, 'dependency.ts')),
      });
      git(['add', '--', 'dependency.ts']);
      const approvedPatch = git(patchArgs);
      expect(approvedPatch).not.toEqual(reviewedPatch);
      expect(git(['diff', '--exit-code'])).toHaveLength(0);
      const revalidated = snapshot('revalidated');
      expectPassingTypeCheck(revalidated);
      expect(
        fs.readFileSync(path.join(revalidated, 'dependency.ts'), 'utf8'),
      ).toBe(fixedDependency);
      expect(git(patchArgs)).toEqual(approvedPatch);
    });
  });

  it('commits only the reviewed hunks while preserving pre-existing staged and unstaged work', () => {
    temporaryDirectory('onekey-index-', (directory) => {
      const padding = '// Separate independent hunks.\n'.repeat(10);
      const baseline = `${importLine}const result: number = 0;\n${padding}export const other = 0;\n`;
      const intended = `${caller}${padding}export const other = 0;\n`;
      const userIndex = intended.replace('other = 0', 'other = 1');
      const userWorktree = userIndex.replace('other = 1', 'other = 2');
      const { worktree, git, gitIn, detached, snapshot } = createIndexFixture(
        directory,
        {
          'caller.ts': baseline,
          'dependency.ts': updatedDependency,
        },
      );
      writeFiles(worktree, {
        'caller.ts': userIndex,
        'unrelated.txt': 'staged\n',
      });
      git(['add', '--', 'caller.ts', 'unrelated.txt']);
      writeFiles(worktree, {
        'caller.ts': userWorktree,
        'unrelated.txt': 'unstaged\n',
        'untracked.txt': 'untracked\n',
      });
      const originalStatus = git(['status', '--porcelain']);
      const originalPatch = git(patchArgs);
      const originalDiff = git(['diff', '--binary']);

      const selection = detached('selection');
      gitIn(selection, ['apply'], originalPatch);
      gitIn(selection, ['add', '-p', '--', 'caller.ts'], 'y\nn\n');
      const selectedPatch = gitIn(selection, patchArgs);
      expect(selectedPatch.toString()).toContain(callLine.trim());
      expect(selectedPatch.toString()).not.toMatch(/unrelated\.txt|other = 1/);
      expect(fs.readFileSync(path.join(selection, 'caller.ts'), 'utf8')).toBe(
        userIndex,
      );

      const validatedSnapshot = snapshot('selected-only', selectedPatch);
      expectPassingTypeCheck(validatedSnapshot);
      const originalSha = git(['rev-parse', 'HEAD']).toString().trim();
      const branch = git(['branch', '--show-current']).toString().trim();
      const ref = `refs/heads/${branch}`;
      const remote = path.join(directory, 'publish.git');
      git(['clone', '--quiet', '--bare', '.', remote]);
      git(['remote', 'add', 'publish', remote]);
      gitIn(validatedSnapshot, [
        'commit',
        '--quiet',
        '-m',
        'Reviewed selection',
      ]);
      expect(
        gitIn(validatedSnapshot, ['show', 'HEAD:caller.ts']).toString(),
      ).toBe(intended);
      expect(
        gitIn(validatedSnapshot, [
          'diff-tree',
          '--no-commit-id',
          '--name-only',
          '-r',
          'HEAD',
        ])
          .toString()
          .trim(),
      ).toBe('caller.ts');
      const expectedSha = gitIn(validatedSnapshot, ['rev-parse', 'HEAD'])
        .toString()
        .trim();
      const { run, pushed } = localReleaseFixture(directory);
      const publish = (cwd, sha) =>
        run('publish-release-branch.sh', cwd, [
          'upstream/app',
          'x',
          'fork/app',
          branch,
          'publish',
          'push',
          sha,
          remote,
        ]);
      expect(publish(worktree, expectedSha).status).not.toBe(0);
      expect(publish(validatedSnapshot, originalSha).status).not.toBe(0);
      expect(pushed()).toHaveLength(0);
      expect(publish(validatedSnapshot, expectedSha).status).toBe(0);
      expect(pushed()).toEqual([`${expectedSha}:${ref}`]);
      expect(git(['ls-remote', '--heads', remote, ref]).toString().trim()).toBe(
        `${expectedSha}\t${ref}`,
      );
      expect(git(['rev-parse', 'HEAD']).toString().trim()).toBe(originalSha);

      // An independent remote update cannot be overwritten by the isolated commit.
      const tree = git(['rev-parse', 'HEAD^{tree}']).toString().trim();
      const diverged = git([
        'commit-tree',
        tree,
        '-p',
        originalSha,
        '-m',
        'Remote divergence',
      ])
        .toString()
        .trim();
      gitIn(remote, ['fetch', '--quiet', worktree, diverged]);
      gitIn(remote, ['update-ref', ref, diverged, expectedSha]);
      expect(publish(validatedSnapshot, expectedSha).status).not.toBe(0);
      expect(git(['ls-remote', '--heads', remote, ref]).toString().trim()).toBe(
        `${diverged}\t${ref}`,
      );
      expect(git(['status', '--porcelain'])).toEqual(originalStatus);
      expect(git(patchArgs)).toEqual(originalPatch);
      expect(git(['diff', '--binary'])).toEqual(originalDiff);
      expect(fs.readFileSync(path.join(worktree, 'caller.ts'), 'utf8')).toBe(
        userWorktree,
      );
      expect(
        fs.readFileSync(path.join(worktree, 'untracked.txt'), 'utf8'),
      ).toBe('untracked\n');
    });
  });
});
