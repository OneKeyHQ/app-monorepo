#!/usr/bin/env node
/* eslint-disable onekey/no-raw-error */
/* cspell:words oras */

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { checkApprovalStillCurrent } = require('./archive-ota-base-bundle');
const {
  OCI_REGISTRY,
  OCI_REPOSITORY,
  getPinnedManifestRecordPath,
  validatePinnedBaseRecord,
} = require('./ota-base-bundle-oci');

const PIN_PR_BASE_BRANCH = 'x';
const PIN_PR_BRANCH_PREFIX = 'ota-base-manifest';
const OPEN_PR_PAGE_SIZE = 100;
const MAX_OPEN_PR_PAGES = 50;
const GITHUB_REPO_RE = /^[^/\s]+\/[^/\s]+$/;
const COMMIT_SHA_RE = /^[0-9a-f]{40}$/i;
const PINNED_MANIFEST_PATH_RE =
  /^\.github\/ota-base-manifests\/v\d+\.\d+\.\d+-(?:ios|android|desktop)\.json$/;

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isManagedPinPrBranchName(headRef, defaultBranch) {
  const ref = String(headRef || '');
  const base = String(defaultBranch || '');
  if (!ref || !base) return false;
  if (ref === base) return true;
  const suffixRe = new RegExp(`^${escapeRegExp(base)}-[0-9a-f]{8}$`);
  return suffixRe.test(ref);
}

function buildManagedCommitMessagePrefix({ appVersion, platform }) {
  return `chore(ota): pin ${platform} v${appVersion} base manifest`;
}

function getTempStagingBranchName({ appVersion, platform, suffix }) {
  const cleanSuffix = String(suffix || '')
    .trim()
    .toLowerCase();
  if (!/^[0-9a-f]{6,32}$/.test(cleanSuffix)) {
    throw new Error(`Invalid temporary staging branch suffix: "${suffix}"`);
  }
  const baseName = path.posix.basename(
    getPinnedManifestRecordPath({ appVersion, platform }),
    '.json',
  );
  return `${PIN_PR_BRANCH_PREFIX}/tmp-${baseName}-${cleanSuffix}`;
}

function formatExecError(error) {
  const parts = [];
  if (error?.stderr) parts.push(String(error.stderr).trim());
  if (error?.stdout) parts.push(String(error.stdout).trim());
  if (error?.message) parts.push(String(error.message).trim());
  return parts.filter(Boolean).join('\n');
}

function isGhNotFoundError(error) {
  const text = formatExecError(error);
  return /\b404\b|not found/i.test(text);
}

function isGhAlreadyExistsError(error) {
  const text = formatExecError(error);
  return (
    /\b422\b/.test(text) &&
    /already exists|reference already exists/i.test(text)
  );
}

function getPinPrBranchName({ appVersion, platform }) {
  const recordPath = getPinnedManifestRecordPath({ appVersion, platform });
  const baseName = path.posix.basename(recordPath, '.json');
  return `${PIN_PR_BRANCH_PREFIX}/${baseName}`;
}

function formatPinnedRecordJson(record) {
  return `${JSON.stringify(record, null, 2)}\n`;
}

