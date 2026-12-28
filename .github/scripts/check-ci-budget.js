#!/usr/bin/env node
/* cspell:words lavamoat prebundle codacy trivy codeql */

/**
 * Static CI Performance & Cost Budget Policy Gate (V1).
 *
 * Design intent:
 * Companion to `.github/scripts/check-release-supply-chain.js`. While supply-chain
 * checks enforce security boundaries (strict installs on release/cache workflows),
 * this gate statically enforces CI speed, cache-hygiene, and runner-cost invariants
 * so a PR cannot silently regress PR latency or post-merge runner consumption
 * (e.g., removing SquashFS snapshots from core PR gates, adding unconditional
 * `push: [x]` workflows, re-enabling 100-200 MB per-PR caches, or causing
 * reusable-workflow concurrency self-cancellation).
 */

const fs = require('node:fs');
const path = require('node:path');

const YAML = require('yaml');

// Core high-concurrency PR workflows that must keep fast SquashFS snapshot mounts.
const SNAPSHOT_PR_WORKFLOWS = new Set([
  'lint.yml',
  'unittest.yml',
  'startup-graph-budget.yml',
]);

// Explicit allowlist of workflows allowed to trigger on `push` to `x`.
// Any new post-merge workflow must be explicitly reviewed and added here.
const ALLOWED_PUSH_TO_X_WORKFLOWS = new Set([
  'cache-refresh.yml',
  'dev-artifacts-dispatch.yml',
]);

const OTA_BASE_ARCHIVE_WORKFLOW = 'release-ota-base-archive.yml';
const OTA_BASE_ARCHIVE_ALLOWED_BRANCHES = new Set(['x', 'release/*']);
const OTA_BASE_ARCHIVE_REQUIRED_PATHS = Object.freeze([
  '.github/ota-base-approvals/v*.json',
]);

const DEV_SHELL_WORKFLOWS = new Map([
  ['mobile-dev-shell-android.yml', 'android'],
  ['mobile-dev-shell-ios-simulator.yml', 'ios-simulator'],
]);

// Explicit allowlist of workflows allowed to trigger on `pull_request` or
// `pull_request_target` targeting `x`. Adding a new PR workflow requires
// conscious budget review.
const ALLOWED_PR_TO_X_WORKFLOWS = new Set([
  'ci-budget-gate.yml',
  'codacy.yml',
  'codeql.yml',
  'lint.yml',
  'pr-arch-brief.yml',
  'pr-review-bloat-gate.yml',
  'security-checks.yml',
  'startup-graph-budget.yml',
  'trivy-pr-gate.yml',
  'trivy.yml',
  'unittest.yml',
  'validate-lavamoat-supply-chain.yml',
]);

function matchesBranchX(triggerConfig) {
  if (triggerConfig === null || triggerConfig === undefined) return true;
  if (typeof triggerConfig !== 'object') return true;
  if (
    triggerConfig.tags &&
    !triggerConfig.branches &&
    !triggerConfig['branches-ignore']
  ) {
    return false;
  }
  const branchesIgnore = triggerConfig['branches-ignore'];
  if (
    Array.isArray(branchesIgnore) &&
    branchesIgnore.some((b) => b === 'x' || b === '*' || b === '**')
  ) {
    return false;
  }
  const branches = triggerConfig.branches;
  if (!branches) return true;
  if (!Array.isArray(branches)) return false;
  let matched = false;
  for (const b of branches) {
    if (b === '!x' || b === '!*' || b === '!**') {
      matched = false;
    } else if (b === 'x' || b === '*' || b === '**') {
      matched = true;
    }
  }
  return matched;
}

function getTriggers(document) {
  const on = document?.on;
  if (!on) return { pushToX: false, prToX: false };
  if (typeof on === 'string') {
    return {
      pushToX: on === 'push',
      prToX: on === 'pull_request' || on === 'pull_request_target',
    };
  }
  if (Array.isArray(on)) {
    return {
      pushToX: on.includes('push'),
      prToX: on.includes('pull_request') || on.includes('pull_request_target'),
    };
  }
  const hasPush = Object.hasOwn(on, 'push');
  const hasPr =
    Object.hasOwn(on, 'pull_request') ||
    Object.hasOwn(on, 'pull_request_target');
  return {
    pushToX: hasPush && matchesBranchX(on.push),
    prToX:
      (Object.hasOwn(on, 'pull_request') && matchesBranchX(on.pull_request)) ||
      (Object.hasOwn(on, 'pull_request_target') &&
        matchesBranchX(on.pull_request_target)),
    hasPush,
    hasPr,
  };
}

