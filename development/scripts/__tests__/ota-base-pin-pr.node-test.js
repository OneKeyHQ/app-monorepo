/* cspell:words oras appstoreconnect */
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const {
  PIN_PR_BASE_BRANCH,
  buildManagedCommitMessagePrefix,
  buildPinPrMetadata,
  getPinPrBranchName,
  getTempStagingBranchName,
  isManagedPinPrBranchName,
  syncPinnedManifestPr,
} = require('../ota-base-pin-pr');

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-pin-pr-test-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function makePinnedRecord(overrides = {}) {
  const digest = overrides.manifestDigest || `sha256:${'a'.repeat(64)}`;
  return {
    schemaVersion: 1,
    appVersion: '6.9.0',
    platform: 'ios',
    registry: 'ghcr.io',
    repository: 'onekeyhq/ota-base-bundle',
    manifestDigest: digest,
    publishedReference: `ghcr.io/onekeyhq/ota-base-bundle@${digest}`,
    metadataSha256: '1'.repeat(64),
    baseBundleSha256: '2'.repeat(64),
    sourceCommit: '3'.repeat(40),
    buildId: 'eas-ios-001',
    buildNumber: '2026122201',
    profile: 'production-store',
    project: '@onekeyhq/onekey-wallet',
    packageSha256: '4'.repeat(64),
    ...overrides,
  };
}

/**
 * Real local Git repository + GitHub REST API simulator enforcing real
 * fast-forward checks, real ref-name validation (`git check-ref-format`),
 * real three-dot compare diffs, and injectable concurrency hooks.
 */
function createRealGitGhSimulator(tmpDir, { hooks = {} } = {}) {
  const repoDir = path.join(tmpDir, 'sim-repo');
  fs.mkdirSync(repoDir, { recursive: true });
  const git = (args, opts = {}) =>
    execFileSync('git', args, {
      cwd: repoDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      ...opts,
    }).trim();

  git(['init', '-b', 'x']);
  git(['config', 'user.name', 'Test Bot']);
  git(['config', 'user.email', 'test-bot@example.com']);
  fs.writeFileSync(path.join(repoDir, 'README.md'), '# test\n', 'utf8');
  git(['add', 'README.md']);
  git(['commit', '-m', 'chore: initial commit']);

  const openPrs = [];
  let nextPrNumber = 100;
  let nextMergedPrNumber = 500;
  const mergedPrsByCommit = new Map();
  const mergedPrsByNumber = new Map();
  const apiLog = [];

  const commitFilesOnBranch = (branch, filesMap, message) => {
    git(['checkout', branch]);
    for (const [relPath, content] of Object.entries(filesMap)) {
      const fullPath = path.join(repoDir, relPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, 'utf8');
      git(['add', relPath]);
    }
    git(['commit', '-m', message]);
    const sha = git(['rev-parse', 'HEAD']);
    git(['checkout', 'x']);
    return sha;
  };

  const recordMergedApprovalPr = (
    commitSha,
    {
      baseRef = 'x',
      author = 'pr-author',
      reviewer = 'reviewer-alice',
      reviewerType = 'User',
      reviewState = 'APPROVED',
      reviewDecision = 'APPROVED',
      onBehalfOfTeams = ['onekeyhq/big-fe-reviewer'],
      files = [],
      headSha = '',
      reviewCommitSha = '',
      mergedAt = '2026-12-22T00:05:00Z',
      submittedAt = '2026-12-22T00:04:00Z',
    } = {},
  ) => {
    const number = (nextMergedPrNumber += 1);
    const resolvedHeadSha =
      headSha ||
      crypto
        .createHash('sha1')
        .update(`squash-pr-head:${commitSha}:${number}`)
        .digest('hex');
    const resolvedReviewCommitSha = reviewCommitSha || resolvedHeadSha;
    const pr = {
      number,
      base: { ref: baseRef, repo: { full_name: 'OneKeyHQ/app-monorepo' } },
      head: { sha: resolvedHeadSha },
      user: { login: author },
      merged_at: mergedAt,
      merge_commit_sha: commitSha,
      files: files.map((filename) => ({ filename, status: 'modified' })),
      reviewDecision,
      reviews: reviewer
        ? [
            {
              state: reviewState,
              submittedAt,
              author: { login: reviewer, __typename: reviewerType },
              commit: { oid: resolvedReviewCommitSha },
              onBehalfOf: {
                nodes: onBehalfOfTeams.map((combinedSlug) => ({
                  combinedSlug,
                })),
              },
            },
          ]
        : [],
    };
    mergedPrsByCommit.set(commitSha.toLowerCase(), pr);
    mergedPrsByNumber.set(number, pr);
    return pr;
  };

  const commitCodeownersOnX = (
    content,
    message = 'chore: add CODEOWNERS',
    { mergedAt = '2026-12-20T00:00:00Z', skipPr = false } = {},
  ) => {
    const sha = commitFilesOnBranch(
      'x',
      { '.github/CODEOWNERS': content },
      message,
    );
    if (!skipPr) {
      recordMergedApprovalPr(sha, {
        baseRef: 'x',
        files: ['.github/CODEOWNERS'],
        mergedAt,
      });
    }
    return sha;
  };

  const commitReviewedApprovalOnX = (
    approvalPath,
    approvalContent,
    message,
    { extraFiles = {}, ...reviewOpts } = {},
  ) => {
    if (!fs.existsSync(path.join(repoDir, '.github/CODEOWNERS'))) {
      commitCodeownersOnX(
        '.github/ota-base-approvals/ @OneKeyHQ/big-fe-reviewer\n',
      );
    }
    const sha = commitFilesOnBranch(
      'x',
      { ...extraFiles, [approvalPath]: approvalContent },
      message,
    );
    recordMergedApprovalPr(sha, {
      baseRef: 'x',
      files: [approvalPath],
      ...reviewOpts,
    });
    return sha;
  };

  const makeGhError = (status, message) => {
    const err = new Error(`gh: ${message} (HTTP ${status})`);
    err.stderr = `gh: ${message} (HTTP ${status})`;
    return err;
  };

  const execFileSyncImpl = (cmd, args, opts = {}) => {
    assert.equal(cmd, 'gh');
    assert.equal(args[0], 'api');
    let method = 'GET';
    let endpoint = '';
    const fieldVars = {};
    for (let i = 1; i < args.length; i += 1) {
      if (args[i] === '--method') {
        method = args[(i += 1)];
      } else if (args[i] === '--jq' || args[i] === '--input') {
        i += 1;
      } else if (args[i] === '-f' || args[i] === '-F') {
        const pair = String(args[(i += 1)] || '');
        const eqIdx = pair.indexOf('=');
        if (eqIdx > 0) {
          fieldVars[pair.slice(0, eqIdx)] = pair.slice(eqIdx + 1);
        }
      } else if (!endpoint) {
        endpoint = args[i];
      }
    }
    const body = opts.input ? JSON.parse(opts.input) : null;
    apiLog.push({ method, endpoint, body });

    if (endpoint === 'graphql') {
      const prNum = Number(fieldVars.number);
      const pr = mergedPrsByNumber.get(prNum);
      if (!pr) {
        return JSON.stringify({ data: { repository: { pullRequest: null } } });
      }
      return JSON.stringify({
        data: {
          repository: {
            pullRequest: {
              reviewDecision: pr.reviewDecision,
              reviews: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: pr.reviews,
              },
            },
          },
        },
      });
    }

    const repoPrefix = 'repos/OneKeyHQ/app-monorepo/';
    assert.ok(
      endpoint.startsWith(repoPrefix),
      `unexpected endpoint: ${endpoint}`,
    );
    const sub = endpoint.slice(repoPrefix.length);

    // GET commits?sha=<sha>&path=<path>
    if (sub.startsWith('commits?') && method === 'GET') {
      const params = new URLSearchParams(sub.slice('commits?'.length));
      const sha = params.get('sha') || 'x';
      const filePath = params.get('path') || '';
      const line = git([
        'log',
        '-n',
        '1',
        '--format=%H|%P',
        sha,
        '--',
        filePath,
      ]);
      if (!line) return JSON.stringify([]);
      const [foundSha, parentsRaw = ''] = line.split('|');
      const parents = parentsRaw
        .split(/\s+/)
        .filter(Boolean)
        .map((parentSha) => ({ sha: parentSha }));
      return JSON.stringify([{ sha: foundSha, parents }]);
    }

    // GET commits/<sha>/pulls
    if (/^commits\/[0-9a-f]{40}\/pulls/i.test(sub) && method === 'GET') {
      const commitSha = sub.slice('commits/'.length, 'commits/'.length + 40);
      const pr = mergedPrsByCommit.get(commitSha.toLowerCase());
      return JSON.stringify(pr ? [pr] : []);
    }

    // GET pulls/<num>/files
    if (/^pulls\/\d+\/files/.test(sub) && method === 'GET') {
      const num = Number(sub.match(/^pulls\/(\d+)\/files/)[1]);
      const pr = mergedPrsByNumber.get(num);
      return JSON.stringify(pr ? pr.files : []);
    }

    // GET pulls/<num>
    if (/^pulls\/\d+$/.test(sub) && method === 'GET') {
      const num = Number(sub.slice('pulls/'.length));
      const openOrClosed = openPrs.find((p) => p.number === num);
      if (openOrClosed) {
        let headSha = '';
        try {
          headSha = git(['rev-parse', `refs/heads/${openOrClosed.head.ref}`]);
        } catch {
          headSha = '';
        }
        return JSON.stringify({
          ...openOrClosed,
          base: { ref: openOrClosed.base },
          head: { ...openOrClosed.head, sha: headSha },
        });
      }
      const mergedPr = mergedPrsByNumber.get(num);
      if (mergedPr) return JSON.stringify(mergedPr);
      throw makeGhError(404, 'Not Found');
    }

    // GET branches/<branch>
    if (sub.startsWith('branches/') && method === 'GET') {
      const branch = decodeURIComponent(sub.slice('branches/'.length));
      try {
        const sha = git(['rev-parse', `refs/heads/${branch}`]);
        return JSON.stringify({
          name: branch,
          protected: true,
          commit: { sha },
        });
      } catch {
        throw makeGhError(404, 'Not Found');
      }
    }

    // GET/PUT contents/<path>
    if (sub.startsWith('contents/')) {
      const [rawPath, query = ''] = sub.split('?');
      const filePath = rawPath.slice('contents/'.length);
      if (method === 'GET') {
        const ref = decodeURIComponent(
          new URLSearchParams(query).get('ref') || 'x',
        );
        try {
          const content = git(['show', `${ref}:${filePath}`]);
          const blobSha = git(['rev-parse', `${ref}:${filePath}`]);
          return JSON.stringify({
            type: 'file',
            path: filePath,
            sha: blobSha,
            encoding: 'base64',
            content: Buffer.from(`${content}\n`, 'utf8')
              .toString('base64')
              .replace(/\n$/, ''),
          });
        } catch {
          throw makeGhError(404, 'Not Found');
        }
      }
      if (method === 'PUT') {
        const decoded = Buffer.from(body.content, 'base64').toString('utf8');
        const sha = commitFilesOnBranch(
          body.branch,
          { [filePath]: decoded },
          body.message,
        );
        return JSON.stringify({ commit: { sha } });
      }
    }

    // GET/PATCH/DELETE git/ref(s)
    if (sub.startsWith('git/ref/heads/')) {
      const branch = decodeURIComponent(sub.slice('git/ref/heads/'.length));
      try {
        const sha = git(['rev-parse', `refs/heads/${branch}`]);
        return JSON.stringify({
          ref: `refs/heads/${branch}`,
          object: { sha },
        });
      } catch {
        throw makeGhError(404, 'Not Found');
      }
    }

    if (sub === 'git/refs' && method === 'POST') {
      const fullRef = String(body.ref || '');
      assert.ok(fullRef.startsWith('refs/heads/'));
      const branch = fullRef.slice('refs/heads/'.length);
      // Enforce REAL git ref-format validation!
      git(['check-ref-format', fullRef]);
      if (hooks.beforeCreateRef) {
        hooks.beforeCreateRef({
          branch,
          sha: body.sha,
          git,
          commitFilesOnBranch,
        });
      }
      let exists = false;
      try {
        git(['rev-parse', fullRef]);
        exists = true;
      } catch {
        exists = false;
      }
      if (exists) {
        throw makeGhError(422, 'Reference already exists');
      }
      git(['branch', branch, body.sha]);
      return JSON.stringify({ ref: fullRef, object: { sha: body.sha } });
    }

    if (sub.startsWith('git/refs/heads/') && method === 'PATCH') {
      const branch = decodeURIComponent(sub.slice('git/refs/heads/'.length));
      if (hooks.beforePatchRef) {
        hooks.beforePatchRef({
          branch,
          sha: body.sha,
          force: body.force,
          git,
          commitFilesOnBranch,
        });
      }
      const currentSha = git(['rev-parse', `refs/heads/${branch}`]);
      if (!body.force) {
        // Real fast-forward check: currentSha MUST be an ancestor of body.sha.
        try {
          git(['merge-base', '--is-ancestor', currentSha, body.sha]);
        } catch {
          throw makeGhError(422, 'Update is not a fast forward');
        }
      }
      git(['update-ref', `refs/heads/${branch}`, body.sha]);
      return JSON.stringify({
        ref: `refs/heads/${branch}`,
        object: { sha: body.sha },
      });
    }

    if (sub.startsWith('git/refs/heads/') && method === 'DELETE') {
      const branch = decodeURIComponent(sub.slice('git/refs/heads/'.length));
      git(['branch', '-D', branch]);
      return '';
    }

    // GET compare/<base>...<head>
    if (sub.startsWith('compare/')) {
      const spec = sub.slice('compare/'.length);
      const [rawBase, rawHead] = spec.split('...');
      const baseRef = decodeURIComponent(rawBase);
      const headRef = decodeURIComponent(rawHead);
      const mergeBase = git(['merge-base', baseRef, headRef]);
      const baseSha = git(['rev-parse', baseRef]);
      const headSha = git(['rev-parse', headRef]);
      const filesRaw = git(['diff', '--name-only', `${mergeBase}..${headSha}`]);
      const files = filesRaw ? filesRaw.split('\n').filter(Boolean) : [];
      const msgsRaw = git(['log', '--format=%s', `${mergeBase}..${headSha}`]);
      const commitMessages = msgsRaw ? msgsRaw.split('\n').filter(Boolean) : [];
      let status = 'diverged';
      if (baseSha === headSha) status = 'identical';
      else if (mergeBase === baseSha) status = 'ahead';
      else if (mergeBase === headSha) status = 'behind';
      return JSON.stringify({
        status,
        total_commits: commitMessages.length,
        merge_base_sha: mergeBase,
        files,
        commitMessages,
      });
    }

    // Pull requests (honoring per_page / page pagination like GitHub REST API)
    if (sub.startsWith('pulls?') && method === 'GET') {
      const params = new URLSearchParams(sub.slice('pulls?'.length));
      const headFilter = params.get('head');
      const baseFilter = params.get('base');
      const perPage = Math.max(
        1,
        Math.min(100, Number(params.get('per_page') || 30)),
      );
      const page = Math.max(1, Number(params.get('page') || 1));
      const matched = openPrs.filter(
        (pr) =>
          pr.state === 'open' &&
          (!headFilter || `OneKeyHQ:${pr.head.ref}` === headFilter) &&
          pr.base === baseFilter,
      );
      const start = (page - 1) * perPage;
      return JSON.stringify(matched.slice(start, start + perPage));
    }
    if (sub === 'pulls' && method === 'POST') {
      const dup = openPrs.find(
        (pr) =>
          pr.state === 'open' &&
          pr.head.ref === body.head &&
          pr.base === body.base,
      );
      if (dup) {
        throw makeGhError(422, 'A pull request already exists');
      }
      const num = (nextPrNumber += 1);
      const pr = {
        number: num,
        state: 'open',
        title: body.title,
        body: body.body,
        head: { ref: body.head, repo: { full_name: 'OneKeyHQ/app-monorepo' } },
        base: body.base,
        html_url: `https://github.com/OneKeyHQ/app-monorepo/pull/${num}`,
      };
      openPrs.push(pr);
      return JSON.stringify(pr);
    }
    if (sub.startsWith('pulls/') && method === 'PATCH') {
      const num = Number(sub.slice('pulls/'.length));
      const pr = openPrs.find((p) => p.number === num);
      assert.ok(pr, `PR #${num} not found`);
      pr.title = body.title ?? pr.title;
      pr.body = body.body ?? pr.body;
      if (body.state !== undefined) {
        pr.state = body.state;
      }
      return JSON.stringify(pr);
    }

    throw new Error(`Unhandled mock gh API call: ${method} ${endpoint}`);
  };

  return {
    repoDir,
    git,
    commitFilesOnBranch,
    commitCodeownersOnX,
    commitReviewedApprovalOnX,
    recordMergedApprovalPr,
    mergedPrsByCommit,
    openPrs,
    apiLog,
    execFileSyncImpl,
  };
}

test('getPinPrBranchName and getTempStagingBranchName pass real git check-ref-format', () => {
  for (const platform of ['ios', 'android', 'desktop']) {
    const head = getPinPrBranchName({ appVersion: '6.9.0', platform });
    const tmp = getTempStagingBranchName({
      appVersion: '6.9.0',
      platform,
      suffix: 'abcd1234ef56',
    });
    assert.doesNotMatch(tmp, /\/\./, 'no path segment may start with a dot');
    execFileSync('git', ['check-ref-format', `refs/heads/${head}`]);
    execFileSync('git', ['check-ref-format', `refs/heads/${tmp}`]);
  }
});