function buildPinPrMetadata({
  pinnedRecord,
  recordPath,
  approvalRef = '',
  workflowRunUrl = '',
  triggerSource = '',
}) {
  const shortDigest = pinnedRecord.manifestDigest.slice(0, 19);
  const title = `chore(ota): pin ${pinnedRecord.platform} v${pinnedRecord.appVersion} base manifest`;
  const commitMessage = `chore(ota): pin ${pinnedRecord.platform} v${pinnedRecord.appVersion} base manifest (${shortDigest})`;

  const rows = [
    ['Platform', `\`${pinnedRecord.platform}\``],
    ['App Version', `\`${pinnedRecord.appVersion}\``],
    ['Pinned Record Path', `\`${recordPath}\``],
    ['OCI Manifest Digest', `\`${pinnedRecord.manifestDigest}\``],
    ['Published Reference', `\`${pinnedRecord.publishedReference}\``],
    ['Source Commit', `\`${pinnedRecord.sourceCommit}\``],
    ['Build ID', `\`${pinnedRecord.buildId}\``],
    ...(pinnedRecord.buildNumber
      ? [['Build Number', `\`${pinnedRecord.buildNumber}\``]]
      : []),
    ...(pinnedRecord.profile
      ? [['Profile', `\`${pinnedRecord.profile}\``]]
      : []),
    ...(pinnedRecord.project
      ? [['Project', `\`${pinnedRecord.project}\``]]
      : []),
    ['Package SHA-256', `\`${pinnedRecord.packageSha256}\``],
    ['Metadata SHA-256', `\`${pinnedRecord.metadataSha256}\``],
    ['Base Bundle SHA-256', `\`${pinnedRecord.baseBundleSha256}\``],
    ...(pinnedRecord.assetIndexSha256
      ? [['Asset Index SHA-256', `\`${pinnedRecord.assetIndexSha256}\``]]
      : []),
    ...(pinnedRecord.hermesBytecodeVersion !== undefined
      ? [
          [
            'Hermes Bytecode Version',
            `\`${String(pinnedRecord.hermesBytecodeVersion)}\``,
          ],
        ]
      : []),
    ...(approvalRef ? [['Approval Ref', `\`${approvalRef}\``]] : []),
    ...(triggerSource ? [['Trigger Source', `\`${triggerSource}\``]] : []),
    ...(workflowRunUrl ? [['Archival Run', workflowRunUrl]] : []),
  ];

  const table = [
    '| Field | Value |',
    '| :--- | :--- |',
    ...rows.map(([k, v]) => `| ${k} | ${v} |`),
  ].join('\n');

  const body = [
    `## Official OTA Base Manifest Digest Pin (\`${pinnedRecord.platform}\` \`v${pinnedRecord.appVersion}\`)`,
    '',
    '> [!IMPORTANT]',
    '> This pull request was opened automatically after verified official OTA base archival.',
    '> **Human `@OneKeyHQ/big-fe-reviewer` CODEOWNERS approval and manual merge are required.** Auto-merge is never enabled.',
    '',
    '### Verified Provenance',
    '',
    table,
    '',
    '### Scope Guarantee',
    '',
    `- Modifies **only** \`${recordPath}\` against protected base branch \`${PIN_PR_BASE_BRANCH}\`.`,
    '- Hot-update workflows (`release-native-bundle.yml`, `release-desktop-bundle.yml`) read this file strictly from `x` and pull exclusively by immutable `@sha256:...` digest.',
    '',
  ].join('\n');

  return { title, body, commitMessage };
}

