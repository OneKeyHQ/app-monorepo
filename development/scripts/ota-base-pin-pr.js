#!/usr/bin/env node
/* eslint-disable onekey/no-raw-error */
/* cspell:words oras */

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const {
  checkApprovalStillCurrent,
  resolveCodeownersForPath,
  validateDesktopReleaseApprovalRecord,
  validateMobileReleaseApprovalRecord,
  verifyReleaseApprovalProvenance,
} = require('./archive-ota-base-bundle');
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
const GITHUB_REPO_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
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

  const listAllPages = (baseEndpoint) => {
    const sep = baseEndpoint.includes('?') ? '&' : '?';
    const items = [];
    for (let page = 1; page <= MAX_OPEN_PR_PAGES; page += 1) {
      const list = api(
        `${baseEndpoint}${sep}per_page=${OPEN_PR_PAGE_SIZE}&page=${page}`,
      );
      if (!Array.isArray(list)) {
        throw new Error(
          `Unexpected GitHub list response on page ${page} for ${baseEndpoint}`,
        );
      }
      items.push(...list);
      if (list.length < OPEN_PR_PAGE_SIZE) {
        return items;
      }
    }
    throw new Error(
      `Exceeded ${MAX_OPEN_PR_PAGES} pages (${MAX_OPEN_PR_PAGES * OPEN_PR_PAGE_SIZE} items) scanning ${baseEndpoint}; refusing to risk incomplete OTA pin PR reconciliation`,
    );
  };

  const listOpenPrsForPrefix = (repo, branchPrefix, baseBranch) => {
    const baseParam = encodeURIComponent(baseBranch);
    const expectedRepoLower = repo.toLowerCase();
    return listAllPages(
      `repos/${repo}/pulls?state=open&base=${baseParam}`,
    ).filter((pr) => {
      const headRef = String(pr?.head?.ref || '');
      const headRepo = String(pr?.head?.repo?.full_name || '');
      return (
        headRepo.toLowerCase() === expectedRepoLower &&
        isManagedPinPrBranchName(headRef, branchPrefix)
      );
    });
  };

  return {
    api,
    getFileAtRef,
    getBranchRef,
    listAllPages,
    listOpenPrs,
    listOpenPrsForPrefix,
  };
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
  if (
    !GITHUB_REPO_RE.test(expectedRepo) ||
    expectedRepo.split('/').some((seg) => seg === '.' || seg === '..')
  ) {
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
  let initialCallerApprovalSnapshot = '';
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
    initialCallerApprovalSnapshot = JSON.stringify(
      liveApproval.latestApproval || null,
    );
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

  const requireBaseRef = () => {
    const ref = gh.getBranchRef(expectedRepo, normalizedBase);
    if (!ref.exists) {
      throw new Error(
        `Base branch "${normalizedBase}" not found in ${expectedRepo}`,
      );
    }
    return ref;
  };

  // 1. Snapshot base branch `x` once; any mid-flight move of `x` aborts before writes.
  const baseRef = requireBaseRef();
  const baseFile = gh.getFileAtRef(expectedRepo, recordPath, baseRef.sha);
  let verifiedCanonicalOverride = null;

  const verifyCanonicalApprovalAtBase = (prefetchedCanonicalCheck = null) => {
    const canonicalCheck =
      prefetchedCanonicalCheck ||
      checkApprovalStillCurrent({
        ...expectedApprovalCheck,
        ref: canonicalBaseRef,
        checkCanonicalBase: false,
      });
    if (
      !canonicalCheck.current ||
      !canonicalCheck.latestApproval ||
      !canonicalCheck.branchHeadSha
    ) {
      return null;
    }
    if (canonicalCheck.branchHeadSha !== baseRef.sha) {
      throw new Error(
        `Base branch "${normalizedBase}" moved (${baseRef.sha} -> ${canonicalCheck.branchHeadSha}) during canonical approval verification; aborting reconciliation.`,
      );
    }
    const validApproval =
      validated.platform === 'desktop'
        ? validateDesktopReleaseApprovalRecord(canonicalCheck.latestApproval, {
            appVersion: validated.appVersion,
            runId: expectedRunId,
            sourceCommit: validated.sourceCommit,
            buildNumber: validated.buildNumber || '',
          })
        : validateMobileReleaseApprovalRecord(canonicalCheck.latestApproval, {
            platform: validated.platform,
            appVersion: validated.appVersion,
            buildId: validated.buildId,
            sourceCommit: validated.sourceCommit,
            buildNumber: validated.buildNumber || '',
            expectedProject: validated.project || '',
          });
    const approvedPkgSha =
      validApproval.packageSha256 || validApproval.rendererPackageSha256 || '';
    if (approvedPkgSha && approvedPkgSha !== validated.packageSha256) {
      throw new Error(
        `Canonical approval package SHA-256 mismatch: expected "${validated.packageSha256}", got "${approvedPkgSha}"`,
      );
    }
    const normalizedApprovalPath =
      canonicalCheck.approvalRecordPath || resolvedApprovalPath;
    const lastCommitForPath = (sha, filePath) => {
      const list = gh.api(
        `repos/${expectedRepo}/commits?sha=${sha}&path=${encodeURIComponent(filePath)}&per_page=1`,
      );
      return Array.isArray(list) ? list[0] : null;
    };
    const governingBaseSha = String(
      lastCommitForPath(canonicalCheck.branchHeadSha, normalizedApprovalPath)
        ?.parents?.[0]?.sha || '',
    )
      .trim()
      .toLowerCase();
    const codeownersFile =
      COMMIT_SHA_RE.test(governingBaseSha) &&
      gh.getFileAtRef(expectedRepo, '.github/CODEOWNERS', governingBaseSha);
    if (
      !codeownersFile ||
      !codeownersFile.exists ||
      !codeownersFile.content.trim()
    ) {
      throw new Error(
        `Missing .github/CODEOWNERS at governing approval base revision ${governingBaseSha || 'unknown'}; refusing cross-ref override`,
      );
    }
    const resolvedOwners = resolveCodeownersForPath(
      codeownersFile.content,
      normalizedApprovalPath,
    );
    if (resolvedOwners.teamOwners.length === 0) {
      throw new Error(
        `CODEOWNERS rule for ${normalizedApprovalPath} at governing approval base revision ${governingBaseSha} lacks a team owner; refusing canonical pin write without submission-time onBehalfOf team attestation`,
      );
    }
    const teamOnlyCodeowners = `${normalizedApprovalPath} ${resolvedOwners.teamOwners.map((t) => `@${t}`).join(' ')}\n`;
    const provenance = verifyReleaseApprovalProvenance({
      repo: expectedRepo,
      ref: canonicalBaseRef,
      headSha: canonicalCheck.branchHeadSha,
      sourceCommit: validated.sourceCommit,
      approvalRecordPath: normalizedApprovalPath,
      approvalRecord: canonicalCheck.latestApproval,
      codeownersContent: teamOnlyCodeowners,
      execFileSyncImpl,
    });
    if (provenance?.codeOwnerAuthority?.type !== 'onBehalfOf') {
      throw new Error(
        `Canonical ${canonicalBaseRef} approval lacks submission-time onBehalfOf team CODEOWNERS attestation (got "${provenance?.codeOwnerAuthority?.type || 'none'}")`,
      );
    }
    // Prove via GitHub server-assigned timestamps (never git author/committer or JSON dates)
    // that .github/CODEOWNERS at governingBaseSha merged on `x` before the exact final-head
    // APPROVED review whose onBehalfOf team attestation authorized this approval.
    const lower = (v) =>
      String(v || '')
        .trim()
        .toLowerCase();
    const reviewSubmittedMs = Date.parse(
      String(provenance?.approvalReviewSubmittedAt || ''),
    );
    const codeownersCommitSha = lower(
      lastCommitForPath(governingBaseSha, '.github/CODEOWNERS')?.sha,
    );
    const codeownersPr =
      COMMIT_SHA_RE.test(codeownersCommitSha) &&
      gh
        .listAllPages(
          `repos/${expectedRepo}/commits/${codeownersCommitSha}/pulls`,
        )
        .find(
          (pr) =>
            lower(pr?.base?.repo?.full_name) === expectedRepo.toLowerCase() &&
            String(pr?.base?.ref || '').trim() === normalizedBase &&
            Boolean(pr?.merged_at) &&
            lower(pr?.merge_commit_sha) === codeownersCommitSha,
        );
    const codeownersMergedMs = Date.parse(
      String(codeownersPr?.merged_at || ''),
    );
    if (
      !Number.isFinite(reviewSubmittedMs) ||
      !Number.isFinite(codeownersMergedMs) ||
      !(codeownersMergedMs < reviewSubmittedMs)
    ) {
      throw new Error(
        `Unable to prove .github/CODEOWNERS team ownership at ${governingBaseSha} predates approval review submission on PR #${provenance.pullRequestNumber} (CODEOWNERS PR #${codeownersPr?.number || 'unverified'} merged=${codeownersPr?.merged_at || 'unknown'}, review submitted=${provenance?.approvalReviewSubmittedAt || 'unknown'}); refusing canonical reconciliation`,
      );
    }
    verifiedCanonicalOverride = {
      branchHeadSha: canonicalCheck.branchHeadSha,
      approvalCommitSha: provenance.approvalCommitSha,
    };
    return verifiedCanonicalOverride;
  };

  if (resolvedApprovalRef === canonicalBaseRef) {
    if (!verifyCanonicalApprovalAtBase()) {
      throw new Error(
        `Unable to verify canonical ${canonicalBaseRef} approval at ${baseRef.sha}; aborting reconciliation.`,
      );
    }
  }

  const assertBaseUnchanged = (actionLabel) => {
    const liveBaseRef = requireBaseRef();
    if (liveBaseRef.sha !== baseRef.sha) {
      throw new Error(
        `Base branch "${normalizedBase}" moved (${baseRef.sha} -> ${liveBaseRef.sha}) before ${actionLabel}; aborting reconciliation so existing managed branches and PRs remain untouched.`,
      );
    }
  };

  const assertCallerApprovalUnchanged = (actionLabel) => {
    assertBaseUnchanged(actionLabel);
    const liveCallerApproval =
      resolvedApprovalRef &&
      checkApprovalStillCurrent({
        ...expectedApprovalCheck,
        ref: resolvedApprovalRef,
      });
    if (
      liveCallerApproval &&
      (!liveCallerApproval.current ||
        JSON.stringify(liveCallerApproval.latestApproval || null) !==
          initialCallerApprovalSnapshot)
    ) {
      throw new Error(
        `Approval on "${resolvedApprovalRef}" changed or is no longer current before ${actionLabel} (${liveCallerApproval.reason || 'record mutated'}); aborting reconciliation so existing managed branches and PRs remain untouched.`,
      );
    }
    return String(liveCallerApproval?.branchHeadSha || '')
      .trim()
      .toLowerCase();
  };

  const assertCanonicalApprovalUnchanged = (actionLabel) => {
    if (verifiedCanonicalOverride) {
      const latest = checkApprovalStillCurrent({
        ...expectedApprovalCheck,
        ref: canonicalBaseRef,
        checkCanonicalBase: false,
      });
      if (
        !latest?.current ||
        latest.branchHeadSha !== verifiedCanonicalOverride.branchHeadSha
      ) {
        throw new Error(
          `Canonical ${canonicalBaseRef} approval revision changed before ${actionLabel} (${verifiedCanonicalOverride.branchHeadSha} -> ${latest?.branchHeadSha || 'unverified'}; ${latest?.reason || 'changed'}); aborting reconciliation so existing managed PRs remain untouched.`,
        );
      }
      if (!verifyCanonicalApprovalAtBase(latest)) {
        throw new Error(
          `Unable to verify canonical ${canonicalBaseRef} approval at ${baseRef.sha} before ${actionLabel}; aborting reconciliation.`,
        );
      }
    }
  };

  const assertApprovalBranchUnchanged = (
    approvalBranchRef,
    expectedSha,
    actionLabel,
  ) => {
    if (!approvalBranchRef || approvalBranchRef === canonicalBaseRef) {
      return;
    }
    const branchName = approvalBranchRef.slice('refs/heads/'.length);
    const liveRef = gh.getBranchRef(expectedRepo, branchName);
    if (
      !COMMIT_SHA_RE.test(expectedSha) ||
      !liveRef.exists ||
      liveRef.sha !== expectedSha
    ) {
      throw new Error(
        `Approval branch "${branchName}" moved or was deleted (${expectedSha || 'unverified'} -> ${liveRef.sha || 'missing'}) before ${actionLabel}; aborting reconciliation so existing managed branches and PRs remain untouched.`,
      );
    }
  };

  const assertPrHeadUnchanged = (targetPr, expectedHeadSha) => {
    const liveHeadBranch = String(targetPr?.head?.ref || '');
    const liveHeadRef = liveHeadBranch
      ? gh.getBranchRef(expectedRepo, liveHeadBranch)
      : { exists: false, sha: '' };
    if (!liveHeadRef.exists || liveHeadRef.sha !== expectedHeadSha) {
      throw new Error(
        `Open PR #${targetPr.number} ("${liveHeadBranch}") changed head SHA (${expectedHeadSha} -> ${liveHeadRef.sha || 'missing'}) before automated closure; refusing to close PR so concurrent or human commits are preserved.`,
      );
    }
  };

  const inspectManagedBranch = (headSha, currentBaseFile) => {
    const compare = gh.api(
      `repos/${expectedRepo}/compare/${encodeURIComponent(normalizedBase)}...${headSha}`,
      {
        jq: '{status: .status, total_commits: .total_commits, merge_base_sha: .merge_base_commit.sha, files: [.files[].filename], commitMessages: [.commits[].commit.message]}',
      },
    );
    const files = Array.isArray(compare?.files) ? compare.files : [];
    const commitMessages = Array.isArray(compare?.commitMessages)
      ? compare.commitMessages
      : [];
    const isEmptyAncestor =
      files.length === 0 &&
      Number(compare?.total_commits ?? 0) === 0 &&
      (compare?.status === 'behind' || compare?.status === 'identical');
    const mergeBaseSha = String(compare?.merge_base_sha || '')
      .trim()
      .toLowerCase();
    let baseManifestChanged = false;
    if (!isEmptyAncestor && compare?.status === 'diverged') {
      const mergeBaseFile =
        COMMIT_SHA_RE.test(mergeBaseSha) &&
        gh.getFileAtRef(expectedRepo, recordPath, mergeBaseSha);
      baseManifestChanged = Boolean(
        mergeBaseFile
          ? mergeBaseFile.exists !== Boolean(currentBaseFile?.exists) ||
              (mergeBaseFile.exists &&
                mergeBaseFile.content !== currentBaseFile.content)
          : currentBaseFile?.exists,
      );
    }
    return {
      status: String(compare?.status || ''),
      files,
      commitMessages,
      isSingleTargetFile: files.length === 1 && files[0] === recordPath,
      isEmptyAncestor,
      allCommitsManaged:
        commitMessages.length > 0 &&
        commitMessages.every((msg) =>
          String(msg || '')
            .trim()
            .startsWith(managedPrefix),
        ),
      baseManifestChanged,
    };
  };

  const assertBranchManagedOnly = (branchName, branchInfo) => {
    if (
      (!branchInfo.isSingleTargetFile && !branchInfo.isEmptyAncestor) ||
      (!branchInfo.isEmptyAncestor && !branchInfo.allCommitsManaged)
    ) {
      throw new Error(
        `Refusing to update existing branch "${branchName}": branch contains non-automated or out-of-scope changes (files=[${branchInfo.files.join(', ')}], commits=${branchInfo.commitMessages.length}). Preserve or delete "${branchName}" manually before retrying.`,
      );
    }
  };

  const assertLivePrSnapshot = (
    prNumber,
    {
      headBranch: expectedHeadBranch,
      headSha,
      expectedTitle = null,
      expectedBody = null,
      label,
      action = 'automated closure',
    },
  ) => {
    const livePr =
      prNumber && gh.api(`repos/${expectedRepo}/pulls/${prNumber}`);
    if (
      String(livePr?.state || '').toLowerCase() !== 'open' ||
      String(livePr?.base?.ref || '') !== normalizedBase ||
      String(livePr?.head?.repo?.full_name || '').toLowerCase() !==
        expectedRepo.toLowerCase() ||
      String(livePr?.head?.ref || '') !== expectedHeadBranch ||
      String(livePr?.head?.sha || '').toLowerCase() !==
        String(headSha || '').toLowerCase() ||
      (expectedTitle !== null &&
        String(livePr?.title || '') !== expectedTitle) ||
      (expectedBody !== null && String(livePr?.body || '') !== expectedBody)
    ) {
      throw new Error(`${label} changed or closed before ${action}; aborting.`);
    }
  };

  const assertNoCrossRefPrConflict = (targetPr) => {
    if (!targetPr || !resolvedApprovalRef) return null;
    const prApprovalRef = extractApprovalRefFromPrBody(targetPr.body);
    if (!prApprovalRef || prApprovalRef === resolvedApprovalRef) return null;
    if (!/^refs\/heads\/(?:x|release\/.+)$/.test(prApprovalRef)) return null;
    const isLinkedRelease = /^refs\/heads\/release\/.+$/.test(prApprovalRef);
    let originCheck;
    try {
      originCheck = checkApprovalStillCurrent({
        ...expectedApprovalCheck,
        ref: prApprovalRef,
        checkCanonicalBase: false,
      });
    } catch (error) {
      if (isLinkedRelease && isGhNotFoundError(error)) {
        if (verifyCanonicalApprovalAtBase()) {
          return null;
        }
        throw new Error(
          `Missing approval branch ${prApprovalRef} for open pin PR #${targetPr.number}; a verified canonical approval is required for automated reconciliation.`,
          { cause: error },
        );
      }
      throw error;
    }
    if (prApprovalRef === canonicalBaseRef) {
      if (originCheck.current && verifyCanonicalApprovalAtBase(originCheck)) {
        return null;
      }
      throw new Error(
        `Conflicting or missing canonical approval on ${canonicalBaseRef} for ${recordPath}: open pin PR #${targetPr.number} is bound to ${canonicalBaseRef}, which lacks a current verified approval matching ${validated.buildId} (${originCheck.reason || 'missing or unverified approval'}); refusing cross-ref update or closure from ${resolvedApprovalRef}.`,
      );
    }
    if (!originCheck.current) {
      if (isLinkedRelease && verifyCanonicalApprovalAtBase()) {
        return null;
      }
      if (originCheck.deleted) {
        throw new Error(
          `Missing approval on ${prApprovalRef} for open pin PR #${targetPr.number}; a verified canonical approval is required for automated reconciliation.`,
        );
      }
      throw new Error(
        `Conflicting active approvals across refs for ${recordPath}: open pin PR #${targetPr.number} is bound to ${prApprovalRef} which still approves a different build (${originCheck.reason}), while ${resolvedApprovalRef} proposes ${validated.buildId} (${validated.manifestDigest}). Align the approval on ${prApprovalRef} or close PR #${targetPr.number} manually before retrying.`,
      );
    }
    return isLinkedRelease
      ? {
          ref: prApprovalRef,
          sha: String(originCheck.branchHeadSha || '')
            .trim()
            .toLowerCase(),
        }
      : null;
  };

  const assertWriteBoundary = (
    actionLabel,
    { crossRefPrs = [], afterCrossRef = null } = {},
  ) => {
    const validatedTriggerSha = assertCallerApprovalUnchanged(actionLabel);
    const linkedReleaseChecks = new Map();
    crossRefPrs.filter(Boolean).forEach((pr) => {
      const check = assertNoCrossRefPrConflict(pr);
      if (check && !linkedReleaseChecks.has(check.ref)) {
        linkedReleaseChecks.set(check.ref, check.sha);
      }
    });
    if (afterCrossRef) afterCrossRef();
    assertApprovalBranchUnchanged(
      resolvedApprovalRef,
      validatedTriggerSha,
      actionLabel,
    );
    for (const [linkedRef, linkedSha] of linkedReleaseChecks.entries()) {
      assertApprovalBranchUnchanged(linkedRef, linkedSha, actionLabel);
    }
    // Refresh review evidence after the other reads and confirm the base revision last.
    assertCanonicalApprovalUnchanged(actionLabel);
    assertBaseUnchanged(actionLabel);
  };

  const closeManagedPr = (
    targetPr,
    expectedHeadSha,
    noticeTitle,
    noticeDetail,
    verifyAfterApproval = null,
  ) => {
    const closeLabel = `closing obsolete PR #${targetPr.number}`;
    assertPrHeadUnchanged(targetPr, expectedHeadSha);
    assertWriteBoundary(closeLabel, {
      crossRefPrs: [targetPr],
      afterCrossRef: () => {
        if (verifyAfterApproval) verifyAfterApproval();
        assertLivePrSnapshot(targetPr.number, {
          headBranch: String(targetPr?.head?.ref || ''),
          headSha: expectedHeadSha,
          expectedBody: String(targetPr.body || ''),
          label: `Open PR #${targetPr.number}`,
        });
        assertPrHeadUnchanged(targetPr, expectedHeadSha);
      },
    });
    const closureNotice = [
      '> [!WARNING]',
      `> **Closed automatically (${noticeTitle})**: ${noticeDetail}${workflowRunUrl ? ` (${workflowRunUrl})` : ''}.`,
      '',
    ].join('\n');
    const existingBody = String(targetPr.body || '');
    const closedBody = existingBody.startsWith(
      '> [!WARNING]\n> **Closed automatically',
    )
      ? existingBody
      : `${closureNotice}${existingBody}`;
    gh.api(`repos/${expectedRepo}/pulls/${targetPr.number}`, {
      method: 'PATCH',
      body: { state: 'closed', body: closedBody },
    });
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
      const staleInfo = inspectManagedBranch(staleHeadRef.sha, null);
      if (!staleInfo.isSingleTargetFile || !staleInfo.allCommitsManaged) {
        throw new Error(
          `Base branch "${normalizedBase}" already pins ${validated.buildId} (${validated.manifestDigest}), but open PR #${stalePr.number} ("${staleHeadBranch}") contains non-automated or out-of-scope changes (files=[${staleInfo.files.join(', ')}], commits=${staleInfo.commitMessages.length}). Inspect and close PR #${stalePr.number} manually.`,
        );
      }
      closeManagedPr(
        stalePr,
        staleHeadRef.sha,
        'obsolete replacement PR',
        `live release approval returned to build \`${validated.buildId}\` (\`${validated.manifestDigest}\`), which is already pinned on \`${normalizedBase}\``,
      );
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

  const openTargetPrs = gh.listOpenPrsForPrefix(
    expectedRepo,
    defaultHeadBranch,
    normalizedBase,
  );
  if (baseFile.exists && baseFile.content === recordContent) {
    return reconcileAlreadyPinnedOnBase(openTargetPrs);
  }

  // 2. Inspect open PRs: prefer a non-conflicting PR, and mark any managed PR
  //    whose base manifest diverged on `x` for clean replacement without force-push.
  let existingPr = null;
  let existingHead = { exists: false, sha: '' };
  let existingHeadInfo = null;
  const conflictedPrsToClose = [];
  const conflictedBranches = new Set();

  for (const pr of openTargetPrs) {
    const prHeadBranch = String(pr?.head?.ref || '');
    const prHeadRef = prHeadBranch
      ? gh.getBranchRef(expectedRepo, prHeadBranch)
      : { exists: false, sha: '' };
    const prHeadInfo = prHeadRef.exists
      ? inspectManagedBranch(prHeadRef.sha, baseFile)
      : null;
    if (prHeadInfo?.baseManifestChanged) {
      assertNoCrossRefPrConflict(pr);
      assertBranchManagedOnly(prHeadBranch, prHeadInfo);
      conflictedPrsToClose.push({ pr, headSha: prHeadRef.sha });
      conflictedBranches.add(prHeadBranch);
    } else if (!existingPr) {
      existingPr = pr;
      headBranch = prHeadBranch || headBranch;
      existingHead = prHeadRef;
      existingHeadInfo = prHeadInfo;
    }
  }

  if (!existingPr && conflictedPrsToClose.length === 0) {
    existingHead = gh.getBranchRef(expectedRepo, headBranch);
    existingHeadInfo = existingHead.exists
      ? inspectManagedBranch(existingHead.sha, baseFile)
      : null;
  }

  const finalizePrResult = (result) => {
    if (conflictedPrsToClose.length === 0) return result;
    const closed = conflictedPrsToClose.map(({ pr: oldPr, headSha }) => {
      closeManagedPr(
        oldPr,
        headSha,
        'superseded conflicted pin PR',
        `base branch \`${normalizedBase}\` updated \`${recordPath}\`; replaced by clean PR #${result.prNumber} (${result.prUrl}) for build \`${validated.buildId}\` (\`${validated.manifestDigest}\`)`,
        () =>
          assertLivePrSnapshot(result.prNumber, {
            headBranch: result.headBranch,
            headSha: result.commitSha,
            label: `Replacement PR #${result.prNumber} (before obsolete PR #${oldPr.number} closure)`,
          }),
      );
      return oldPr;
    });
    return {
      ...result,
      closedSupersededPrNumbers: closed.map((p) => p.number),
      closedSupersededPrUrls: closed.map((p) => String(p.html_url || '')),
    };
  };

  const ensureOpenPr = (commitSha, mutatedBranch) => {
    const buildResult = (status, pr) =>
      finalizePrResult({
        status,
        baseBranch: normalizedBase,
        headBranch,
        recordPath,
        manifestDigest: validated.manifestDigest,
        commitSha,
        prNumber: pr?.number ?? null,
        prUrl: String(pr?.html_url || ''),
      });
    const updatePrMetadata = (pr) => {
      const label = `updating PR #${pr.number}`;
      assertWriteBoundary(label, {
        crossRefPrs: [pr],
        afterCrossRef: () => {
          assertLivePrSnapshot(pr.number, {
            headBranch,
            headSha: commitSha,
            expectedTitle: String(pr.title || ''),
            expectedBody: String(pr.body || ''),
            label: `Open PR #${pr.number}`,
            action: label,
          });
          assertPrHeadUnchanged(pr, commitSha);
        },
      });
      gh.api(`repos/${expectedRepo}/pulls/${pr.number}`, {
        method: 'PATCH',
        body: { title, body },
      });
    };

    if (existingPr) {
      if (
        mutatedBranch ||
        existingPr.title !== title ||
        String(existingPr.body || '') !== body
      ) {
        updatePrMetadata(existingPr);
      }
      return buildResult(
        mutatedBranch ? 'pr_updated' : 'pr_already_up_to_date',
        existingPr,
      );
    }

    try {
      const createLabel = `creating OTA base pin PR on "${headBranch}"`;
      conflictedPrsToClose.forEach(({ pr, headSha }) =>
        assertPrHeadUnchanged(pr, headSha),
      );
      assertWriteBoundary(createLabel, {
        crossRefPrs: conflictedPrsToClose.map(({ pr }) => pr),
      });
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
      return buildResult('pr_created', created);
    } catch (error) {
      if (isGhAlreadyExistsError(error)) {
        const raced = gh.listOpenPrs(expectedRepo, headBranch, normalizedBase);
        if (raced[0]) {
          updatePrMetadata(raced[0]);
          return buildResult('pr_updated', raced[0]);
        }
      }
      throw new Error(
        `Failed to create OTA base pin PR (${headBranch} -> ${normalizedBase}): ${formatExecError(error)}`,
        { cause: error },
      );
    }
  };

  let existingIsEmptyAncestor = false;
  let needsReplacementBranch = conflictedPrsToClose.length > 0 && !existingPr;
  if (existingHead.exists && existingHeadInfo) {
    existingIsEmptyAncestor = existingHeadInfo.isEmptyAncestor;
    const headFile = gh.getFileAtRef(
      expectedRepo,
      recordPath,
      existingHead.sha,
    );
    if (
      headFile.exists &&
      headFile.content === recordContent &&
      existingHeadInfo.isSingleTargetFile &&
      existingHeadInfo.allCommitsManaged &&
      !existingHeadInfo.baseManifestChanged &&
      (!baseFile.exists || existingPr || existingHeadInfo.status === 'ahead')
    ) {
      assertNoCrossRefPrConflict(existingPr);
      return ensureOpenPr(existingHead.sha, false);
    }

    assertNoCrossRefPrConflict(existingPr);
    assertBranchManagedOnly(headBranch, existingHeadInfo);

    if (
      !existingPr &&
      !existingIsEmptyAncestor &&
      (existingHeadInfo.baseManifestChanged ||
        (baseFile.exists && existingHeadInfo.status === 'diverged'))
    ) {
      needsReplacementBranch = true;
    }
  }

  if (needsReplacementBranch) {
    const shortHex = (seed) =>
      crypto.createHash('sha256').update(seed).digest('hex').slice(0, 8);
    const candidateBranches = [
      ...new Set([
        `${defaultHeadBranch}-${validated.manifestDigest.slice(7, 15).toLowerCase()}`,
        `${defaultHeadBranch}-${shortHex(`${validated.manifestDigest}:${baseFile.sha || 'none'}`)}`,
        `${defaultHeadBranch}-${shortHex(`${validated.manifestDigest}:${baseRef.sha}`)}`,
      ]),
    ].filter((name) => !conflictedBranches.has(name));

    let selected = false;
    for (const candidate of candidateBranches) {
      const candidateRef = gh.getBranchRef(expectedRepo, candidate);
      if (!candidateRef.exists) {
        headBranch = candidate;
        existingHead = candidateRef;
        existingIsEmptyAncestor = false;
        selected = true;
        break;
      }
      const candidateInfo = inspectManagedBranch(candidateRef.sha, baseFile);
      assertBranchManagedOnly(candidate, candidateInfo);
      if (!candidateInfo.baseManifestChanged) {
        headBranch = candidate;
        existingHead = candidateRef;
        existingIsEmptyAncestor = candidateInfo.isEmptyAncestor;
        const candidateFile = gh.getFileAtRef(
          expectedRepo,
          recordPath,
          candidateRef.sha,
        );
        if (
          candidateFile.exists &&
          candidateFile.content === recordContent &&
          candidateInfo.isSingleTargetFile &&
          candidateInfo.allCommitsManaged
        ) {
          return ensureOpenPr(candidateRef.sha, false);
        }
        selected = true;
        break;
      }
    }
    if (!selected) {
      throw new Error(
        `Unable to allocate a clean replacement branch for ${recordPath} against "${normalizedBase}" without force-pushing.`,
      );
    }
  }

  // 3. Build a clean, GitHub-signed single-file commit on a valid temporary staging ref
  //    and update headBranch ONLY via strict fast-forward (`force: false`).
  const parentSha =
    existingHead.exists && !existingIsEmptyAncestor
      ? existingHead.sha
      : baseRef.sha;
  const parentFile =
    parentSha === baseRef.sha
      ? baseFile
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

    const refLabel = `updating managed branch "${headBranch}"`;
    conflictedPrsToClose.forEach(({ pr, headSha }) =>
      assertPrHeadUnchanged(pr, headSha),
    );
    assertWriteBoundary(refLabel, {
      crossRefPrs: [existingPr, ...conflictedPrsToClose.map(({ pr }) => pr)],
      afterCrossRef: () => {
        if (existingPr) {
          assertLivePrSnapshot(existingPr.number, {
            headBranch,
            headSha: existingHead.sha,
            expectedTitle: String(existingPr.title || ''),
            expectedBody: String(existingPr.body || ''),
            label: `Open PR #${existingPr.number}`,
            action: refLabel,
          });
        }
        conflictedPrsToClose.forEach(({ pr, headSha }) =>
          assertPrHeadUnchanged(pr, headSha),
        );
      },
    });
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