function jobUsesMacos(job) {
  const runsOn = JSON.stringify(job?.['runs-on'] || '');
  const matrix = JSON.stringify(job?.strategy?.matrix || '');
  return /macos/iu.test(runsOn) || /macos/iu.test(matrix);
}

function isExactShellRecheck(step, script, expectedTag, compatibility) {
  return (
    step?.id === 'shell' &&
    step.run?.trim() === script &&
    step.env?.EXPECTED_SHELL_TAG === expectedTag &&
    step.env?.SHELL_COMPATIBILITY === compatibility &&
    step.if === undefined &&
    step['continue-on-error'] === undefined
  );
}

function hasQueuedDevShellRecheck(platform, document) {
  if (
    document.concurrency?.group !==
      `mobile-dev-shell-${platform}-\${{ github.ref }}-\${{ inputs.resolved_tag || github.sha }}` ||
    document.concurrency?.['cancel-in-progress'] !== false
  ) {
    return false;
  }

  const resolve = document.jobs?.resolve;
  const resolver = platform === 'android' ? 'android' : 'ios';
  const script = `node .github/scripts/resolve-mobile-dev-shell.js ${resolver}`;
  const build = document.jobs?.[`build-${platform}-dev-shell`];
  const steps = build?.steps || [];
  const recheckIndex = steps.findIndex((step) =>
    isExactShellRecheck(
      step,
      script,
      `\${{ needs.resolve.outputs.tag }}`,
      `\${{ needs.resolve.outputs.compatibility }}`,
    ),
  );
  const miss = "steps.shell.outputs.exists == 'false'";
  return (
    resolve?.['runs-on'] === 'ubuntu-24.04' &&
    resolve.outputs?.exists === `\${{ steps.shell.outputs.exists }}` &&
    resolve.outputs?.tag === `\${{ steps.shell.outputs.tag }}` &&
    resolve.outputs?.compatibility ===
      `\${{ steps.shell.outputs.compatibility }}` &&
    resolve.steps?.some((step) =>
      isExactShellRecheck(
        step,
        script,
        `\${{ inputs.resolved_tag }}`,
        `\${{ inputs.resolved_compatibility }}`,
      ),
    ) &&
    build?.needs === 'resolve' &&
    build.if === "needs.resolve.outputs.exists == 'false'" &&
    build.concurrency?.group ===
      `mobile-dev-shell-build-${platform}-\${{ github.ref }}-\${{ fromJSON(needs.resolve.outputs.compatibility).compatibilityTag }}` &&
    build.concurrency.queue === 'max' &&
    build.concurrency['cancel-in-progress'] === false &&
    recheckIndex !== -1 &&
    steps
      .slice(0, recheckIndex)
      .every(
        (step) =>
          step.uses?.startsWith('actions/checkout@') ||
          step.uses?.startsWith('actions/setup-node@') ||
          step.name === 'Require x branch' ||
          (platform === 'android' &&
            step.run === 'rm -rf /opt/hostedtoolcache'),
      ) &&
    steps.slice(recheckIndex + 1).every((step) => {
      if (step.uses === './.github/actions/publish-mobile-dev-shell') {
        return step.if === `\${{ ${miss} && github.ref == 'refs/heads/x' }}`;
      }
      return (
        step.if === miss ||
        (step.name === 'Warn if GPG verification is skipped' &&
          step.if ===
            `\${{ ${miss} && env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION == 'true' }}`) ||
        (step.name === 'Report Android build resource usage after failure' &&
          step.if === `failure() && ${miss}`)
      );
    })
  );
}