test('syncPinnedManifestPr: create -> idempotent retry -> same-version fast-forward update -> already_pinned_on_base (zero force push)', () =>
  withTempDir((tmpDir) => {
    const sim = createRealGitGhSimulator(tmpDir);
    const recordV1 = makePinnedRecord({
      manifestDigest: `sha256:${'a'.repeat(64)}`,
      buildId: 'eas-ios-001',
    });

    // 1. First run creates branch + PR with strictly 1 file and cleans up tmp staging branch.
    const r1 = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordV1,
      workflowRunUrl: 'https://github.com/OneKeyHQ/app-monorepo/actions/runs/1',
      triggerSource: 'push',
      randomSuffix: '112233445566',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(r1.status, 'pr_created');
    assert.equal(r1.baseBranch, PIN_PR_BASE_BRANCH);
    assert.equal(r1.headBranch, 'ota-base-manifest/v6.9.0-ios');
    assert.equal(r1.prNumber, 101);
    assert.equal(
      sim.git(['branch', '--list', 'ota-base-manifest/tmp-*']),
      '',
      'temporary staging branch must be deleted',
    );
    assert.equal(
      sim.git(['diff', '--name-only', 'x..ota-base-manifest/v6.9.0-ios']),
      '.github/ota-base-manifests/v6.9.0-ios.json',
    );

    // 2. Duplicate retry while PR is open does NOT push a new commit or call PATCH ref.
    const logLenBeforeRetry = sim.apiLog.length;
    const r2 = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordV1,
      workflowRunUrl: 'https://github.com/OneKeyHQ/app-monorepo/actions/runs/1',
      triggerSource: 'push',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(r2.status, 'pr_already_up_to_date');
    assert.equal(r2.prNumber, 101);
    const retryCalls = sim.apiLog.slice(logLenBeforeRetry);
    assert.equal(
      retryCalls.some(
        (c) =>
          c.method === 'PUT' || c.method === 'PATCH' || c.method === 'POST',
      ),
      false,
      'idempotent retry must not mutate refs or PR when unchanged',
    );

    // 3. Same-version re-issue (new buildId + digest) updates open PR via strict fast-forward (force: false).
    const recordV2 = makePinnedRecord({
      manifestDigest: `sha256:${'b'.repeat(64)}`,
      buildId: 'eas-ios-002',
    });
    const r3 = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordV2,
      workflowRunUrl: 'https://github.com/OneKeyHQ/app-monorepo/actions/runs/2',
      triggerSource: 'push',
      randomSuffix: 'aabbccddeeff',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(r3.status, 'pr_updated');
    assert.equal(r3.prNumber, 101);
    assert.equal(
      sim.git(['diff', '--name-only', 'x..ota-base-manifest/v6.9.0-ios']),
      '.github/ota-base-manifests/v6.9.0-ios.json',
    );
    const patchCalls = sim.apiLog.filter(
      (c) => c.method === 'PATCH' && c.endpoint.includes('git/refs/heads/'),
    );
    assert.equal(patchCalls.length, 1);
    assert.equal(patchCalls[0].body.force, false);

    // 4. Once merged onto x, re-running returns already_pinned_on_base with zero writes.
    sim.commitFilesOnBranch(
      'x',
      {
        '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(recordV2, null, 2)}\n`,
      },
      'Merge PR #101',
    );
    sim.openPrs[0].state = 'closed';
    const r4 = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordV2,
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(r4.status, 'already_pinned_on_base');
    assert.equal(r4.prNumber, null);
  }));

test('syncPinnedManifestPr preserves concurrent commits on TOCTOU race between compare and PATCH ref', () =>
  withTempDir((tmpDir) => {
    let injectedRaceCommit = '';
    const sim = createRealGitGhSimulator(tmpDir, {
      hooks: {
        beforePatchRef: ({ branch, commitFilesOnBranch }) => {
          // Simulate another commit adding an unrelated file AFTER compare and BEFORE PATCH!
          injectedRaceCommit = commitFilesOnBranch(
            branch,
            { 'notes/manual-extra.txt': 'important human work\n' },
            'chore: human commit landed mid-flight',
          );
        },
      },
    });

    // Seed initial automated PR branch
    const recordV1 = makePinnedRecord({
      manifestDigest: `sha256:${'a'.repeat(64)}`,
      buildId: 'eas-ios-001',
    });
    const r1 = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordV1,
      randomSuffix: '1234567890ab',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(r1.status, 'pr_created');

    // Attempt same-version re-issue while race hook injects a commit before PATCH.
    const recordV2 = makePinnedRecord({
      manifestDigest: `sha256:${'c'.repeat(64)}`,
      buildId: 'eas-ios-002',
    });
    assert.throws(
      () =>
        syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: recordV2,
          randomSuffix: 'fedcba098765',
          execFileSyncImpl: sim.execFileSyncImpl,
        }),
      /Refusing non-fast-forward update.*preserved untouched/,
    );

    // Concurrent commit and its file MUST still be intact on the branch, and tmp branch cleaned up!
    assert.ok(injectedRaceCommit);
    assert.equal(
      sim.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
      injectedRaceCommit,
    );
    assert.equal(
      sim.git(['show', 'ota-base-manifest/v6.9.0-ios:notes/manual-extra.txt']),
      'important human work',
    );
    assert.equal(sim.git(['branch', '--list', 'ota-base-manifest/tmp-*']), '');
  }));

test('syncPinnedManifestPr refuses to overwrite non-automated/multi-file branch or concurrently created branch, and rejects non-x base', () =>
  withTempDir((tmpDir) => {
    // 1. Pre-existing branch with unrelated file is preserved untouched
    const sim1 = createRealGitGhSimulator(tmpDir);
    sim1.git(['branch', 'ota-base-manifest/v6.9.0-desktop', 'x']);
    const manualSha = sim1.commitFilesOnBranch(
      'ota-base-manifest/v6.9.0-desktop',
      { 'unrelated.txt': 'keep me\n' },
      'feat: unrelated manual branch',
    );
    const desktopRecord = makePinnedRecord({
      platform: 'desktop',
      buildId: 'gh-run-555',
      profile: 'desktop-release',
    });
    assert.throws(
      () =>
        syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: desktopRecord,
          execFileSyncImpl: sim1.execFileSyncImpl,
        }),
      /non-automated or out-of-scope changes/,
    );
    assert.equal(
      sim1.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-desktop']),
      manualSha,
    );

    // 2. Concurrent branch creation race during POST /git/refs fails closed without force-overwriting
    const tmpDir2 = path.join(tmpDir, 'race-create');
    let racedSha = '';
    const sim2 = createRealGitGhSimulator(tmpDir2, {
      hooks: {
        beforeCreateRef: ({ branch, git, commitFilesOnBranch }) => {
          if (branch === 'ota-base-manifest/v6.9.0-android') {
            git(['branch', branch, 'x']);
            racedSha = commitFilesOnBranch(
              branch,
              { 'concurrent.txt': 'raced\n' },
              `${buildManagedCommitMessagePrefix({ appVersion: '6.9.0', platform: 'android' })} (other)`,
            );
          }
        },
      },
    });
    const androidRecord = makePinnedRecord({
      platform: 'android',
      buildId: 'eas-android-001',
    });
    assert.throws(
      () =>
        syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: androidRecord,
          randomSuffix: 'abcdef012345',
          execFileSyncImpl: sim2.execFileSyncImpl,
        }),
      /Concurrent branch creation detected/,
    );
    assert.equal(
      sim2.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-android']),
      racedSha,
    );

    // 3. Refuses non-x baseBranch
    assert.throws(
      () =>
        syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: androidRecord,
          baseBranch: 'release/6.9.0',
          execFileSyncImpl: () => {
            throw new Error('must not call gh');
          },
        }),
      /only protected base branch "x" is allowed/,
    );
  }));

test('A -> B -> rerun A: stale rerun detects superseded or deleted approval on live branch and leaves B pin PR untouched', () =>
  withTempDir((tmpDir) => {
    const sim = createRealGitGhSimulator(tmpDir);
    const approvalPath = '.github/ota-base-approvals/v6.9.0-ios.json';
    const sourceCommit = sim.git(['rev-parse', 'x']);
    const recordA = makePinnedRecord({
      manifestDigest: `sha256:${'a'.repeat(64)}`,
      buildId: 'eas-ios-A',
      sourceCommit,
      packageSha256: '4'.repeat(64),
    });
    const recordB = makePinnedRecord({
      manifestDigest: `sha256:${'b'.repeat(64)}`,
      buildId: 'eas-ios-B',
      sourceCommit,
      packageSha256: '5'.repeat(64),
    });

    // 1. Approval A lands on x -> Run A creates PR #101 with A.
    sim.commitReviewedApprovalOnX(
      approvalPath,
      JSON.stringify({
        schemaVersion: 1,
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: 'eas-ios-A',
        project: '@onekeyhq/onekey-wallet',
        sourceCommit: recordA.sourceCommit,
        packageSha256: recordA.packageSha256,
        approvedBy: '@reviewer-alice',
        approvedAt: '2026-12-22T00:00:00Z',
        storeReleaseRef: 'appstoreconnect://releases/6.9.0-A',
      }),
      'chore: approve ios 6.9.0 build A',
    );
    const runA = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordA,
      approvalRef: 'refs/heads/x',
      approvalRecordPath: approvalPath,
      randomSuffix: '111111111111',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(runA.status, 'pr_created');
    assert.equal(runA.prNumber, 101);

    // 2. Approval B replaces A on x -> Run B updates PR #101 to B.
    sim.commitReviewedApprovalOnX(
      approvalPath,
      JSON.stringify({
        schemaVersion: 1,
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: 'eas-ios-B',
        project: '@onekeyhq/onekey-wallet',
        sourceCommit: recordB.sourceCommit,
        packageSha256: recordB.packageSha256,
        approvedBy: '@reviewer-alice',
        approvedAt: '2026-12-22T01:00:00Z',
        storeReleaseRef: 'appstoreconnect://releases/6.9.0-B',
      }),
      'chore: supersede ios 6.9.0 approval with build B',
    );
    const runB = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordB,
      approvalRef: 'refs/heads/x',
      approvalRecordPath: approvalPath,
      randomSuffix: '222222222222',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(runB.status, 'pr_updated');
    const branchShaAtB = sim.git([
      'rev-parse',
      'refs/heads/ota-base-manifest/v6.9.0-ios',
    ]);

    // 3. Re-running stale Run A MUST skip as superseded and leave B's branch & PR untouched!
    const logBeforeRerunA = sim.apiLog.length;
    const rerunA = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordA,
      approvalRef: 'refs/heads/x',
      approvalRecordPath: approvalPath,
      randomSuffix: '333333333333',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(rerunA.status, 'skipped_superseded');
    assert.equal(rerunA.superseded, true);
    assert.match(rerunA.reason, /superseded.*eas-ios-A -> eas-ios-B/);
    assert.equal(
      sim.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
      branchShaAtB,
      'stale rerun A must never revert branch from B back to A',
    );
    const pinnedOnBranch = JSON.parse(
      sim.git([
        'show',
        'ota-base-manifest/v6.9.0-ios:.github/ota-base-manifests/v6.9.0-ios.json',
      ]),
    );
    assert.equal(pinnedOnBranch.buildId, 'eas-ios-B');
    assert.equal(pinnedOnBranch.manifestDigest, recordB.manifestDigest);
    assert.equal(
      sim.apiLog
        .slice(logBeforeRerunA)
        .some((c) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.method)),
      false,
      'superseded rerun must perform zero write API calls',
    );

    // 4. Deleting approval file on x causes rerun B to skip cleanly as deleted/superseded.
    sim.git(['checkout', 'x']);
    fs.rmSync(path.join(sim.repoDir, approvalPath));
    sim.git(['add', approvalPath]);
    sim.git(['commit', '-m', 'chore: revoke approval']);
    const rerunAfterDelete = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordB,
      approvalRef: 'refs/heads/x',
      approvalRecordPath: approvalPath,
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(rerunAfterDelete.status, 'skipped_superseded');
    assert.equal(rerunAfterDelete.superseded, true);
    assert.equal(rerunAfterDelete.deleted, true);
  }));

test('syncPinnedManifestPr emits diagnostic warning to stderr if temporary staging ref cleanup fails', () =>
  withTempDir((tmpDir) => {
    const sim = createRealGitGhSimulator(tmpDir);
    const warnings = [];
    const origWarn = console.warn;
    console.warn = (...args) => {
      warnings.push(args.join(' '));
    };
    try {
      const record = makePinnedRecord({
        manifestDigest: `sha256:${'d'.repeat(64)}`,
        buildId: 'eas-ios-cleanup-warn',
      });
      const res = syncPinnedManifestPr({
        repo: 'OneKeyHQ/app-monorepo',
        pinnedRecord: record,
        randomSuffix: 'deadbeef1234',
        execFileSyncImpl: (cmd, args, opts) => {
          if (args.includes('DELETE')) {
            const err = new Error('gh: Internal Server Error (HTTP 500)');
            err.stderr = 'gh: Internal Server Error (HTTP 500)';
            throw err;
          }
          return sim.execFileSyncImpl(cmd, args, opts);
        },
      });
      assert.equal(res.status, 'pr_created');
      assert.equal(warnings.length, 1);
      assert.match(
        warnings[0],
        /failed to delete temporary staging ref "ota-base-manifest\/tmp-v6\.9\.0-ios-deadbeef1234".*HTTP 500/,
      );
    } finally {
      console.warn = origWarn;
    }
  }));

test('replacement pin after squash-merge with retained branch creates conflict-free branch from current x and reuses open replacement PR without duplicates', () =>
  withTempDir((tmpDir) => {
    const sim = createRealGitGhSimulator(tmpDir);
    const recordA = makePinnedRecord({
      manifestDigest: `sha256:${'a'.repeat(64)}`,
      buildId: 'eas-ios-squash-A',
    });

    // 1. First pin A opens PR #101 on ota-base-manifest/v6.9.0-ios.
    const rA = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordA,
      randomSuffix: '111111111111',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(rA.status, 'pr_created');
    assert.equal(rA.prNumber, 101);
    const retainedShaA = sim.git([
      'rev-parse',
      'refs/heads/ota-base-manifest/v6.9.0-ios',
    ]);

    // 2. Simulate GitHub squash-merge of PR #101 onto x while RETAINING branch ota-base-manifest/v6.9.0-ios.
    sim.commitFilesOnBranch(
      'x',
      {
        '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(recordA, null, 2)}\n`,
      },
      'chore(ota): pin ios v6.9.0 base manifest (#101)',
    );
    sim.openPrs[0].state = 'closed';

    // 3. Replacement build B arrives -> must NOT parent on retained diverged branch (would cause add/add conflict).
    //    Must branch cleanly from current x onto ota-base-manifest/v6.9.0-ios-bbbbbbbb and merge conflict-free!
    const recordB = makePinnedRecord({
      manifestDigest: `sha256:${'b'.repeat(64)}`,
      buildId: 'eas-ios-squash-B',
    });
    const rB = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordB,
      randomSuffix: '222222222222',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(rB.status, 'pr_created');
    assert.equal(rB.prNumber, 102);
    assert.equal(rB.headBranch, 'ota-base-manifest/v6.9.0-ios-bbbbbbbb');
    // Retained original branch is preserved untouched.
    assert.equal(
      sim.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
      retainedShaA,
    );
    // Verify with REAL git merge that merging replacement PR #102 into x has ZERO merge conflicts!
    sim.git(['checkout', 'x']);
    sim.git([
      'merge',
      '--no-commit',
      '--no-ff',
      'ota-base-manifest/v6.9.0-ios-bbbbbbbb',
    ]);
    sim.git(['merge', '--abort']);

    // 4. Retrying B while PR #102 is open reuses PR #102 (no duplicate PR!).
    const rBRetry = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordB,
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(rBRetry.status, 'pr_already_up_to_date');
    assert.equal(rBRetry.prNumber, 102);

    // 5. Re-issue C while PR #102 is open fast-forward updates PR #102 in place (still only 1 open PR!).
    const recordC = makePinnedRecord({
      manifestDigest: `sha256:${'c'.repeat(64)}`,
      buildId: 'eas-ios-squash-C',
    });
    const rC = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordC,
      randomSuffix: '333333333333',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(rC.status, 'pr_updated');
    assert.equal(rC.prNumber, 102);
    assert.equal(sim.openPrs.filter((p) => p.state === 'open').length, 1);
  }));

test('isManagedPinPrBranchName accepts only exact default branch or lowercase -8hex suffix', () => {
  const base = 'ota-base-manifest/v6.9.0-ios';
  assert.equal(isManagedPinPrBranchName(base, base), true);
  assert.equal(isManagedPinPrBranchName(`${base}-0123abcd`, base), true);
  assert.equal(isManagedPinPrBranchName(`${base}-ffffffff`, base), true);

  assert.equal(isManagedPinPrBranchName(`${base}-custom`, base), false);
  assert.equal(isManagedPinPrBranchName(`${base}-1234567`, base), false);
  assert.equal(isManagedPinPrBranchName(`${base}-123456789`, base), false);
  assert.equal(isManagedPinPrBranchName(`${base}-0123ABCD`, base), false);
  assert.equal(isManagedPinPrBranchName(`${base}-0123456z`, base), false);
  assert.equal(isManagedPinPrBranchName(`${base}-0123abcd-extra`, base), false);
  assert.equal(
    isManagedPinPrBranchName('ota-base-manifest/v6.9.0-android', base),
    false,
  );
  assert.equal(isManagedPinPrBranchName('', base), false);
});