function extractApprovalRefFromPrBody(body) {
  const match = String(body || '').match(
    /^\|\s*Approval Ref\s*\|\s*`([^`\n]+)`\s*\|$/m,
  );
  return match ? match[1].trim() : '';
}

function createGhClient(execFileSyncImpl) {
  const api = (endpoint, { method = 'GET', body = null, jq = '' } = {}) => {
    const args = ['api'];
    if (method && method !== 'GET') {
      args.push('--method', method);
    }
    args.push(endpoint);
    if (jq) {
      args.push('--jq', jq);
    }
    const execOpts = {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: 8 * 1024 * 1024,
    };
    if (body !== null) {
      args.push('--input', '-');
      execOpts.input = JSON.stringify(body);
    }
    const raw = execFileSyncImpl('gh', args, execOpts);
    const trimmed = String(raw || '').trim();
    if (!trimmed) return null;
    return JSON.parse(trimmed);
  };

  const getFileAtRef = (repo, filePath, ref) => {
    try {
      const payload = api(
        `repos/${repo}/contents/${filePath}?ref=${encodeURIComponent(ref)}`,
      );
      if (
        !payload ||
        payload.type !== 'file' ||
        payload.encoding !== 'base64' ||
        typeof payload.content !== 'string'
      ) {
        return { exists: false, sha: '', content: '' };
      }
      const decoded = Buffer.from(
        payload.content.replace(/\s+/g, ''),
        'base64',
      ).toString('utf8');
      return {
        exists: true,
        sha: String(payload.sha || ''),
        content: decoded,
      };
    } catch (error) {
      if (isGhNotFoundError(error)) {
        return { exists: false, sha: '', content: '' };
      }
      throw new Error(
        `Failed to read ${filePath} at ${ref}: ${formatExecError(error)}`,
        { cause: error },
      );
    }
  };

  const getBranchRef = (repo, branch) => {
    try {
      const refObj = api(
        `repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`,
      );
      const sha = String(refObj?.object?.sha || '')
        .trim()
        .toLowerCase();
      if (!COMMIT_SHA_RE.test(sha)) {
        throw new Error(`Invalid commit SHA for branch "${branch}": "${sha}"`);
      }
      return { exists: true, sha };
    } catch (error) {
      if (isGhNotFoundError(error)) {
        return { exists: false, sha: '' };
      }
      throw new Error(
        `Failed to resolve branch "${branch}": ${formatExecError(error)}`,
        { cause: error },
      );
    }
  };

  const listOpenPrs = (repo, headBranch, baseBranch) => {
    const owner = repo.split('/')[0];
    const headParam = encodeURIComponent(`${owner}:${headBranch}`);
    const baseParam = encodeURIComponent(baseBranch);
    const list = api(
      `repos/${repo}/pulls?state=open&head=${headParam}&base=${baseParam}&per_page=10`,
    );
    return Array.isArray(list) ? list : [];
  };

  const listOpenPrsForPrefix = (repo, branchPrefix, baseBranch) => {
    const baseParam = encodeURIComponent(baseBranch);
    const expectedRepoLower = repo.toLowerCase();
    for (let page = 1; page <= MAX_OPEN_PR_PAGES; page += 1) {
      const list = api(
        `repos/${repo}/pulls?state=open&base=${baseParam}&per_page=${OPEN_PR_PAGE_SIZE}&page=${page}`,
      );
      if (!Array.isArray(list)) {
        throw new Error(
          `Unexpected GitHub pulls response on page ${page} for ${repo} (base=${baseBranch})`,
        );
      }
      const matches = list.filter((pr) => {
        const headRef = String(pr?.head?.ref || '');
        const headRepo = String(pr?.head?.repo?.full_name || '');
        return (
          headRepo.toLowerCase() === expectedRepoLower &&
          isManagedPinPrBranchName(headRef, branchPrefix)
        );
      });
      if (matches.length > 0) {
        return matches;
      }
      if (list.length < OPEN_PR_PAGE_SIZE) {
        return [];
      }
    }
    throw new Error(
      `Exceeded ${MAX_OPEN_PR_PAGES} pages (${MAX_OPEN_PR_PAGES * OPEN_PR_PAGE_SIZE} PRs) scanning open PRs targeting "${baseBranch}" in ${repo}; refusing to risk duplicate OTA pin PR creation`,
    );
  };

  return { api, getFileAtRef, getBranchRef, listOpenPrs, listOpenPrsForPrefix };
}

function syncPinnedManifestPr({
  repo,
  pinnedRecord,
  baseBranch = PIN_PR_BASE_BRANCH,
  registry = OCI_REGISTRY,
  repository = OCI_REPOSITORY,
  approvalRef = '',
  approvalRecordPath = '',
  workflowRunUrl = '',
  triggerSource = '',
  randomSuffix = '',
  execFileSyncImpl = execFileSync,
}) {
  const expectedRepo = String(repo || '').trim();
  if (!GITHUB_REPO_RE.test(expectedRepo)) {
    throw new Error(`Invalid GitHub repository "${String(repo)}"`);
  }
  const normalizedBase = String(baseBranch || '').trim();
  if (normalizedBase !== PIN_PR_BASE_BRANCH) {
    throw new Error(
      `Refusing OTA base pin PR targeting "${normalizedBase}": only protected base branch "${PIN_PR_BASE_BRANCH}" is allowed`,
    );
  }

  const validated = validatePinnedBaseRecord(pinnedRecord, {
    appVersion: pinnedRecord?.appVersion,
    platform: pinnedRecord?.platform,
    registry: pinnedRecord?.registry || registry,
    repository: pinnedRecord?.repository || repository,
  });
  const recordPath = getPinnedManifestRecordPath({
    appVersion: validated.appVersion,
    platform: validated.platform,
  });
  if (!PINNED_MANIFEST_PATH_RE.test(recordPath)) {
    throw new Error(`Unsafe pinned manifest path: ${recordPath}`);
  }
  const defaultHeadBranch = getPinPrBranchName({
    appVersion: validated.appVersion,
    platform: validated.platform,
  });
  let headBranch = defaultHeadBranch;

  const canonicalBaseRef = `refs/heads/${normalizedBase}`;
  const normalizedApprovalRef = String(approvalRef || '').trim();
  const resolvedApprovalRef =
    normalizedApprovalRef || (approvalRecordPath ? canonicalBaseRef : '');
  const resolvedApprovalPath =
    String(approvalRecordPath || '').trim() ||
    `.github/ota-base-approvals/v${validated.appVersion}-${validated.platform}.json`;
  const expectedRunId =
    validated.platform === 'desktop'
      ? validated.buildId.replace(/^gh-run-/, '')
      : '';

  const expectedApprovalCheck = {
    repo: expectedRepo,
    approvalRecordPath: resolvedApprovalPath,
    expectedBuildId: validated.buildId,
    expectedRunId,
    expectedSourceCommit: validated.sourceCommit,
    expectedPackageSha256: validated.packageSha256,
    execFileSyncImpl,
  };

  // 0. If bound to a live approval record on a protected branch, confirm the approval
  //    has not been superseded or deleted on the triggering ref OR on canonical `x`.
  if (approvalRef || approvalRecordPath) {
    const liveApproval = checkApprovalStillCurrent({
      ...expectedApprovalCheck,
      ref: resolvedApprovalRef,
    });
    if (!liveApproval.current) {
      return {
        status: 'skipped_superseded',
        superseded: true,
        deleted: Boolean(liveApproval.deleted),
        ...(liveApproval.conflictBranch
          ? { conflictBranch: liveApproval.conflictBranch }
          : {}),
        reason: liveApproval.reason,
        baseBranch: normalizedBase,
        headBranch,
        recordPath,
        manifestDigest: validated.manifestDigest,
        prNumber: null,
        prUrl: '',
      };
    }
  }
  const recordContent = formatPinnedRecordJson({
    ...validated,
    ...(pinnedRecord?.hermesBytecodeVersion !== undefined
      ? { hermesBytecodeVersion: pinnedRecord.hermesBytecodeVersion }
      : {}),
    ...(pinnedRecord?.hermesReleaseVersion
      ? { hermesReleaseVersion: pinnedRecord.hermesReleaseVersion }
      : {}),
  });
  const { title, body, commitMessage } = buildPinPrMetadata({
    pinnedRecord: {
      ...validated,
      ...(pinnedRecord?.hermesBytecodeVersion !== undefined
        ? { hermesBytecodeVersion: pinnedRecord.hermesBytecodeVersion }
        : {}),
      ...(pinnedRecord?.hermesReleaseVersion
        ? { hermesReleaseVersion: pinnedRecord.hermesReleaseVersion }
        : {}),
    },
    recordPath,
    approvalRef: resolvedApprovalRef,
    workflowRunUrl,
    triggerSource,
  });

  const gh = createGhClient(execFileSyncImpl);
  const managedPrefix = buildManagedCommitMessagePrefix({
    appVersion: validated.appVersion,
    platform: validated.platform,
  });

  const assertNoCrossRefPrConflict = (targetPr) => {
    if (!targetPr || !resolvedApprovalRef) return;
    const prApprovalRef = extractApprovalRefFromPrBody(targetPr.body);
    if (!prApprovalRef || prApprovalRef === resolvedApprovalRef) return;
    if (!/^refs\/heads\/(?:x|release\/.+)$/.test(prApprovalRef)) return;
    let originCheck;
    try {
      originCheck = checkApprovalStillCurrent({
        ...expectedApprovalCheck,
        ref: prApprovalRef,
        checkCanonicalBase: false,
      });
    } catch (error) {
      if (isGhNotFoundError(error)) {
        // Originating release branch no longer exists -> no active conflict.
        return;
      }
      throw error;
    }
    if (!originCheck.current && !originCheck.deleted) {
      // If the conflicting PR is bound to a release/* branch, resolve via a fresh
      // live check on canonical `x` (covering both `x` and matching `release/*`
      // callers while blocking mid-flight switches and missing-`x` conflicts).
      if (/^refs\/heads\/release\/.+$/.test(prApprovalRef)) {
        const canonicalCheck = checkApprovalStillCurrent({
          ...expectedApprovalCheck,
          ref: canonicalBaseRef,
          checkCanonicalBase: false,
        });
        if (canonicalCheck.current) {
          return;
        }
      }
      throw new Error(
        `Conflicting active approvals across refs for ${recordPath}: open pin PR #${targetPr.number} is bound to ${prApprovalRef} which still approves a different build (${originCheck.reason}), while ${resolvedApprovalRef} proposes ${validated.buildId} (${validated.manifestDigest}). Align or remove the stale approval on ${prApprovalRef} or close PR #${targetPr.number} manually before retrying.`,
      );
    }
  };

  const reconcileAlreadyPinnedOnBase = (openPrs) => {
    const closedObsoletePrNumbers = [];
    const closedObsoletePrUrls = [];
    for (const stalePr of openPrs) {
      assertNoCrossRefPrConflict(stalePr);
      const staleHeadBranch = String(stalePr?.head?.ref || '');
      const staleHeadRef = staleHeadBranch
        ? gh.getBranchRef(expectedRepo, staleHeadBranch)
        : { exists: false, sha: '' };
      if (!staleHeadRef.exists) {
        throw new Error(
          `Base branch "${normalizedBase}" already pins ${validated.buildId} (${validated.manifestDigest}), but open PR #${stalePr.number} ("${staleHeadBranch}") could not be verified for automated closure. Inspect and close PR #${stalePr.number} manually.`,
        );
      }
      const staleCompare = gh.api(
        `repos/${expectedRepo}/compare/${encodeURIComponent(normalizedBase)}...${staleHeadRef.sha}`,
        {
          jq: '{status: .status, total_commits: .total_commits, files: [.files[].filename], commitMessages: [.commits[].commit.message]}',
        },
      );
      const staleFiles = Array.isArray(staleCompare?.files)
        ? staleCompare.files
        : [];
      const staleMessages = Array.isArray(staleCompare?.commitMessages)
        ? staleCompare.commitMessages
        : [];
      const staleIsManagedSingleFile =
        staleFiles.length === 1 &&
        staleFiles[0] === recordPath &&
        staleMessages.length > 0 &&
        staleMessages.every((msg) =>
          String(msg || '')
            .trim()
            .startsWith(managedPrefix),
        );
      if (!staleIsManagedSingleFile) {
        throw new Error(
          `Base branch "${normalizedBase}" already pins ${validated.buildId} (${validated.manifestDigest}), but open PR #${stalePr.number} ("${staleHeadBranch}") contains non-automated or out-of-scope changes (files=[${staleFiles.join(', ')}], commits=${staleMessages.length}). Inspect and close PR #${stalePr.number} manually.`,
        );
      }
      const closureNotice = [
        '> [!WARNING]',
        `> **Closed automatically (obsolete replacement PR)**: live release approval returned to build \`${validated.buildId}\` (\`${validated.manifestDigest}\`), which is already pinned on \`${normalizedBase}\`${workflowRunUrl ? ` (${workflowRunUrl})` : ''}.`,
        '',
      ].join('\n');
      const existingBody = String(stalePr.body || '');
      const closedBody = existingBody.startsWith(
        '> [!WARNING]\n> **Closed automatically',
      )
        ? existingBody
        : `${closureNotice}${existingBody}`;
      gh.api(`repos/${expectedRepo}/pulls/${stalePr.number}`, {
        method: 'PATCH',
        body: { state: 'closed', body: closedBody },
      });
      closedObsoletePrNumbers.push(stalePr.number);
      closedObsoletePrUrls.push(String(stalePr.html_url || ''));
    }
    return {
      status: 'already_pinned_on_base',
      baseBranch: normalizedBase,
      headBranch,
      recordPath,
      manifestDigest: validated.manifestDigest,
      prNumber: null,
      prUrl: '',
      ...(closedObsoletePrNumbers.length > 0
        ? { closedObsoletePrNumbers, closedObsoletePrUrls }
        : {}),
    };
  };

  // 1. Inspect base branch `x` and any open managed PR(s) for this target
  //    (including replacement -8hex branches created after a prior squash-merge).
  const baseFile = gh.getFileAtRef(expectedRepo, recordPath, normalizedBase);
  const openTargetPrs = gh.listOpenPrsForPrefix(
    expectedRepo,
    defaultHeadBranch,
    normalizedBase,
  );
  if (baseFile.exists && baseFile.content === recordContent) {
    return reconcileAlreadyPinnedOnBase(openTargetPrs);
  }

  // 2. Inspect the selected open PR (if any) and its head branch.
  const existingPr = openTargetPrs[0] || null;
  if (existingPr?.head?.ref) {
    headBranch = String(existingPr.head.ref);
  }
  let existingHead = gh.getBranchRef(expectedRepo, headBranch);

  const ensureOpenPr = (commitSha, mutatedBranch) => {
    if (existingPr) {
      const needsMetadataUpdate =
        mutatedBranch ||
        existingPr.title !== title ||
        String(existingPr.body || '') !== body;
      if (needsMetadataUpdate) {
        gh.api(`repos/${expectedRepo}/pulls/${existingPr.number}`, {
          method: 'PATCH',
          body: { title, body },
        });
      }
      return {
        status: mutatedBranch ? 'pr_updated' : 'pr_already_up_to_date',
        baseBranch: normalizedBase,
        headBranch,
        recordPath,
        manifestDigest: validated.manifestDigest,
        commitSha,
        prNumber: existingPr.number,
        prUrl: String(existingPr.html_url || ''),
      };
    }

    try {
      const created = gh.api(`repos/${expectedRepo}/pulls`, {
        method: 'POST',
        body: {
          title,
          head: headBranch,
          base: normalizedBase,
          body,
          maintainer_can_modify: true,
        },
      });
      return {
        status: 'pr_created',
        baseBranch: normalizedBase,
        headBranch,
        recordPath,
        manifestDigest: validated.manifestDigest,
        commitSha,
        prNumber: created?.number ?? null,
        prUrl: String(created?.html_url || ''),
      };
    } catch (error) {
      if (isGhAlreadyExistsError(error)) {
        const raced = gh.listOpenPrs(expectedRepo, headBranch, normalizedBase);
        if (raced[0]) {
          gh.api(`repos/${expectedRepo}/pulls/${raced[0].number}`, {
            method: 'PATCH',
            body: { title, body },
          });
          return {
            status: 'pr_updated',
            baseBranch: normalizedBase,
            headBranch,
            recordPath,
            manifestDigest: validated.manifestDigest,
            commitSha,
            prNumber: raced[0].number,
            prUrl: String(raced[0].html_url || ''),
          };
        }
      }
      throw new Error(
        `Failed to create OTA base pin PR (${headBranch} -> ${normalizedBase}): ${formatExecError(error)}`,
        { cause: error },
      );
    }
  };

  let existingIsEmptyAncestor = false;
  if (existingHead.exists) {
    const headCompare = gh.api(
      `repos/${expectedRepo}/compare/${encodeURIComponent(normalizedBase)}...${existingHead.sha}`,
      {
        jq: '{status: .status, total_commits: .total_commits, files: [.files[].filename], commitMessages: [.commits[].commit.message]}',
      },
    );
    const changedFiles = Array.isArray(headCompare?.files)
      ? headCompare.files
      : [];
    const commitMessages = Array.isArray(headCompare?.commitMessages)
      ? headCompare.commitMessages
      : [];
    const isSingleTargetFile =
      changedFiles.length === 1 && changedFiles[0] === recordPath;
    existingIsEmptyAncestor =
      changedFiles.length === 0 &&
      Number(headCompare?.total_commits ?? 0) === 0 &&
      (headCompare?.status === 'behind' || headCompare?.status === 'identical');
    const allCommitsManaged =
      commitMessages.length > 0 &&
      commitMessages.every((msg) =>
        String(msg || '')
          .trim()
          .startsWith(managedPrefix),
      );

    const headFile = gh.getFileAtRef(
      expectedRepo,
      recordPath,
      existingHead.sha,
    );
    if (
      headFile.exists &&
      headFile.content === recordContent &&
      isSingleTargetFile &&
      allCommitsManaged &&
      (!baseFile.exists || existingPr || headCompare?.status === 'ahead')
    ) {
      // Branch already has the exact target record and touches ONLY recordPath.
      // Avoid pushing a new commit so any in-progress human CODEOWNERS review is preserved,
      // and allow retries to open a PR when a prior run created the branch ahead of `x`
      // before failing to open the PR.
      return ensureOpenPr(existingHead.sha, false);
    }

    // Before mutating an existing open PR for a different build, ensure another
    // protected branch does not still hold an active conflicting approval.
    assertNoCrossRefPrConflict(existingPr);

    // Never overwrite an existing branch unless we verify it is exclusively
    // managed by this automation and touches no files outside recordPath.
    if (
      (!isSingleTargetFile && !existingIsEmptyAncestor) ||
      (!existingIsEmptyAncestor && !allCommitsManaged)
    ) {
      throw new Error(
        `Refusing to update existing branch "${headBranch}": branch contains non-automated or out-of-scope changes (files=[${changedFiles.join(', ')}], commits=${commitMessages.length}). Preserve or delete "${headBranch}" manually before retrying.`,
      );
    }

    // After a prior pin PR is squash-merged into `x` and its branch is retained,
    // `headBranch` is diverged from `x` while `x` already carries `recordPath`.
    // Parenting a replacement on that stale branch causes an add/add merge conflict.
    // Instead, leave the retained branch untouched and open the replacement PR from
    // a fresh branch based directly on current `x`.
    if (
      !existingPr &&
      !existingIsEmptyAncestor &&
      baseFile.exists &&
      headCompare?.status === 'diverged'
    ) {
      const shortDigestHex = validated.manifestDigest
        .slice('sha256:'.length, 'sha256:'.length + 8)
        .toLowerCase();
      headBranch = `${defaultHeadBranch}-${shortDigestHex}`;
      existingHead = gh.getBranchRef(expectedRepo, headBranch);
      if (existingHead.exists) {
        const replacementCompare = gh.api(
          `repos/${expectedRepo}/compare/${encodeURIComponent(normalizedBase)}...${existingHead.sha}`,
          {
            jq: '{status: .status, total_commits: .total_commits, files: [.files[].filename], commitMessages: [.commits[].commit.message]}',
          },
        );
        const repFiles = Array.isArray(replacementCompare?.files)
          ? replacementCompare.files
          : [];
        const repMessages = Array.isArray(replacementCompare?.commitMessages)
          ? replacementCompare.commitMessages
          : [];
        const repSingle = repFiles.length === 1 && repFiles[0] === recordPath;
        const repManaged =
          repMessages.length > 0 &&
          repMessages.every((msg) =>
            String(msg || '')
              .trim()
              .startsWith(managedPrefix),
          );
        const repFile = gh.getFileAtRef(
          expectedRepo,
          recordPath,
          existingHead.sha,
        );
        if (
          repFile.exists &&
          repFile.content === recordContent &&
          repSingle &&
          repManaged
        ) {
          return ensureOpenPr(existingHead.sha, false);
        }
        if (!repSingle || !repManaged) {
          throw new Error(
            `Refusing to update existing replacement branch "${headBranch}": branch contains non-automated or out-of-scope changes.`,
          );
        }
      }
    }
  }

  // 3. Build a clean, GitHub-signed single-file commit on a valid temporary staging ref
  //    (no leading dot in path segments) and update headBranch ONLY via strict
  //    fast-forward (`force: false`) — never force-pushing so concurrent commits
  //    cannot be silently overwritten.
  const baseRef = gh.getBranchRef(expectedRepo, normalizedBase);
  if (!baseRef.exists) {
    throw new Error(
      `Base branch "${normalizedBase}" not found in ${expectedRepo}`,
    );
  }
  const baseFileAtSha = gh.getFileAtRef(expectedRepo, recordPath, baseRef.sha);
  if (baseFileAtSha.exists && baseFileAtSha.content === recordContent) {
    return reconcileAlreadyPinnedOnBase(openTargetPrs);
  }

  // When updating an existing managed branch with active commits, parent directly on
  // the verified existingHead.sha so PATCH force:false atomically rejects any
  // concurrent commit that lands between compare and ref update.
  // When creating a new branch or updating an already-merged ancestor branch,
  // parent directly on current baseRef.sha (still a strict fast-forward).
  const parentSha =
    existingHead.exists && !existingIsEmptyAncestor
      ? existingHead.sha
      : baseRef.sha;
  const parentFile =
    parentSha === baseRef.sha
      ? baseFileAtSha
      : gh.getFileAtRef(expectedRepo, recordPath, parentSha);

  const suffix =
    String(randomSuffix || '').trim() || crypto.randomBytes(6).toString('hex');
  const tmpBranch = getTempStagingBranchName({
    appVersion: validated.appVersion,
    platform: validated.platform,
    suffix,
  });
  gh.api(`repos/${expectedRepo}/git/refs`, {
    method: 'POST',
    body: {
      ref: `refs/heads/${tmpBranch}`,
      sha: parentSha,
    },
  });

  let newCommitSha = '';
  try {
    const putBody = {
      message: commitMessage,
      content: Buffer.from(recordContent, 'utf8').toString('base64'),
      branch: tmpBranch,
      ...(parentFile.exists && parentFile.sha ? { sha: parentFile.sha } : {}),
    };
    const putResult = gh.api(`repos/${expectedRepo}/contents/${recordPath}`, {
      method: 'PUT',
      body: putBody,
    });
    newCommitSha = String(putResult?.commit?.sha || '')
      .trim()
      .toLowerCase();
    if (!COMMIT_SHA_RE.test(newCommitSha)) {
      throw new Error(
        `GitHub Contents API did not return a valid commit SHA for ${recordPath}`,
      );
    }

    // Fail closed if either the new commit or the resulting PR diff vs base touches
    // anything other than the single target record.
    const commitDiffCheck = gh.api(
      `repos/${expectedRepo}/compare/${parentSha}...${newCommitSha}`,
      { jq: '{files: [.files[].filename]}' },
    );
    const commitDiffFiles = Array.isArray(commitDiffCheck?.files)
      ? commitDiffCheck.files
      : [];
    if (commitDiffFiles.length !== 1 || commitDiffFiles[0] !== recordPath) {
      throw new Error(
        `Refusing to update OTA base pin PR branch: expected commit diff to contain only [${recordPath}], got [${commitDiffFiles.join(', ')}]`,
      );
    }
    if (parentSha !== baseRef.sha) {
      const prDiffCheck = gh.api(
        `repos/${expectedRepo}/compare/${encodeURIComponent(normalizedBase)}...${newCommitSha}`,
        { jq: '{files: [.files[].filename]}' },
      );
      const prDiffFiles = Array.isArray(prDiffCheck?.files)
        ? prDiffCheck.files
        : [];
      if (prDiffFiles.length !== 1 || prDiffFiles[0] !== recordPath) {
        throw new Error(
          `Refusing to update OTA base pin PR branch: expected PR diff against ${normalizedBase} to contain only [${recordPath}], got [${prDiffFiles.join(', ')}]`,
        );
      }
    }

    if (existingHead.exists) {
      try {
        gh.api(
          `repos/${expectedRepo}/git/refs/heads/${encodeURIComponent(headBranch)}`,
          {
            method: 'PATCH',
            body: { sha: newCommitSha, force: false },
          },
        );
      } catch (error) {
        throw new Error(
          `Refusing non-fast-forward update on "${headBranch}" (concurrent commit landed after ${existingHead.sha}); existing branch commits were preserved untouched. Inspect "${headBranch}" and retry: ${formatExecError(error)}`,
          { cause: error },
        );
      }
    } else {
      try {
        gh.api(`repos/${expectedRepo}/git/refs`, {
          method: 'POST',
          body: {
            ref: `refs/heads/${headBranch}`,
            sha: newCommitSha,
          },
        });
      } catch (error) {
        if (isGhAlreadyExistsError(error)) {
          throw new Error(
            `Concurrent branch creation detected on "${headBranch}"; refusing to force-update existing branch. Inspect "${headBranch}" and re-run this job to retry safely.`,
            { cause: error },
          );
        }
        throw error;
      }
    }
  } finally {
    try {
      gh.api(
        `repos/${expectedRepo}/git/refs/heads/${encodeURIComponent(tmpBranch)}`,
        { method: 'DELETE' },
      );
    } catch (cleanupError) {
      // Best-effort cleanup of temporary staging ref; emit diagnostic warning to
      // stderr so stdout JSON remains parseable while stray refs stay observable.
      console.warn(
        `[ota-base-pin-pr] Warning: failed to delete temporary staging ref "${tmpBranch}" in ${expectedRepo}: ${formatExecError(cleanupError)}`,
      );
    }
  }

  return ensureOpenPr(newCommitSha, true);
}

function parseCliArgs(argv) {
  const command = argv[0] || 'help';
  const flags = {
    '--repo': 'repo',
    '--result-path': 'resultPath',
    '--pinned-record-path': 'pinnedRecordPath',
    '--base-branch': 'baseBranch',
    '--approval-ref': 'approvalRef',
    '--approval-record-path': 'approvalRecordPath',
    '--workflow-run-url': 'workflowRunUrl',
    '--trigger-source': 'triggerSource',
  };
  const options = {};
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      return { command: 'help', options: {} };
    }
    const key = flags[arg];
    if (!key) {
      throw new Error(`Unknown argument: ${arg}`);
    }
    if (i + 1 >= argv.length) {
      throw new Error(`Missing value for ${arg}`);
    }
    i += 1;
    options[key] = argv[i];
  }
  return { command, options };
}

function runCli(argv = process.argv.slice(2)) {
  const { command, options } = parseCliArgs(argv);
  if (command === 'help') {
    console.log(
      [
        'Usage:',
        '  node development/scripts/ota-base-pin-pr.js sync --repo <owner/repo> (--result-path <archive-result.json> | --pinned-record-path <pinned.json>) [--base-branch x] [--workflow-run-url <url>] [--trigger-source <src>]',
      ].join('\n'),
    );
    return 0;
  }
  if (command !== 'sync') {
    throw new Error(`Unknown command: ${command}`);
  }
  let pinnedRecord = null;
  if (options.resultPath) {
    const parsed = JSON.parse(fs.readFileSync(options.resultPath, 'utf8'));
    pinnedRecord = parsed?.pinnedRecord || null;
  } else if (options.pinnedRecordPath) {
    pinnedRecord = JSON.parse(
      fs.readFileSync(options.pinnedRecordPath, 'utf8'),
    );
  }
  if (!pinnedRecord) {
    throw new Error(
      'sync requires --result-path (containing pinnedRecord) or --pinned-record-path',
    );
  }
  const result = syncPinnedManifestPr({
    repo: options.repo,
    pinnedRecord,
    baseBranch: options.baseBranch || PIN_PR_BASE_BRANCH,
    approvalRef: options.approvalRef || '',
    approvalRecordPath: options.approvalRecordPath || '',
    workflowRunUrl: options.workflowRunUrl || '',
    triggerSource: options.triggerSource || '',
  });
  console.log(JSON.stringify(result, null, 2));
  return 0;
}

if (require.main === module) {
  try {
    process.exit(runCli());
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

module.exports = {
  PIN_PR_BASE_BRANCH,
  PIN_PR_BRANCH_PREFIX,
  buildManagedCommitMessagePrefix,
  buildPinPrMetadata,
  extractApprovalRefFromPrBody,
  formatPinnedRecordJson,
  getPinPrBranchName,
  getTempStagingBranchName,
  isManagedPinPrBranchName,
  runCli,
  syncPinnedManifestPr,
};