function hasGuardedOtaBaseArchivePushTrigger(document) {
  const push = document?.on?.push;
  if (!push || typeof push !== 'object' || Array.isArray(push)) {
    return false;
  }
  if (
    push.tags ||
    push['tags-ignore'] ||
    push['branches-ignore'] ||
    push['paths-ignore']
  ) {
    return false;
  }
  const branches = push.branches;
  if (
    !Array.isArray(branches) ||
    branches.length === 0 ||
    !branches.every((b) => OTA_BASE_ARCHIVE_ALLOWED_BRANCHES.has(b))
  ) {
    return false;
  }
  const paths = push.paths;
  if (
    !Array.isArray(paths) ||
    paths.length !== OTA_BASE_ARCHIVE_REQUIRED_PATHS.length ||
    paths.some((p, i) => p !== OTA_BASE_ARCHIVE_REQUIRED_PATHS[i])
  ) {
    return false;
  }

  const jobs = Object.values(document?.jobs || {});
  if (jobs.length === 0) {
    return false;
  }
  const allLinuxRunners = jobs.every(
    (job) =>
      typeof job?.['runs-on'] === 'string' &&
      job['runs-on'].startsWith('ubuntu-') &&
      !jobUsesMacos(job),
  );
  if (!allLinuxRunners) {
    return false;
  }

  const resolveTargets = document.jobs?.['resolve-targets'];
  const archiveBase = document.jobs?.['archive-base'];
  const protectedRefRe =
    /github\.ref_protected[\s\S]*refs\/heads\/x[\s\S]*startsWith\(github\.ref,\s*'refs\/heads\/release\/'\)/u;
  return Boolean(
    resolveTargets &&
    archiveBase &&
    protectedRefRe.test(String(resolveTargets.if || '')) &&
    protectedRefRe.test(String(archiveBase.if || '')) &&
    String(archiveBase.if || '').includes(
      "needs.resolve-targets.outputs.has_targets == 'true'",
    ) &&
    archiveBase.environment === 'ota-base-archive-publish' &&
    archiveBase.concurrency?.group &&
    document?.concurrency?.group,
  );
}

function isInstallDepsReference(uses) {
  if (typeof uses !== 'string') return false;
  const normalized = uses.replace(/\/+$/u, '');
  return (
    normalized === './.github/actions/install-dependencies' ||
    normalized === './.github/actions/install-dependencies/action.yml' ||
    normalized === './.github/actions/install-dependencies/action.yaml'
  );
}

function checkInstallDependenciesAction(root, errors) {
  const actionPath = path.join(
    root,
    '.github/actions/install-dependencies/action.yml',
  );
  if (!fs.existsSync(actionPath)) {
    errors.push(
      '.github/actions/install-dependencies/action.yml: missing install-dependencies composite action',
    );
    return;
  }
  const doc = YAML.parse(fs.readFileSync(actionPath, 'utf8'));
  const modeDefault = doc?.inputs?.mode?.default;
  const checkCacheDefault = doc?.inputs?.['check-cache']?.default;
  if (modeDefault !== 'strict') {
    errors.push(
      `.github/actions/install-dependencies/action.yml: inputs.mode.default must remain 'strict', got ${String(modeDefault)}`,
    );
  }
  if (String(checkCacheDefault) !== 'false') {
    errors.push(
      `.github/actions/install-dependencies/action.yml: inputs.check-cache.default must remain 'false' to avoid forcing --check-cache on every job, got ${String(checkCacheDefault)}`,
    );
  }
}