test('syncPinnedManifestPr paginates open PRs beyond 100, ignores non-8hex/fork decoys, and reuses page-2 replacement PR without duplicates', () =>
  withTempDir((tmpDir) => {
    const sim = createRealGitGhSimulator(tmpDir);
    const recordA = makePinnedRecord({
      manifestDigest: `sha256:${'a'.repeat(64)}`,
      buildId: 'eas-ios-page-A',
    });

    // 1. Pin A opens PR #101 -> squash-merged onto x retaining branch.
    const rA = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordA,
      randomSuffix: '111111111111',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(rA.prNumber, 101);
    sim.commitFilesOnBranch(
      'x',
      {
        '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(recordA, null, 2)}\n`,
      },
      'chore(ota): pin ios v6.9.0 base manifest (#101)',
    );
    sim.openPrs[0].state = 'closed';

    // 2. Replacement B opens PR #102 on ota-base-manifest/v6.9.0-ios-bbbbbbbb.
    const recordB = makePinnedRecord({
      manifestDigest: `sha256:${'b'.repeat(64)}`,
      buildId: 'eas-ios-page-B',
    });
    const rB = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordB,
      randomSuffix: '222222222222',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(rB.status, 'pr_created');
    assert.equal(rB.prNumber, 102);
    assert.equal(rB.headBranch, 'ota-base-manifest/v6.9.0-ios-bbbbbbbb');

    // 3. Inject 100 unrelated/decoy open PRs ahead of #102 (filling page 1 completely)
    //    and 150 more after #102 (pushing into pages 2 and 3), so #102 sits on page 2.
    const makeOtherPr = (num, ref, repoFullName = 'OneKeyHQ/app-monorepo') => ({
      number: num,
      state: 'open',
      title: `unrelated PR #${num}`,
      body: '',
      head: {
        ref,
        repo: repoFullName === null ? null : { full_name: repoFullName },
      },
      base: 'x',
      html_url: `https://github.com/OneKeyHQ/app-monorepo/pull/${num}`,
    });
    const page1Decoys = [
      makeOtherPr(1001, 'ota-base-manifest/v6.9.0-ios-manual-test'),
      makeOtherPr(1002, 'ota-base-manifest/v6.9.0-ios-1234567'),
      makeOtherPr(1003, 'ota-base-manifest/v6.9.0-ios-123456789'),
      makeOtherPr(1004, 'ota-base-manifest/v6.9.0-ios-BBBBBBBB'),
      makeOtherPr(
        1005,
        'ota-base-manifest/v6.9.0-ios',
        'external-fork/app-monorepo',
      ),
      makeOtherPr(
        1006,
        'ota-base-manifest/v6.9.0-ios-bbbbbbbb',
        'external-fork/app-monorepo',
      ),
      makeOtherPr(1007, 'ota-base-manifest/v6.9.0-ios', null),
    ];
    for (let i = page1Decoys.length; i < 100; i += 1) {
      page1Decoys.push(makeOtherPr(2000 + i, `feat/other-pr-${i}`));
    }
    const trailingOtherPrs = [];
    for (let i = 0; i < 120; i += 1) {
      trailingOtherPrs.push(makeOtherPr(3000 + i, `feat/trailing-pr-${i}`));
    }
    const pr102 = sim.openPrs.find((p) => p.number === 102);
    sim.openPrs.splice(
      0,
      sim.openPrs.length,
      ...page1Decoys,
      pr102,
      ...trailingOtherPrs,
    );

    // 4. Retry B: MUST scan all pages (1 -> 2 -> 3), ignore all decoys,
    //    and return pr_already_up_to_date for PR #102 with zero writes.
    const logBeforeRetryB = sim.apiLog.length;
    const rBRetry = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordB,
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(rBRetry.status, 'pr_already_up_to_date');
    assert.equal(rBRetry.prNumber, 102);
    assert.equal(rBRetry.headBranch, 'ota-base-manifest/v6.9.0-ios-bbbbbbbb');
    const retryCalls = sim.apiLog.slice(logBeforeRetryB);
    const retryPullPages = retryCalls
      .filter((c) => c.method === 'GET' && c.endpoint.includes('/pulls?'))
      .map((c) => new URLSearchParams(c.endpoint.split('?')[1]).get('page'));
    assert.deepEqual(
      retryPullPages,
      ['1', '2', '3'],
      'must collect matching PRs across all pages so split-page obsolete PRs are not missed',
    );
    assert.equal(
      retryCalls.some((c) =>
        ['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.method),
      ),
      false,
      'retry B must perform zero write API calls',
    );

    // 4b. Split-page recovery (5016258215) + replacement PR recheck after remote approval read (5016509771):
    //     Verify that if a maintainer closes replacement PR #102 DURING the remote approval read
    //     inside closeManagedPr (leaving its branch intact), closure of obsolete PR #101 aborts.
    const splitApprovalPath = '.github/ota-base-approvals/v6.9.0-ios.json';
    const splitSourceCommit = sim.git(['rev-parse', 'x']);
    const recordBApproved = makePinnedRecord({
      manifestDigest: recordB.manifestDigest,
      buildId: recordB.buildId,
      sourceCommit: splitSourceCommit,
    });
    // Sync PR #102's branch manifest to recordBApproved so it stays ready without branch mutation.
    sim.commitFilesOnBranch(
      'ota-base-manifest/v6.9.0-ios-bbbbbbbb',
      {
        '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(recordBApproved, null, 2)}\n`,
      },
      'chore(ota): pin ios v6.9.0 base manifest (refresh sourceCommit)',
    );
    sim.commitReviewedApprovalOnX(
      splitApprovalPath,
      JSON.stringify({
        schemaVersion: 1,
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: recordBApproved.buildId,
        project: '@onekeyhq/onekey-wallet',
        sourceCommit: recordBApproved.sourceCommit,
        packageSha256: recordBApproved.packageSha256,
        approvedBy: '@reviewer-alice',
        approvedAt: '2026-12-22T00:00:00Z',
        storeReleaseRef: `appstoreconnect://releases/${recordBApproved.buildId}`,
      }),
      'chore: approve B for split-page closure check',
    );
    const pr102Meta = buildPinPrMetadata({
      pinnedRecord: recordBApproved,
      recordPath: '.github/ota-base-manifests/v6.9.0-ios.json',
      approvalRef: 'refs/heads/x',
    });
    pr102.title = pr102Meta.title;
    pr102.body = pr102Meta.body;
    const pr101 = makeOtherPr(101, 'ota-base-manifest/v6.9.0-ios');
    pr101.body = pr102.body;
    sim.openPrs.splice(
      0,
      sim.openPrs.length,
      pr102,
      ...page1Decoys.slice(0, 99),
      pr101,
    );
    let seenCompareInSplit = false;
    let closedReplacementMidFlight = false;
    assert.throws(
      () =>
        syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: recordBApproved,
          approvalRef: 'refs/heads/x',
          approvalRecordPath: splitApprovalPath,
          execFileSyncImpl: (cmd, args, opts) => {
            const res = sim.execFileSyncImpl(cmd, args, opts);
            const methodIdx = args.indexOf('--method');
            const method = methodIdx >= 0 ? args[methodIdx + 1] : 'GET';
            const endpoint = String(
              args.find((a) => a.startsWith('repos/')) || '',
            );
            if (endpoint.includes('/compare/x...')) seenCompareInSplit = true;
            if (
              !closedReplacementMidFlight &&
              seenCompareInSplit &&
              method === 'GET' &&
              endpoint.includes(`/contents/${splitApprovalPath}`)
            ) {
              closedReplacementMidFlight = true;
              pr102.state = 'closed';
            }
            return res;
          },
        }),
      /Replacement PR #102 \(before obsolete PR #101 closure\) changed or closed before automated closure/,
    );
    assert.equal(closedReplacementMidFlight, true);
    assert.equal(pr101.state, 'open');
    pr102.state = 'open';

    //     With #102 still open on page 1 and #101 on page 2, retry keeps #102 and closes #101.
    const splitRecovery = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordBApproved,
      approvalRef: 'refs/heads/x',
      approvalRecordPath: splitApprovalPath,
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(splitRecovery.status, 'pr_already_up_to_date');
    assert.equal(splitRecovery.prNumber, 102);
    assert.deepEqual(splitRecovery.closedSupersededPrNumbers, [101]);
    assert.equal(pr101.state, 'closed');
    assert.equal(pr102.state, 'open');
    // Restore page-2 layout for Step 5.
    sim.openPrs.splice(
      0,
      sim.openPrs.length,
      ...page1Decoys,
      pr102,
      ...trailingOtherPrs,
    );

    // 5. Re-issue C: MUST find PR #102 on page 2 and fast-forward update it in place (NO PR #103!).
    const recordC = makePinnedRecord({
      manifestDigest: `sha256:${'c'.repeat(64)}`,
      buildId: 'eas-ios-page-C',
    });
    const rC = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordC,
      randomSuffix: '333333333333',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(rC.status, 'pr_updated');
    assert.equal(rC.prNumber, 102);
    assert.equal(rC.headBranch, 'ota-base-manifest/v6.9.0-ios-bbbbbbbb');
    const managedOpenPrs = sim.openPrs.filter(
      (p) =>
        p.state === 'open' &&
        p.head?.repo?.full_name === 'OneKeyHQ/app-monorepo' &&
        isManagedPinPrBranchName(p.head?.ref, 'ota-base-manifest/v6.9.0-ios'),
    );
    assert.deepEqual(
      managedOpenPrs.map((p) => p.number),
      [102],
      'must keep only #102 open without creating duplicate #103',
    );

    // 6. Paginating to the end when no managed PR exists (123 unrelated/decoy PRs across 2 pages)
    //    must stop cleanly after page 2 and create a fresh PR for another target.
    sim.openPrs.splice(
      0,
      sim.openPrs.length,
      ...page1Decoys,
      ...trailingOtherPrs.slice(0, 23),
    );
    const logBeforeAndroid = sim.apiLog.length;
    const androidRecord = makePinnedRecord({
      platform: 'android',
      manifestDigest: `sha256:${'d'.repeat(64)}`,
      buildId: 'eas-android-page-1',
    });
    const rAndroid = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: androidRecord,
      randomSuffix: '444444444444',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(rAndroid.status, 'pr_created');
    assert.equal(rAndroid.headBranch, 'ota-base-manifest/v6.9.0-android');
    const androidPullPages = sim.apiLog
      .slice(logBeforeAndroid)
      .filter((c) => c.method === 'GET' && c.endpoint.includes('/pulls?'))
      .map((c) => new URLSearchParams(c.endpoint.split('?')[1]).get('page'));
    assert.deepEqual(
      androidPullPages,
      ['1', '2'],
      '123 open PRs (100 + 23) must scan page 1 and page 2 then stop',
    );
  }));

test('syncPinnedManifestPr retry reuses a ready branch ahead of x when x already holds an older pin and PR creation failed previously', () =>
  withTempDir((tmpDir) => {
    const sim = createRealGitGhSimulator(tmpDir);
    const recordA = makePinnedRecord({
      manifestDigest: `sha256:${'a'.repeat(64)}`,
      buildId: 'eas-ios-older-A',
    });
    const recordB = makePinnedRecord({
      manifestDigest: `sha256:${'b'.repeat(64)}`,
      buildId: 'eas-ios-ready-B',
    });

    // 1. x already holds older pin A (no open PR, no branch yet).
    sim.commitFilesOnBranch(
      'x',
      {
        '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(recordA, null, 2)}\n`,
      },
      'chore(ota): pin ios v6.9.0 base manifest A',
    );

    // 2. First attempt for B creates branch ota-base-manifest/v6.9.0-ios ahead of x,
    //    then fails transiently on POST /pulls.
    let failFirstCreatePr = true;
    const execWithTransientPrFailure = (cmd, args, opts) => {
      if (
        failFirstCreatePr &&
        args.includes('POST') &&
        args.includes('repos/OneKeyHQ/app-monorepo/pulls')
      ) {
        failFirstCreatePr = false;
        const err = new Error('gh: Service Unavailable (HTTP 503)');
        err.stderr = 'gh: Service Unavailable (HTTP 503)';
        throw err;
      }
      return sim.execFileSyncImpl(cmd, args, opts);
    };
    assert.throws(
      () =>
        syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: recordB,
          randomSuffix: '111111111111',
          execFileSyncImpl: execWithTransientPrFailure,
        }),
      /HTTP 503/,
    );
    const readySha = sim.git([
      'rev-parse',
      'refs/heads/ota-base-manifest/v6.9.0-ios',
    ]);
    assert.equal(
      sim.openPrs.filter((p) => p.state === 'open').length,
      0,
      'PR was not opened on first attempt',
    );

    // 3. Retry MUST reuse the ready branch ahead of x without pushing an empty-diff commit!
    const retryRes = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordB,
      randomSuffix: '222222222222',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(retryRes.status, 'pr_created');
    assert.equal(retryRes.prNumber, 101);
    assert.equal(retryRes.commitSha, readySha);
    assert.equal(
      sim.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
      readySha,
      'retry must reuse existing ready commit without mutating branch',
    );
  }));

test('syncPinnedManifestPr prevents older release branch approvals from reverting a newer pin PR and blocks conflicting cross-ref updates', () =>
  withTempDir((tmpDir) => {
    const sim = createRealGitGhSimulator(tmpDir);
    const approvalPath = '.github/ota-base-approvals/v6.9.0-ios.json';
    const sourceCommit = sim.git(['rev-parse', 'x']);
    const recordA = makePinnedRecord({
      manifestDigest: `sha256:${'a'.repeat(64)}`,
      buildId: 'eas-ios-branch-A',
      sourceCommit,
      packageSha256: '4'.repeat(64),
    });
    const recordB = makePinnedRecord({
      manifestDigest: `sha256:${'b'.repeat(64)}`,
      buildId: 'eas-ios-branch-B',
      sourceCommit,
      packageSha256: '5'.repeat(64),
    });
    const makeApproval = (record) =>
      JSON.stringify({
        schemaVersion: 1,
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: record.buildId,
        project: '@onekeyhq/onekey-wallet',
        sourceCommit: record.sourceCommit,
        packageSha256: record.packageSha256,
        approvedBy: '@reviewer-alice',
        approvedAt: '2026-12-22T00:00:00Z',
        storeReleaseRef: `appstoreconnect://releases/${record.buildId}`,
      });

    // Scenario 1: release/6.9.0 approves A while x approves B -> x opens PR #101 for B.
    // Rerunning release/6.9.0 for A MUST skip as superseded by canonical x and leave PR #101 at B!
    sim.git(['branch', 'release/6.9.0', 'x']);
    sim.commitFilesOnBranch(
      'release/6.9.0',
      { [approvalPath]: makeApproval(recordA) },
      'chore: approve A on release/6.9.0',
    );
    sim.commitReviewedApprovalOnX(
      approvalPath,
      makeApproval(recordB),
      'chore: approve B on x',
    );
    const prFromX = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordB,
      approvalRef: 'refs/heads/x',
      approvalRecordPath: approvalPath,
      randomSuffix: '111111111111',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(prFromX.status, 'pr_created');
    assert.equal(prFromX.prNumber, 101);
    assert.match(sim.openPrs[0].body, /\| Approval Ref \| `refs\/heads\/x` \|/);
    const shaAtB = sim.git([
      'rev-parse',
      'refs/heads/ota-base-manifest/v6.9.0-ios',
    ]);

    const logBeforeStaleRelease = sim.apiLog.length;
    const staleReleaseRerun = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordA,
      approvalRef: 'refs/heads/release/6.9.0',
      approvalRecordPath: approvalPath,
      randomSuffix: '222222222222',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(staleReleaseRerun.status, 'skipped_superseded');
    assert.equal(staleReleaseRerun.superseded, true);
    assert.equal(staleReleaseRerun.conflictBranch, 'x');
    assert.equal(
      sim.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
      shaAtB,
      'stale release/6.9.0 rerun must never revert PR #101 from B back to A',
    );
    assert.equal(
      sim.apiLog
        .slice(logBeforeStaleRelease)
        .some((c) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.method)),
      false,
    );

    // Scenario 2: PR bound to release/6.9.0 (approving B, no approval file on x yet).
    // Another release branch release/6.9.0-rc approving A MUST fail closed with cross-ref conflict!
    const tmpDir2 = path.join(tmpDir, 'cross-release');
    const sim2 = createRealGitGhSimulator(tmpDir2);
    sim2.git(['branch', 'release/6.9.0', 'x']);
    sim2.git(['branch', 'release/6.9.0-rc', 'x']);
    sim2.commitFilesOnBranch(
      'release/6.9.0',
      { [approvalPath]: makeApproval(recordB) },
      'chore: approve B on release/6.9.0',
    );
    sim2.commitFilesOnBranch(
      'release/6.9.0-rc',
      { [approvalPath]: makeApproval(recordA) },
      'chore: approve A on release/6.9.0-rc',
    );
    const prFromRelease = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordB,
      approvalRef: 'refs/heads/release/6.9.0',
      approvalRecordPath: approvalPath,
      randomSuffix: '333333333333',
      execFileSyncImpl: sim2.execFileSyncImpl,
    });
    assert.equal(prFromRelease.status, 'pr_created');
    assert.equal(prFromRelease.prNumber, 101);
    const shaReleaseB = sim2.git([
      'rev-parse',
      'refs/heads/ota-base-manifest/v6.9.0-ios',
    ]);

    assert.throws(
      () =>
        syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: recordA,
          approvalRef: 'refs/heads/release/6.9.0-rc',
          approvalRecordPath: approvalPath,
          randomSuffix: '444444444444',
          execFileSyncImpl: sim2.execFileSyncImpl,
        }),
      /Conflicting active approvals across refs.*PR #101.*refs\/heads\/release\/6\.9\.0/,
    );
    assert.equal(
      sim2.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
      shaReleaseB,
      'conflicting release/6.9.0-rc must leave release/6.9.0 PR untouched',
    );
  }));

