const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const YAML = require('yaml');

const DYNAMIC_TOOL =
  /\b(?:npx|yarn\s+dlx)\s+(?:--\S+\s+)*(?:eas-cli|eas|tsx)(?=[@\s]|$)/u;
const PINNED_ACTION = /^[\w.-]+\/[\w.-]+(?:\/[\w.-]+)*@[a-f\d]{40}$/u;
const PINNED_IMAGE = /^docker:\/\/[^\s@]+@sha256:[a-f\d]{64}$/u;
const DOWNLOAD_TOOL = /\b(?:npx|yarn\s+dlx)\b/u;
// Yarn only exposes binaries of direct dependencies, and maintenance refs
// built through checkout_ref do not declare @sentry/cli at the root.
const YARN_SENTRY_CLI = /\byarn\s+(?:(?:exec|run)\s+)?sentry-cli\b/u;
// Release steps call the repository's Yarn binary by path, so a Yarn upgrade
// that removes or moves the previous release must update every such step.
const YARN_RELEASE = /\.yarn\/releases\/[\w.-]+\.cjs/gu;
// cache-refresh populates the Yarn package archive cache and clean Linux
// SquashFS snapshot used by unprivileged PR checks.
const RELEASE_ROOTS =
  /^(?:release.*|daily-build.*|cache-refresh|lint|security-checks|cli-publish|cli-macos-standalone)\.ya?ml$/u;
const STRICT_INSTALL_WORKFLOWS =
  /^\.github\/workflows\/(?:release.*|daily-build.*|cache-refresh)\.ya?ml$/u;
const INSTALL_DEPENDENCIES_DIR = '.github/actions/install-dependencies';

function workflowSteps(document) {
  const steps = Object.values(document.jobs || {}).flatMap(
    (job) => job.steps || [],
  );
  return steps.concat(document.runs?.steps || []);
}

function actionReferences(document) {
  const jobs = Object.values(document.jobs || {}).map((job) => job.uses);
  const steps = workflowSteps(document).map((step) => step.uses);
  return jobs.concat(steps).filter(Boolean);
}

function localActionPath(root, reference) {
  const target = path.resolve(root, reference);
  assert.ok(
    target.startsWith(`${path.resolve(root)}${path.sep}`),
    `Local action escapes repository: ${reference}`,
  );
  if (!fs.statSync(target).isDirectory()) return path.relative(root, target);
  const manifest = ['action.yml', 'action.yaml']
    .map((name) => path.join(target, name))
    .find((name) => fs.existsSync(name));
  assert.ok(manifest, `Missing local action: ${reference}`);
  return path.relative(root, manifest);
}

function checkRemoteReference(reference, file, errors) {
  if (!PINNED_ACTION.test(reference) && !PINNED_IMAGE.test(reference)) {
    errors.push(`${file}: unpinned action ${reference}`);
  }
  if (reference.startsWith('expo/expo-github-action@')) {
    errors.push(
      `${file}: use the locked CI EAS project instead of installing EAS through an action`,
    );
  }
}

function checkStrictInstallSteps(root, file, document, errors) {
  for (const step of workflowSteps(document)) {
    if (step.uses?.startsWith('./')) {
      let resolved = null;
      try {
        resolved = localActionPath(root, step.uses);
      } catch {
        resolved = null;
      }
      if (
        resolved &&
        path.posix.dirname(resolved.split(path.sep).join('/')) ===
          INSTALL_DEPENDENCIES_DIR
      ) {
        const mode = step.with?.mode;
        if (mode !== undefined && mode !== 'strict') {
          errors.push(
            `${file}: privileged release/cache workflows (and reusable workflows they call) must use strict install mode, not ${String(mode)}`,
          );
        }
      }
    }
  }
}

function checkWorkflow(root, file, errors, yarnRelease, requireStrictInstall) {
  const document = YAML.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const local = [];
  for (const [jobId, job] of Object.entries(document.jobs || {})) {
    if (job.secrets === 'inherit') {
      errors.push(
        `${file}: pass named secrets to ${jobId} instead of inheriting all secrets`,
      );
    }
  }
  for (const reference of actionReferences(document)) {
    assert.equal(
      typeof reference,
      'string',
      'Action references must be strings',
    );
    if (reference.startsWith('./'))
      local.push(localActionPath(root, reference));
    else checkRemoteReference(reference, file, errors);
  }
  if (requireStrictInstall) {
    checkStrictInstallSteps(root, file, document, errors);
  }
  for (const step of workflowSteps(document)) {
    if (DOWNLOAD_TOOL.test(step.run || '')) {
      errors.push(`${file}: use locked local tools instead of npx/yarn dlx`);
    }
    if (YARN_SENTRY_CLI.test(step.run || '')) {
      errors.push(`${file}: run sentry-cli from node_modules/.bin`);
    }
    for (const [release] of (step.run || '').matchAll(YARN_RELEASE)) {
      if (release !== yarnRelease) {
        errors.push(
          `${file}: run the repository Yarn release ${yarnRelease}, not ${release}`,
        );
      }
    }
  }
  return local;
}