function checkWorkflowStepsForBudget(file, document, triggers, errors) {
  const jobs = Object.entries(document?.jobs || {});
  const isCoreSnapshotPr = SNAPSHOT_PR_WORKFLOWS.has(file);
  const checkCheckoutHygiene = triggers.prToX || triggers.pushToX;
  let snapshotInstallCount = 0;

  for (const [jobName, job] of jobs) {
    for (const step of job?.steps || []) {
      const uses = typeof step?.uses === 'string' ? step.uses : '';
      const withInputs = step?.with || {};

      if (isCoreSnapshotPr && isInstallDepsReference(uses)) {
        snapshotInstallCount += 1;
        if (withInputs.mode !== 'snapshot') {
          errors.push(
            `.github/workflows/${file} (${jobName}): core PR workflow must invoke install-dependencies with mode: snapshot (got ${String(withInputs.mode)})`,
          );
        }
        if (String(withInputs['check-cache']) === 'true') {
          errors.push(
            `.github/workflows/${file} (${jobName}): core PR workflow must not enable check-cache: 'true' (run checked installs on x Cache Refresh / release builds instead)`,
          );
        }
      }

      if (checkCheckoutHygiene && uses.startsWith('actions/checkout@')) {
        if (
          withInputs['fetch-depth'] === 0 ||
          withInputs['fetch-depth'] === '0'
        ) {
          errors.push(
            `.github/workflows/${file} (${jobName}): PR/push-to-x checkout must not use fetch-depth: 0 (use shallow checkout with on-demand unshallow fallback)`,
          );
        }
        if (withInputs.lfs === true || withInputs.lfs === 'true') {
          errors.push(
            `.github/workflows/${file} (${jobName}): PR/push-to-x checkout must not set lfs: true (repository defines no Git LFS filters)`,
          );
        }
      }

      if (
        file === 'trivy.yml' &&
        uses.startsWith('aquasecurity/trivy-action@') &&
        withInputs.cache !== false &&
        withInputs.cache !== 'false'
      ) {
        errors.push(
          `.github/workflows/${file} (${jobName}): trivy-action must set cache: false to prevent 104 MB per-branch cache evictions`,
        );
      }

      if (
        file === 'codeql.yml' &&
        uses.startsWith('github/codeql-action/init@')
      ) {
        if (String(withInputs['dependency-caching']) !== 'none') {
          errors.push(
            `.github/workflows/${file} (${jobName}): codeql-action/init must set dependency-caching: none to prevent 213 MB java-kotlin cache evictions`,
          );
        }
        if (
          withInputs['trap-caching'] !== false &&
          withInputs['trap-caching'] !== 'false'
        ) {
          errors.push(
            `.github/workflows/${file} (${jobName}): codeql-action/init must set trap-caching: false`,
          );
        }
      }
    }
  }

  if (isCoreSnapshotPr && snapshotInstallCount === 0) {
    errors.push(
      `.github/workflows/${file}: core PR workflow must install dependencies via ./.github/actions/install-dependencies with mode: snapshot`,
    );
  }
}

function checkReusableConcurrencyConflicts(workflowsByName, errors) {
  for (const [callerFile, callerDoc] of workflowsByName.entries()) {
    for (const [jobName, job] of Object.entries(callerDoc?.jobs || {})) {
      if (
        typeof job?.uses === 'string' &&
        job.uses.startsWith('./.github/workflows/')
      ) {
        const calleeFile = path.posix.basename(job.uses);
        const calleeDoc = workflowsByName.get(calleeFile);
        const callerGroup = job?.concurrency?.group;
        const calleeGroup = calleeDoc?.concurrency?.group;
        if (
          callerGroup &&
          calleeGroup &&
          callerGroup === calleeGroup &&
          (job.concurrency['cancel-in-progress'] === true ||
            calleeDoc.concurrency['cancel-in-progress'] === true)
        ) {
          errors.push(
            `.github/workflows/${callerFile} (${jobName}): caller job duplicates concurrency group "${callerGroup}" from reusable workflow ${calleeFile} with cancel-in-progress enabled (causes self-cancellation)`,
          );
        }
      }
    }
  }
}