test('syncPinnedManifestPr reconciles open replacement PR when approval reverts back to already-pinned build on x', () =>
  withTempDir((tmpDir) => {
    const sim = createRealGitGhSimulator(tmpDir);
    const approvalPath = '.github/ota-base-approvals/v6.9.0-ios.json';
    const sourceCommit = sim.git(['rev-parse', 'x']);
    const recordA = makePinnedRecord({
      manifestDigest: `sha256:${'a'.repeat(64)}`,
      buildId: 'eas-ios-pinned-A',
      sourceCommit,
      packageSha256: '4'.repeat(64),
    });
    const recordB = makePinnedRecord({
      manifestDigest: `sha256:${'b'.repeat(64)}`,
      buildId: 'eas-ios-reverted-B',
      sourceCommit,
      packageSha256: '5'.repeat(64),
    });
    const makeApproval = (record) =>
      JSON.stringify({
        schemaVersion: 1,
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: record.buildId,
        project: '@onekeyhq/onekey-wallet',
        sourceCommit: record.sourceCommit,
        packageSha256: record.packageSha256,
        approvedBy: '@reviewer-alice',
        approvedAt: '2026-12-22T00:00:00Z',
        storeReleaseRef: `appstoreconnect://releases/${record.buildId}`,
      });

    // 1. x already pins A, then approval on x switches to B -> opens replacement PR #101 for B.
    sim.commitReviewedApprovalOnX(
      approvalPath,
      makeApproval(recordB),
      'chore: pin A and approve replacement B',
      {
        extraFiles: {
          '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(recordA, null, 2)}\n`,
        },
      },
    );
    const prB = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordB,
      approvalRef: 'refs/heads/x',
      approvalRecordPath: approvalPath,
      workflowRunUrl:
        'https://github.com/OneKeyHQ/app-monorepo/actions/runs/50',
      randomSuffix: '111111111111',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(prB.status, 'pr_created');
    assert.equal(prB.prNumber, 101);
    assert.equal(sim.openPrs[0].state, 'open');

    // 2. Approval on x reverts back to A -> sync MUST NOT leave obsolete replacement PR #101 open!
    //    It automatically closes verified automated PR #101 with a clear warning banner.
    sim.commitReviewedApprovalOnX(
      approvalPath,
      makeApproval(recordA),
      'chore: revert approval back to A',
    );
    const revertRes = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: recordA,
      approvalRef: 'refs/heads/x',
      approvalRecordPath: approvalPath,
      workflowRunUrl:
        'https://github.com/OneKeyHQ/app-monorepo/actions/runs/51',
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(revertRes.status, 'already_pinned_on_base');
    assert.deepEqual(revertRes.closedObsoletePrNumbers, [101]);
    assert.equal(sim.openPrs[0].state, 'closed');
    assert.match(
      sim.openPrs[0].body,
      /Closed automatically \(obsolete replacement PR\).*eas-ios-pinned-A/,
    );

    // 3. If an open PR contains non-automated/out-of-scope commits, refuse auto-close and instruct manual reconciliation.
    sim.openPrs[0].state = 'open';
    sim.commitFilesOnBranch(
      'ota-base-manifest/v6.9.0-ios',
      { 'notes/human-note.txt': 'do not close blindly\n' },
      'chore: human commit on pin branch',
    );
    assert.throws(
      () =>
        syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: recordA,
          approvalRef: 'refs/heads/x',
          approvalRecordPath: approvalPath,
          execFileSyncImpl: sim.execFileSyncImpl,
        }),
      /open PR #101.*non-automated or out-of-scope changes.*close PR #101 manually/,
    );
    assert.equal(
      sim.openPrs[0].state,
      'open',
      'PR with human commits must remain open for manual inspection',
    );
  }));

