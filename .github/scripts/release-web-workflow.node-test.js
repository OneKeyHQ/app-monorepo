const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const YAML = require('yaml');

function workflow(name) {
  return YAML.parse(
    fs.readFileSync(path.join(__dirname, `../workflows/${name}.yml`), 'utf8'),
  );
}

function expression(value) {
  return `\${{ ${value} }}`;
}

function step(job, name) {
  const result = job.steps.find((entry) => entry.name === name);
  assert.ok(result, `Missing workflow step ${name}`);
  return result;
}

const web = workflow('release-web-build');
const preview = web.jobs['test-web'];
const production = web.jobs['build-production'];
const pages = workflow('release-web').jobs['deploy-pages'];
const bundles = workflow('release-app-bundles').jobs;
const generate = step(bundles['prepare-params'], 'Generate build parameters');
const prepare = step(preview, 'Prepare preview artifact');
const sha = 'a'.repeat(40);
const branch = 'feature/$USER`value`;quote"';

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-web-release-'));
  t.after(() => fs.rmSync(cwd, { force: true, recursive: true }));
  return cwd;
}

function run(cwd, script, env = {}) {
  assert.doesNotMatch(script, /\$\{\{/u);
  const envFile = path.join(cwd, 'github-env');
  const outputFile = path.join(cwd, 'github-output');
  fs.writeFileSync(envFile, '');
  fs.writeFileSync(outputFile, '');
  // The runner uses GNU sed. Adapt in-place edits for the macOS system sed.
  const sed =
    process.platform === 'darwin'
      ? 'sed() { if [[ "$1" == -i ]]; then shift; command sed -i "" "$@"; else command sed "$@"; fi; }\n'
      : '';
  const result = spawnSync(
    'bash',
    ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', sed + script],
    {
      cwd,
      env: {
        PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`,
        GITHUB_ENV: envFile,
        GITHUB_OUTPUT: outputFile,
        RUNNER_TEMP: cwd,
        ...env,
      },
      encoding: 'utf8',
      timeout: 10_000,
    },
  );
  assert.ifError(result.error);
  return {
    status: result.status,
    log: result.stdout + result.stderr,
    env: fs.readFileSync(envFile, 'utf8'),
    output: fs.readFileSync(outputFile, 'utf8'),
  };
}

function success(cwd, script, env) {
  const result = run(cwd, script, env);
  assert.equal(result.status, 0, result.log);
  return result;
}

function assignments(text) {
  return Object.fromEntries(
    [...text.matchAll(/^([^=\n]+)=(.*)$/gmu)].map(([, key, value]) => [
      key,
      value,
    ]),
  );
}

function write(cwd, name, contents) {
  const file = path.join(cwd, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

const installAction = '.github/actions/install-dependencies';
const installer = YAML.parse(
  fs.readFileSync(
    path.join(__dirname, '../..', installAction, 'action.yml'),
    'utf8',
  ),
);

for (const [jobName, job] of [
  ['test-web', preview],
  ['build-production', production],
]) {
  test(`${jobName} keeps cache restoration and both dependency install paths`, () => {
    assert.ok(
      !JSON.stringify(job).includes('yarn-cache-dir-path'),
      'Obsolete Yarn cache step or reference remains',
    );
    assert.equal(step(job, 'Locate Yarn cache').id, 'yarn-cache');
    const restore = step(job, 'Restore Yarn cache from x');
    assert.equal(
      restore.with.path,
      expression('steps.yarn-cache.outputs.path'),
    );
    assert.deepEqual(restore.with, step(installer.runs, restore.name).with);

    const install = step(job, 'Install Dependency');
    const legacy = step(job, 'Install dependencies for legacy refs');
    const hasManifest = `hashFiles('${installAction}/action.yml')`;
    assert.equal(install.if, `${hasManifest} != ''`);
    assert.equal(legacy.if, `${hasManifest} == ''`);
    assert.equal(install.uses, `./${installAction}`);
    assert.equal(install.with?.mode ?? installer.inputs.mode.default, 'strict');
    assert.equal(legacy.run, 'yarn install --immutable');
    for (const installStep of [install, legacy]) {
      assert.ok(job.steps.indexOf(restore) < job.steps.indexOf(installStep));
    }
  });
}

const associations = [
  '.well-known/apple-app-site-association',
  '.well-known/assetlinks.json',
];

for (const associationDirectories of [false, true]) {
  test(`preview archive filters hidden paths with association ${associationDirectories ? 'directories' : 'files'}`, (t) => {
    const cwd = fixture(t);
    const build = path.join(cwd, 'apps/web/web-build');
    const publicFiles = [
      'index.html',
      '404.html',
      'service-worker.js',
      'public/subdir/file with spaces.txt',
      'static/js/main.js',
      'static/js/main.js.map',
    ];
    const hiddenFiles = [
      '.env',
      '.other/index.html',
      '.well-known/unrelated.txt',
      '.well-known/other/file.json',
      'static/.nested',
      'static/js/.hidden/public.txt',
    ];
    const associationFiles = associationDirectories
      ? associations.map((name) => `${name}/nested/file.json`)
      : associations;
    for (const file of [...publicFiles, ...hiddenFiles, ...associationFiles]) {
      write(build, file, Buffer.from(`\u0000${file}\n`));
    }

    write(build, 'static/js/main.js.LICENSE.txt', 'fixture license');
    const cleanup = step(
      preview,
      'Cleanup Web Sourcemaps and License Files',
    ).run;
    const uploadedFlag = expression(
      'steps.upload_web_sourcemaps.outputs.uploaded',
    );
    success(cwd, cleanup.replace(uploadedFlag, 'false'));
    const result = success(cwd, prepare.run, {
      COMMIT: sha,
      BUILD_NUMBER: '42',
    });
    const artifact = assignments(result.output);
    const archive = path.join(cwd, 'preview.zip');
    const downloaded = path.join(cwd, 'downloaded');
    execFileSync('zip', ['-q', '-r', '-D', archive, '.'], {
      cwd: artifact.path,
    });
    execFileSync('unzip', ['-q', archive, '-d', downloaded]);
    const expected = [
      ...publicFiles,
      ...(associationDirectories ? [] : associations),
    ];
    const files = fs
      .readdirSync(downloaded, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) =>
        path.relative(downloaded, path.join(entry.parentPath, entry.name)),
      );
    assert.deepEqual(files.toSorted(), expected.toSorted());
    for (const file of expected) {
      assert.deepEqual(
        fs.readFileSync(path.join(downloaded, file)),
        fs.readFileSync(path.join(build, file)),
      );
    }
    for (const file of [...hiddenFiles, ...associationFiles]) {
      assert.ok(
        fs.existsSync(path.join(build, file)),
        `${file} remains in the build`,
      );
    }
    success(cwd, cleanup.replace(uploadedFlag, 'true'));
    assert.ok(!fs.existsSync(path.join(build, 'static/js/main.js.map')));
  });
}

test('both preview artifact consumers use only the uploaded name', (t) => {
  const cwd = fixture(t);
  write(cwd, 'apps/web/web-build/index.html', '<html>fixture</html>');
  const prepared = success(cwd, prepare.run, {
    COMMIT: sha,
    BUILD_NUMBER: '42',
  });
  const name = assignments(prepared.output).name;
  assert.equal(name, `app-monorepo-test-${sha}-42`);
  const upload = step(preview, 'Upload Artifacts');
  assert.deepEqual(upload.with, {
    name: expression('steps.prepare-preview-artifact.outputs.name'),
    path: expression('steps.prepare-preview-artifact.outputs.path'),
    'include-hidden-files': true,
    'if-no-files-found': 'error',
  });
  const publish = step(preview, 'Export preview artifact metadata');
  assert.ok(preview.steps.indexOf(upload) < preview.steps.indexOf(publish));
  assert.equal(
    publish.env.ARTIFACT_ID,
    expression('steps.upload-preview-artifact.outputs.artifact-id'),
  );
  assert.equal(publish.env.ARTIFACT_NAME, upload.with.name);
  assert.equal(
    preview.outputs.artifact_name,
    expression('steps.test-artifact-meta.outputs.artifact_name'),
  );
  assert.equal(
    web.on.workflow_call.outputs.test_artifact_name.value,
    expression('jobs.test-web.outputs.artifact_name'),
  );

  const pagesGuard = step(pages, 'Validate preview artifact name');
  assert.equal(
    pages.if.replace(/\s+/gu, ' '),
    expression(
      "always() && !cancelled() && needs.build.outputs.test_artifact_name != '' && " +
        "(github.event_name != 'workflow_run' || (github.event.workflow_run.conclusion == 'success' && " +
        'github.event.workflow_run.head_repository.full_name == github.repository))',
    ),
  );
  assert.equal(
    step(pages, 'Download preview artifact').with.name,
    pagesGuard.env.ARTIFACT_NAME,
  );
  const verifier = bundles['verify-web-bundle-artifact'];
  const bundleGuard = step(verifier, 'Require preview artifact name');
  const download = step(verifier, 'Download Web Bundle Artifact');
  assert.equal(
    download.with.name,
    expression('needs.web-bundle.outputs.test_artifact_name'),
  );
  assert.equal(download.with.name, bundleGuard.env.ARTIFACT_NAME);
  assert.ok(
    verifier.steps.indexOf(bundleGuard) < verifier.steps.indexOf(download),
  );
  assert.ok(
    verifier.steps.indexOf(download) <
      verifier.steps.indexOf(
        step(verifier, 'Verify Uploaded Service Worker Bundle'),
      ),
  );
  for (const guard of [pagesGuard, bundleGuard]) {
    assert.equal(run(cwd, guard.run, { ARTIFACT_NAME: '' }).status, 1);
    assert.equal(run(cwd, guard.run, { ARTIFACT_NAME: name }).status, 0);
  }
});

for (const [missing, env, diagnostic] of [
  ['ID', { ARTIFACT_ID: '' }, /^::error::.*artifact ID is missing\./mu],
  ['name', { ARTIFACT_NAME: '' }, /^::error::.*artifact name is missing\./mu],
]) {
  test(`successful preview upload with missing ${missing} fails without exporting metadata`, (t) => {
    const publish = step(preview, 'Export preview artifact metadata');
    const result = run(fixture(t), publish.run, {
      ARTIFACT_ID: '123',
      ARTIFACT_NAME: `app-monorepo-test-${sha}-42`,
      ...env,
    });
    assert.equal(result.status, 1, result.log);
    assert.match(result.log, diagnostic);
    assert.equal(result.output, '');
  });
}

test('failed preview upload cannot run metadata export', () => {
  const publish = step(preview, 'Export preview artifact metadata');
  assert.equal(
    publish.if,
    expression("steps.upload-preview-artifact.outcome == 'success'"),
  );
});

test('successful preview upload exports only its artifact name', (t) => {
  const name = `app-monorepo-test-${sha}-42`;
  const publish = step(preview, 'Export preview artifact metadata');
  const result = success(fixture(t), publish.run, {
    ARTIFACT_ID: '123',
    ARTIFACT_NAME: name,
  });
  assert.equal(result.output, `artifact_name=${name}\n`);
});

test('bundle producer rejects malformed version files before exporting parameters', (t) => {
  const cwd = fixture(t);
  const env = {
    GITHUB_RUN_NUMBER: '123',
    DISPATCH_REF_NAME: branch,
    DISPATCH_SHA: sha,
  };
  for (const contents of [
    'BUILD_NUMBER=abc\n',
    'BUILD_NUMBER=42=extra\n',
    'BUILD_NUMBER=42\nBUILD_NUMBER=\n',
  ]) {
    write(cwd, '.env.version', contents);
    const result = run(cwd, generate.run, env);
    assert.equal(result.status, 1, result.log);
    assert.equal(result.output, '');
  }
});

test('manual, daily and bundle builds use validated versions and the resolved source', (t) => {
  const cwd = fixture(t);
  const dispatch = { DISPATCH_REF_NAME: branch, DISPATCH_SHA: sha };
  const versions = step(preview, 'Resolve build number and bundle version');
  const source = step(preview, 'Resolve branch and commit');
  const metadata = step(preview, 'Set up Web build metadata');
  assert.deepEqual(step(production, versions.name), versions);
  assert.deepEqual(step(web.jobs.notify, versions.name), versions);
  assert.deepEqual(step(production, source.name), source);
  assert.deepEqual(step(web.jobs.notify, source.name), source);
  assert.deepEqual(step(production, metadata.name), metadata);
  assert.deepEqual(source.env, {
    INPUT_BRANCH: expression('inputs.branch'),
    INPUT_COMMIT: expression('inputs.commit'),
    WR_BRANCH: expression('github.event.workflow_run.head_branch'),
    WR_COMMIT: expression('github.event.workflow_run.head_sha'),
    DISPATCH_REF_NAME: expression('github.ref_name'),
    DISPATCH_SHA: expression('github.sha'),
  });

  write(cwd, '.env.version', 'BUILD_NUMBER=\n');
  const manualBundle = success(cwd, generate.run, {
    ...dispatch,
    GITHUB_RUN_NUMBER: '123',
  });
  const bundleParams = assignments(manualBundle.output);
  assert.match(bundleParams.build_number, /^10[0-9]{6}23$/u);
  assert.equal(bundleParams.build_source, 'bundle-dev');
  assert.equal(bundleParams.branch, branch);
  assert.equal(bundleParams.commit, sha);

  write(cwd, '.env.version', 'BUILD_NUMBER=0042\n');
  const prHead = 'b'.repeat(40);
  const prBundle = success(
    cwd,
    `git() { [[ "$*" == 'rev-parse HEAD' ]] && printf '%s\\n' "$FIXTURE_HEAD"; }\n${generate.run}`,
    {
      ...dispatch,
      PR_NUMBER: '42',
      HEAD_REF: `pr/${branch}`,
      FIXTURE_HEAD: prHead,
    },
  );
  const prParams = assignments(prBundle.output);
  assert.equal(prParams.build_number, '0042');
  assert.equal(prParams.build_source, 'bundle-release');
  assert.equal(prParams.branch, `pr/${branch}`);
  assert.equal(prParams.commit, prHead);

  const cases = [
    {
      label: 'manual',
      receiver: {},
      number: '1',
      bundle: '10',
      commit: sha,
      ref: branch,
    },
    {
      label: 'daily',
      receiver: { WR_BRANCH: `daily/${branch}`, WR_COMMIT: prHead },
      number: '2026121401',
      bundle: '20',
      commit: prHead,
      ref: `daily/${branch}`,
    },
    ...[bundleParams, prParams].map((params) => ({
      label: params.build_source,
      receiver: {
        INPUT_BUILD_NUMBER: params.build_number,
        INPUT_BUILD_BUNDLE_VERSION: params.build_bundle_version,
        INPUT_BRANCH: params.branch,
        INPUT_COMMIT: params.commit,
      },
      number: params.build_number,
      bundle: params.build_bundle_version,
      commit: params.commit,
      ref: params.branch,
    })),
    {
      label: 'empty bundle version',
      receiver: { INPUT_BUILD_NUMBER: '42', INPUT_BUILD_BUNDLE_VERSION: '' },
      number: '42',
      bundle: '10',
      commit: sha,
      ref: branch,
    },
  ];
  const pkgVersion = '1.2.3-rc.1+build.2';
  const commitTitle = 'Build Web preview';
  write(cwd, 'apps/web/package.json', JSON.stringify({ version: pkgVersion }));
  for (const { label, receiver, number, bundle, commit, ref } of cases) {
    const defaults = {
      BUILD_NUMBER: label === 'daily' ? number : '1',
      BUILD_BUNDLE_VERSION: label === 'daily' ? bundle : '10',
    };
    const env = { ...dispatch, ...defaults, ...receiver };
    write(
      cwd,
      '.env',
      `CI_BUILD_NUMBER=${defaults.BUILD_NUMBER}\nBUNDLE_VERSION=${defaults.BUILD_BUNDLE_VERSION}\nGITHUB_SHA=${sha}\n`,
    );
    const verified = success(cwd, versions.run, env);
    const effective = { ...defaults, ...assignments(verified.env) };
    assert.deepEqual(
      effective,
      { BUILD_NUMBER: number, BUILD_BUNDLE_VERSION: bundle },
      label,
    );
    assert.equal(
      fs.readFileSync(path.join(cwd, '.env'), 'utf8'),
      `CI_BUILD_NUMBER=${number}\nBUNDLE_VERSION=${bundle}\nGITHUB_SHA=${sha}\n`,
      label,
    );
    const resolved = success(cwd, source.run, env);
    const delimiter = resolved.env.split('\n')[0].slice('BRANCH<<'.length);
    assert.equal(
      resolved.env,
      `BRANCH<<${delimiter}\n${ref}\n${delimiter}\nCOMMIT<<${delimiter}\n${commit}\n${delimiter}\n`,
      label,
    );
    const endpoint = receiver.INPUT_BUILD_NUMBER
      ? 'app-bundle.onekeytest.com'
      : 'app.onekeytest.com';
    const urlEnv = {
      ...env,
      ...effective,
      TEST_ENDPOINT: endpoint,
      COMMIT: commit,
    };
    const buildMetadata = success(
      cwd,
      `git() { [[ "$*" == "log -1 --pretty=%s $COMMIT" ]] && printf '%s\\n' "$FIXTURE_TITLE"; }\n${metadata.run}`,
      { ...urlEnv, FIXTURE_TITLE: commitTitle },
    );
    const metadataDelimiter = buildMetadata.env
      .split('\n')[1]
      .slice('COMMIT_MESSAGE<<'.length);
    assert.ok(metadataDelimiter, label);
    assert.equal(
      buildMetadata.env,
      `PKG_VERSION=${pkgVersion}\nCOMMIT_MESSAGE<<${metadataDelimiter}\n${commitTitle}\n${metadataDelimiter}\nGITHUB_SHA=${commit}\nWORKFLOW_GITHUB_SHA=${commit}\n`,
      label,
    );
    assert.equal(
      fs.readFileSync(path.join(cwd, '.env'), 'utf8'),
      `CI_BUILD_NUMBER=${number}\nBUNDLE_VERSION=${bundle}\nGITHUB_SHA=${commit}\nWORKFLOW_GITHUB_SHA=${commit}\n`,
      label,
    );
    Object.assign(urlEnv, assignments(buildMetadata.env));
    const previewUrl = success(
      cwd,
      step(preview, 'Set preview URL').run,
      urlEnv,
    );
    const previewPath = receiver.INPUT_BUILD_NUMBER
      ? `${commit}-${number}/`
      : '';
    assert.equal(
      previewUrl.env,
      `PUBLIC_URL=https://${endpoint}/${previewPath}\n`,
      label,
    );
    const productionUrl = success(
      cwd,
      step(production, 'Set production URL').run,
      urlEnv,
    );
    assert.equal(
      productionUrl.env,
      `PUBLIC_URL=https://app-assets.onekey.so/${commit}-${number}/\n`,
      label,
    );
  }
});

for (const [label, version] of [
  ['embedded line feed', '1.2.3\nBUILD_NUMBER=99'],
  ['embedded carriage return', '1.2.3\rBUILD_NUMBER=99'],
  ['trailing line feed', '1.2.3\n'],
]) {
  test(`Web build metadata rejects a package version with ${label}`, (t) => {
    const cwd = fixture(t);
    const dotenv = `GITHUB_SHA=${sha}\nCI_BUILD_NUMBER=42\n`;
    write(cwd, '.env', dotenv);
    write(cwd, 'apps/web/package.json', JSON.stringify({ version }));

    const result = run(cwd, step(preview, 'Set up Web build metadata').run, {
      COMMIT: sha,
      BUILD_NUMBER: '42',
    });
    assert.equal(result.status, 1, result.log);
    assert.match(result.log, /Expected a single-line Web package version/u);
    assert.equal(result.env, '');
    assert.equal(fs.readFileSync(path.join(cwd, '.env'), 'utf8'), dotenv);
  });
}

test('invalid Web parameters fail before writing environment files', (t) => {
  const cwd = fixture(t);
  const stepEnv = { BUILD_NUMBER: '1', BUILD_BUNDLE_VERSION: '10' };
  const dotenv = 'CI_BUILD_NUMBER=1\nBUNDLE_VERSION=10\n';
  write(cwd, '.env', dotenv);
  const versions = step(preview, 'Resolve build number and bundle version');
  for (const input of [
    { INPUT_BUILD_NUMBER: 'not-a-number' },
    { INPUT_BUILD_NUMBER: '42\nOTHER=value' },
    { INPUT_BUILD_NUMBER: '42', INPUT_BUILD_BUNDLE_VERSION: '10\nOTHER=value' },
    { BUILD_NUMBER: 'invalid' },
  ]) {
    const result = run(cwd, versions.run, { ...stepEnv, ...input });
    assert.equal(result.status, 1, result.log);
    assert.equal(result.env, '');
    assert.equal(fs.readFileSync(path.join(cwd, '.env'), 'utf8'), dotenv);
  }
  const invalidSha = run(cwd, step(preview, 'Resolve branch and commit').run, {
    DISPATCH_REF_NAME: branch,
    DISPATCH_SHA: `${sha}\nOTHER=value`,
  });
  assert.equal(invalidSha.status, 1, invalidSha.log);
  assert.equal(invalidSha.env, '');
});
