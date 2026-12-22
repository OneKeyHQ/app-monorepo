/* cspell:words oras appstoreconnect */
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const {
  PIN_PR_BASE_BRANCH,
  buildManagedCommitMessagePrefix,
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
    for (let i = 1; i < args.length; i += 1) {
      if (args[i] === '--method') {
        method = args[(i += 1)];
      } else if (args[i] === '--jq' || args[i] === '--input') {
        i += 1;
      } else if (!endpoint) {
        endpoint = args[i];
      }
    }
    const body = opts.input ? JSON.parse(opts.input) : null;
    apiLog.push({ method, endpoint, body });

    const repoPrefix = 'repos/OneKeyHQ/app-monorepo/';
    assert.ok(
      endpoint.startsWith(repoPrefix),
      `unexpected endpoint: ${endpoint}`,
    );
    const sub = endpoint.slice(repoPrefix.length);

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
    const recordA = makePinnedRecord({
      manifestDigest: `sha256:${'a'.repeat(64)}`,
      buildId: 'eas-ios-A',
      packageSha256: '4'.repeat(64),
    });
    const recordB = makePinnedRecord({
      manifestDigest: `sha256:${'b'.repeat(64)}`,
      buildId: 'eas-ios-B',
      packageSha256: '5'.repeat(64),
    });

    // 1. Approval A lands on x -> Run A creates PR #101 with A.
    sim.commitFilesOnBranch(
      'x',
      {
        [approvalPath]: JSON.stringify({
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
      },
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
    sim.commitFilesOnBranch(
      'x',
      {
        [approvalPath]: JSON.stringify({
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
      },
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

    // 4. Retry B: MUST paginate page 1 -> page 2, stop before page 3, ignore all decoys,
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
      ['1', '2'],
      'must stop paginating as soon as page 2 yields the matching PR',
    );
    assert.equal(
      retryCalls.some((c) =>
        ['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.method),
      ),
      false,
      'retry B must perform zero write API calls',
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
    const recordA = makePinnedRecord({
      manifestDigest: `sha256:${'a'.repeat(64)}`,
      buildId: 'eas-ios-branch-A',
      packageSha256: '4'.repeat(64),
    });
    const recordB = makePinnedRecord({
      manifestDigest: `sha256:${'b'.repeat(64)}`,
      buildId: 'eas-ios-branch-B',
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
    sim.commitFilesOnBranch(
      'x',
      { [approvalPath]: makeApproval(recordB) },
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
    const recordA = makePinnedRecord({
      manifestDigest: `sha256:${'a'.repeat(64)}`,
      buildId: 'eas-ios-pinned-A',
      packageSha256: '4'.repeat(64),
    });
    const recordB = makePinnedRecord({
      manifestDigest: `sha256:${'b'.repeat(64)}`,
      buildId: 'eas-ios-reverted-B',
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
    sim.commitFilesOnBranch(
      'x',
      {
        '.github/ota-base-manifests/v6.9.0-ios.json': `${JSON.stringify(recordA, null, 2)}\n`,
        [approvalPath]: makeApproval(recordB),
      },
      'chore: pin A and approve replacement B',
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
    sim.commitFilesOnBranch(
      'x',
      { [approvalPath]: makeApproval(recordA) },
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
    const recordA = makePinnedRecord({
      manifestDigest: `sha256:${'a'.repeat(64)}`,
      buildId: 'eas-ios-canon-A',
      packageSha256: '4'.repeat(64),
    });
    const recordB = makePinnedRecord({
      manifestDigest: `sha256:${'b'.repeat(64)}`,
      buildId: 'eas-ios-release-B',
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

    const setupCase = (
      name,
      { pinned, matchingRelease = false, human = false },
    ) => {
      const sim = createRealGitGhSimulator(path.join(tmpDir, name));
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
      if (human) {
        sim.commitFilesOnBranch(
          'ota-base-manifest/v6.9.0-ios',
          { 'notes/human-work.txt': 'keep me\n' },
          'chore: manual edit on pin branch',
        );
      }
      sim.commitFilesOnBranch(
        'x',
        { [approvalPath]: makeApproval(recordA) },
        'chore: approve canonical A on x',
      );
      if (matchingRelease) {
        sim.git(['branch', 'release/6.9.0-rc', 'x']);
      }
      return sim;
    };

    for (const pinned of [false, true]) {
      for (const matchingRelease of [false, true]) {
        const callerRef = matchingRelease
          ? 'refs/heads/release/6.9.0-rc'
          : 'refs/heads/x';
        const sim = setupCase(`ok-${pinned}-${matchingRelease}`, {
          pinned,
          matchingRelease,
        });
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
      const simHuman = setupCase(`human-${pinned}`, { pinned, human: true });
      const humanSha = simHuman.git([
        'rev-parse',
        'refs/heads/ota-base-manifest/v6.9.0-ios',
      ]);
      assert.throws(
        () =>
          syncPinnedManifestPr({
            repo: 'OneKeyHQ/app-monorepo',
            pinnedRecord: recordA,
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
      const simMove = setupCase(`move-${pinned}`, { pinned });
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
            pinnedRecord: recordA,
            approvalRef: 'refs/heads/x',
            approvalRecordPath: approvalPath,
            randomSuffix: '555555555555',
            execFileSyncImpl: (cmd, args, opts) => {
              if (!switchedToB && String(args[1] || '').includes('/pulls?')) {
                switchedToB = true;
                simMove.commitFilesOnBranch(
                  'x',
                  { [approvalPath]: makeApproval(recordB) },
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
    }
  }));