test('canonical x approval supersedes a managed release-branch PR (via x or matching release/*) for update and already-pinned close while preserving human-commit guards', () =>
  withTempDir((tmpDir) => {
    const approvalPath = '.github/ota-base-approvals/v6.9.0-ios.json';
    const makeApproval = (record, overrides = {}) =>
      JSON.stringify({
        schemaVersion: 1,
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: record.buildId,
        project: '@onekeyhq/onekey-wallet',
        sourceCommit: record.sourceCommit,
        packageSha256: record.packageSha256,
        approvedBy: '@reviewer-alice',
        approvedAt: '2026-12-22T00:00:00Z',
        storeReleaseRef: `appstoreconnect://releases/${record.buildId}`,
        ...overrides,
      });

    const setupCase = (
      name,
      {
        pinned,
        matchingRelease = false,
        human = false,
        approvalOverrides = {},
        prReviewOpts = {},
        skipCodeowners = false,
        skipMergedPr = false,
        pinCOnBase = false,
      },
    ) => {
      const sim = createRealGitGhSimulator(path.join(tmpDir, name));
      if (!skipCodeowners) {
        sim.commitCodeownersOnX(
          '.github/ota-base-approvals/ @OneKeyHQ/big-fe-reviewer\n',
        );
      }
      const sourceCommit = sim.git(['rev-parse', 'x']);
      const recordA = makePinnedRecord({
        manifestDigest: `sha256:${'a'.repeat(64)}`,
        buildId: 'eas-ios-canon-A',
        sourceCommit,
        packageSha256: '4'.repeat(64),
      });
      const recordB = makePinnedRecord({
        manifestDigest: `sha256:${'b'.repeat(64)}`,
        buildId: 'eas-ios-release-B',
        sourceCommit,
        packageSha256: '5'.repeat(64),
      });
      const recordC = makePinnedRecord({
        manifestDigest: `sha256:${'c'.repeat(64)}`,
        buildId: 'eas-ios-base-C',
        sourceCommit,
        packageSha256: '6'.repeat(64),
      });
      if (pinned) {
        sim.commitFilesOnBranch(
          'x',
          {
            '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(recordA, null, 2)}\n`,
          },
          'chore: pin A on x',
        );
      }
      sim.git(['branch', 'release/6.9.0', 'x']);
      sim.commitFilesOnBranch(
        'release/6.9.0',
        { [approvalPath]: makeApproval(recordB) },
        'chore: approve B on release/6.9.0',
      );
      const prB = syncPinnedManifestPr({
        repo: 'OneKeyHQ/app-monorepo',
        pinnedRecord: recordB,
        approvalRef: 'refs/heads/release/6.9.0',
        approvalRecordPath: approvalPath,
        randomSuffix: '111111111111',
        execFileSyncImpl: sim.execFileSyncImpl,
      });
      assert.equal(prB.status, 'pr_created');
      assert.equal(prB.prNumber, 101);
      if (pinCOnBase) {
        sim.commitFilesOnBranch(
          'x',
          {
            '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(recordC, null, 2)}\n`,
          },
          'chore: separate PR pins C on x',
        );
      }
      if (human) {
        sim.commitFilesOnBranch(
          'ota-base-manifest/v6.9.0-ios',
          { 'notes/human-work.txt': 'keep me\n' },
          'chore: manual edit on pin branch',
        );
      }
      const approvalCommitSha = sim.commitFilesOnBranch(
        'x',
        { [approvalPath]: makeApproval(recordA, approvalOverrides) },
        'chore: approve canonical A on x',
      );
      if (!skipMergedPr) {
        sim.recordMergedApprovalPr(approvalCommitSha, {
          baseRef: 'x',
          files: [approvalPath],
          ...prReviewOpts,
        });
      }
      if (matchingRelease) {
        sim.git(['branch', 'release/6.9.0-rc', 'x']);
      }
      return { sim, recordA, recordB, recordC };
    };

    for (const pinned of [false, true]) {
      for (const matchingRelease of [false, true]) {
        const callerRef = matchingRelease
          ? 'refs/heads/release/6.9.0-rc'
          : 'refs/heads/x';
        const { sim, recordA, recordB } = setupCase(
          `ok-${pinned}-${matchingRelease}`,
          { pinned, matchingRelease },
        );
        const res = syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: recordA,
          approvalRef: callerRef,
          approvalRecordPath: approvalPath,
          randomSuffix: '222222222222',
          execFileSyncImpl: sim.execFileSyncImpl,
        });
        if (pinned) {
          assert.equal(res.status, 'already_pinned_on_base');
          assert.deepEqual(res.closedObsoletePrNumbers, [101]);
          assert.equal(sim.openPrs[0].state, 'closed');
        } else {
          assert.equal(res.status, 'pr_updated');
          assert.equal(res.prNumber, 101);
          assert.match(
            sim.openPrs[0].body,
            new RegExp(`\\| Approval Ref \\| \`${callerRef}\` \\|`),
          );
          const onBranch = JSON.parse(
            sim.git([
              'show',
              'ota-base-manifest/v6.9.0-ios:.github/ota-base-manifests/v6.9.0-ios.json',
            ]),
          );
          assert.equal(onBranch.buildId, recordA.buildId);
        }
        // Stale rerun of release/6.9.0 for B must still skip as superseded by x.
        const logBeforeStale = sim.apiLog.length;
        const stale = syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: recordB,
          approvalRef: 'refs/heads/release/6.9.0',
          approvalRecordPath: approvalPath,
          randomSuffix: '333333333333',
          execFileSyncImpl: sim.execFileSyncImpl,
        });
        assert.equal(stale.status, 'skipped_superseded');
        assert.equal(stale.conflictBranch, 'x');
        assert.equal(
          sim.apiLog
            .slice(logBeforeStale)
            .some((c) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.method)),
          false,
        );
      }

      // Human commits on the release PR must still fail closed on both update and close paths.
      const { sim: simHuman, recordA: recHuman } = setupCase(
        `human-${pinned}`,
        {
          pinned,
          human: true,
        },
      );
      const humanSha = simHuman.git([
        'rev-parse',
        'refs/heads/ota-base-manifest/v6.9.0-ios',
      ]);
      assert.throws(
        () =>
          syncPinnedManifestPr({
            repo: 'OneKeyHQ/app-monorepo',
            pinnedRecord: recHuman,
            approvalRef: 'refs/heads/x',
            approvalRecordPath: approvalPath,
            randomSuffix: '444444444444',
            execFileSyncImpl: simHuman.execFileSyncImpl,
          }),
        /non-automated or out-of-scope changes/,
      );
      assert.equal(simHuman.openPrs[0].state, 'open');
      assert.equal(
        simHuman.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
        humanSha,
      );

      // Mid-flight switch: if x approves A at Step 0 but reverts to B before PR
      // inspection, the fresh x check must refuse to update or close the release PR.
      const {
        sim: simMove,
        recordA: recMoveA,
        recordB: recMoveB,
      } = setupCase(`move-${pinned}`, { pinned });
      const branchShaBeforeMove = simMove.git([
        'rev-parse',
        'refs/heads/ota-base-manifest/v6.9.0-ios',
      ]);
      let switchedToB = false;
      const logBeforeMove = simMove.apiLog.length;
      assert.throws(
        () =>
          syncPinnedManifestPr({
            repo: 'OneKeyHQ/app-monorepo',
            pinnedRecord: recMoveA,
            approvalRef: 'refs/heads/x',
            approvalRecordPath: approvalPath,
            randomSuffix: '555555555555',
            execFileSyncImpl: (cmd, args, opts) => {
              if (!switchedToB && String(args[1] || '').includes('/pulls?')) {
                switchedToB = true;
                simMove.commitFilesOnBranch(
                  'x',
                  { [approvalPath]: makeApproval(recMoveB) },
                  'chore: x switches back to B mid-flight',
                );
              }
              return simMove.execFileSyncImpl(cmd, args, opts);
            },
          }),
        /Conflicting active approvals across refs.*PR #101/,
      );
      assert.equal(simMove.openPrs[0].state, 'open');
      assert.equal(
        simMove.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
        branchShaBeforeMove,
      );
      assert.equal(
        simMove.apiLog
          .slice(logBeforeMove)
          .some((c) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.method)),
        false,
      );

      // 5015668900: invalid schemaVersion:2, missing CODEOWNERS, or non-PR/non-CODEOWNERS
      // canonical x record must fail closed for both update and close paths.
      for (const badCase of [
        {
          tag: 'bad-schema',
          opts: {
            pinned,
            matchingRelease: true,
            approvalOverrides: { schemaVersion: 2 },
          },
          pattern: /schemaVersion must be 1/,
        },
        {
          tag: 'no-codeowners',
          opts: { pinned, matchingRelease: true, skipCodeowners: true },
          pattern: /Missing \.github\/CODEOWNERS/,
        },
        {
          tag: 'non-pr',
          opts: { pinned, matchingRelease: true, skipMergedPr: true },
          pattern: /was not merged via a pull request/,
        },
        {
          tag: 'wrong-codeowner',
          opts: {
            pinned,
            matchingRelease: true,
            approvalOverrides: { approvedBy: '@outsider-bob' },
            prReviewOpts: { reviewer: 'outsider-bob', onBehalfOfTeams: [] },
          },
          pattern: /lacks verified time-of-approval CODEOWNERS authority/,
        },
      ]) {
        const { sim: badSim, recordA: badRecA } = setupCase(
          `${badCase.tag}-${pinned}`,
          badCase.opts,
        );
        const beforeSha = badSim.git([
          'rev-parse',
          'refs/heads/ota-base-manifest/v6.9.0-ios',
        ]);
        const logStart = badSim.apiLog.length;
        assert.throws(
          () =>
            syncPinnedManifestPr({
              repo: 'OneKeyHQ/app-monorepo',
              pinnedRecord: badRecA,
              approvalRef: 'refs/heads/release/6.9.0-rc',
              approvalRecordPath: approvalPath,
              randomSuffix: '666666666666',
              execFileSyncImpl: badSim.execFileSyncImpl,
            }),
          badCase.pattern,
        );
        assert.equal(badSim.openPrs[0].state, 'open');
        assert.equal(
          badSim.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
          beforeSha,
        );
        assert.equal(
          badSim.apiLog
            .slice(logStart)
            .some((c) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.method)),
          false,
        );
      }

      // 5015669047 + late x drift & late human commit races immediately before writes/closure:
      // (a) x switches A->B OR pins C (keeping approval A) right after compare/staging -> abort.
      // (b) human commit lands on PR #101 after inspectManagedBranch -> abort closure.
      const lateKinds = pinned
        ? ['switch-to-b', 'pin-c-keep-a', 'human-before-close']
        : ['switch-to-b', 'pin-c-keep-a'];
      for (const lateKind of lateKinds) {
        const {
          sim: lateSim,
          recordA: lateA,
          recordB: lateB,
          recordC: lateC,
        } = setupCase(`late-${lateKind}-${pinned}`, { pinned });
        const beforeBranchSha = lateSim.git([
          'rev-parse',
          'refs/heads/ota-base-manifest/v6.9.0-ios',
        ]);
        let injected = false;
        assert.throws(
          () =>
            syncPinnedManifestPr({
              repo: 'OneKeyHQ/app-monorepo',
              pinnedRecord: lateA,
              approvalRef: 'refs/heads/x',
              approvalRecordPath: approvalPath,
              randomSuffix: '777777777777',
              execFileSyncImpl: (cmd, args, opts) => {
                const res = lateSim.execFileSyncImpl(cmd, args, opts);
                const endpoint = String(
                  args.find((a) => a.startsWith('repos/')) || '',
                );
                const methodIdx = args.indexOf('--method');
                const method = methodIdx >= 0 ? args[methodIdx + 1] : 'GET';
                const triggerHit = pinned
                  ? !injected && endpoint.includes('/compare/x...')
                  : !injected &&
                    method === 'PUT' &&
                    endpoint.includes('/contents/');
                if (triggerHit) {
                  injected = true;
                  if (lateKind === 'switch-to-b') {
                    lateSim.commitFilesOnBranch(
                      'x',
                      { [approvalPath]: makeApproval(lateB) },
                      'chore: late x switch to B',
                    );
                  } else if (lateKind === 'pin-c-keep-a') {
                    lateSim.commitFilesOnBranch(
                      'x',
                      {
                        '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(lateC, null, 2)}\n`,
                      },
                      'chore: late x pin C while approval stays A',
                    );
                  } else {
                    lateSim.commitFilesOnBranch(
                      'ota-base-manifest/v6.9.0-ios',
                      { 'notes/late-human.txt': 'do not close\n' },
                      'chore: late human commit',
                    );
                  }
                }
                return res;
              },
            }),
          lateKind === 'human-before-close'
            ? /changed head SHA.*before automated closure/
            : /Base branch "x" moved.*before/,
        );
        assert.equal(injected, true);
        assert.equal(lateSim.openPrs[0].state, 'open');
        if (lateKind !== 'human-before-close') {
          assert.equal(
            lateSim.git([
              'rev-parse',
              'refs/heads/ota-base-manifest/v6.9.0-ios',
            ]),
            beforeBranchSha,
          );
        }
      }
    }

    // 5015669112: release PR added B before manifest existed on x -> separate PR pinned C on x ->
    // canonical x approves A -> reconciles cleanly from current x without force-push, real Git
    // clean merge succeeds, closes conflicted PR #101, and retries remain idempotent (including
    // repairing an already-conflicted A branch and guarding late human commits).
    const {
      sim: simConflict,
      recordA: confA,
      recordC: confC,
    } = setupCase('conflict-reconcile', {
      pinned: false,
      matchingRelease: true,
      pinCOnBase: true,
    });
    const reconciled = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: confA,
      approvalRef: 'refs/heads/release/6.9.0-rc',
      approvalRecordPath: approvalPath,
      randomSuffix: '888888888888',
      execFileSyncImpl: simConflict.execFileSyncImpl,
    });
    assert.equal(reconciled.status, 'pr_created');
    assert.equal(reconciled.prNumber, 102);
    assert.deepEqual(reconciled.closedSupersededPrNumbers, [101]);
    assert.equal(simConflict.openPrs[0].state, 'closed');
    assert.equal(simConflict.openPrs[1].state, 'open');
    assert.equal(
      simConflict.apiLog.some(
        (c) => c.method === 'PATCH' && c.body?.force === true,
      ),
      false,
      'must never force-push when reconciling conflicted PR',
    );
    // Real Git clean merge into x (which holds C) must succeed with zero add/add conflicts.
    simConflict.git(['checkout', 'x']);
    simConflict.git(['merge', '--no-commit', '--no-ff', reconciled.headBranch]);
    const mergedManifest = JSON.parse(
      fs.readFileSync(
        path.join(
          simConflict.repoDir,
          '.github/ota-base-manifests/v6.9.0-ios.json',
        ),
        'utf8',
      ),
    );
    assert.equal(mergedManifest.buildId, confA.buildId);
    simConflict.git(['merge', '--abort']);

    // Idempotent retry on reconciled PR #102 performs zero writes.
    const logBeforeCleanRetry = simConflict.apiLog.length;
    const cleanRetry = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: confA,
      approvalRef: 'refs/heads/release/6.9.0-rc',
      approvalRecordPath: approvalPath,
      execFileSyncImpl: simConflict.execFileSyncImpl,
    });
    assert.equal(cleanRetry.status, 'pr_already_up_to_date');
    assert.equal(cleanRetry.prNumber, 102);
    assert.equal(
      simConflict.apiLog
        .slice(logBeforeCleanRetry)
        .some((c) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.method)),
      false,
    );

    // Retry repair: PR #101 ALREADY holds A from before manifest existed on x -> separate PR pins C ->
    // retrying A must NOT falsely return pr_already_up_to_date; it opens clean PR #102 and closes #101.
    const simRetryRepair = createRealGitGhSimulator(
      path.join(tmpDir, 'retry-repair-a'),
    );
    const prA1 = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: confA,
      randomSuffix: '999999999991',
      execFileSyncImpl: simRetryRepair.execFileSyncImpl,
    });
    assert.equal(prA1.status, 'pr_created');
    assert.equal(prA1.prNumber, 101);
    simRetryRepair.commitFilesOnBranch(
      'x',
      {
        '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(confC, null, 2)}\n`,
      },
      'chore: pin C on x while PR #101 has A',
    );
    const repaired = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: confA,
      randomSuffix: '999999999992',
      execFileSyncImpl: simRetryRepair.execFileSyncImpl,
    });
    assert.equal(repaired.status, 'pr_created');
    assert.equal(repaired.prNumber, 102);
    assert.deepEqual(repaired.closedSupersededPrNumbers, [101]);
    assert.equal(simRetryRepair.openPrs[0].state, 'closed');
    simRetryRepair.git(['checkout', 'x']);
    simRetryRepair.git([
      'merge',
      '--no-commit',
      '--no-ff',
      repaired.headBranch,
    ]);
    simRetryRepair.git(['merge', '--abort']);

    // Conflicted PR with late human commit after inspectManagedBranch must abort before closing #101.
    const { sim: simConfHuman, recordA: confHumanA } = setupCase(
      'conflict-late-human',
      { pinned: false, pinCOnBase: true },
    );
    let injectedHuman = false;
    assert.throws(
      () =>
        syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: confHumanA,
          approvalRef: 'refs/heads/x',
          approvalRecordPath: approvalPath,
          randomSuffix: 'aaaaaaaaaaaa',
          execFileSyncImpl: (cmd, args, opts) => {
            const res = simConfHuman.execFileSyncImpl(cmd, args, opts);
            const methodIdx = args.indexOf('--method');
            const method = methodIdx >= 0 ? args[methodIdx + 1] : 'GET';
            const endpoint = String(
              args.find((a) => a.startsWith('repos/')) || '',
            );
            if (
              !injectedHuman &&
              method === 'PUT' &&
              endpoint.includes('/contents/')
            ) {
              injectedHuman = true;
              simConfHuman.commitFilesOnBranch(
                'ota-base-manifest/v6.9.0-ios',
                { 'notes/human-race.txt': 'keep open\n' },
                'chore: human commit during conflict reconciliation',
              );
            }
            return res;
          },
        }),
      /changed head SHA.*before automated closure/,
    );
    assert.equal(injectedHuman, true);
    assert.equal(simConfHuman.openPrs[0].state, 'open');
    assert.equal(simConfHuman.openPrs.length, 1);

    // 5015957674 + 5016234526: CODEOWNERS must be evaluated at the approval PR's governing
    // base revision AND require GitHub's submission-time onBehalfOf team attestation (rejecting
    // direct user-only CODEOWNERS rules and pre-merge direct user grants without team onBehalfOf,
    // while accepting mixed team+user rules when the reviewer actually approved onBehalfOf the team).
    for (const grantCase of [
      {
        tag: 'post-merge-team-grant',
        initialCodeowners:
          '.github/ota-base-approvals/ @OneKeyHQ/other-reviewers\n',
        laterCodeowners:
          '.github/ota-base-approvals/ @OneKeyHQ/big-fe-reviewer\n',
        onBehalfOfTeams: ['onekeyhq/big-fe-reviewer'],
        pattern: /lacks verified time-of-approval CODEOWNERS authority/,
      },
      {
        tag: 'direct-user-only-rule',
        initialCodeowners: '.github/ota-base-approvals/ @reviewer-alice\n',
        onBehalfOfTeams: [],
        pattern: /lacks a team owner/,
      },
      {
        tag: 'pre-merge-direct-user-grant-no-team-attestation',
        initialCodeowners:
          '.github/ota-base-approvals/ @OneKeyHQ/big-fe-reviewer @reviewer-alice\n',
        onBehalfOfTeams: [],
        pattern: /lacks verified time-of-approval CODEOWNERS authority/,
      },
      {
        tag: 'mixed-team-and-user-with-team-attestation-ok',
        initialCodeowners:
          '.github/ota-base-approvals/ @OneKeyHQ/big-fe-reviewer @reviewer-alice\n',
        onBehalfOfTeams: ['onekeyhq/big-fe-reviewer'],
        pattern: null,
      },
      // 5016447658: team CODEOWNERS grant merged AFTER review submission (before approval PR merge)
      // must fail closed even when approval JSON approvedAt claims a later time.
      {
        tag: 'pre-merge-team-grant-after-review',
        initialCodeowners:
          '.github/ota-base-approvals/ @OneKeyHQ/big-fe-reviewer\n',
        codeownersMergedAt: '2026-12-22T10:05:00Z',
        reviewSubmittedAt: '2026-12-22T10:00:00Z',
        approvalMergedAt: '2026-12-22T10:10:00Z',
        approvalOverrides: { approvedAt: '2026-12-22T12:00:00Z' },
        onBehalfOfTeams: ['onekeyhq/big-fe-reviewer'],
        pattern:
          /Unable to prove \.github\/CODEOWNERS team ownership.*predates approval review submission/,
      },
      // 5016447658: direct push to .github/CODEOWNERS without merged PR on x cannot prove
      // server-side merge time -> fail closed.
      {
        tag: 'unverified-codeowners-direct-push',
        initialCodeowners:
          '.github/ota-base-approvals/ @OneKeyHQ/big-fe-reviewer\n',
        skipCodeownersPr: true,
        onBehalfOfTeams: ['onekeyhq/big-fe-reviewer'],
        pattern: /Unable to prove \.github\/CODEOWNERS team ownership/,
      },
    ]) {
      const simGrant = createRealGitGhSimulator(
        path.join(tmpDir, grantCase.tag),
      );
      simGrant.commitCodeownersOnX(
        grantCase.initialCodeowners,
        'chore: initial CODEOWNERS',
        {
          ...(grantCase.codeownersMergedAt
            ? { mergedAt: grantCase.codeownersMergedAt }
            : {}),
          skipPr: Boolean(grantCase.skipCodeownersPr),
        },
      );
      const grantSrc = simGrant.git(['rev-parse', 'x']);
      const grantA = makePinnedRecord({
        manifestDigest: `sha256:${'a'.repeat(64)}`,
        buildId: 'eas-ios-grant-A',
        sourceCommit: grantSrc,
        packageSha256: '4'.repeat(64),
      });
      const grantB = makePinnedRecord({
        manifestDigest: `sha256:${'b'.repeat(64)}`,
        buildId: 'eas-ios-grant-B',
        sourceCommit: grantSrc,
        packageSha256: '5'.repeat(64),
      });
      simGrant.git(['branch', 'release/6.9.0', 'x']);
      simGrant.commitFilesOnBranch(
        'release/6.9.0',
        { [approvalPath]: makeApproval(grantB) },
        'chore: approve B on release/6.9.0',
      );
      syncPinnedManifestPr({
        repo: 'OneKeyHQ/app-monorepo',
        pinnedRecord: grantB,
        approvalRef: 'refs/heads/release/6.9.0',
        approvalRecordPath: approvalPath,
        randomSuffix: 'bbbbbbbbbbb1',
        execFileSyncImpl: simGrant.execFileSyncImpl,
      });
      const grantApprovalSha = simGrant.commitFilesOnBranch(
        'x',
        {
          [approvalPath]: makeApproval(
            grantA,
            grantCase.approvalOverrides || {},
          ),
        },
        'chore: merge canonical A',
      );
      simGrant.recordMergedApprovalPr(grantApprovalSha, {
        baseRef: 'x',
        files: [approvalPath],
        reviewer: 'reviewer-alice',
        onBehalfOfTeams: grantCase.onBehalfOfTeams,
        ...(grantCase.reviewSubmittedAt
          ? { submittedAt: grantCase.reviewSubmittedAt }
          : {}),
        ...(grantCase.approvalMergedAt
          ? { mergedAt: grantCase.approvalMergedAt }
          : {}),
      });
      if (grantCase.laterCodeowners) {
        simGrant.commitCodeownersOnX(
          grantCase.laterCodeowners,
          'chore: update CODEOWNERS after approval PR merged',
          { mergedAt: '2026-12-22T12:00:00Z' },
        );
      }
      simGrant.git(['branch', 'release/6.9.0-rc', 'x']);
      if (grantCase.pattern) {
        assert.throws(
          () =>
            syncPinnedManifestPr({
              repo: 'OneKeyHQ/app-monorepo',
              pinnedRecord: grantA,
              approvalRef: 'refs/heads/release/6.9.0-rc',
              approvalRecordPath: approvalPath,
              randomSuffix: 'bbbbbbbbbbb2',
              execFileSyncImpl: simGrant.execFileSyncImpl,
            }),
          grantCase.pattern,
        );
        assert.equal(simGrant.openPrs[0].state, 'open');
      } else {
        const res = syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: grantA,
          approvalRef: 'refs/heads/release/6.9.0-rc',
          approvalRecordPath: approvalPath,
          randomSuffix: 'bbbbbbbbbbb2',
          execFileSyncImpl: simGrant.execFileSyncImpl,
        });
        assert.equal(res.status, 'pr_updated');
      }
    }

    // 5015951704 + 5016258131: same release/* caller without canonical override must still
    // revalidate resolvedApprovalRef (including same-build record mutations like schemaVersion:2
    // or cleared approvedBy) before managed writes and closure while x stays unchanged.
    for (const mode of [
      'same-ref-delete-during-staging',
      'same-ref-supersede-during-conflict-replace',
      'same-ref-delete-before-close',
      'same-ref-mutate-schema-during-staging',
      'same-ref-clear-approver-before-close',
      'same-ref-x-moves-during-final-approval-read-update',
      'same-ref-x-moves-during-final-approval-read-close',
      'same-ref-human-push-during-final-approval-read-close',
      'same-ref-retarget-pr-during-final-approval-read-close',
      'same-ref-edit-body-during-final-approval-read-close',
    ]) {
      const simRel = createRealGitGhSimulator(path.join(tmpDir, mode));
      const relSrc = simRel.git(['rev-parse', 'x']);
      const relA = makePinnedRecord({
        manifestDigest: `sha256:${'a'.repeat(64)}`,
        buildId: 'eas-ios-rel-A',
        sourceCommit: relSrc,
        packageSha256: '4'.repeat(64),
      });
      const relB = makePinnedRecord({
        manifestDigest: `sha256:${'b'.repeat(64)}`,
        buildId: 'eas-ios-rel-B',
        sourceCommit: relSrc,
        packageSha256: '5'.repeat(64),
      });
      const relC = makePinnedRecord({
        manifestDigest: `sha256:${'c'.repeat(64)}`,
        buildId: 'eas-ios-rel-C',
        sourceCommit: relSrc,
        packageSha256: '6'.repeat(64),
      });
      const relD = makePinnedRecord({
        manifestDigest: `sha256:${'d'.repeat(64)}`,
        buildId: 'eas-ios-rel-D',
        sourceCommit: relSrc,
        packageSha256: '7'.repeat(64),
      });
      if (
        mode === 'same-ref-delete-before-close' ||
        mode === 'same-ref-clear-approver-before-close' ||
        mode === 'same-ref-x-moves-during-final-approval-read-close' ||
        mode === 'same-ref-human-push-during-final-approval-read-close' ||
        mode === 'same-ref-retarget-pr-during-final-approval-read-close' ||
        mode === 'same-ref-edit-body-during-final-approval-read-close'
      ) {
        simRel.commitFilesOnBranch(
          'x',
          {
            '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(relA, null, 2)}\n`,
          },
          'chore: pin A on x',
        );
      }
      simRel.git(['branch', 'release/6.9.0', 'x']);
      simRel.commitFilesOnBranch(
        'release/6.9.0',
        { [approvalPath]: makeApproval(relB) },
        'chore: approve B on release/6.9.0',
      );
      syncPinnedManifestPr({
        repo: 'OneKeyHQ/app-monorepo',
        pinnedRecord: relB,
        approvalRef: 'refs/heads/release/6.9.0',
        approvalRecordPath: approvalPath,
        randomSuffix: 'ccccccccccc1',
        execFileSyncImpl: simRel.execFileSyncImpl,
      });
      if (mode === 'same-ref-supersede-during-conflict-replace') {
        simRel.commitFilesOnBranch(
          'x',
          {
            '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(relC, null, 2)}\n`,
          },
          'chore: pin C on x so release PR conflicts',
        );
      }
      simRel.commitFilesOnBranch(
        'release/6.9.0',
        { [approvalPath]: makeApproval(relA) },
        'chore: release/6.9.0 now approves A',
      );
      const beforeHeadSha = simRel.git([
        'rev-parse',
        'refs/heads/ota-base-manifest/v6.9.0-ios',
      ]);
      const isLateBaseMove = mode.startsWith('same-ref-x-moves-during-final');
      const isLateHumanPush =
        mode === 'same-ref-human-push-during-final-approval-read-close';
      const isLatePrMutation =
        mode === 'same-ref-retarget-pr-during-final-approval-read-close' ||
        mode === 'same-ref-edit-body-during-final-approval-read-close';
      let seenPreWriteMilestone = false;
      let mutatedRelease = false;
      let expectedErr =
        /Approval on "refs\/heads\/release\/6\.9\.0" changed or is no longer current before/;
      if (isLateHumanPush || isLatePrMutation) {
        expectedErr = /Open PR #101 changed or closed before automated closure/;
      } else if (isLateBaseMove) {
        expectedErr = /Base branch "x" moved.*before/;
      }
      const bodyBeforeMutation = simRel.openPrs[0].body;
      assert.throws(
        () =>
          syncPinnedManifestPr({
            repo: 'OneKeyHQ/app-monorepo',
            pinnedRecord: relA,
            approvalRef: 'refs/heads/release/6.9.0',
            approvalRecordPath: approvalPath,
            randomSuffix: 'ccccccccccc2',
            execFileSyncImpl: (cmd, args, opts) => {
              const res = simRel.execFileSyncImpl(cmd, args, opts);
              const methodIdx = args.indexOf('--method');
              const method = methodIdx >= 0 ? args[methodIdx + 1] : 'GET';
              const endpoint = String(
                args.find((a) => a.startsWith('repos/')) || '',
              );
              const isCloseMode =
                mode === 'same-ref-delete-before-close' ||
                mode === 'same-ref-clear-approver-before-close' ||
                mode === 'same-ref-x-moves-during-final-approval-read-close' ||
                isLateHumanPush ||
                isLatePrMutation;
              const hitMilestone = isCloseMode
                ? endpoint.includes('/compare/x...')
                : method === 'PUT' && endpoint.includes('/contents/');
              if (hitMilestone) seenPreWriteMilestone = true;
              const trigger =
                isLateBaseMove || isLateHumanPush || isLatePrMutation
                  ? !mutatedRelease &&
                    seenPreWriteMilestone &&
                    method === 'GET' &&
                    endpoint.includes(`/contents/${approvalPath}`)
                  : !mutatedRelease && hitMilestone;
              if (trigger) {
                mutatedRelease = true;
                if (isLateBaseMove) {
                  simRel.commitFilesOnBranch(
                    'x',
                    {
                      '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(relC, null, 2)}\n`,
                    },
                    'chore: x switches pinned manifest to C during final release approval read',
                  );
                } else if (isLateHumanPush) {
                  simRel.commitFilesOnBranch(
                    'ota-base-manifest/v6.9.0-ios',
                    { 'notes/human-during-approval.txt': 'do not close\n' },
                    'chore: human push during final approval read',
                  );
                } else if (
                  mode ===
                  'same-ref-retarget-pr-during-final-approval-read-close'
                ) {
                  simRel.openPrs[0].base = 'release/6.9.0';
                } else if (
                  mode === 'same-ref-edit-body-during-final-approval-read-close'
                ) {
                  simRel.openPrs[0].body = `${bodyBeforeMutation}\nMaintainer note: hold open\n`;
                } else if (
                  mode === 'same-ref-supersede-during-conflict-replace'
                ) {
                  simRel.commitFilesOnBranch(
                    'release/6.9.0',
                    { [approvalPath]: makeApproval(relD) },
                    'chore: supersede release approval to D during staging',
                  );
                } else if (mode === 'same-ref-mutate-schema-during-staging') {
                  simRel.commitFilesOnBranch(
                    'release/6.9.0',
                    {
                      [approvalPath]: makeApproval(relA, { schemaVersion: 2 }),
                    },
                    'chore: mutate same-build schemaVersion during staging',
                  );
                } else if (mode === 'same-ref-clear-approver-before-close') {
                  simRel.commitFilesOnBranch(
                    'release/6.9.0',
                    { [approvalPath]: makeApproval(relA, { approvedBy: '' }) },
                    'chore: clear same-build approvedBy before close',
                  );
                } else {
                  simRel.git(['checkout', 'release/6.9.0']);
                  simRel.git(['rm', approvalPath]);
                  simRel.git([
                    'commit',
                    '-m',
                    'chore: delete release approval mid-flight',
                  ]);
                  simRel.git(['checkout', 'x']);
                }
              }
              return res;
            },
          }),
        expectedErr,
      );
      assert.equal(mutatedRelease, true);
      assert.equal(simRel.openPrs.length, 1);
      assert.equal(simRel.openPrs[0].state, 'open');
      if (mode === 'same-ref-edit-body-during-final-approval-read-close') {
        assert.match(simRel.openPrs[0].body, /Maintainer note: hold open/);
      }
      if (!isLateHumanPush) {
        assert.equal(
          simRel.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
          beforeHeadSha,
        );
      }
    }
  }));