function checkCiBudget(root) {
  const errors = [];
  checkInstallDependenciesAction(root, errors);

  const workflowsDir = path.join(root, '.github/workflows');
  const workflowFiles = fs
    .readdirSync(workflowsDir)
    .filter((name) => /\.ya?ml$/u.test(name))
    .toSorted();

  const workflowsByName = new Map();
  const calledByDispatch = new Set();

  for (const file of workflowFiles) {
    const content = fs.readFileSync(path.join(workflowsDir, file), 'utf8');
    const doc = YAML.parse(content);
    workflowsByName.set(file, doc);

    if (file === 'dev-artifacts-dispatch.yml') {
      for (const job of Object.values(doc?.jobs || {})) {
        if (
          typeof job?.uses === 'string' &&
          job.uses.startsWith('./.github/workflows/')
        ) {
          calledByDispatch.add(path.posix.basename(job.uses));
        }
      }
    }
  }

  for (const [file, doc] of workflowsByName.entries()) {
    const triggers = getTriggers(doc);
    const devShellPlatform = DEV_SHELL_WORKFLOWS.get(file);
    const guardedDevShellQueue =
      devShellPlatform && hasQueuedDevShellRecheck(devShellPlatform, doc);

    if (devShellPlatform && !guardedDevShellQueue) {
      errors.push(
        `.github/workflows/${file}: DevShell queue must isolate exact tags, serialize shared compatibility tags without replacing pending builds, and require an exact-tag miss before native builds`,
      );
    }

    const isOtaBaseArchive = file === OTA_BASE_ARCHIVE_WORKFLOW;
    const guardedOtaBaseArchivePush =
      isOtaBaseArchive && hasGuardedOtaBaseArchivePushTrigger(doc);

    if (triggers.pushToX && !ALLOWED_PUSH_TO_X_WORKFLOWS.has(file)) {
      if (isOtaBaseArchive && !guardedOtaBaseArchivePush) {
        errors.push(
          `.github/workflows/${file}: OTA base archive push-to-x trigger must restrict branches to x/release/*, restrict paths strictly to .github/ota-base-approvals/v*.json, run exclusively on Linux runners, and guard jobs with github.ref_protected + resolve-targets + ota-base-archive-publish`,
        );
      } else if (!isOtaBaseArchive) {
        errors.push(
          `.github/workflows/${file}: unauthorized push-to-x trigger (allowed: ${Array.from(ALLOWED_PUSH_TO_X_WORKFLOWS).join(', ')}). Use schedule, dev-artifacts-dispatch.yml, or review budget before allowlisting.`,
        );
      }
    }

    if (triggers.prToX && !ALLOWED_PR_TO_X_WORKFLOWS.has(file)) {
      errors.push(
        `.github/workflows/${file}: unauthorized pull_request-to-x trigger. Register in ALLOWED_PR_TO_X_WORKFLOWS in .github/scripts/check-ci-budget.js after verifying PR runner budget.`,
      );
    }

    if (
      (triggers.pushToX || triggers.prToX || calledByDispatch.has(file)) &&
      Object.values(doc?.jobs || {}).some(jobUsesMacos)
    ) {
      const cancelInProgress = doc?.concurrency?.['cancel-in-progress'];
      const allowDevShellQueue =
        calledByDispatch.has(file) &&
        !triggers.pushToX &&
        !triggers.prToX &&
        guardedDevShellQueue &&
        Object.entries(doc.jobs).every(
          ([name, job]) =>
            !jobUsesMacos(job) ||
            name === `build-${devShellPlatform}-dev-shell`,
        );
      if (
        !doc?.concurrency?.group ||
        cancelInProgress === undefined ||
        cancelInProgress === null ||
        (cancelInProgress === false && !allowDevShellQueue) ||
        cancelInProgress === 'false'
      ) {
        errors.push(
          `.github/workflows/${file}: macOS workflow triggered on PR/push-to-x must set concurrency.cancel-in-progress: true to avoid serializing 10x-billed macOS runners`,
        );
      }
    }

    checkWorkflowStepsForBudget(file, doc, triggers, errors);
  }

  checkReusableConcurrencyConflicts(workflowsByName, errors);

  return {
    errors,
    workflowCount: workflowFiles.length,
  };
}

if (require.main === module) {
  const { errors, workflowCount } = checkCiBudget(
    path.resolve(__dirname, '../..'),
  );
  if (errors.length) {
    console.error(
      `CI budget policy violations:\n${errors.map((e) => `  - ${e}`).join('\n')}`,
    );
    process.exitCode = 1;
  } else {
    console.log(
      `CI budget policy: ${workflowCount} workflows checked; snapshot channels, push/PR allowlists, cache hygiene, and macOS concurrency verified`,
    );
  }
}

module.exports = {
  ALLOWED_PR_TO_X_WORKFLOWS,
  ALLOWED_PUSH_TO_X_WORKFLOWS,
  SNAPSHOT_PR_WORKFLOWS,
  checkCiBudget,
  hasGuardedOtaBaseArchivePushTrigger,
};