function repositoryYarnRelease(root, errors) {
  try {
    const config = YAML.parse(
      fs.readFileSync(path.join(root, '.yarnrc.yml'), 'utf8'),
    );
    assert.ok(config?.yarnPath, 'yarnPath is required');
    return path.posix.normalize(config.yarnPath);
  } catch (error) {
    errors.push(`.yarnrc.yml: ${error.message}`);
    return '';
  }
}

function workflowRoots(root) {
  return fs
    .readdirSync(path.join(root, '.github/workflows'))
    .filter((name) => RELEASE_ROOTS.test(name))
    .map((name) => `.github/workflows/${name}`);
}

function releaseGraph(root, errors) {
  const yarnRelease = repositoryYarnRelease(root, errors);
  const roots = workflowRoots(root);
  if (!roots.some((name) => path.basename(name).startsWith('release'))) {
    errors.push('No release workflows found');
  }
  // Propagate strict-install enforcement transitively from every privileged
  // release/daily-build/cache-refresh root into all reusable workflows and
  // composite actions they call (e.g. build-desktop-renderer.yml).
  const pending = roots.map((file) => ({
    file,
    strict: STRICT_INSTALL_WORKFLOWS.test(file),
  }));
  const visited = new Set();
  const visitedStrict = new Set();
  while (pending.length) {
    const { file, strict } = pending.pop();
    const alreadyChecked = visited.has(file);
    const alreadyStrict = visitedStrict.has(file);
    if (!alreadyChecked || (strict && !alreadyStrict)) {
      visited.add(file);
      if (strict) visitedStrict.add(file);
      try {
        let local;
        if (!alreadyChecked) {
          local = checkWorkflow(root, file, errors, yarnRelease, strict);
        } else {
          const document = YAML.parse(
            fs.readFileSync(path.join(root, file), 'utf8'),
          );
          checkStrictInstallSteps(root, file, document, errors);
          local = actionReferences(document)
            .filter(
              (reference) =>
                typeof reference === 'string' && reference.startsWith('./'),
            )
            .map((reference) => localActionPath(root, reference));
        }
        for (const next of local) {
          if (!visited.has(next) || (strict && !visitedStrict.has(next))) {
            pending.push({ file: next, strict });
          }
        }
      } catch (error) {
        errors.push(`${file}: ${error.message}`);
      }
    }
  }
  return Array.from(visited).toSorted();
}

function checkEasLock(toolsDir, errors) {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(toolsDir, 'package.json'), 'utf8'),
  );
  const version = manifest.dependencies?.['eas-cli'];
  const lock = YAML.parse(
    fs.readFileSync(path.join(toolsDir, 'yarn.lock'), 'utf8'),
  );
  // Yarn keeps the registry source and installed patch as separate lock entries.
  const source = `npm:${version}`;
  const resolutions = manifest.resolutions || {};
  const selected =
    resolutions[`eas-cli@${version}`] ??
    resolutions[`eas-cli@${source}`] ??
    resolutions['eas-cli'] ??
    source;
  const descriptors = new Set([
    source,
    selected === version ? source : selected,
  ]);
  const entries = Object.entries(lock);
  const valid = [...descriptors].every((reference) => {
    const entry = entries.find(([key]) =>
      key.split(', ').includes(`eas-cli@${reference}`),
    )?.[1];
    return (
      entry?.version === version &&
      typeof entry?.checksum === 'string' &&
      entry.checksum.trim().length > 0
    );
  });
  if (!/^\d+\.\d+\.\d+$/u.test(version || '') || !valid) {
    errors.push(
      'EAS CLI must have an exact version and a matching checksummed yarn.lock entry',
    );
  }
}

function checkEasInstallConfig(toolsDir, errors) {
  const config = YAML.parse(
    fs.readFileSync(path.join(toolsDir, '.yarnrc.yml'), 'utf8'),
  );
  if (config.enableScripts !== false || config.afterInstall !== '') {
    errors.push(
      'CI EAS install must disable dependency scripts and the parent postinstall hook',
    );
  }
}

function checkToolProjects(root, errors) {
  try {
    const toolsDir = path.join(root, '.github/tools/eas-cli');
    checkEasLock(toolsDir, errors);
    checkEasInstallConfig(toolsDir, errors);
    const manifest = JSON.parse(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
    );
    for (const [name, command] of Object.entries(manifest.scripts || {})) {
      if (DYNAMIC_TOOL.test(command))
        errors.push(`package.json: ${name} dynamically downloads EAS/tsx`);
    }
  } catch (error) {
    errors.push(`CI EAS project: ${error.message}`);
  }
}

function checkReleaseSupplyChain(root) {
  const errors = [];
  const files = releaseGraph(root, errors);
  checkToolProjects(root, errors);
  return { errors, files };
}

if (require.main === module) {
  const { errors, files } = checkReleaseSupplyChain(
    path.resolve(__dirname, '../..'),
  );
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(
      `Release supply chain: ${files.length} workflows/actions pinned; EAS CLI locked`,
    );
  }
}

module.exports = { checkReleaseSupplyChain };