test('direct x and approvalRecordPath-only callers enforce full schema/CODEOWNERS provenance, and canonical validation covers Android and Desktop', () =>
  withTempDir((tmpDir) => {
    // 5016074525: direct refs/heads/x and approvalRecordPath-only callers (no conflicting release PR)
    // must reject malformed, non-PR, or unauthorized-reviewer approvals on x.
    const iosPath = '.github/ota-base-approvals/v6.9.0-ios.json';
    for (const callerMode of ['direct-x', 'path-only']) {
      for (const bad of [
        {
          tag: 'bad-schema',
          overrides: { schemaVersion: 2 },
          recordPr: true,
          pattern: /schemaVersion must be 1/,
        },
        {
          tag: 'no-pr',
          overrides: {},
          recordPr: false,
          pattern: /was not merged via a pull request/,
        },
        {
          tag: 'unauthorized',
          overrides: { approvedBy: '@outsider-bob' },
          recordPr: true,
          reviewer: 'outsider-bob',
          onBehalfOfTeams: [],
          pattern: /lacks verified time-of-approval CODEOWNERS authority/,
        },
      ]) {
        const sim = createRealGitGhSimulator(
          path.join(tmpDir, `${callerMode}-${bad.tag}`),
        );
        sim.commitCodeownersOnX(
          '.github/ota-base-approvals/ @OneKeyHQ/big-fe-reviewer\n',
        );
        const rec = makePinnedRecord({
          sourceCommit: sim.git(['rev-parse', 'x']),
        });
        const sha = sim.commitFilesOnBranch(
          'x',
          {
            [iosPath]: JSON.stringify({
              schemaVersion: 1,
              platform: 'ios',
              appVersion: '6.9.0',
              buildId: rec.buildId,
              project: '@onekeyhq/onekey-wallet',
              sourceCommit: rec.sourceCommit,
              packageSha256: rec.packageSha256,
              approvedBy: '@reviewer-alice',
              approvedAt: '2026-12-22T00:00:00Z',
              storeReleaseRef: `appstoreconnect://releases/${rec.buildId}`,
              ...bad.overrides,
            }),
          },
          'chore: unverified x approval',
        );
        if (bad.recordPr) {
          sim.recordMergedApprovalPr(sha, {
            baseRef: 'x',
            files: [iosPath],
            ...(bad.reviewer ? { reviewer: bad.reviewer } : {}),
            ...(bad.onBehalfOfTeams
              ? { onBehalfOfTeams: bad.onBehalfOfTeams }
              : {}),
          });
        }
        const logStart = sim.apiLog.length;
        assert.throws(
          () =>
            syncPinnedManifestPr({
              repo: 'OneKeyHQ/app-monorepo',
              pinnedRecord: rec,
              ...(callerMode === 'direct-x'
                ? { approvalRef: 'refs/heads/x' }
                : {}),
              approvalRecordPath: iosPath,
              execFileSyncImpl: sim.execFileSyncImpl,
            }),
          bad.pattern,
        );
        assert.equal(sim.openPrs.length, 0);
        assert.equal(
          sim.apiLog
            .slice(logStart)
            .some((c) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.method)),
          false,
        );
      }
    }
    // Valid CODEOWNERS-reviewed PR with ./-prefixed approvalRecordPath-only succeeds (5016510372).
    const simPathOk = createRealGitGhSimulator(path.join(tmpDir, 'path-ok'));
    const pathOkRec = makePinnedRecord({
      sourceCommit: simPathOk.git(['rev-parse', 'x']),
    });
    simPathOk.commitReviewedApprovalOnX(
      iosPath,
      JSON.stringify({
        schemaVersion: 1,
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: pathOkRec.buildId,
        project: '@onekeyhq/onekey-wallet',
        sourceCommit: pathOkRec.sourceCommit,
        packageSha256: pathOkRec.packageSha256,
        approvedBy: '@reviewer-alice',
        approvedAt: '2026-12-22T00:00:00Z',
        storeReleaseRef: `appstoreconnect://releases/${pathOkRec.buildId}`,
      }),
      'chore: valid reviewed x approval',
    );
    const pathOkRes = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: pathOkRec,
      approvalRecordPath: `./${iosPath}`,
      execFileSyncImpl: simPathOk.execFileSyncImpl,
    });
    assert.equal(pathOkRes.status, 'pr_created');

    // 5016074583: exercise Android and Desktop approval validators through canonical override.
    for (const target of [
      {
        platform: 'android',
        approvalPath: '.github/ota-base-approvals/v6.9.0-android.json',
        recordA: (sourceCommit) =>
          makePinnedRecord({
            platform: 'android',
            manifestDigest: `sha256:${'a'.repeat(64)}`,
            buildId: 'eas-android-canon-A',
            sourceCommit,
            packageSha256: '4'.repeat(64),
          }),
        recordB: (sourceCommit) =>
          makePinnedRecord({
            platform: 'android',
            manifestDigest: `sha256:${'b'.repeat(64)}`,
            buildId: 'eas-android-release-B',
            sourceCommit,
            packageSha256: '5'.repeat(64),
          }),
        makeApproval: (rec, overrides = {}) =>
          JSON.stringify({
            schemaVersion: 1,
            platform: 'android',
            appVersion: '6.9.0',
            buildId: rec.buildId,
            project: '@onekeyhq/onekey-wallet',
            sourceCommit: rec.sourceCommit,
            packageSha256: rec.packageSha256,
            approvedBy: '@reviewer-alice',
            approvedAt: '2026-12-22T00:00:00Z',
            storeReleaseRef: `https://play.google.com/console/releases/${rec.buildId}`,
            ...overrides,
          }),
        badOverrides: { schemaVersion: 2 },
        badPattern: /schemaVersion must be 1/,
      },
      {
        platform: 'desktop',
        approvalPath: '.github/ota-base-approvals/v6.9.0-desktop.json',
        recordA: (sourceCommit) =>
          makePinnedRecord({
            platform: 'desktop',
            manifestDigest: `sha256:${'a'.repeat(64)}`,
            buildId: 'gh-run-123456',
            profile: 'desktop-release',
            project: undefined,
            sourceCommit,
            packageSha256: '4'.repeat(64),
          }),
        recordB: (sourceCommit) =>
          makePinnedRecord({
            platform: 'desktop',
            manifestDigest: `sha256:${'b'.repeat(64)}`,
            buildId: 'gh-run-654321',
            profile: 'desktop-release',
            project: undefined,
            sourceCommit,
            packageSha256: '5'.repeat(64),
          }),
        makeApproval: (rec, overrides = {}) =>
          JSON.stringify({
            schemaVersion: 1,
            platform: 'desktop',
            appVersion: '6.9.0',
            desktopReleaseRunId: rec.buildId.replace(/^gh-run-/, ''),
            sourceCommit: rec.sourceCommit,
            rendererPackageSha256: rec.packageSha256,
            approvedBy: '@reviewer-alice',
            approvedAt: '2026-12-22T00:00:00Z',
            releaseRef: 'github://releases/v6.9.0',
            ...overrides,
          }),
        badOverrides: { releaseRef: '' },
        badPattern: /missing releaseRef/,
      },
    ]) {
      for (const isBad of [false, true]) {
        const sim = createRealGitGhSimulator(
          path.join(tmpDir, `${target.platform}-${isBad ? 'bad' : 'ok'}`),
        );
        const src = sim.git(['rev-parse', 'x']);
        const recA = target.recordA(src);
        const recB = target.recordB(src);
        sim.git(['branch', 'release/6.9.0', 'x']);
        sim.commitFilesOnBranch(
          'release/6.9.0',
          { [target.approvalPath]: target.makeApproval(recB) },
          `chore: approve ${target.platform} B on release/6.9.0`,
        );
        syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: recB,
          approvalRef: 'refs/heads/release/6.9.0',
          approvalRecordPath: target.approvalPath,
          randomSuffix: 'ddddddddddd1',
          execFileSyncImpl: sim.execFileSyncImpl,
        });
        sim.commitReviewedApprovalOnX(
          target.approvalPath,
          target.makeApproval(recA, isBad ? target.badOverrides : {}),
          `chore: approve ${target.platform} A on x`,
        );
        sim.git(['branch', 'release/6.9.0-rc', 'x']);
        if (isBad) {
          assert.throws(
            () =>
              syncPinnedManifestPr({
                repo: 'OneKeyHQ/app-monorepo',
                pinnedRecord: recA,
                approvalRef: 'refs/heads/release/6.9.0-rc',
                approvalRecordPath: target.approvalPath,
                randomSuffix: 'ddddddddddd2',
                execFileSyncImpl: sim.execFileSyncImpl,
              }),
            target.badPattern,
          );
          assert.equal(sim.openPrs[0].state, 'open');
        } else {
          const res = syncPinnedManifestPr({
            repo: 'OneKeyHQ/app-monorepo',
            pinnedRecord: recA,
            approvalRef: 'refs/heads/release/6.9.0-rc',
            approvalRecordPath: target.approvalPath,
            randomSuffix: 'ddddddddddd2',
            execFileSyncImpl: sim.execFileSyncImpl,
          });
          assert.equal(res.status, 'pr_updated');
          assert.equal(res.prNumber, 101);
        }
      }
    }
  }));

test('rechecks cross-ref release approval conflict before close, update, and replacement when another release switches A to B with no approval on x (5017067975)', () =>
  withTempDir((tmpDir) => {
    const approvalPath = '.github/ota-base-approvals/v6.9.0-ios.json';
    const makeApproval = (rec) =>
      JSON.stringify({
        schemaVersion: 1,
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: rec.buildId,
        project: '@onekeyhq/onekey-wallet',
        sourceCommit: rec.sourceCommit,
        packageSha256: rec.packageSha256,
        approvedBy: '@reviewer-alice',
        approvedAt: '2026-12-22T00:00:00Z',
        storeReleaseRef: `appstoreconnect://releases/${rec.buildId}`,
      });

    for (const mode of ['close', 'update', 'replacement']) {
      const sim = createRealGitGhSimulator(path.join(tmpDir, mode));
      const src = sim.git(['rev-parse', 'x']);
      const recA = makePinnedRecord({
        manifestDigest: `sha256:${'a'.repeat(64)}`,
        buildId: 'eas-ios-late-A',
        sourceCommit: src,
        packageSha256: '4'.repeat(64),
      });
      const recB = makePinnedRecord({
        manifestDigest: `sha256:${'b'.repeat(64)}`,
        buildId: 'eas-ios-late-B',
        sourceCommit: src,
        packageSha256: '5'.repeat(64),
      });
      const recC = makePinnedRecord({
        manifestDigest: `sha256:${'c'.repeat(64)}`,
        buildId: 'eas-ios-late-C',
        sourceCommit: src,
        packageSha256: '6'.repeat(64),
      });
      if (mode === 'close') {
        sim.commitFilesOnBranch(
          'x',
          {
            '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(recA, null, 2)}\n`,
          },
          'chore: pin A on x',
        );
      }
      sim.git(['branch', 'release/6.9.0', 'x']);
      sim.commitFilesOnBranch(
        'release/6.9.0',
        { [approvalPath]: makeApproval(recB) },
        'chore: approve B on release/6.9.0',
      );
      syncPinnedManifestPr({
        repo: 'OneKeyHQ/app-monorepo',
        pinnedRecord: recB,
        approvalRef: 'refs/heads/release/6.9.0',
        approvalRecordPath: approvalPath,
        randomSuffix: 'eeeeeeeeeee1',
        execFileSyncImpl: sim.execFileSyncImpl,
      });
      if (mode === 'replacement') {
        sim.commitFilesOnBranch(
          'x',
          {
            '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(recC, null, 2)}\n`,
          },
          'chore: pin C on x so PR #101 needs replacement',
        );
      }
      // Initially both release/6.9.0 and release/6.9.0-rc approve A (x has NO approval file).
      sim.commitFilesOnBranch(
        'release/6.9.0',
        { [approvalPath]: makeApproval(recA) },
        'chore: release/6.9.0 temporarily approves A',
      );
      sim.git(['branch', 'release/6.9.0-rc', 'x']);
      sim.commitFilesOnBranch(
        'release/6.9.0-rc',
        { [approvalPath]: makeApproval(recA) },
        'chore: release/6.9.0-rc approves A',
      );
      const beforeSha = sim.git([
        'rev-parse',
        'refs/heads/ota-base-manifest/v6.9.0-ios',
      ]);
      let switchedOtherRelease = false;
      assert.throws(
        () =>
          syncPinnedManifestPr({
            repo: 'OneKeyHQ/app-monorepo',
            pinnedRecord: recA,
            approvalRef: 'refs/heads/release/6.9.0-rc',
            approvalRecordPath: approvalPath,
            randomSuffix: 'eeeeeeeeeee2',
            execFileSyncImpl: (cmd, args, opts) => {
              const res = sim.execFileSyncImpl(cmd, args, opts);
              const methodIdx = args.indexOf('--method');
              const method = methodIdx >= 0 ? args[methodIdx + 1] : 'GET';
              const endpoint = String(
                args.find((a) => a.startsWith('repos/')) || '',
              );
              const trigger =
                mode === 'close'
                  ? !switchedOtherRelease && endpoint.includes('/compare/x...')
                  : !switchedOtherRelease &&
                    method === 'PUT' &&
                    endpoint.includes('/contents/');
              if (trigger) {
                switchedOtherRelease = true;
                sim.commitFilesOnBranch(
                  'release/6.9.0',
                  { [approvalPath]: makeApproval(recB) },
                  'chore: release/6.9.0 switches back from A to B mid-flight',
                );
              }
              return res;
            },
          }),
        /Conflicting active approvals across refs.*PR #101.*refs\/heads\/release\/6\.9\.0/,
      );
      assert.equal(switchedOtherRelease, true);
      assert.equal(sim.openPrs.length, 1);
      assert.equal(sim.openPrs[0].state, 'open');
      assert.equal(
        sim.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
        beforeSha,
      );
    }
  }));

test('rechecks live PR snapshot (title, body, state, base, head repo/ref/sha) before advancing managed ref, metadata PATCH, and raced create retry (5018044392)', () =>
  withTempDir((tmpDir) => {
    const approvalPath = '.github/ota-base-approvals/v6.9.0-ios.json';
    const manifestPath = '.github/ota-base-manifests/v6.9.0-ios.json';
    const makeApproval = (rec) =>
      JSON.stringify({
        schemaVersion: 1,
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: rec.buildId,
        project: '@onekeyhq/onekey-wallet',
        sourceCommit: rec.sourceCommit,
        packageSha256: rec.packageSha256,
        approvedBy: '@reviewer-alice',
        approvedAt: '2026-12-22T00:00:00Z',
        storeReleaseRef: `appstoreconnect://releases/${rec.buildId}`,
      });

    // 1. All 7 concurrent mutations during approval reads right before BOTH
    //    Step 3 managed-ref PATCH (5018044392) and updatePrMetadata PATCH must abort
    //    without advancing the managed branch (in pre-ref stage) or PATCHing PR #101.
    for (const stage of ['before-ref-patch', 'before-meta-patch']) {
      for (const mutation of [
        'title',
        'body',
        'state',
        'base',
        'head-repo',
        'head-ref',
        'head-sha',
      ]) {
        const sim = createRealGitGhSimulator(
          path.join(tmpDir, `${stage}-${mutation}`),
        );
        const src = sim.git(['rev-parse', 'x']);
        const recA = makePinnedRecord({
          manifestDigest: `sha256:${'a'.repeat(64)}`,
          buildId: 'eas-ios-meta-A',
          sourceCommit: src,
          packageSha256: '4'.repeat(64),
        });
        const recB = makePinnedRecord({
          manifestDigest: `sha256:${'b'.repeat(64)}`,
          buildId: 'eas-ios-meta-B',
          sourceCommit: src,
          packageSha256: '5'.repeat(64),
        });
        sim.commitReviewedApprovalOnX(
          approvalPath,
          makeApproval(recA),
          'chore: approve A',
        );
        const prA = syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: recA,
          approvalRef: 'refs/heads/x',
          approvalRecordPath: approvalPath,
          randomSuffix: 'fffffffffff1',
          execFileSyncImpl: sim.execFileSyncImpl,
        });
        assert.equal(prA.prNumber, 101);
        sim.commitReviewedApprovalOnX(
          approvalPath,
          makeApproval(recB),
          'chore: approve B',
        );

        const beforeBranchSha = sim.git([
          'rev-parse',
          'refs/heads/ota-base-manifest/v6.9.0-ios',
        ]);
        let armed = false;
        let mutated = false;
        const logStart = sim.apiLog.length;
        const expectedPattern =
          stage === 'before-ref-patch'
            ? /Open PR #101 changed or closed before updating managed branch "ota-base-manifest\/v6\.9\.0-ios"/
            : /Open PR #101 changed or closed before updating PR #101/;
        assert.throws(
          () =>
            syncPinnedManifestPr({
              repo: 'OneKeyHQ/app-monorepo',
              pinnedRecord: recB,
              approvalRef: 'refs/heads/x',
              approvalRecordPath: approvalPath,
              randomSuffix: 'fffffffffff2',
              execFileSyncImpl: (cmd, args, opts) => {
                const res = sim.execFileSyncImpl(cmd, args, opts);
                const methodIdx = args.indexOf('--method');
                const method = methodIdx >= 0 ? args[methodIdx + 1] : 'GET';
                const endpoint = String(
                  args.find((a) => a.startsWith('repos/')) || '',
                );
                if (
                  (stage === 'before-ref-patch' &&
                    method === 'PUT' &&
                    endpoint.includes(`/contents/${manifestPath}`)) ||
                  (stage === 'before-meta-patch' &&
                    method === 'PATCH' &&
                    endpoint.includes('/git/refs/heads/'))
                ) {
                  armed = true;
                }
                if (
                  !mutated &&
                  armed &&
                  method === 'GET' &&
                  endpoint.includes(`/contents/${approvalPath}`)
                ) {
                  mutated = true;
                  const pr = sim.openPrs[0];
                  if (mutation === 'title') {
                    pr.title = 'Maintainer edited title';
                  } else if (mutation === 'body') {
                    pr.body = pr.body.replace(
                      '| Approval Ref | `refs/heads/x` |',
                      '| Approval Ref | `refs/heads/release/6.9.0` |',
                    );
                  } else if (mutation === 'state') {
                    pr.state = 'closed';
                  } else if (mutation === 'base') {
                    pr.base = 'release/6.9.0';
                  } else if (mutation === 'head-repo') {
                    pr.head = {
                      ...pr.head,
                      repo: { full_name: 'external-fork/app-monorepo' },
                    };
                  } else if (mutation === 'head-ref') {
                    pr.head = { ...pr.head, ref: 'ota-base-manifest/other' };
                  } else {
                    sim.commitFilesOnBranch(
                      'ota-base-manifest/v6.9.0-ios',
                      { 'notes/after-patch.txt': 'extra commit\n' },
                      'chore: commit during approval read',
                    );
                  }
                }
                return res;
              },
            }),
          expectedPattern,
        );
        assert.equal(mutated, true);
        const writes = sim.apiLog.slice(logStart);
        assert.equal(
          writes.some(
            (c) => c.method === 'PATCH' && c.endpoint.includes('/pulls/101'),
          ),
          false,
          `${stage}/${mutation} must not PATCH PR #101`,
        );
        if (stage === 'before-ref-patch') {
          assert.equal(
            writes.some(
              (c) =>
                c.method === 'PATCH' && c.endpoint.includes('/git/refs/heads/'),
            ),
            false,
            `before-ref-patch/${mutation} must not advance managed ref`,
          );
          if (mutation !== 'head-sha') {
            assert.equal(
              sim.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
              beforeBranchSha,
              `before-ref-patch/${mutation} must leave original branch ref unchanged`,
            );
          }
        }
      }
    }

    // 2. Raced PR creation (422 already exists -> updatePrMetadata(raced[0])):
    //    succeeds when raced PR is unchanged, aborts when modified during approval reads.
    for (const mutateRaced of [false, true]) {
      const sim = createRealGitGhSimulator(
        path.join(tmpDir, `raced-${mutateRaced}`),
      );
      const src = sim.git(['rev-parse', 'x']);
      const rec = makePinnedRecord({
        manifestDigest: `sha256:${'a'.repeat(64)}`,
        buildId: 'eas-ios-raced-A',
        sourceCommit: src,
        packageSha256: '4'.repeat(64),
      });
      sim.commitReviewedApprovalOnX(
        approvalPath,
        makeApproval(rec),
        'chore: approve raced A',
      );
      let injectedRace = false;
      let mutatedRaced = false;
      const runRaced = () =>
        syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: rec,
          approvalRef: 'refs/heads/x',
          approvalRecordPath: approvalPath,
          randomSuffix: 'fffffffffff3',
          execFileSyncImpl: (cmd, args, opts) => {
            const methodIdx = args.indexOf('--method');
            const method = methodIdx >= 0 ? args[methodIdx + 1] : 'GET';
            const endpoint = String(
              args.find((a) => a.startsWith('repos/')) || '',
            );
            if (
              !injectedRace &&
              method === 'POST' &&
              endpoint.endsWith('/pulls')
            ) {
              injectedRace = true;
              sim.openPrs.push({
                number: 101,
                state: 'open',
                title: 'raced initial title',
                body: 'raced initial body',
                head: {
                  ref: 'ota-base-manifest/v6.9.0-ios',
                  repo: { full_name: 'OneKeyHQ/app-monorepo' },
                },
                base: 'x',
                html_url: 'https://github.com/OneKeyHQ/app-monorepo/pull/101',
              });
              const err = new Error(
                'gh: A pull request already exists (HTTP 422)',
              );
              err.stderr = 'gh: A pull request already exists (HTTP 422)';
              throw err;
            }
            const res = sim.execFileSyncImpl(cmd, args, opts);
            if (
              mutateRaced &&
              injectedRace &&
              !mutatedRaced &&
              method === 'GET' &&
              endpoint.includes(`/contents/${approvalPath}`)
            ) {
              mutatedRaced = true;
              sim.openPrs[0].body = 'maintainer updated raced PR body';
            }
            return res;
          },
        });

      if (mutateRaced) {
        const logStart = sim.apiLog.length;
        assert.throws(
          runRaced,
          /Open PR #101 changed or closed before updating PR #101/,
        );
        assert.equal(mutatedRaced, true);
        assert.equal(
          sim.apiLog
            .slice(logStart)
            .some(
              (c) => c.method === 'PATCH' && c.endpoint.includes('/pulls/101'),
            ),
          false,
        );
      } else {
        const res = runRaced();
        assert.equal(res.status, 'pr_updated');
        assert.equal(res.prNumber, 101);
        assert.match(sim.openPrs[0].body, /eas-ios-raced-A/);
      }
    }
  }));

test('aborts close, branch update, metadata PATCH, and replacement create when triggering release approval is revoked or mutated during cross-ref checks, while preserving normal retries (5017405857)', () =>
  withTempDir((tmpDir) => {
    const approvalPath = '.github/ota-base-approvals/v6.9.0-ios.json';
    const manifestPath = '.github/ota-base-manifests/v6.9.0-ios.json';
    const makeApproval = (rec) =>
      JSON.stringify({
        schemaVersion: 1,
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: rec.buildId,
        project: '@onekeyhq/onekey-wallet',
        sourceCommit: rec.sourceCommit,
        packageSha256: rec.packageSha256,
        approvedBy: '@reviewer-alice',
        approvedAt: '2026-12-22T00:00:00Z',
        storeReleaseRef: `appstoreconnect://releases/${rec.buildId}`,
      });
    const deleteApprovalOnBranch = (sim, branch, msg) => {
      sim.git(['checkout', branch]);
      sim.git(['rm', approvalPath]);
      sim.git(['commit', '-m', msg]);
      sim.git(['checkout', 'x']);
    };

    const cases = [
      {
        mode: 'close',
        kind: 'delete',
        expectedError:
          /Approval branch "release\/6\.9\.0-rc" moved or was deleted .* before closing obsolete PR #101/,
      },
      {
        mode: 'close',
        kind: 'mutate',
        expectedError:
          /Approval branch "release\/6\.9\.0-rc" moved or was deleted .* before closing obsolete PR #101/,
      },
      {
        mode: 'update-branch',
        kind: 'delete',
        expectedError:
          /Approval branch "release\/6\.9\.0-rc" moved or was deleted .* before updating managed branch/,
      },
      {
        mode: 'update-metadata',
        kind: 'mutate',
        expectedError:
          /Approval branch "release\/6\.9\.0-rc" moved or was deleted .* before updating PR #101/,
      },
      {
        mode: 'create-replacement',
        kind: 'delete',
        expectedError:
          /Approval branch "release\/6\.9\.0-rc" moved or was deleted .* before creating OTA base pin PR/,
      },
    ];

    for (const { mode, kind, expectedError } of cases) {
      const sim = createRealGitGhSimulator(
        path.join(tmpDir, `${mode}-${kind}`),
      );
      const src = sim.git(['rev-parse', 'x']);
      const recA = makePinnedRecord({
        manifestDigest: `sha256:${'a'.repeat(64)}`,
        buildId: 'eas-ios-rev-A',
        sourceCommit: src,
        packageSha256: '4'.repeat(64),
      });
      const recB = makePinnedRecord({
        manifestDigest: `sha256:${'b'.repeat(64)}`,
        buildId: 'eas-ios-rev-B',
        sourceCommit: src,
        packageSha256: '5'.repeat(64),
      });
      const recC = makePinnedRecord({
        manifestDigest: `sha256:${'c'.repeat(64)}`,
        buildId: 'eas-ios-rev-C',
        sourceCommit: src,
        packageSha256: '6'.repeat(64),
      });

      if (mode === 'close') {
        sim.commitFilesOnBranch(
          'x',
          { [manifestPath]: `${JSON.stringify(recA, null, 2)}\n` },
          'chore: pin A on x',
        );
      }
      sim.git(['branch', 'release/6.9.0', 'x']);
      sim.commitFilesOnBranch(
        'release/6.9.0',
        { [approvalPath]: makeApproval(recB) },
        'chore: approve B on release/6.9.0',
      );
      const prB = syncPinnedManifestPr({
        repo: 'OneKeyHQ/app-monorepo',
        pinnedRecord: recB,
        approvalRef: 'refs/heads/release/6.9.0',
        approvalRecordPath: approvalPath,
        randomSuffix: 'eeeeeee11111',
        execFileSyncImpl: sim.execFileSyncImpl,
      });
      assert.equal(prB.prNumber, 101);

      if (mode === 'create-replacement') {
        sim.commitFilesOnBranch(
          'x',
          { [manifestPath]: `${JSON.stringify(recC, null, 2)}\n` },
          'chore: pin C on x so PR #101 conflicts',
        );
      }

      // Align release/6.9.0 with targetRecord so cross-ref check passes cleanly.
      const targetRecord = mode === 'update-metadata' ? recB : recA;
      if (targetRecord !== recB) {
        sim.commitFilesOnBranch(
          'release/6.9.0',
          { [approvalPath]: makeApproval(targetRecord) },
          'chore: align release/6.9.0 with target',
        );
      }
      sim.git(['branch', 'release/6.9.0-rc', 'x']);
      sim.commitFilesOnBranch(
        'release/6.9.0-rc',
        { [approvalPath]: makeApproval(targetRecord) },
        'chore: approve target on release/6.9.0-rc',
      );

      const beforeBranchSha = sim.git([
        'rev-parse',
        'refs/heads/ota-base-manifest/v6.9.0-ios',
      ]);
      const logStart = sim.apiLog.length;
      let armed = false;
      let skippedPreMetadataCheck = false;
      let revoked = false;
      const runCaller = (execImpl) =>
        syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: targetRecord,
          approvalRef: 'refs/heads/release/6.9.0-rc',
          approvalRecordPath: approvalPath,
          randomSuffix: 'eeeeeee22222',
          execFileSyncImpl: execImpl,
        });

      assert.throws(
        () =>
          runCaller((cmd, args, opts) => {
            const res = sim.execFileSyncImpl(cmd, args, opts);
            const methodIdx = args.indexOf('--method');
            const method = methodIdx >= 0 ? args[methodIdx + 1] : 'GET';
            const endpoint = String(
              args.find((a) => a.startsWith('repos/')) || '',
            );
            if (
              (mode === 'close' && endpoint.includes('/compare/x...')) ||
              (mode === 'update-branch' &&
                method === 'PUT' &&
                endpoint.includes(`/contents/${manifestPath}`)) ||
              (mode === 'update-metadata' &&
                endpoint.includes('/compare/x...')) ||
              (mode === 'create-replacement' &&
                method === 'POST' &&
                endpoint.endsWith('/git/refs') &&
                !String(opts?.input || '').includes('/tmp-'))
            ) {
              armed = true;
            }
            // Trigger revocation/mutation on release/6.9.0-rc during assertNoCrossRefPrConflict
            // reading PR #101's origin ref (release/6.9.0) inside the final write boundary.
            if (
              armed &&
              !revoked &&
              method === 'GET' &&
              endpoint.includes('/branches/release%2F6.9.0') &&
              !endpoint.includes('6.9.0-rc')
            ) {
              if (mode === 'update-metadata' && !skippedPreMetadataCheck) {
                skippedPreMetadataCheck = true;
                return res;
              }
              revoked = true;
              if (kind === 'delete') {
                deleteApprovalOnBranch(
                  sim,
                  'release/6.9.0-rc',
                  'chore: revoke approval on release/6.9.0-rc',
                );
              } else {
                sim.commitFilesOnBranch(
                  'release/6.9.0-rc',
                  { [approvalPath]: makeApproval(recC) },
                  'chore: mutate approval on release/6.9.0-rc to C',
                );
              }
            }
            return res;
          }),
        expectedError,
      );
      assert.equal(revoked, true);
      assert.equal(sim.openPrs.length, 1);
      assert.equal(sim.openPrs[0].state, 'open');
      assert.equal(
        sim.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
        beforeBranchSha,
      );
      const writes = sim.apiLog.slice(logStart);
      assert.equal(
        writes.some(
          (c) => c.method === 'PATCH' && c.endpoint.includes('/pulls/101'),
        ),
        false,
        `${mode}/${kind} must not PATCH PR #101`,
      );
      if (mode === 'create-replacement') {
        assert.equal(
          writes.some(
            (c) => c.method === 'POST' && c.endpoint.endsWith('/pulls'),
          ),
          false,
          'create-replacement must not POST a new PR after revocation',
        );
      }

      // Restore valid approval on release/6.9.0-rc plus an unrelated commit so
      // branch tip advances cleanly: normal retry must succeed without false aborts.
      if (mode === 'close' && kind === 'delete') {
        sim.commitFilesOnBranch(
          'release/6.9.0-rc',
          {
            [approvalPath]: makeApproval(recA),
            'notes/unrelated-retry.txt': 'unrelated release note\n',
          },
          'chore: restore approval A + unrelated file for retry',
        );
        const retryLogStart = sim.apiLog.length;
        const retried = runCaller(sim.execFileSyncImpl);
        assert.equal(retried.status, 'already_pinned_on_base');
        assert.deepEqual(retried.closedObsoletePrNumbers, [101]);
        assert.equal(sim.openPrs[0].state, 'closed');
        assert.equal(
          sim.apiLog.slice(retryLogStart).some((c) => c.endpoint === 'graphql'),
          false,
          'release-only reconciliation must not invoke canonical x GraphQL provenance',
        );
      }
    }
  }));

test('validates canonical x approval on every write boundary (including deleted x approval, squash final-head review, and renamed team) for x-bound PRs, direct x jobs, and canonical overrides (5017623978, 5017790104, 5017966318, 5017966411)', () =>
  withTempDir((tmpDir) => {
    const approvalPath = '.github/ota-base-approvals/v6.9.0-ios.json';
    const manifestPath = '.github/ota-base-manifests/v6.9.0-ios.json';
    const makeApprovalObj = (rec, overrides = {}) => ({
      schemaVersion: 1,
      platform: 'ios',
      appVersion: '6.9.0',
      buildId: rec.buildId,
      project: '@onekeyhq/onekey-wallet',
      sourceCommit: rec.sourceCommit,
      packageSha256: rec.packageSha256,
      approvedBy: '@reviewer-alice',
      approvedAt: '2026-12-22T00:00:00Z',
      storeReleaseRef: `appstoreconnect://releases/${rec.buildId}`,
      ...overrides,
    });

    const cases = [
      { xState: 'invalid-schema', expectedError: /storeReleaseRef/i },
      { xState: 'missing-pr', expectedError: /not merged via a pull request/i },
      {
        xState: 'unauthorized-reviewer',
        expectedError: /CODEOWNERS|code owner|onBehalfOf/i,
      },
      {
        xState: 'deleted-on-x',
        expectedSkippedRevoked: true,
        expectedError: null,
      },
      {
        xState: 'review-on-merge-commit',
        expectedError: /non-stale APPROVED review.*on PR head/i,
      },
      {
        xState: 'review-on-older-source-commit',
        expectedError: /non-stale APPROVED review.*on PR head/i,
      },
      {
        xState: 'renamed-team-mid-run',
        expectedError: /CODEOWNERS|code owner|onBehalfOf/i,
      },
      { xState: 'valid', expectedError: null },
    ];

    for (const mode of ['update', 'close']) {
      for (const {
        xState,
        expectedError,
        expectedSkippedRevoked = false,
      } of cases) {
        const sim = createRealGitGhSimulator(
          path.join(tmpDir, `${mode}-${xState}`),
        );
        const src = sim.git(['rev-parse', 'x']);
        const recA = makePinnedRecord({
          manifestDigest: `sha256:${'a'.repeat(64)}`,
          buildId: 'eas-ios-xbound-A',
          sourceCommit: src,
          packageSha256: '4'.repeat(64),
        });
        const recB = makePinnedRecord({
          manifestDigest: `sha256:${'b'.repeat(64)}`,
          buildId: 'eas-ios-xbound-B',
          sourceCommit: src,
          packageSha256: '5'.repeat(64),
        });

        // Open an x-bound PR #101 for build A via valid canonical approval on x.
        sim.commitReviewedApprovalOnX(
          approvalPath,
          JSON.stringify(makeApprovalObj(recA)),
          'chore: approve A on x',
        );
        const prA = syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: recA,
          approvalRef: 'refs/heads/x',
          approvalRecordPath: approvalPath,
          randomSuffix: 'ddddddd11111',
          execFileSyncImpl: sim.execFileSyncImpl,
        });
        assert.equal(prA.prNumber, 101);

        // For close mode, x already pins B (so PR #101 is obsolete); for update, x pins nothing.
        const targetRec = recB;
        const extraFiles =
          mode === 'close'
            ? { [manifestPath]: `${JSON.stringify(targetRec, null, 2)}\n` }
            : {};

        // Put a same-build (targetRec) approval on x with the test's provenance state.
        let targetApprovalSha = '';
        if (xState === 'invalid-schema') {
          const broken = makeApprovalObj(targetRec);
          delete broken.storeReleaseRef;
          targetApprovalSha = sim.commitReviewedApprovalOnX(
            approvalPath,
            JSON.stringify(broken),
            'chore: invalid schema approval B on x',
            { extraFiles },
          );
        } else if (xState === 'missing-pr') {
          targetApprovalSha = sim.commitFilesOnBranch(
            'x',
            {
              ...extraFiles,
              [approvalPath]: JSON.stringify(makeApprovalObj(targetRec)),
            },
            'chore: direct unreviewed push approval B on x',
          );
        } else if (xState === 'unauthorized-reviewer') {
          targetApprovalSha = sim.commitReviewedApprovalOnX(
            approvalPath,
            JSON.stringify(makeApprovalObj(targetRec)),
            'chore: unauthorized approval B on x',
            { extraFiles, onBehalfOfTeams: [] },
          );
        } else if (xState === 'deleted-on-x') {
          // Delete x's approval file (and optionally pin B on x for close mode):
          // an x-bound PR must still require a current verified approval on x (5017966318).
          sim.git(['checkout', 'x']);
          sim.git(['rm', approvalPath]);
          for (const [relPath, content] of Object.entries(extraFiles)) {
            const fullPath = path.join(sim.repoDir, relPath);
            fs.mkdirSync(path.dirname(fullPath), { recursive: true });
            fs.writeFileSync(fullPath, content, 'utf8');
            sim.git(['add', relPath]);
          }
          sim.git(['commit', '-m', 'chore: delete approval on x']);
        } else if (
          xState === 'review-on-merge-commit' ||
          xState === 'review-on-older-source-commit'
        ) {
          // Real squash-merge topology: distinct source-branch commits vs squash commit on x (5017966411).
          sim.git(['branch', 'pr-source-b', src]);
          const olderSourceSha = sim.commitFilesOnBranch(
            'pr-source-b',
            { [approvalPath]: JSON.stringify(makeApprovalObj(recA)) },
            'chore: initial draft on PR source branch',
          );
          const finalSourceHeadSha = sim.commitFilesOnBranch(
            'pr-source-b',
            { [approvalPath]: JSON.stringify(makeApprovalObj(targetRec)) },
            'chore: final PR source head approving B',
          );
          targetApprovalSha = sim.commitFilesOnBranch(
            'x',
            {
              ...extraFiles,
              [approvalPath]: JSON.stringify(makeApprovalObj(targetRec)),
            },
            'chore: squash-merge approval B into x',
          );
          assert.notEqual(finalSourceHeadSha, targetApprovalSha);
          sim.recordMergedApprovalPr(targetApprovalSha, {
            baseRef: 'x',
            files: [approvalPath],
            headSha: finalSourceHeadSha,
            reviewCommitSha:
              xState === 'review-on-merge-commit'
                ? targetApprovalSha
                : olderSourceSha,
          });
        } else {
          // Real squash-merge topology: distinct real source head commit approved by final review.
          sim.git(['branch', 'pr-source-valid', src]);
          const finalSourceHeadSha = sim.commitFilesOnBranch(
            'pr-source-valid',
            { [approvalPath]: JSON.stringify(makeApprovalObj(targetRec)) },
            'chore: final PR source head approving B',
          );
          targetApprovalSha = sim.commitReviewedApprovalOnX(
            approvalPath,
            JSON.stringify(makeApprovalObj(targetRec)),
            'chore: valid reviewed approval B on x',
            { extraFiles, headSha: finalSourceHeadSha },
          );
          assert.notEqual(finalSourceHeadSha, targetApprovalSha);
        }

        // Release branch also approves targetRec and invokes syncPinnedManifestPr.
        sim.git(['branch', 'release/6.9.0', src]);
        sim.commitFilesOnBranch(
          'release/6.9.0',
          { [approvalPath]: JSON.stringify(makeApprovalObj(targetRec)) },
          'chore: approve B on release/6.9.0',
        );

        const beforeSha = sim.git([
          'rev-parse',
          'refs/heads/ota-base-manifest/v6.9.0-ios',
        ]);
        const logStart = sim.apiLog.length;
        let renamedTeam = false;
        const runRelease = () =>
          syncPinnedManifestPr({
            repo: 'OneKeyHQ/app-monorepo',
            pinnedRecord: targetRec,
            approvalRef: 'refs/heads/release/6.9.0',
            approvalRecordPath: approvalPath,
            randomSuffix: 'ddddddd22222',
            execFileSyncImpl: (cmd, args, opts) => {
              const res = sim.execFileSyncImpl(cmd, args, opts);
              if (
                xState === 'renamed-team-mid-run' &&
                !renamedTeam &&
                args.includes('graphql')
              ) {
                // Rename attesting team on GitHub after first provenance check WITHOUT moving x.
                renamedTeam = true;
                const mergedPr = sim.mergedPrsByCommit.get(
                  targetApprovalSha.toLowerCase(),
                );
                mergedPr.reviews[0].onBehalfOf.nodes[0].combinedSlug =
                  'onekeyhq/renamed-reviewers';
              }
              return res;
            },
          });

        if (expectedSkippedRevoked) {
          const res = runRelease();
          assert.equal(res.status, 'skipped_superseded');
          assert.equal(res.superseded, true);
          assert.equal(res.deleted, true);
          assert.equal(res.conflictBranch, 'x');
          assert.match(res.reason, /deleted\/revoked on canonical branch "x"/);
          assert.equal(sim.openPrs[0].state, 'open');
          assert.equal(
            sim.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
            beforeSha,
          );
          assert.equal(
            sim.apiLog
              .slice(logStart)
              .some(
                (c) =>
                  c.method === 'PATCH' && c.endpoint.includes('/pulls/101'),
              ),
            false,
            `${mode}/${xState} must not mutate or close x-bound PR #101`,
          );
        } else if (expectedError) {
          assert.throws(runRelease, expectedError);
          if (xState === 'renamed-team-mid-run') {
            assert.equal(renamedTeam, true);
          }
          assert.equal(sim.openPrs[0].state, 'open');
          assert.equal(
            sim.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
            beforeSha,
          );
          assert.equal(
            sim.apiLog
              .slice(logStart)
              .some(
                (c) =>
                  c.method === 'PATCH' && c.endpoint.includes('/pulls/101'),
              ),
            false,
            `${mode}/${xState} must not mutate or close x-bound PR #101`,
          );
        } else {
          const res = runRelease();
          if (mode === 'close') {
            assert.equal(res.status, 'already_pinned_on_base');
            assert.deepEqual(res.closedObsoletePrNumbers, [101]);
            assert.equal(sim.openPrs[0].state, 'closed');
          } else {
            assert.equal(res.status, 'pr_updated');
            assert.equal(res.prNumber, 101);
          }
          // Provenance must refresh at write boundaries rather than relying on a stale SHA cache.
          const graphqlCalls = sim.apiLog
            .slice(logStart)
            .filter((c) => c.endpoint === 'graphql');
          assert.ok(
            graphqlCalls.length >= 2,
            `${mode}/valid should refresh canonical x provenance at write boundaries`,
          );
          const reconciliationCalls = sim.apiLog.slice(logStart);
          const managedWrites = reconciliationCalls.flatMap((call, index) =>
            call.method === 'PATCH' &&
            (call.endpoint.includes('/pulls/101') ||
              call.endpoint.includes('/git/refs/heads/ota-base-manifest'))
              ? [index]
              : [],
          );
          assert.ok(managedWrites.length > 0);
          for (const index of managedWrites) {
            assert.match(
              reconciliationCalls[index - 2].endpoint,
              /\/commits\/[0-9a-f]{40}\/pulls\?/,
            );
            assert.match(
              reconciliationCalls[index - 1].endpoint,
              /\/git\/ref\/heads\/x$/,
            );
          }
        }
      }
    }

    // Direct x job AND prior canonical override job must both abort if team slug is
    // renamed mid-run without moving x.
    for (const callerMode of ['direct-x', 'canonical-override']) {
      const sim = createRealGitGhSimulator(
        path.join(tmpDir, `renamed-${callerMode}`),
      );
      const src = sim.git(['rev-parse', 'x']);
      const recA = makePinnedRecord({
        manifestDigest: `sha256:${'a'.repeat(64)}`,
        buildId: 'eas-ios-team-A',
        sourceCommit: src,
        packageSha256: '4'.repeat(64),
      });
      const recB = makePinnedRecord({
        manifestDigest: `sha256:${'b'.repeat(64)}`,
        buildId: 'eas-ios-team-B',
        sourceCommit: src,
        packageSha256: '5'.repeat(64),
      });
      sim.git(['branch', 'release/6.9.0', src]);
      sim.commitFilesOnBranch(
        'release/6.9.0',
        { [approvalPath]: JSON.stringify(makeApprovalObj(recA)) },
        'chore: approve A on release/6.9.0',
      );
      const prA = syncPinnedManifestPr({
        repo: 'OneKeyHQ/app-monorepo',
        pinnedRecord: recA,
        approvalRef: 'refs/heads/release/6.9.0',
        approvalRecordPath: approvalPath,
        randomSuffix: 'ddddddd33333',
        execFileSyncImpl: sim.execFileSyncImpl,
      });
      assert.equal(prA.prNumber, 101);

      const approvalSha = sim.commitReviewedApprovalOnX(
        approvalPath,
        JSON.stringify(makeApprovalObj(recB)),
        'chore: approve B on x',
      );
      if (callerMode === 'canonical-override') {
        sim.git(['branch', 'release/6.9.0-rc', src]);
        sim.commitFilesOnBranch(
          'release/6.9.0-rc',
          { [approvalPath]: JSON.stringify(makeApprovalObj(recB)) },
          'chore: approve B on release/6.9.0-rc',
        );
      }

      const beforeSha = sim.git([
        'rev-parse',
        'refs/heads/ota-base-manifest/v6.9.0-ios',
      ]);
      const logStart = sim.apiLog.length;
      let renamedTeam = false;
      assert.throws(
        () =>
          syncPinnedManifestPr({
            repo: 'OneKeyHQ/app-monorepo',
            pinnedRecord: recB,
            approvalRef:
              callerMode === 'direct-x'
                ? 'refs/heads/x'
                : 'refs/heads/release/6.9.0-rc',
            approvalRecordPath: approvalPath,
            randomSuffix: 'ddddddd44444',
            execFileSyncImpl: (cmd, args, opts) => {
              const res = sim.execFileSyncImpl(cmd, args, opts);
              if (!renamedTeam && args.includes('graphql')) {
                renamedTeam = true;
                const mergedPr = sim.mergedPrsByCommit.get(
                  approvalSha.toLowerCase(),
                );
                mergedPr.reviews[0].onBehalfOf.nodes[0].combinedSlug =
                  'onekeyhq/renamed-reviewers';
              }
              return res;
            },
          }),
        /CODEOWNERS|code owner|onBehalfOf/i,
      );
      assert.equal(renamedTeam, true);
      assert.equal(
        sim.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
        beforeSha,
      );
      assert.equal(
        sim.apiLog
          .slice(logStart)
          .some(
            (c) => c.method === 'PATCH' && c.endpoint.includes('/pulls/101'),
          ),
        false,
      );
    }
  }));

test('rechecks linked release approvals at write boundaries and requires canonical approval when a linked approval is missing', () =>
  withTempDir((tmpDir) => {
    const approvalPath = '.github/ota-base-approvals/v6.9.0-ios.json';
    const manifestPath = '.github/ota-base-manifests/v6.9.0-ios.json';
    const makeApproval = (rec) =>
      JSON.stringify({
        schemaVersion: 1,
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: rec.buildId,
        project: '@onekeyhq/onekey-wallet',
        sourceCommit: rec.sourceCommit,
        packageSha256: rec.packageSha256,
        approvedBy: '@reviewer-alice',
        approvedAt: '2026-12-22T00:00:00Z',
        storeReleaseRef: `appstoreconnect://releases/${rec.buildId}`,
      });

    for (const mode of [
      'close',
      'update',
      'canonical-override',
      'deleted-linked',
      'missing-linked-branch',
      'deleted-linked-canonical',
    ]) {
      const hasCanonicalOverride =
        mode === 'canonical-override' || mode === 'deleted-linked-canonical';
      const missingLinked =
        mode.startsWith('deleted-linked') || mode === 'missing-linked-branch';
      const sim = createRealGitGhSimulator(path.join(tmpDir, mode));
      const src = sim.git(['rev-parse', 'x']);
      const recA = makePinnedRecord({
        manifestDigest: `sha256:${'a'.repeat(64)}`,
        buildId: 'eas-ios-link-A',
        sourceCommit: src,
        packageSha256: '4'.repeat(64),
      });
      const recB = makePinnedRecord({
        manifestDigest: `sha256:${'b'.repeat(64)}`,
        buildId: 'eas-ios-link-B',
        sourceCommit: src,
        packageSha256: '5'.repeat(64),
      });
      if (mode === 'close') {
        sim.commitFilesOnBranch(
          'x',
          { [manifestPath]: `${JSON.stringify(recA, null, 2)}\n` },
          'chore: pin A on x',
        );
      }
      sim.git(['branch', 'release/6.9.0', src]);
      sim.commitFilesOnBranch(
        'release/6.9.0',
        { [approvalPath]: makeApproval(recB) },
        'chore: approve B on release/6.9.0',
      );
      const prB = syncPinnedManifestPr({
        repo: 'OneKeyHQ/app-monorepo',
        pinnedRecord: recB,
        approvalRef: 'refs/heads/release/6.9.0',
        approvalRecordPath: approvalPath,
        randomSuffix: 'ccccccc11111',
        execFileSyncImpl: sim.execFileSyncImpl,
      });
      assert.equal(prB.prNumber, 101);

      if (hasCanonicalOverride) {
        // Canonical x approves A (superseding release/6.9.0 which stays on B).
        sim.commitReviewedApprovalOnX(
          approvalPath,
          makeApproval(recA),
          'chore: canonical x approves A',
        );
      } else if (!missingLinked) {
        // Align release/6.9.0 to A so initial cross-ref check passes, with NO approval on x.
        sim.commitFilesOnBranch(
          'release/6.9.0',
          { [approvalPath]: makeApproval(recA) },
          'chore: align release/6.9.0 to A',
        );
      }

      if (mode === 'missing-linked-branch') {
        sim.git(['branch', '-D', 'release/6.9.0']);
      } else if (missingLinked) {
        sim.git(['checkout', 'release/6.9.0']);
        sim.git(['rm', approvalPath]);
        sim.git(['commit', '-m', 'chore: remove linked approval']);
        sim.git(['checkout', 'x']);
      }

      sim.git(['branch', 'release/6.9.0-rc', src]);
      sim.commitFilesOnBranch(
        'release/6.9.0-rc',
        { [approvalPath]: makeApproval(recA) },
        'chore: approve A on release/6.9.0-rc',
      );

      const beforeSha = sim.git([
        'rev-parse',
        'refs/heads/ota-base-manifest/v6.9.0-ios',
      ]);
      const logStart = sim.apiLog.length;
      let armed = false;
      let switchedLinked = false;
      const runCaller = () =>
        syncPinnedManifestPr({
          repo: 'OneKeyHQ/app-monorepo',
          pinnedRecord: recA,
          approvalRef: 'refs/heads/release/6.9.0-rc',
          approvalRecordPath: approvalPath,
          randomSuffix: 'ccccccc22222',
          execFileSyncImpl: (cmd, args, opts) => {
            const res = sim.execFileSyncImpl(cmd, args, opts);
            const methodIdx = args.indexOf('--method');
            const method = methodIdx >= 0 ? args[methodIdx + 1] : 'GET';
            const endpoint = String(
              args.find((a) => a.startsWith('repos/')) || '',
            );
            if (
              (mode === 'close' && endpoint.includes('/compare/x...')) ||
              (mode !== 'close' &&
                method === 'PUT' &&
                endpoint.includes(`/contents/${manifestPath}`))
            ) {
              armed = true;
            }
            // Mutate linked release/6.9.0 RIGHT DURING its approval read inside assertWriteBoundary.
            if (
              !missingLinked &&
              armed &&
              !switchedLinked &&
              method === 'GET' &&
              endpoint.includes('/branches/release%2F6.9.0') &&
              !endpoint.includes('6.9.0-rc')
            ) {
              switchedLinked = true;
              sim.commitFilesOnBranch(
                'release/6.9.0',
                {
                  [approvalPath]: makeApproval(recB),
                  'notes/switched.txt': 'switched back to B\n',
                },
                'chore: linked release/6.9.0 switches back to B mid-read',
              );
            }
            return res;
          },
        });

      if (hasCanonicalOverride) {
        const res = runCaller();
        assert.equal(switchedLinked, !missingLinked);
        assert.equal(res.status, 'pr_updated');
        assert.equal(res.prNumber, 101);
      } else {
        assert.throws(
          runCaller,
          missingLinked
            ? /Missing approval .*verified canonical approval is required/
            : /Approval branch "release\/6\.9\.0" moved or was deleted/,
        );
        assert.equal(switchedLinked, !missingLinked);
        assert.equal(sim.openPrs[0].state, 'open');
        assert.equal(
          sim.git(['rev-parse', 'refs/heads/ota-base-manifest/v6.9.0-ios']),
          beforeSha,
        );
        assert.equal(
          sim.apiLog
            .slice(logStart)
            .some(
              (c) => c.method === 'PATCH' && c.endpoint.includes('/pulls/101'),
            ),
          false,
        );
      }
    }
  }));

test('syncPinnedManifestPr rejects GITHUB_REPO_RE query/fragment injection and skips pin PR when approval was deleted/revoked on canonical x', () =>
  withTempDir((tmpDir) => {
    const rec = makePinnedRecord();
    for (const badRepo of [
      'OneKeyHQ/app-monorepo?ref=evil',
      'OneKeyHQ/app-monorepo#frag',
      '../evil',
      'OneKeyHQ/..',
    ]) {
      assert.throws(
        () =>
          syncPinnedManifestPr({
            repo: badRepo,
            pinnedRecord: rec,
            execFileSyncImpl: () => {
              throw new Error('must not call gh');
            },
          }),
        /Invalid GitHub repository/,
      );
    }

    // Real git simulator: approval was merged on x and copied to release/6.9.0,
    // then later DELETED/REVOKED on canonical x. Running syncPinnedManifestPr from
    // stale release/6.9.0 MUST skip with deleted=true, conflictBranch='x'!
    const sim = createRealGitGhSimulator(tmpDir);
    const approvalPath = '.github/ota-base-approvals/v6.9.0-ios.json';
    const approvalJson = JSON.stringify({
      schemaVersion: 1,
      platform: 'ios',
      appVersion: '6.9.0',
      buildId: rec.buildId,
      project: rec.project,
      sourceCommit: rec.sourceCommit,
      buildNumber: rec.buildNumber,
      packageSha256: rec.packageSha256,
      approvedBy: '@reviewer-alice',
      approvedAt: '2026-12-22T00:00:00Z',
      storeReleaseRef: 'appstoreconnect://releases/6.9.0',
    });
    sim.commitReviewedApprovalOnX(
      approvalPath,
      approvalJson,
      'chore: approve v6.9.0 ios on x',
    );
    sim.git(['branch', 'release/6.9.0', 'x']);
    // Now delete/revoke the approval record on canonical branch x
    sim.git(['checkout', 'x']);
    sim.git(['rm', approvalPath]);
    sim.git(['commit', '-m', 'chore: revoke v6.9.0 ios approval on x']);

    const res = syncPinnedManifestPr({
      repo: 'OneKeyHQ/app-monorepo',
      pinnedRecord: rec,
      approvalRef: 'refs/heads/release/6.9.0',
      approvalRecordPath: approvalPath,
      execFileSyncImpl: sim.execFileSyncImpl,
    });
    assert.equal(res.status, 'skipped_superseded');
    assert.equal(res.superseded, true);
    assert.equal(res.deleted, true);
    assert.equal(res.conflictBranch, 'x');
    assert.match(res.reason, /deleted\/revoked on canonical branch "x"/);
    assert.equal(sim.openPrs.length, 0);
  }));
