const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { createDecipheriv } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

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
const standaloneWeb = workflow('release-web').jobs;
const pages = standaloneWeb['deploy-pages'];
const webBundle = workflow('release-web-bundle');
const sourceWorkflow = workflow('release-build-source');
const fontPreparation = workflow('release-build-fonts');
const bundleWorkflows = ['release-native-bundle', 'release-desktop-bundle'];
const mobileWorkflows = ['release-ios', 'release-android'];
const bundles = workflow('release-app-bundles').jobs;
const daily = workflow('daily-build').jobs;
const fontWorkflow = workflow('private-fonts');
const fetchFonts = fontWorkflow.jobs.fetch;
const generate = step(bundles['prepare-params'], 'Generate build parameters');
const prepare = step(preview, 'Prepare preview artifact');
const sha = 'a'.repeat(40);
const dailySha = 'd'.repeat(40);
const branch = 'feature/$USER`value`;quote"';
const repo = { owner: 'OneKeyHQ', repo: 'app-monorepo' };
const dailyRunId = 456;
const dailyWorkflowId = 100;
const devWorkflowId = 101;
const dailyPath = '.github/workflows/daily-build.yml';
const devPath = '.github/workflows/daily-build-dev.yml';
const testFlight = 'TestFlight';
const upgradeBuildNumber = '2026110904';
const upgradeBranch = `v9906.17.2-${upgradeBuildNumber}`;
const dailyEvent = {
  eventName: 'workflow_run',
  repo,
  ref: 'refs/heads/x',
  sha,
  payload: {
    repository: { default_branch: 'x' },
    workflow_run: {
      id: dailyRunId,
      run_attempt: 1,
      path: dailyPath,
      workflow_id: dailyWorkflowId,
      conclusion: 'success',
      head_repository: { full_name: `${repo.owner}/${repo.repo}` },
      head_branch: 'x',
      head_sha: dailySha,
    },
  },
};

function upgradeEvent(overrides = {}) {
  const context = structuredClone(dailyEvent);
  Object.assign(context.payload.workflow_run, {
    event: 'workflow_dispatch',
    created_at: '2026-11-09T11:00:00Z',
    run_number: 103,
    head_branch: upgradeBranch,
    ...overrides,
  });
  return context;
}

function evaluate(value, context) {
  const jsExpression = value
    .replace(/^\$\{\{\s*|\s*\}\}$/gu, '')
    .replace(/\bneeds\.([a-z]+(?:-[a-z]+)+)(?=\.)/gu, 'needs["$1"]');
  return vm.runInNewContext(jsExpression, context, { timeout: 1000 });
}

function condition(job, context) {
  return evaluate(job.if ?? 'true', context);
}

test('standalone Web skips failed, fork, feature and missing-default-branch daily runs', () => {
  for (const [
    eventName,
    defaultBranch,
    headBranch,
    repository,
    conclusion,
    expected,
  ] of [
    ['workflow_run', 'x', 'x', 'OneKeyHQ/app-monorepo', 'success', true],
    ['workflow_run', 'x', 'feature', 'OneKeyHQ/app-monorepo', 'success', false],
    ['workflow_run', '', '', 'OneKeyHQ/app-monorepo', 'success', false],
    ['workflow_run', 'x', 'x', 'fork/app-monorepo', 'success', false],
    ['workflow_run', 'x', 'x', 'OneKeyHQ/app-monorepo', 'failure', false],
    ['workflow_dispatch', '', '', '', '', true],
  ]) {
    const github = {
      event_name: eventName,
      repository: 'OneKeyHQ/app-monorepo',
      event: {
        repository: { default_branch: defaultBranch },
        workflow_run: {
          head_branch: headBranch,
          head_repository: { full_name: repository },
          conclusion,
        },
      },
    };
    assert.equal(condition(standaloneWeb.source, { github }), expected);
  }
  assert.equal(standaloneWeb.source.with.skip_non_default_branch, true);
  assert.equal(standaloneWeb.fonts.needs, 'source');
  for (const target of ['preview', 'production']) {
    const job = standaloneWeb[target];
    assert.deepEqual(job.needs, ['source', 'fonts']);
    assert.equal(job.with.target, target);
    assert.equal(job.with.source_sha, expression('needs.source.outputs.sha'));
    assert.equal(
      job.with.font_artifact,
      expression('needs.fonts.outputs.artifact'),
    );
    assert.equal(
      job.with.font_upstream_run_id,
      expression('needs.fonts.outputs.upstream_run_id'),
    );
  }
});

test('only preview runs inside the Pages prerequisite and Pages ignores production and Slack status', () => {
  assert.equal(pages.needs, 'preview');
  for (const [target, expectedJobs] of [
    ['preview', ['test-web']],
    ['production', ['build-production']],
    ['both', ['test-web', 'build-production']],
    ['notify', ['notify']],
  ]) {
    const inputs = { target };
    const selected = Object.entries(web.jobs).filter(([, job]) =>
      condition(job, { inputs }),
    );
    assert.deepEqual(
      selected.map(([name]) => name),
      expectedJobs,
    );
    assert.ok(selected.every(([, job]) => job.needs === undefined));
  }
  assert.deepEqual(standaloneWeb.notify.needs, [
    'source',
    'preview',
    'production',
  ]);
  assert.equal(
    standaloneWeb.notify.with.source_sha,
    standaloneWeb.preview.with.source_sha,
  );
  const notifyContext = {
    always: () => true,
    needs: { source: { result: 'success', outputs: { sha: dailySha } } },
  };
  for (const eventName of ['workflow_run', 'workflow_dispatch']) {
    assert.equal(
      condition(standaloneWeb.notify, {
        ...notifyContext,
        github: { event_name: eventName },
      }),
      eventName === 'workflow_run',
    );
  }
  assert.ok(
    condition(webBundle.jobs.notify, {
      ...notifyContext,
      github: { event: {} },
      inputs: { build_number: '42' },
    }),
  );
  const artifactName = `app-monorepo-test-${dailySha}-42`;
  for (const [
    previewResult,
    productionResult,
    notifyResult,
    name,
    cancelled,
    expected,
  ] of [
    ['success', 'running', 'queued', artifactName, false, true],
    ['success', 'failure', 'running', artifactName, false, true],
    ['success', 'success', 'failure', artifactName, false, true],
    ['success', 'running', 'queued', artifactName, true, false],
    ['running', 'success', 'queued', '', false, false],
    ['failure', 'success', 'running', '', false, false],
    ['skipped', 'skipped', 'skipped', '', false, false],
  ]) {
    const needs = {
      preview: { result: previewResult, outputs: { test_artifact_name: name } },
      production: { result: productionResult },
      notify: { result: notifyResult },
    };
    const dependencies = [pages.needs].map((job) => needs[job].result);
    const ready = dependencies.every(
      (result) => result !== 'running' && result !== 'queued',
    );
    assert.equal(
      ready &&
        condition(pages, {
          needs,
          always: () => true,
          cancelled: () => cancelled,
        }),
      expected,
    );
  }
  assert.deepEqual(pages.permissions, { actions: 'read', contents: 'write' });
  assert.equal(workflow('release-web').permissions.contents, 'read');
  assert.equal(web.permissions.contents, 'read');
  assert.equal(webBundle.permissions.contents, 'read');
  assert.ok(
    !pages.steps.some(({ uses }) => uses?.startsWith('actions/checkout@')),
  );
  assert.match(
    step(pages, 'Download preview artifact').uses,
    /^actions\/download-artifact@[a-f0-9]{40}$/u,
  );
  assert.equal(webBundle.jobs.build.with.target, 'both');
  assert.equal(webBundle.jobs.notify.with.target, 'notify');
  assert.ok(!Object.hasOwn(webBundle.jobs, 'deploy-pages'));
  assert.ok(!Object.hasOwn(bundles, 'deploy-pages'));
});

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

const listDailyRuns = () => {};

function resolveSource(
  context,
  {
    checkoutRef = '',
    commit = '',
    inputBranch = branch,
    status = 'ahead',
    skipNonDefault = false,
    mobileRelease = false,
    upstreamRun,
    dailyRuns = [
      { id: 900, run_number: 104 },
      { id: dailyRunId, run_number: 103 },
      { id: 350, run_number: 100 },
    ],
    protectedRef = true,
    workflowRef = `${repo.owner}/${repo.repo}/.github/workflows/release-ios.yml@refs/heads/x`,
  } = {},
) {
  const sourceJob = sourceWorkflow.jobs.resolve;
  const resolver = step(sourceJob, 'Resolve release source');
  const output = {};
  const compare = [];
  const task = vm.runInNewContext(
    `(async () => {\n${resolver.with.script}\n})()`,
    {
      context: { payload: {}, ...context },
      github: {
        rest: {
          actions: {
            listWorkflowRuns: listDailyRuns,
            getWorkflow: async ({ workflow_id: file }) => ({
              data: {
                id:
                  file === 'daily-build.yml' ? dailyWorkflowId : devWorkflowId,
                path: `.github/workflows/${file}`,
              },
            }),
            getWorkflowRun: async ({ run_id: id }) => {
              assert.equal(id, String(dailyRunId));
              return { data: upstreamRun };
            },
          },
        },
        paginate: async (method, params) => {
          assert.equal(method, listDailyRuns);
          assert.deepEqual(
            { ...params },
            {
              ...repo,
              workflow_id: 'daily-build.yml',
              created: upstreamRun.created_at.slice(0, 10),
              per_page: 100,
            },
          );
          return dailyRuns;
        },
        request: async (route, params) => {
          compare.push({ route, ...params });
          if (status instanceof Error) throw status;
          return { data: { status } };
        },
      },
      core: {
        setOutput: (key, value) => {
          output[key] = value;
        },
      },
      process: {
        env: {
          INPUT_CHECKOUT_REF: checkoutRef,
          INPUT_COMMIT: commit,
          INPUT_BRANCH: inputBranch,
          SKIP_NON_DEFAULT_BRANCH: String(skipNonDefault),
          MOBILE_RELEASE: String(mobileRelease),
          WORKFLOW_REF: workflowRef,
          REF_PROTECTED: String(protectedRef),
        },
      },
    },
  );
  return { task, output, compare };
}

const fontLockPath =
  'packages/components/src/hocs/Provider/fonts/brand.lock.json';
const fontSlots = ['regular', 'medium', 'semibold', 'bold'];

function makeFontLock(digest) {
  return {
    files: Object.fromEntries(
      fontSlots.map((slot) => [slot, { sha256: digest.repeat(64) }]),
    ),
  };
}

function fontArtifact(runId, attempt, { expired = false, suffix = 'f' } = {}) {
  return {
    name: `private-fonts-${runId}-${attempt}-${suffix.repeat(12)}`,
    expired,
  };
}

function lockFileResponse(content) {
  return { data: { type: 'file', encoding: 'base64', content } };
}

function expectSafeError(task, message) {
  return assert.rejects(task, (failure) => {
    assert.equal(failure.message, message);
    assert.equal(failure.cause, undefined);
    assert.deepEqual(Object.keys(failure), []);
    assert.doesNotMatch(failure.stack, /fixture-sensitive/u);
    return true;
  });
}

function resolveDailyFonts(
  context,
  {
    sourceSha = dailySha,
    eventLock = makeFontLock('b'),
    lockResponse,
    artifacts = [],
  } = {},
) {
  const resolver = step(
    fontPreparation.jobs['daily-fonts'],
    'Resolve daily-build font artifact',
  );
  const output = {};
  const requests = [];
  const lists = [];
  const task = vm.runInNewContext(
    `(async () => {\n${resolver.with.script}\n})()`,
    {
      Buffer,
      context,
      github: {
        request: async (route, params) => {
          requests.push({ route, ...params });
          assert.ok([dailySha, sha].includes(params.ref));
          if (params.ref === sha && lockResponse !== undefined) {
            if (lockResponse instanceof Error) throw lockResponse;
            return lockResponse;
          }
          const lock = params.ref === dailySha ? makeFontLock('a') : eventLock;
          return lockFileResponse(
            Buffer.from(JSON.stringify(lock)).toString('base64'),
          );
        },
        paginate: async (route, params) => {
          lists.push({ route, ...params });
          if (artifacts instanceof Error) throw artifacts;
          return artifacts;
        },
      },
      core: {
        setOutput: (key, value) => {
          output[key] = value;
        },
      },
      process: { env: { SOURCE_SHA: sourceSha } },
    },
  );
  return { task, output, requests, lists };
}

test('Web jobs consume one verified checkout SHA and omit the deprecated Shared Env input', () => {
  const sourceJob = sourceWorkflow.jobs.resolve;
  const resolver = step(sourceJob, 'Resolve release source');
  assert.deepEqual(sourceJob.steps, [resolver]);
  assert.deepEqual(sourceJob.permissions, {
    actions: 'read',
    contents: 'read',
  });
  assert.equal(sourceJob.outputs.sha, expression('steps.resolve.outputs.sha'));
  assert.deepEqual(resolver.env, {
    INPUT_CHECKOUT_REF: expression('inputs.checkout_ref'),
    INPUT_COMMIT: expression('inputs.commit'),
    INPUT_BRANCH: expression('inputs.branch || github.ref_name'),
    SKIP_NON_DEFAULT_BRANCH: expression('inputs.skip_non_default_branch'),
    MOBILE_RELEASE: expression('inputs.mobile_release'),
    WORKFLOW_REF: expression('github.workflow_ref'),
    REF_PROTECTED: expression('github.ref_protected'),
  });
  assert.equal(
    sourceWorkflow.on.workflow_call.inputs.mobile_release.default,
    false,
  );
  assert.equal(
    sourceJob.if.replace(/\s+/gu, ' '),
    expression(
      "!inputs.checkout_ref || (github.event_name == 'workflow_dispatch' && " +
        "(inputs.checkout_ref == github.sha || (github.repository == 'OneKeyHQ/app-monorepo' && " +
        "github.ref_protected && startsWith(github.workflow_ref, 'OneKeyHQ/app-monorepo/.github/workflows/release-app-bundles.yml@refs/heads/'))))",
    ),
  );
  assert.match(
    webBundle.jobs.notify.if,
    /always\(\).*needs\.source\.result == 'success'/su,
  );
  for (const job of [preview, production, web.jobs.notify]) {
    const exportSource = step(job, 'Resolve branch and commit');
    const checkout = step(job, 'Checkout Source Code');
    const sharedEnv = step(job, 'Run Shared Env Setup');
    assert.match(checkout.uses, /^actions\/checkout@/u);
    assert.equal(checkout.with.ref, expression('inputs.source_sha'));
    assert.ok(job.steps.indexOf(exportSource) < job.steps.indexOf(checkout));
    assert.ok(job.steps.indexOf(checkout) < job.steps.indexOf(sharedEnv));
    assert.ok(!Object.hasOwn(sharedEnv.with, 'checkout_ref'));
  }
  assert.equal(
    bundles['web-bundle'].with.checkout_ref,
    expression('needs.prepare-params.outputs.commit'),
  );
  assert.equal(
    bundles['web-bundle'].with.commit,
    bundles['web-bundle'].with.checkout_ref,
  );
  assert.equal(
    step(web.jobs.notify, 'Notify to Slack').with['artifact-commit'],
    expression('env.COMMIT'),
  );
});

test('daily-build only produces a font artifact on the exact default branch', (t) => {
  const producer = daily['private-fonts'];
  const branchCheck = step(daily['daily-build'], 'Classify daily-build branch');
  assert.equal(producer.needs, 'daily-build');
  assert.equal(
    producer.if,
    "needs.daily-build.outputs.is_default_branch == 'true'",
  );
  assert.equal(
    daily['daily-build'].outputs.is_default_branch,
    expression(`steps.${branchCheck.id}.outputs.is_default_branch`),
  );
  assert.equal(
    branchCheck.env.DEFAULT_BRANCH,
    expression('github.event.repository.default_branch'),
  );
  const cwd = fixture(t);
  for (const [defaultBranch, ref, output] of [
    ['x', 'refs/heads/x', 'is_default_branch=true\n'],
    ['x', 'refs/heads/X', ''],
    ['x', 'refs/heads/feature', ''],
    ['x', 'refs/tags/x', ''],
    ['', 'refs/heads/', ''],
  ]) {
    assert.equal(
      success(cwd, branchCheck.run, {
        DEFAULT_BRANCH: defaultBranch,
        GITHUB_REF: ref,
      }).output,
      `is_mobile_upgrade_branch=false\n${output}`,
    );
  }
  assert.equal(producer.uses, './.github/workflows/private-fonts.yml');
  assert.deepEqual(producer.with, { daily_staging: true });
  const inputs = fontWorkflow.on.workflow_call.inputs;
  assert.deepEqual(Object.keys(inputs), ['daily_staging']);
  assert.equal(inputs.daily_staging.type, 'boolean');
  assert.equal(inputs.daily_staging.default, false);
  const lockCheckout = step(fetchFonts, 'Checkout brand.lock.json');
  assert.equal(lockCheckout.with.ref, undefined);
  assert.equal(lockCheckout.with['persist-credentials'], false);
  assert.equal(lockCheckout.with['sparse-checkout'], fontLockPath);
  assert.match(
    step(fetchFonts, 'Download and encrypt private fonts').run,
    /private-fonts-\$\{GITHUB_RUN_ID\}-\$\{GITHUB_RUN_ATTEMPT\}-\$\{suffix\}/u,
  );
});

test('daily-build keeps parameter artifacts and reserves mobile upgrade branches for mobile', (t) => {
  const cwd = fixture(t);
  const job = daily['daily-build'];
  const classify = step(job, 'Classify daily-build branch');
  const setup = step(job, 'Setup ENV');
  const params = step(job, 'Save workflow parameters');
  const upload = step(job, 'Upload workflow parameters');
  const dispatch = step(job, 'Dispatch desktop release');
  assert.equal(params.if, undefined);
  assert.equal(upload.if, undefined);
  assert.equal(upload.with.path, 'workflow-data/params.env');
  assert.ok(job.steps.indexOf(upload) < job.steps.indexOf(dispatch));
  const fixtureApi = `
    gh() {
      if [[ "$2" == --paginate && "$3" == --slurp && "$4" == *"created=\${RUN_CREATED_AT:0:10}&per_page=100" ]]; then
        printf '%s\n' "$RUN_PAGES"
      elif [[ "$2" == */runs/456 ]]; then
        printf '%s\n' "$RUN_CREATED_AT"
      else
        return 99
      fi
    }
    sleep() { :; }
  `;
  const setupRun = (
    head,
    runNumber,
    {
      event = 'workflow_dispatch',
      createdAt = '2026-11-09T11:00:00Z',
      firstRunNumber = 100,
      runPages = [
        [{ id: dailyRunId, run_number: runNumber }],
        ...(firstRunNumber < runNumber
          ? [[{ id: 350, run_number: firstRunNumber }]]
          : []),
      ],
      totalCount = runPages.flat().length,
      attempt = 1,
    } = {},
  ) =>
    run(cwd, fixtureApi + setup.run, {
      GITHUB_REF: `refs/heads/${head}`,
      GITHUB_EVENT_NAME: event,
      GITHUB_RUN_ID: String(dailyRunId),
      GITHUB_RUN_NUMBER: String(runNumber),
      GITHUB_RUN_ATTEMPT: String(attempt),
      GITHUB_REPOSITORY: `${repo.owner}/${repo.repo}`,
      RUN_CREATED_AT: createdAt,
      RUN_PAGES: JSON.stringify(
        runPages.map((runs) => ({
          total_count: totalCount,
          workflow_runs: runs,
        })),
      ),
    });
  const early = setupRun('v9906.17.2-2026110903', 101);
  assert.equal(early.status, 1, early.log);
  assert.match(early.log, /must match the allocated daily build number/u);
  assert.equal(early.env, '');
  for (const [head, number, build, options] of [
    [upgradeBranch, 103, upgradeBuildNumber],
    ['v9906.17.2-2026110902', 101, '2026110902'],
    ['x', 102, '2026110903', { event: 'schedule' }],
    ['feature/mobile', 101, '2026110902'],
    ['v9906.17.2-2026110901', 100, '2026110901'],
    ['v9906.17.2-2026110999', 198, '2026110999'],
    [
      'v9906.17.2-2026111001',
      199,
      '2026111001',
      {
        firstRunNumber: 199,
        createdAt: '2026-11-10T00:00:01Z',
      },
    ],
    [
      upgradeBranch,
      103,
      upgradeBuildNumber,
      {
        attempt: 2,
        runPages: [
          Array.from({ length: 100 }, (_, index) => ({
            id: 600 + index,
            run_number: 203 - index,
          })),
          [
            { id: dailyRunId, run_number: 103 },
            { id: 350, run_number: 100 },
          ],
        ],
      },
    ],
  ]) {
    const env = { DEFAULT_BRANCH: 'x', GITHUB_REF: `refs/heads/${head}` };
    const outputs = assignments(success(cwd, classify.run, env).output);
    assert.equal(
      condition(dispatch, { steps: { [classify.id]: { outputs } } }),
      !head.startsWith('v9906.17.2-'),
      head,
    );
    const actual = setupRun(head, number, options);
    assert.equal(actual.status, 0, actual.log);
    assert.equal(assignments(actual.env).BUILD_NUMBER, build, head);
    fs.rmSync(path.join(cwd, 'workflow-data'), {
      recursive: true,
      force: true,
    });
    const prepared = params.run
      .replaceAll(expression('env.BUILD_NUMBER'), build)
      .replaceAll(
        expression(
          "github.event.inputs.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION || 'false'",
        ),
        'false',
      );
    success(cwd, prepared);
    const artifact = assignments(
      fs.readFileSync(path.join(cwd, upload.with.path), 'utf8'),
    );
    assert.equal(artifact.WORKFLOW_BUILD_NUMBER, build);
    assert.match(artifact.WORKFLOW_BUNDLE_VERSION, /^[0-9]+$/u);
    assert.equal(artifact.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION, 'false');
  }
  for (const [head, number] of [
    ['v9906.17.2-2026110902', 102],
    ['v9906.17.2-2026110802', 101],
    [upgradeBranch.toUpperCase(), 103],
    ['v9906.17.2-invalid', 101],
  ]) {
    const result = setupRun(head, number);
    assert.equal(result.status, 1, result.log);
    assert.match(result.log, /must match the allocated daily build number/u);
    assert.equal(result.env, '');
  }
  const exhausted = setupRun('x', 199);
  assert.equal(exhausted.status, 1, exhausted.log);
  assert.match(exhausted.log, /out of range 1\.\.99/u);
  assert.equal(exhausted.env, '');
  const incomplete = setupRun('x', 101, { totalCount: 3 });
  assert.equal(incomplete.status, 1, incomplete.log);
  assert.match(incomplete.log, /Failed to query daily workflow runs/u);
  assert.equal(incomplete.env, '');
});

test('daily requests desktop uploads only when dispatching the same protected release ref', (t) => {
  const cwd = fixture(t);
  const dailyDispatch = step(daily['daily-build'], 'Dispatch desktop release');
  const devDispatch = step(
    workflow('daily-build-dev').jobs['daily-build'],
    'Dispatch desktop release',
  );
  for (const [head, protectedRef, repository, dispatch, upload] of [
    ['x', true, 'OneKeyHQ/app-monorepo', dailyDispatch, true],
    ['release/6.0', true, 'OneKeyHQ/app-monorepo', dailyDispatch, true],
    ['hotfix/6.0', true, 'OneKeyHQ/app-monorepo', dailyDispatch, true],
    ['x', false, 'OneKeyHQ/app-monorepo', dailyDispatch, false],
    ['x', true, 'fork/app-monorepo', dailyDispatch, false],
    ['feature', true, 'OneKeyHQ/app-monorepo', dailyDispatch, false],
    ['x', true, 'OneKeyHQ/app-monorepo', devDispatch, false],
  ]) {
    const result = success(
      cwd,
      `gh() { printf "%s\\n" "$@"; }\n${dispatch.run}`,
      {
        GITHUB_REPOSITORY: repository,
        GITHUB_REF: `refs/heads/${head}`,
        GITHUB_REF_PROTECTED: String(protectedRef),
        SOURCE_REF_NAME: head,
        SOURCE_SHA: sha,
        GITHUB_RUN_ID: String(dailyRunId),
        BUILD_NUMBER: upgradeBuildNumber,
        BUILD_BUNDLE_VERSION: '123456',
        ONEKEY_ALLOW_SKIP_GPG_VERIFICATION: 'false',
      },
    );
    assert.ok(result.log.includes(`ref=${head}\n`));
    assert.ok(result.log.includes(`inputs[source_ref_name]=${head}\n`));
    assert.ok(result.log.includes(`inputs[checkout_ref]=${sha}\n`));
    assert.ok(
      result.log.includes(
        `inputs[upload_mas_to_${testFlight.toLowerCase()}]=${upload}\n`,
      ),
    );
    assert.ok(result.log.includes(`inputs[upload_snap_to_store]=${upload}\n`));
  }
});

test('desktop pins verified sources and grants release eligibility only from protected release workflows', (t) => {
  const cwd = fixture(t);
  const desktop = workflow('release-desktop-all');
  const verify = step(
    desktop.jobs['desktop-release-source'],
    'Verify upstream daily-build run',
  );
  const fixtureCommands = `
    gh() {
      if [[ "$2" == */runs/456 ]]; then
        printf '%s\\n' "$UPSTREAM_RUN"
      elif [[ "$2" == */runs/789 ]]; then
        echo '2026-11-09T11:00:01Z'
      elif [[ "$2" == */workflows/daily-build.yml ]]; then
        printf '%s\\n' "$DAILY_WORKFLOW"
      elif [[ "$2" == */workflows/daily-build-dev.yml ]]; then
        printf '%s\\n' "$DEV_WORKFLOW"
      elif [[ "$2" == */runs/456/artifacts ]]; then
        echo 10
      elif [[ "$2" == */artifacts/10/zip ]]; then
        echo 'fixture archive'
      elif [[ "$2" == */compare/* ]]; then
        echo "$COMPARE_STATUS"
      else
        return 99
      fi
    }
    date() {
      if [[ "$3" == *11:00:00Z ]]; then
        echo 100
      elif [[ "$3" == *11:00:01Z ]]; then
        echo 101
      else
        return 99
      fi
    }
    unzip() {
      mkdir -p "$4"
      printf '%s\\n' 'WORKFLOW_BUILD_NUMBER=2026110904' 'WORKFLOW_BUNDLE_VERSION=123456' \\
        'ONEKEY_ALLOW_SKIP_GPG_VERIFICATION=false' > "$4/params.env"
    }
  `;
  const env = {
    GITHUB_REPOSITORY: `${repo.owner}/${repo.repo}`,
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_RUN_ID: '789',
    GITHUB_SHA: sha,
    GITHUB_WORKFLOW_SHA: sha,
    CHECKOUT_REF: dailySha,
    UPSTREAM_RUN_ID: String(dailyRunId),
    INPUT_BUILD_NUMBER: upgradeBuildNumber,
    INPUT_BUILD_BUNDLE_VERSION: '123456',
    INPUT_ALLOW_SKIP_GPG: 'false',
    INPUT_UPLOAD_MAS: 'false',
    INPUT_UPLOAD_SNAP: 'false',
    DAILY_WORKFLOW: JSON.stringify({ id: dailyWorkflowId, path: dailyPath }),
    DEV_WORKFLOW: JSON.stringify({ id: devWorkflowId, path: devPath }),
    COMPARE_STATUS: 'ahead',
  };
  const runUpstream = (head, overrides, inputs = {}) =>
    run(cwd, fixtureCommands + verify.run, {
      ...env,
      GITHUB_REF: `refs/heads/${head}`,
      GITHUB_REF_NAME: head,
      GITHUB_REF_PROTECTED: 'true',
      GITHUB_WORKFLOW_REF: `${repo.owner}/${repo.repo}/.github/workflows/release-desktop-all.yml@refs/heads/${head}`,
      INPUT_SOURCE_REF_NAME: head,
      UPSTREAM_RUN: JSON.stringify({
        ...dailyEvent.payload.workflow_run,
        head_branch: head,
        created_at: '2026-11-09T11:00:00Z',
        ...overrides,
      }),
      ...inputs,
    });
  for (const [file, id, head, eligible] of [
    [dailyPath, dailyWorkflowId, 'x', true],
    [dailyPath, dailyWorkflowId, 'release/6.0', true],
    [dailyPath, dailyWorkflowId, 'hotfix/6.0', true],
    [dailyPath, dailyWorkflowId, 'feature', false],
    [dailyPath, dailyWorkflowId, 'X', false],
    [devPath, devWorkflowId, 'dev', false],
  ]) {
    for (const suffix of ['', '@main', '@refs/heads/team/branch']) {
      const result = runUpstream(head, {
        path: file + suffix,
        workflow_id: id,
      });
      assert.equal(result.status, 0, result.log);
      assert.deepEqual(assignments(result.output), {
        release_eligible: String(eligible),
        checkout_sha: dailySha,
        source_ref_name: head,
      });
    }
  }
  for (const head of [
    upgradeBranch,
    'v9906.17.2-invalid',
    upgradeBranch.toUpperCase(),
  ]) {
    const result = runUpstream(head, { path: `${dailyPath}@main` });
    assert.equal(result.status, 1, result.log);
    assert.match(
      result.log,
      /Mobile upgrade test run .* cannot dispatch desktop releases/u,
    );
    assert.equal(result.output, '');
  }
  for (const spoofedPath of [
    `${dailyPath}@`,
    `${dailyPath}-fake@main`,
    dailyPath.toUpperCase(),
    `fake/${dailyPath}`,
  ]) {
    const result = runUpstream('x', { path: spoofedPath });
    assert.equal(result.status, 1, result.log);
    assert.match(result.log, /is not a daily-build or daily-build-dev run/u);
    assert.equal(result.output, '');
  }
  for (const [metadata, inputs, diagnostic] of [
    [{ workflow_id: devWorkflowId }, {}, /canonical workflow identity/u],
    [
      { head_repository: { full_name: 'fork/app-monorepo' } },
      {},
      /belongs to fork/u,
    ],
    [
      { path: devPath, workflow_id: devWorkflowId },
      { INPUT_UPLOAD_MAS: 'true' },
      /cannot enable TestFlight/u,
    ],
    [{}, { COMPARE_STATUS: 'behind' }, /is not an ancestor/u],
    [{}, { COMPARE_STATUS: 'diverged' }, /is not an ancestor/u],
    [
      {},
      { INPUT_SOURCE_REF_NAME: 'feature' },
      /must match upstream run branch/u,
    ],
    [{}, { INPUT_BUILD_NUMBER: '2026110905' }, /do not match upstream run/u],
  ]) {
    const result = runUpstream('x', metadata, inputs);
    assert.equal(result.status, 1, result.log);
    assert.match(result.log, diagnostic);
    assert.equal(result.output, '');
  }
  for (const [head, metadata, inputs, eligible] of [
    ['x', {}, {}, true],
    [
      'feature',
      {},
      { INPUT_UPLOAD_MAS: 'true', INPUT_UPLOAD_SNAP: 'true' },
      false,
    ],
    ['x', {}, { GITHUB_REF_PROTECTED: 'false' }, false],
    ['x', {}, { GITHUB_WORKFLOW_REF: 'forged/workflow' }, false],
    ['x', {}, { GITHUB_WORKFLOW_SHA: dailySha }, false],
    [
      'x',
      {},
      {
        GITHUB_WORKFLOW_REF: `${repo.owner}/${repo.repo}/.github/workflows/release-desktop-all.yml@refs/heads/feature`,
      },
      false,
    ],
    ['x', { path: devPath, workflow_id: devWorkflowId }, {}, false],
  ]) {
    const result = runUpstream(
      head,
      { ...metadata, head_sha: sha },
      {
        ...inputs,
        CHECKOUT_REF: sha,
      },
    );
    assert.equal(result.status, 0, result.log);
    assert.equal(assignments(result.output).release_eligible, String(eligible));
    assert.equal(assignments(result.output).checkout_sha, sha);
  }
  for (const [head, eligible] of [
    ['x', true],
    ['feature', false],
    [upgradeBranch, false],
  ]) {
    const manual = runUpstream(
      head,
      {},
      { UPSTREAM_RUN_ID: '', CHECKOUT_REF: sha },
    );
    assert.equal(manual.status, 0, manual.log);
    assert.deepEqual(assignments(manual.output), {
      checkout_sha: sha,
      release_eligible: String(eligible),
      source_ref_name: head,
    });
  }
  const manualAncestor = runUpstream('x', {}, { UPSTREAM_RUN_ID: '' });
  assert.equal(manualAncestor.status, 1, manualAncestor.log);
  assert.match(
    manualAncestor.log,
    /Manual dispatch cannot override checkout_ref/u,
  );
  assert.equal(manualAncestor.output, '');
  const manualAlias = runUpstream(
    'x',
    {},
    {
      UPSTREAM_RUN_ID: '',
      CHECKOUT_REF: sha,
      INPUT_SOURCE_REF_NAME: 'feature',
    },
  );
  assert.equal(manualAlias.status, 0, manualAlias.log);
  assert.equal(assignments(manualAlias.output).release_eligible, 'false');
});

test('desktop release credentials and uploads share the resolved eligibility', () => {
  const { jobs } = workflow('release-desktop-all');
  const mac = jobs['package-mac'];
  const win = jobs['package-win'];
  const linux = jobs['package-linux'];
  for (const job of [mac, win, linux]) {
    assert.ok(job.needs.includes('desktop-release-source'));
  }
  for (const eligible of [false, true]) {
    for (const upload of [false, true]) {
      const context = {
        always: () => true,
        needs: {
          'desktop-release-source': {
            outputs: { release_eligible: String(eligible) },
          },
        },
        env: {
          [`UPLOAD_MAS_TO_${testFlight.toUpperCase()}`]: String(upload),
          UPLOAD_SNAP_TO_STORE: String(upload),
          NOTIFY_RELEASE: 'true',
        },
        matrix: { arch: 'amd64' },
        steps: Object.fromEntries(
          [mac, win, linux].flatMap((job) =>
            job.steps
              .filter(({ id }) => id)
              .map(({ id }) => [id, { outcome: 'success' }]),
          ),
        ),
        secrets: {
          APPLEID: 'fixture',
          APPLEIDPASS: 'fixture',
          ASC_PROVIDER: 'fixture',
          CSC_KEY_PASSWORD: 'fixture',
        },
      };
      for (const name of [
        'Setup Developer ID Code Signing',
        'Install Developer ID provisioning profile for CloudKit',
        'Install the Apple certificate and provisioning profile for MAS',
        'Package MAS',
        'Upload Mac autoupdate metadata',
        'Notify to Slack - Mac DMG',
      ]) {
        assert.equal(condition(step(mac, name), context), eligible, name);
      }
      assert.equal(condition(step(mac, 'Upload arm64 Mac DMG'), context), true);
      for (const name of [
        'Upload Linux autoupdate metadata',
        'Notify to Slack - Linux AppImage',
        'Notify to Slack - Linux Snap',
      ]) {
        assert.equal(condition(step(linux, name), context), eligible, name);
      }
      for (const name of ['Upload AppImage', 'Upload Snap']) {
        assert.equal(condition(step(linux, name), context), true, name);
      }
      for (const name of Object.keys(context.secrets)) {
        assert.equal(
          evaluate(step(mac, 'Package Mac').env[name], context),
          eligible ? 'fixture' : '',
          name,
        );
      }
      assert.equal(
        evaluate(win.environment, context),
        eligible ? 'windows-release-signing' : '',
      );
      assert.equal(
        evaluate(win.env.WIN_HSM_SIGNING_ENABLED, context),
        eligible,
      );
      for (const name of [
        'Install Jsign for AWS KMS signing',
        'Authenticate to AWS for Windows signing',
        'Authenticate to AWS for Windows Store signing',
      ]) {
        assert.equal(condition(step(win, name), context), eligible, name);
      }
      for (const [job, name] of [
        [mac, 'Validate MAS for Testflight'],
        [mac, 'Upload MAS to Testflight'],
        [linux, 'Upload Snap to Snap Store'],
      ]) {
        assert.equal(
          condition(step(job, name), context),
          eligible && upload,
          name,
        );
      }
    }
  }
});

test('only daily font staging tolerates step failures and only a successful upload is exported', (t) => {
  const checkout = step(fetchFonts, 'Checkout brand.lock.json');
  const config = step(fetchFonts, 'Check configuration');
  const download = step(fetchFonts, 'Download and encrypt private fonts');
  const upload = step(fetchFonts, 'Upload encrypted fonts');
  const curl = download.run.split('curl -fsSL')[1];
  const flag = (name) =>
    Number(curl.match(new RegExp(`--${name} (\\d+)`, 'u'))?.[1]);
  assert.equal(flag('retry'), 3);
  assert.match(curl, /--retry-all-errors/u);
  const connect = flag('connect-timeout');
  const transfer = flag('max-time');
  const retry = flag('retry-max-time');
  const stepBudget = download['timeout-minutes'] * 60;
  assert.ok(connect > 0 && connect < transfer && transfer < retry);
  assert.ok(fontSlots.length * (retry + transfer) < stepBudget);
  assert.ok(
    download['timeout-minutes'] < (fetchFonts['timeout-minutes'] ?? 360),
  );
  for (const operation of [checkout, config, download, upload]) {
    assert.equal(
      operation['continue-on-error'],
      expression('inputs.daily_staging'),
    );
  }
  assert.equal(config.if, `steps.${checkout.id}.outcome == 'success'`);
  assert.equal(
    download.if,
    `steps.${config.id}.outcome == 'success' && steps.${config.id}.outputs.enabled == 'true'`,
  );
  const artifact = `steps.${download.id}.outputs.artifact`;
  assert.equal(
    upload.if,
    `steps.${download.id}.outcome == 'success' && ${artifact} != ''`,
  );
  assert.equal(upload.with.name, expression(artifact));
  assert.equal(upload.with['if-no-files-found'], 'error');
  assert.equal(
    fetchFonts.outputs.artifact,
    expression(`steps.${upload.id}.outcome == 'success' && ${artifact} || ''`),
  );
  assert.equal(
    fontWorkflow.on.workflow_call.outputs.artifact.value,
    expression('jobs.fetch.outputs.artifact'),
  );

  const warning = step(fetchFonts, 'Warn about daily font staging failure');
  assert.equal(
    warning.if,
    expression(
      "!cancelled() && inputs.daily_staging && contains(steps.*.outcome, 'failure')",
    ),
  );
  const result = success(fixture(t), warning.run);
  assert.equal(
    result.log,
    '::warning::Daily private font staging failed. Releases with different font digests require an available artifact from this run attempt.\n',
  );
  assert.equal(result.output, '');
});

test('daily releases retain their success trigger and use strict font fetching', () => {
  for (const name of [
    'release-android',
    'release-ios',
    'release-ext',
    'release-native-bundle',
    'release-desktop-bundle',
    'release-web',
  ]) {
    const release = workflow(name);
    assert.ok(release.on.workflow_run.workflows.includes('daily-build'), name);
    assert.ok(release.on.workflow_run.types.includes('completed'), name);
    const entry =
      release.jobs[
        [...bundleWorkflows, ...mobileWorkflows, 'release-web'].includes(name)
          ? 'source'
          : 'private-fonts'
      ];
    assert.match(
      entry.if,
      /github\.event\.workflow_run\.conclusion == 'success'/u,
      name,
    );
    assert.equal(entry.with?.daily_staging, undefined, name);
  }
});

for (const name of mobileWorkflows) {
  test(`${name} builds only after resolving its source and matching fonts`, async () => {
    const release = workflow(name);
    const { source, fonts } = release.jobs;
    const build = release.jobs[name];
    assert.ok(release.on.workflow_run.workflows.includes('daily-build-dev'));
    assert.deepEqual(build.needs, ['source', 'fonts']);
    assert.equal(source.with.mobile_release, true);
    assert.equal(fonts.if, "needs.source.outputs.sha != ''");
    assert.equal(fonts.with.source_sha, expression('needs.source.outputs.sha'));
    const shared = step(build, 'Run Shared Env Setup').with;
    for (const [input, output] of [
      ['verified_upstream_run_id', 'upstream_run_id'],
      ['upgrade_test_build_number', 'upgrade_test_build_number'],
    ]) {
      assert.equal(shared[input], expression(`needs.source.outputs.${output}`));
    }
    const eas = step(build, 'Build on EAS').env;
    assert.equal(
      eas.MOBILE_RELEASE_SOURCE,
      expression('needs.source.outputs.source_kind'),
    );
    assert.equal(
      eas.MOBILE_STORE_ELIGIBLE,
      expression('needs.source.outputs.mobile_store_eligible'),
    );
    assert.equal(
      eas.UPGRADE_TEST_BUILD_NUMBER,
      shared.upgrade_test_build_number,
    );
    assert.equal(
      release.on.workflow_dispatch.inputs.upgrade_recovery_confirmed.default,
      false,
    );
    const startsWith = (value, prefix) =>
      value.toLowerCase().startsWith(prefix.toLowerCase());
    const repository = `${repo.owner}/${repo.repo}`;
    assert.equal(
      condition(source, {
        github: { event_name: 'workflow_dispatch', event: {}, repository },
      }),
      true,
    );

    const sources = [
      [dailyEvent, dailyPath, 'daily'],
      [upgradeEvent(), dailyPath, 'mobile-upgrade'],
      [
        upgradeEvent({
          path: devPath,
          workflow_id: devWorkflowId,
          head_branch: 'feature',
        }),
        devPath,
        'dev',
      ],
    ];
    for (const [event, workflowPath, kind] of sources) {
      for (const suffix of ['', '@main', '@refs/heads/team/branch']) {
        const context = structuredClone(event);
        context.payload.workflow_run.path = workflowPath + suffix;
        const github = {
          event_name: 'workflow_run',
          event: context.payload,
          repository,
        };
        assert.equal(
          condition(source, { github, startsWith }),
          true,
          workflowPath + suffix,
        );
        const { task, output } = resolveSource(context, {
          mobileRelease: true,
        });
        await task;
        assert.equal(output.source_kind, kind);
        assert.equal(output.sha, kind === 'daily' ? dailySha : sha);
        assert.equal(output.mobile_store_eligible, String(kind === 'daily'));
      }
    }

    for (const [overrides, candidate, diagnostic] of [
      [{ path: `${dailyPath}@` }, true, /successful same-repository/u],
      [
        { path: `${dailyPath.toUpperCase()}@main` },
        true,
        /successful same-repository/u,
      ],
      [
        { path: `${dailyPath}@ref with spaces` },
        true,
        /successful same-repository/u,
      ],
      [
        { path: '.github/workflows/daily-build.yml-fake@main' },
        false,
        /successful same-repository/u,
      ],
      [
        { path: `fake/${dailyPath}@main` },
        false,
        /successful same-repository/u,
      ],
      [
        { path: '.github/workflows/other.yml' },
        false,
        /successful same-repository/u,
      ],
      [{ workflow_id: 999 }, true, /canonical workflow identity/u],
      [
        { path: devPath, workflow_id: dailyWorkflowId },
        true,
        /canonical workflow identity/u,
      ],
      [
        { head_repository: { full_name: 'fork/app-monorepo' } },
        false,
        /successful same-repository/u,
      ],
      [{ conclusion: 'failure' }, false, /successful same-repository/u],
      [{ conclusion: 'cancelled' }, false, /successful same-repository/u],
      [{ head_branch: 'feature' }, false, /default branch/u],
      [{ head_branch: upgradeBranch, event: 'push' }, false, /default branch/u],
    ]) {
      const context = structuredClone(dailyEvent);
      Object.assign(context.payload.workflow_run, overrides);
      const github = {
        event_name: 'workflow_run',
        event: context.payload,
        repository,
      };
      assert.equal(
        condition(source, { github, startsWith }),
        candidate,
        JSON.stringify(overrides),
      );
      const { task, output } = resolveSource(context, { mobileRelease: true });
      await assert.rejects(task, diagnostic);
      assert.deepEqual(output, {});
    }
  });
}

for (const [operation, exitCode] of [
  ['curl', 22],
  ['curl', 28],
  ['node', 42],
  [null, 0],
]) {
  test(`private font download ${operation ? `fails closed after ${operation} exits ${exitCode}` : 'encrypts and exports a complete artifact'}`, (t) => {
    const mocks = `
      jq() {
        if [[ "$*" == *commit* ]]; then
          echo '${sha}'
        elif [[ "$*" == *path* ]]; then
          echo 'fonts/fixture.ttf'
        elif [[ "$*" == *sha256* ]]; then
          echo '${'a'.repeat(64)}'
        else
          return 2
        fi
      }
      curl() {
        printf 'font fixture' > "\${@: -2:1}"
        return ${operation === 'curl' ? exitCode : 0}
      }
      sha256sum() { echo '${'a'.repeat(64)}'; }
      ${operation === 'node' ? `node() { return ${exitCode}; }` : ''}
    `;
    const cwd = fixture(t);
    const result = run(
      cwd,
      mocks + step(fetchFonts, 'Download and encrypt private fonts').run,
      {
        FONTS_KEY: '0'.repeat(64),
        GH_TOKEN: 'fixture-token',
        LOCK: fontLockPath,
        GITHUB_RUN_ID: String(dailyRunId),
        GITHUB_RUN_ATTEMPT: '1',
      },
    );
    assert.equal(result.status, exitCode, result.log);
    const artifact = path.join(cwd, 'private-fonts.enc');
    if (operation) {
      assert.equal(result.output, '');
      assert.equal(fs.existsSync(artifact), false);
    } else {
      assert.match(
        result.output,
        /^artifact=private-fonts-456-1-[a-f0-9]{12}\n$/u,
      );
      const blob = fs.readFileSync(artifact);
      const decrypt = createDecipheriv(
        'aes-256-gcm',
        Buffer.alloc(32),
        blob.subarray(0, 12),
      );
      decrypt.setAuthTag(blob.subarray(12, 28));
      const fonts = JSON.parse(
        Buffer.concat([
          decrypt.update(blob.subarray(28)),
          decrypt.final(),
        ]).toString(),
      );
      const encoded = Buffer.from('font fixture').toString('base64');
      assert.deepEqual(
        fonts,
        Object.fromEntries(fontSlots.map((slot) => [`${slot}.ttf`, encoded])),
      );
      assert.equal(
        fs.existsSync(path.join(cwd, 'onekey-private-fonts')),
        false,
      );
    }
  });
}

test('daily font retention covers the same Web retry window as the workflow parameters', async () => {
  const retention = step(fetchFonts, 'Upload encrypted fonts').with[
    'retention-days'
  ];
  const paramsDays = step(daily['daily-build'], 'Upload workflow parameters')
    .with['retention-days'];
  assert.equal(paramsDays, 7);
  const match = /^\$\{\{ inputs\.daily_staging && (\d+) \|\| (\d+) \}\}$/u.exec(
    retention,
  );
  assert.ok(match);
  const [, stagedRetention, standardRetention] = match;
  const stagedDays = Number(stagedRetention);
  assert.equal(stagedDays, paramsDays);
  assert.equal(Number(standardRetention), 1);

  for (const day of [2, 7, 8]) {
    const artifact = fontArtifact(dailyRunId, 1, { expired: day > stagedDays });
    const { task, output } = resolveDailyFonts(dailyEvent, {
      artifacts: [artifact],
    });
    if (day <= paramsDays) {
      await task;
      assert.deepEqual(output, { artifact: artifact.name, run_id: dailyRunId });
    } else {
      await assert.rejects(task, /\(expired\)/u);
      assert.deepEqual(output, {});
    }
  }
});

test('all release builds use the shared font selection and keep the private token out of build jobs', () => {
  const upstream = fontPreparation.jobs['daily-fonts'];
  assert.equal(
    upstream.if,
    "github.event_name == 'workflow_run' && inputs.source_sha != github.sha",
  );
  assert.deepEqual(upstream.permissions, { actions: 'read', contents: 'read' });
  assert.equal(upstream.secrets, undefined);
  assert.deepEqual(step(upstream, 'Resolve daily-build font artifact').env, {
    SOURCE_SHA: expression('inputs.source_sha'),
  });
  const local = fontPreparation.jobs['private-fonts'];
  assert.equal(local.needs, 'daily-fonts');
  assert.match(
    local.if,
    /!failure\(\).*needs\.daily-fonts\.outputs\.artifact == ''/u,
  );
  assert.equal(local.uses, './.github/workflows/private-fonts.yml');
  assert.equal(local.with, undefined);
  assert.equal(
    fontPreparation.on.workflow_call.outputs.artifact.value,
    expression(
      'jobs.daily-fonts.outputs.artifact || jobs.private-fonts.outputs.artifact',
    ),
  );
  assert.equal(
    fontPreparation.on.workflow_call.outputs.upstream_run_id.value,
    expression('jobs.daily-fonts.outputs.run_id'),
  );
  const releaseJobs = [
    standaloneWeb,
    webBundle.jobs,
    ...[...bundleWorkflows, ...mobileWorkflows].map(
      (name) => workflow(name).jobs,
    ),
  ];
  for (const { source, fonts } of releaseJobs) {
    assert.equal(source.uses, './.github/workflows/release-build-source.yml');
    assert.equal(source.secrets, undefined);
    assert.equal(fonts.needs, 'source');
    assert.equal(fonts.if, "needs.source.outputs.sha != ''");
    assert.equal(fonts.uses, './.github/workflows/release-build-fonts.yml');
    assert.equal(fonts.with.source_sha, expression('needs.source.outputs.sha'));
    assert.deepEqual(Object.keys(fonts.secrets).toSorted(), [
      'PRIVATE_FONTS_ARTIFACT_KEY',
      'PRIVATE_FONTS_TOKEN',
    ]);
  }
  for (const { source } of [
    standaloneWeb,
    webBundle.jobs,
    ...bundleWorkflows.map((name) => workflow(name).jobs),
  ]) {
    assert.equal(source.with?.mobile_release, undefined);
  }
  const builds = [
    {
      jobs: [preview, production],
      artifact: 'inputs.font_artifact',
      runId: 'inputs.font_upstream_run_id',
    },
    {
      jobs: bundleWorkflows.map((name) => workflow(name).jobs[name]),
      artifact: 'needs.fonts.outputs.artifact',
      runId: 'needs.fonts.outputs.upstream_run_id',
    },
  ];
  for (const { jobs, artifact, runId } of builds) {
    for (const job of jobs) {
      assert.doesNotMatch(JSON.stringify(job), /PRIVATE_FONTS_TOKEN/u);
      const restore = step(job, 'Restore private fonts');
      const decrypt = step(job, 'Decrypt private fonts');
      assert.equal(restore.with.name, expression(artifact));
      assert.equal(
        restore.with['run-id'],
        expression(`${runId} || github.run_id`),
      );
      assert.equal(
        restore.with['github-token'],
        expression(`${runId} != '' && github.token || ''`),
      );
      assert.equal(restore.if, decrypt.if);
      assert.ok(job.steps.indexOf(restore) < job.steps.indexOf(decrypt));
    }
  }

  for (const name of mobileWorkflows) {
    const job = workflow(name).jobs[name];
    assert.doesNotMatch(JSON.stringify(job), /PRIVATE_FONTS_TOKEN/u);
    const restore = step(job, 'Restore private fonts');
    const decrypt = step(job, 'Decrypt private fonts');
    const stage = step(job, 'Stage private fonts for EAS');
    assert.equal(restore.if, decrypt.if);
    assert.ok(job.steps.indexOf(restore) < job.steps.indexOf(decrypt));
    assert.ok(job.steps.indexOf(decrypt) < job.steps.indexOf(stage));
    assert.match(stage.run, /fonts-sync\.js --stage-eas$/u);

    for (const [selected, upstreamRunId] of [
      ['upstream-fonts', dailyRunId],
      ['fresh-fonts', ''],
      ['', ''],
    ]) {
      const github = { token: 'fixture-token', run_id: 123 };
      const context = {
        github,
        needs: {
          fonts: {
            outputs: { artifact: selected, upstream_run_id: upstreamRunId },
          },
        },
      };
      assert.equal(condition(restore, context), selected !== '');
      for (const [input, expected] of [
        ['name', selected],
        ['run-id', upstreamRunId || github.run_id],
        ['github-token', upstreamRunId ? github.token : ''],
      ]) {
        assert.equal(condition({ if: restore.with[input] }, context), expected);
      }
    }
  }
});

test('daily Web font locks with matching digests use the current run even without an upstream artifact', async () => {
  const eventLock = { ...makeFontLock('a'), commit: sha };
  const { task, output, requests, lists } = resolveDailyFonts(dailyEvent, {
    eventLock,
    artifacts: [fontArtifact(dailyRunId, 1, { expired: true })],
  });
  await task;
  assert.deepEqual(
    requests,
    [dailySha, sha].map((ref) => ({
      route: 'GET /repos/{owner}/{repo}/contents/{path}',
      ...repo,
      path: fontLockPath,
      ref,
    })),
  );
  assert.deepEqual(lists, []);
  assert.deepEqual(output, {});
});

test('daily Web builds with different locks select the artifact for the triggering run and attempt', async () => {
  for (const attempt of [1, 2]) {
    const context = structuredClone(dailyEvent);
    context.payload.workflow_run.run_attempt = attempt;
    const source = resolveSource(context);
    await source.task;
    const selected = fontArtifact(dailyRunId, attempt);
    const { task, output, lists } = resolveDailyFonts(context, {
      sourceSha: source.output.sha,
      artifacts: [
        fontArtifact(dailyRunId, attempt, { expired: true, suffix: 'e' }),
        fontArtifact(dailyRunId + 1, attempt),
        fontArtifact(dailyRunId, attempt === 1 ? 2 : 1),
        selected,
      ],
    });
    await task;
    assert.deepEqual(lists, [
      {
        route: 'GET /repos/{owner}/{repo}/actions/runs/{run_id}/artifacts',
        ...repo,
        run_id: dailyRunId,
        per_page: 100,
      },
    ]);
    assert.deepEqual(output, { artifact: selected.name, run_id: dailyRunId });
  }
});

for (const [label, artifacts, reason] of [
  ['missing', [], 'missing'],
  ['expired', [fontArtifact(dailyRunId, 1, { expired: true })], 'expired'],
  [
    'from another run or attempt',
    [fontArtifact(789, 1), fontArtifact(dailyRunId, 2)],
    'missing',
  ],
  [
    'ambiguous',
    [fontArtifact(dailyRunId, 1), fontArtifact(dailyRunId, 1, { suffix: 'e' })],
    'multiple active matches',
  ],
  [
    'a malformed list',
    { data: 'fixture-sensitive' },
    'invalid artifact response',
  ],
  ['a malformed entry', [null], 'invalid artifact response'],
]) {
  test(`daily Web font selection rejects an artifact that is ${label}`, async () => {
    const { task, output } = resolveDailyFonts(dailyEvent, { artifacts });
    await assert.rejects(task, {
      message: `Unable to select encrypted font artifact for daily-build run ${dailyRunId}, attempt 1 (${reason}).`,
    });
    assert.deepEqual(output, {});
  });
}

test('daily Web font selection rejects invalid run metadata before listing artifacts', async () => {
  for (const invalid of [{ id: 'other/run' }, { run_attempt: 0 }]) {
    const context = structuredClone(dailyEvent);
    Object.assign(context.payload.workflow_run, invalid);
    const { task, output, lists } = resolveDailyFonts(context);
    await assert.rejects(task, /Invalid daily-build run ID or attempt/u);
    assert.deepEqual(output, {});
    assert.deepEqual(lists, []);
  }
});

test('daily Web font selection rejects malformed digests before listing artifacts', async () => {
  const eventLock = makeFontLock('!');
  const { task, output, lists } = resolveDailyFonts(dailyEvent, { eventLock });
  await assert.rejects(task, {
    message: `Unable to read brand font digests at commit ${sha} (invalid lock digests).`,
  });
  assert.deepEqual(output, {});
  assert.deepEqual(lists, []);
});

for (const [label, lockResponse, reason] of [
  [
    'wrong encoding',
    { data: { type: 'file', encoding: 'fixture-sensitive' } },
    'invalid lock response',
  ],
  [
    'invalid content shape',
    lockFileResponse(['fixture-sensitive']),
    'invalid lock response',
  ],
  [
    'invalid JSON',
    lockFileResponse(Buffer.from('{fixture-sensitive').toString('base64')),
    'invalid lock JSON',
  ],
]) {
  test(`daily Web fonts reject ${label} without exposing the lock`, async () => {
    const { task, output, lists } = resolveDailyFonts(dailyEvent, {
      lockResponse,
    });
    await assert.rejects(task, {
      message: `Unable to read brand font digests at commit ${sha} (${reason}).`,
    });
    assert.deepEqual(output, {});
    assert.deepEqual(lists, []);
  });
}

test('daily source stays pinned when the event commit is newer, identical or a run is retried', async () => {
  const checkoutRef = (name) =>
    step(workflow(name).jobs[name], 'Checkout Source Code').with.ref;
  const otaRef = checkoutRef('release-native-bundle');
  for (const name of mobileWorkflows) {
    const jobs = workflow(name).jobs;
    const sharedEnv = step(jobs[name], 'Run Shared Env Setup').with;
    assert.equal(checkoutRef(name), otaRef, name);
    assert.equal(sharedEnv.source_sha, otaRef, name);
    assert.equal(
      sharedEnv.source_ref_name,
      expression('needs.source.outputs.branch'),
    );
    assert.equal(jobs.source.with.skip_non_default_branch, true);
  }
  for (const runAttempt of [1, 2]) {
    const context = structuredClone(dailyEvent);
    context.payload.workflow_run.run_attempt = runAttempt;
    const { task, output, compare } = resolveSource(context, {
      mobileRelease: true,
    });
    await task;
    assert.deepEqual(output, {
      sha: dailySha,
      branch: 'x',
      source_kind: 'daily',
      mobile_store_eligible: 'true',
      upstream_run_id: String(dailyRunId),
    });
    assert.deepEqual(compare, [
      {
        route: `GET /repos/{owner}/{repo}/compare/${dailySha}...${sha}`,
        ...repo,
        per_page: 1,
      },
    ]);
    for (const name of mobileWorkflows) {
      const eas = step(workflow(name).jobs[name], 'Build on EAS');
      assert.equal(
        evaluate(eas.env.IS_WORKFLOW_RUN, {
          github: { event_name: context.eventName },
          needs: { source: { outputs: output } },
        }),
        true,
      );
    }
  }
  const { task, output, compare } = resolveSource({
    ...dailyEvent,
    sha: dailySha,
  });
  await task;
  assert.deepEqual(output, {
    sha: dailySha,
    branch: 'x',
    source_kind: 'daily',
    mobile_store_eligible: 'false',
    upstream_run_id: String(dailyRunId),
  });
  assert.deepEqual(compare, []);
});

test('standalone entry skips a case-only branch mismatch and strict source resolution rejects it', async () => {
  const context = structuredClone(dailyEvent);
  context.payload.workflow_run.head_branch = 'X';
  const skipped = resolveSource(context, { skipNonDefault: true });
  await skipped.task;
  assert.deepEqual(skipped.output, {});
  assert.deepEqual(skipped.compare, []);
  const strict = resolveSource(context);
  await assert.rejects(strict.task, /default branch/u);
  assert.deepEqual(strict.output, {});
});

test('mobile upgrade tests verify ancestry before using the event commit and its fonts', async () => {
  const context = upgradeEvent();
  const result = resolveSource(context, { mobileRelease: true });
  await result.task;
  assert.deepEqual(result.compare, [
    {
      route: `GET /repos/{owner}/{repo}/compare/${dailySha}...${sha}`,
      ...repo,
      per_page: 1,
    },
  ]);
  assert.deepEqual(result.output, {
    sha,
    branch: upgradeBranch,
    source_kind: 'mobile-upgrade',
    mobile_store_eligible: 'false',
    upstream_run_id: String(dailyRunId),
    upgrade_test_build_number: upgradeBuildNumber,
  });
  assert.equal(
    condition(fontPreparation.jobs['daily-fonts'], {
      github: { event_name: 'workflow_run', sha },
      inputs: { source_sha: result.output.sha },
    }),
    false,
  );
  const strict = resolveSource(context);
  await assert.rejects(strict.task, /default branch/u);
  const skipped = resolveSource(context, { skipNonDefault: true });
  await skipped.task;
  assert.deepEqual(skipped.output, {});
});

test('mobile upgrade source rejects spoofed or invalid daily runs', async () => {
  for (const overrides of [
    { head_branch: 'feature' },
    { head_branch: upgradeBranch.toUpperCase() },
    { head_branch: `${upgradeBranch}-extra` },
    { head_branch: `${upgradeBranch}\n` },
    { head_branch: `${upgradeBranch.slice(0, -2)}00` },
    { head_branch: [upgradeBranch] },
    { event: 'schedule' },
  ]) {
    const result = resolveSource(upgradeEvent(overrides), {
      mobileRelease: true,
      skipNonDefault: true,
    });
    await result.task;
    assert.deepEqual(result.output, {}, JSON.stringify(overrides));
    assert.deepEqual(result.compare, []);
  }
  for (const [context, diagnostic] of [
    [
      upgradeEvent({ created_at: '2026-11-10T00:00:00Z' }),
      /build number date/u,
    ],
    [upgradeEvent({ created_at: undefined }), /build number date/u],
    [upgradeEvent({ head_sha: 'invalid' }), /head SHA/u],
    [upgradeEvent({ conclusion: 'failure' }), /successful same-repository/u],
    [upgradeEvent({ conclusion: 'cancelled' }), /successful same-repository/u],
    [
      upgradeEvent({ head_repository: { full_name: 'fork/app-monorepo' } }),
      /successful same-repository/u,
    ],
    [
      upgradeEvent({ path: '.github/workflows/daily-build-dev.yml' }),
      /canonical workflow identity/u,
    ],
    [{ ...upgradeEvent(), ref: 'refs/heads/other' }, /default branch/u],
    [{ ...upgradeEvent(), sha: '' }, /event SHA/u],
  ]) {
    const result = resolveSource(context, { mobileRelease: true });
    await assert.rejects(result.task, diagnostic);
    assert.deepEqual(result.output, {});
    assert.deepEqual(result.compare, []);
  }
});

test('same-SHA upgrade tests skip comparison and divergent or unavailable comparisons fail closed', async () => {
  const context = upgradeEvent({ head_sha: sha });
  const same = resolveSource(context, { mobileRelease: true });
  await same.task;
  assert.equal(same.output.sha, sha);
  assert.equal(same.output.mobile_store_eligible, 'false');
  assert.deepEqual(same.compare, []);
  for (const [status, diagnostic] of [
    ['diverged', /is not an ancestor/u],
    ['behind', /is not an ancestor/u],
    [
      Object.assign(new Error('fixture-sensitive'), { status: 503 }),
      /HTTP 503/u,
    ],
  ]) {
    const result = resolveSource(upgradeEvent(), {
      mobileRelease: true,
      status,
    });
    await assert.rejects(result.task, diagnostic);
    assert.equal(result.compare.length, 1);
    assert.deepEqual(result.output, {});
  }
});

test('upgrade store approval binds a protected mobile dispatch to a successful upgrade run and build number', async () => {
  const inputs = {
    upgrade_run_id: String(dailyRunId),
    upgrade_store_build_number: upgradeBuildNumber,
    upgrade_recovery_confirmed: 'true',
  };
  const context = {
    eventName: 'workflow_dispatch',
    repo,
    ref: 'refs/heads/x',
    sha,
    payload: { repository: { default_branch: 'x' }, inputs },
  };
  const upstreamRun = upgradeEvent({ path: `${dailyPath}@refs/heads/x` })
    .payload.workflow_run;
  const defaults = { mobileRelease: true, upstreamRun };
  for (const platform of ['ios', 'android']) {
    const approved = resolveSource(context, {
      ...defaults,
      workflowRef: `${repo.owner}/${repo.repo}/.github/workflows/release-${platform}.yml@refs/heads/x`,
    });
    await approved.task;
    assert.deepEqual(approved.output, {
      sha,
      branch: upgradeBranch,
      upgrade_test_build_number: upgradeBuildNumber,
      upstream_run_id: String(dailyRunId),
      source_kind: 'mobile-upgrade',
      mobile_store_eligible: 'true',
    });
    assert.equal(approved.compare.length, 1);
  }
  const manual = resolveSource(
    { ...context, payload: { ...context.payload, inputs: {} } },
    defaults,
  );
  await manual.task;
  assert.equal(manual.output.mobile_store_eligible, 'false');
  assert.equal(manual.output.source_kind, 'manual');
  assert.equal(manual.output.upstream_run_id, undefined);

  /** @type {[Record<string, string>, Record<string, unknown>, RegExp][]} */
  const invalidDispatches = [
    [
      { upgrade_store_build_number: '2026110905' },
      {},
      /match the upstream upgrade branch/u,
    ],
    [
      { upgrade_store_build_number: '' },
      {},
      /match the upstream upgrade branch/u,
    ],
    [
      { upgrade_run_id: '' },
      {},
      /requires a protected default-branch dispatch/u,
    ],
    [{ upgrade_recovery_confirmed: 'false' }, {}, /recovery confirmation/u],
    [{ ONEKEY_ALLOW_SKIP_GPG_VERIFICATION: 'true' }, {}, /GPG verification/u],
    [
      { ENABLE_STARTUP_PROFILE: 'true' },
      {},
      /requires a protected default-branch dispatch/u,
    ],
    [
      {},
      { protectedRef: false },
      /requires a protected default-branch dispatch/u,
    ],
    [
      {},
      {
        workflowRef: `${repo.owner}/${repo.repo}/.github/workflows/other.yml@refs/heads/x`,
      },
      /requires a protected default-branch dispatch/u,
    ],
    [
      {},
      { upstreamRun: { ...upstreamRun, id: dailyRunId + 1 } },
      /does not match the upstream run ID/u,
    ],
    [
      {},
      {
        upstreamRun: {
          ...upstreamRun,
          path: devPath,
          workflow_id: devWorkflowId,
        },
      },
      /successful same-repository/u,
    ],
    [
      {},
      { upstreamRun: { ...upstreamRun, head_branch: 'x' } },
      /match the upstream upgrade branch/u,
    ],
    [
      {},
      { upstreamRun: { ...upstreamRun, conclusion: 'failure' } },
      /successful same-repository/u,
    ],
    [
      {},
      {
        upstreamRun: { ...upstreamRun, run_number: 102 },
        dailyRuns: [
          { id: 900, run_number: 103 },
          { id: dailyRunId, run_number: 102 },
          { id: 350, run_number: 100 },
        ],
      },
      /does not match the allocated daily build number/u,
    ],
    [
      {},
      {
        upstreamRun: { ...upstreamRun, run_number: 104 },
        dailyRuns: [
          { id: dailyRunId, run_number: 104 },
          { id: 900, run_number: 103 },
          { id: 350, run_number: 100 },
        ],
      },
      /does not match the allocated daily build number/u,
    ],
    [
      {},
      { dailyRuns: [{ id: 800, run_number: 103 }] },
      /Could not verify the daily allocation/u,
    ],
    [
      {},
      {
        dailyRuns: Array.from({ length: 2 }, () => ({
          id: dailyRunId,
          run_number: 103,
        })),
      },
      /Could not verify the daily allocation/u,
    ],
    [
      {},
      { upstreamRun: { ...upstreamRun, run_number: undefined } },
      /Could not verify the daily allocation/u,
    ],
    [
      {},
      {
        upstreamRun: {
          ...upstreamRun,
          head_repository: { full_name: 'fork/app-monorepo' },
        },
      },
      /successful same-repository/u,
    ],
    [{}, { status: 'diverged' }, /is not an ancestor/u],
  ];
  for (const [overrides, options, diagnostic] of invalidDispatches) {
    const result = resolveSource(
      {
        ...context,
        payload: { ...context.payload, inputs: { ...inputs, ...overrides } },
      },
      { ...defaults, ...options },
    );
    await assert.rejects(result.task, diagnostic);
    assert.deepEqual(result.output, {});
  }

  const automatic = upgradeEvent();
  automatic.payload.inputs = inputs;
  const unapproved = resolveSource(automatic, defaults);
  await unapproved.task;
  assert.equal(unapproved.output.mobile_store_eligible, 'false');
});

test('mobile upgrade version reaches Expo and native configuration only with matching upstream parameters', (t) => {
  const shared = YAML.parse(
    fs.readFileSync(
      path.join(__dirname, '../actions/shared-env/action.yml'),
      'utf8',
    ),
  ).runs;
  const prepareUpgrade = step(shared, 'Prepare mobile upgrade test version');
  const dotenv = step(shared, 'Dotenv Action');
  assert.ok(
    shared.steps.indexOf(prepareUpgrade) < shared.steps.indexOf(dotenv),
  );
  const loadParams = step(shared, 'Load workflow parameters');
  const downloadParams = step(shared, 'Download workflow parameters');
  const dispatch = {
    github: { event: {} },
    inputs: { verified_upstream_run_id: String(dailyRunId) },
  };
  for (const entry of [loadParams, downloadParams]) {
    assert.equal(condition(entry, dispatch), true);
    assert.equal(
      entry.env.UPSTREAM_RUN_ID,
      expression(
        'inputs.verified_upstream_run_id || github.event.workflow_run.id',
      ),
    );
  }
  assert.ok(
    shared.steps.indexOf(loadParams) < shared.steps.indexOf(prepareUpgrade),
  );
  assert.equal(
    condition(prepareUpgrade, { inputs: { upgrade_test_build_number: '' } }),
    false,
  );
  assert.equal(
    condition(prepareUpgrade, {
      inputs: { upgrade_test_build_number: upgradeBuildNumber },
    }),
    true,
  );
  const cwd = fixture(t);
  const envFile = path.join(cwd, dotenv.with.path);
  const versionFile = 'VERSION=6.9.0\nBUNDLE_VERSION=1\n';
  fs.writeFileSync(envFile, versionFile);
  const expected = { EXPECTED_BUILD_NUMBER: upgradeBuildNumber };
  const loadUpstream = (params, expectedNumber = '') => {
    write(cwd, 'workflow-params/params.env', params);
    return run(cwd, loadParams.run.replaceAll(expression('runner.temp'), cwd), {
      UPSTREAM_RUN_ID: String(dailyRunId),
      EXPECTED_UPGRADE_BUILD_NUMBER: expectedNumber,
    });
  };
  for (const skip of [
    '',
    'true',
    'invalid',
    'true\nONEKEY_ALLOW_SKIP_GPG_VERIFICATION=false',
  ]) {
    const data = `WORKFLOW_BUILD_NUMBER=${upgradeBuildNumber}\n${
      skip ? `ONEKEY_ALLOW_SKIP_GPG_VERIFICATION=${skip}\n` : ''
    }`;
    const result = loadUpstream(data, upgradeBuildNumber);
    assert.equal(result.status, 1, result.log);
    assert.match(
      result.log,
      /require GPG verification|Invalid boolean workflow parameter/u,
    );
    assert.equal(fs.readFileSync(envFile, 'utf8'), versionFile);
  }
  for (const [params, diagnostic] of [
    [
      'ONEKEY_ALLOW_SKIP_GPG_VERIFICATION=false\n',
      /match the upstream build number/u,
    ],
    [
      'WORKFLOW_BUILD_NUMBER=2026110905\nONEKEY_ALLOW_SKIP_GPG_VERIFICATION=false\n',
      /match the upstream build number/u,
    ],
  ]) {
    const loaded = loadUpstream(params, upgradeBuildNumber);
    assert.equal(loaded.status, 0, loaded.log);
    const result = run(cwd, prepareUpgrade.run, {
      ...expected,
      ...assignments(loaded.env),
    });
    assert.equal(result.status, 1, result.log);
    assert.match(result.log, diagnostic);
    assert.equal(fs.readFileSync(envFile, 'utf8'), versionFile);
  }

  const loaded = loadUpstream(
    `WORKFLOW_BUILD_NUMBER=${upgradeBuildNumber}\nWORKFLOW_BUNDLE_VERSION=123456\nONEKEY_ALLOW_SKIP_GPG_VERIFICATION=false\n`,
    upgradeBuildNumber,
  );
  assert.equal(loaded.status, 0, loaded.log);
  const params = assignments(loaded.env);
  success(cwd, prepareUpgrade.run, { ...expected, ...params });
  assert.equal(
    fs.readFileSync(envFile, 'utf8'),
    'BUNDLE_VERSION=1\nVERSION=9906.17.2\n',
  );
  const setupEnv = step(shared, 'Setup ENV');
  const sourceEnv = assignments(
    success(
      cwd,
      setupEnv.run
        .replaceAll(
          expression('steps.dotenv.outputs.version'),
          assignments(fs.readFileSync(envFile, 'utf8')).VERSION,
        )
        .replaceAll(expression('github.sha'), sha)
        .replaceAll(expression('github.ref'), 'refs/heads/x'),
      {
        ...params,
        SOURCE_SHA: sha,
        SOURCE_REF_NAME: upgradeBranch,
      },
    ).env,
  );
  const buildNumber = step(shared, 'Setup ENV BUILD_NUMBER by workflow_run');
  assert.equal(condition(buildNumber, dispatch), true);
  assert.equal(
    condition(step(shared, 'Setup ENV BUILD_NUMBER to 1'), dispatch),
    false,
  );
  const buildNumberScript = buildNumber.run
    .replaceAll(expression('github.event.action'), 'completed')
    .replaceAll(expression('github.event_name'), 'workflow_run');
  const missing = run(cwd, buildNumberScript, {
    VERIFIED_UPSTREAM_RUN_ID: String(dailyRunId),
  });
  assert.equal(missing.status, 1, missing.log);
  assert.match(missing.log, /missing its build number/u);
  const buildEnv = assignments(success(cwd, buildNumberScript, params).env);
  assert.equal(buildEnv.BUILD_NUMBER, upgradeBuildNumber);
  const expo = path.join(cwd, '.env.expo');
  success(cwd, step(shared, 'Inject Environment Variables').run, {
    ...buildEnv,
    ...sourceEnv,
    TARGET_ENV_FILE: expo,
  });
  const expoEnv = assignments(fs.readFileSync(expo, 'utf8'));
  assert.equal(expoEnv.CI_BUILD_APP_VERSION, '9906.17.2');
  assert.equal(expoEnv.CI_BUILD_NUMBER, upgradeBuildNumber);
  assert.equal(expoEnv.GITHUB_SHA, sha);
  assert.equal(expoEnv.GITHUB_TAG, upgradeBranch);
  assert.equal(expoEnv.BUNDLE_VERSION, '123456');
  for (const name of mobileWorkflows) {
    const job = workflow(name).jobs[name];
    const native = job.steps.filter((entry) =>
      entry.name?.startsWith('Modify '),
    );
    assert.ok(native.length > 0, name);
    for (const entry of native) {
      assert.equal(
        entry.with.buildNumber ?? entry.with.versionCode,
        expression('env.BUILD_NUMBER'),
      );
      assert.equal(entry.with.versionName, expression('env.BUILD_APP_VERSION'));
    }
    const writeVersion = step(job, 'Write .env.version');
    success(
      cwd,
      writeVersion.run.replaceAll(
        expression('env.BUILD_NUMBER'),
        upgradeBuildNumber,
      ),
    );
    assert.equal(
      assignments(fs.readFileSync(envFile, 'utf8')).BUILD_NUMBER,
      upgradeBuildNumber,
    );
  }
});

test('source resolution rejects a missing default branch, wrong event ref or invalid event SHA', async () => {
  const noDefault = structuredClone(dailyEvent);
  delete noDefault.payload.repository.default_branch;
  for (const [context, diagnostic] of [
    [noDefault, /default branch/u],
    [{ ...dailyEvent, ref: 'refs/heads/other' }, /default branch/u],
    [{ ...dailyEvent, sha: '' }, /Invalid workflow event SHA/u],
    [{ ...dailyEvent, sha: [sha] }, /Invalid workflow event SHA/u],
  ]) {
    const { task, output, compare } = resolveSource(context);
    await assert.rejects(task, diagnostic);
    assert.deepEqual(output, {});
    assert.deepEqual(compare, []);
  }
});

test('protected Bundle dispatches and direct manual dispatches retain their source rules', async () => {
  const job = sourceWorkflow.jobs.resolve;
  const github = {
    event_name: 'workflow_dispatch',
    sha,
    repository: 'OneKeyHQ/app-monorepo',
    ref_protected: true,
    workflow_ref:
      'OneKeyHQ/app-monorepo/.github/workflows/release-app-bundles.yml@refs/heads/x',
  };
  const startsWith = (value, prefix) => value.startsWith(prefix);
  for (const [overrides, checkoutRef, expected] of [
    [{}, dailySha, true],
    [{ ref_protected: false }, dailySha, false],
    [{ repository: 'fork/app-monorepo' }, dailySha, false],
    [
      {
        workflow_ref:
          'OneKeyHQ/app-monorepo/.github/workflows/release-web.yml@refs/heads/x',
      },
      dailySha,
      false,
    ],
    [{ event_name: 'workflow_run' }, dailySha, false],
    [{ ref_protected: false }, sha, true],
    [{ ref_protected: false }, '', true],
  ]) {
    assert.equal(
      Boolean(
        condition(job, {
          github: { ...github, ...overrides },
          inputs: { checkout_ref: checkoutRef },
          startsWith,
        }),
      ),
      expected,
    );
  }
  const context = { eventName: 'workflow_dispatch', repo, sha };
  for (const [checkoutRef, inputBranch, expectedSha] of [
    ['', branch, sha],
    [dailySha, `pr/${branch}`, dailySha],
  ]) {
    const { task, output, compare } = resolveSource(context, {
      checkoutRef,
      commit: checkoutRef,
      inputBranch,
    });
    await task;
    assert.deepEqual(output, {
      sha: expectedSha,
      branch: inputBranch,
      source_kind: 'manual',
      mobile_store_eligible: 'false',
    });
    assert.deepEqual(compare, []);
  }
  for (const name of bundleWorkflows) {
    const jobs = workflow(name).jobs;
    assert.deepEqual(jobs.source.with, {
      branch: expression('inputs.branch'),
      commit: expression('inputs.commit'),
      checkout_ref: expression('inputs.checkout_ref'),
      skip_non_default_branch: true,
    });
    assert.equal(jobs['qa-upload'].needs, name);
  }
  const nativeJobs = workflow('release-native-bundle').jobs;
  assert.equal(nativeJobs['prepare-bundle-version'].needs, 'source');
  assert.equal(
    nativeJobs['prepare-bundle-version'].if,
    "needs.source.outputs.sha != ''",
  );
  assert.equal(
    nativeJobs['release-native-bundle'].strategy['fail-fast'],
    false,
  );
  assert.match(
    nativeJobs['release-native-bundle'].strategy.matrix.platform,
    /fromJSON\('\["ios","android"\]'\)/u,
  );
});

for (const name of bundleWorkflows) {
  test(`${name} uses the pinned source in the build, QA artifact and Slack`, async (t) => {
    const jobs = workflow(name).jobs;
    const build = jobs[name];
    assert.ok(build.needs.includes('source'));
    const metadata = step(build, 'Resolve branch and commit');
    assert.deepEqual(metadata.env, {
      BRANCH: expression('needs.source.outputs.branch'),
      COMMIT: expression('needs.source.outputs.sha'),
    });
    assert.equal(
      step(build, 'Checkout Source Code').with.ref,
      metadata.env.COMMIT,
    );
    assert.ok(
      !Object.hasOwn(step(build, 'Run Shared Env Setup').with, 'checkout_ref'),
    );
    const { task, output } = resolveSource(dailyEvent);
    await task;
    const cwd = fixture(t);
    const title = 'Daily release fixture';
    const env = {
      BRANCH: output.branch,
      COMMIT: output.sha,
      FIXTURE_TITLE: title,
    };
    write(cwd, '.env', `GITHUB_SHA=${sha}\n`);
    const result = success(
      cwd,
      `git() { [[ "$*" == "log -1 --pretty=%s $COMMIT" ]] && printf '%s\\n' "$FIXTURE_TITLE"; }\n${metadata.run}`,
      env,
    );
    assert.deepEqual(assignments(result.env), {
      GITHUB_SHA: dailySha,
      WORKFLOW_GITHUB_SHA: dailySha,
    });
    assert.equal(
      fs.readFileSync(path.join(cwd, '.env'), 'utf8'),
      `GITHUB_SHA=${dailySha}\nWORKFLOW_GITHUB_SHA=${dailySha}\n`,
    );
    for (const [key, value] of [
      ['BRANCH', 'x'],
      ['COMMIT', dailySha],
      ['COMMIT_MESSAGE', title],
    ]) {
      assert.match(
        result.env,
        new RegExp(`^${key}<<([^\n]+)\n${value}\n\\1$`, 'mu'),
      );
    }
    const stash = step(build, 'Stash QA upload metadata').run.replace(
      expression('matrix.platform'),
      'ios',
    );
    success(cwd, stash, {
      ...env,
      COMMIT_MESSAGE: title,
      BUILD_APP_VERSION: '1.2.3',
      BUILD_NUMBER: '42',
      BUILD_BUNDLE_VERSION: '23',
    });
    const read = step(jobs['qa-upload'], 'Read metadata');
    assert.equal(assignments(success(cwd, read.run).output).commit, dailySha);
    assert.equal(
      step(jobs['qa-upload'], 'Upload QA Bundles').with['commit-hash'],
      expression('steps.meta.outputs.commit'),
    );
    assert.equal(
      step(build, 'Notify to Slack').with['artifact-commit'],
      expression('env.COMMIT'),
    );
  });
}

for (const [label, upstream, status, diagnostic] of [
  [
    'malformed SHA',
    { head_sha: `${dailySha}\n` },
    'ahead',
    /Invalid daily-build head SHA/u,
  ],
  [
    'abbreviated SHA',
    { head_sha: dailySha.slice(0, 7) },
    'ahead',
    /Invalid daily-build head SHA/u,
  ],
  [
    'non-string SHA',
    { head_sha: [dailySha] },
    'ahead',
    /Invalid daily-build head SHA/u,
  ],
  [
    'cross-repository run',
    { head_repository: { full_name: 'fork/app-monorepo' } },
    'ahead',
    /successful same-repository/u,
  ],
  [
    'unsuccessful run',
    { conclusion: 'failure' },
    'ahead',
    /successful same-repository/u,
  ],
  [
    'wrong upstream workflow',
    { path: '.github/workflows/other.yml' },
    'ahead',
    /successful same-repository/u,
  ],
  [
    'non-default branch',
    { head_branch: 'feature' },
    'ahead',
    /default branch/u,
  ],
  ['diverged history', {}, 'diverged', /is not an ancestor/u],
  ['upstream ahead of the event', {}, 'behind', /is not an ancestor/u],
]) {
  test(`daily Web source rejects ${label} before exporting a checkout SHA`, async () => {
    const context = structuredClone(dailyEvent);
    Object.assign(context.payload.workflow_run, upstream);
    const { task, output, compare } = resolveSource(context, { status });
    await assert.rejects(task, diagnostic);
    assert.deepEqual(output, {});
    assert.equal(compare.length, Object.keys(upstream).length ? 0 : 1);
  });
}

for (const [label, fields, diagnostic] of [
  ['forbidden', { status: 403 }, 'HTTP 403'],
  ['rate-limited', { status: 429 }, 'HTTP 429'],
  ['server error', { response: { status: 503 } }, 'HTTP 503'],
  [
    'timeout',
    { status: 500, cause: { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } } },
    'UND_ERR_CONNECT_TIMEOUT',
  ],
  ['connection failure', { code: 'ECONNRESET' }, 'ECONNRESET'],
  [
    'unknown error',
    { status: 999, code: 'fixture-sensitive' },
    'unknown error',
  ],
]) {
  const sensitive = 'fixture-sensitive';
  const error = Object.assign(new Error(sensitive), {
    request: { headers: { authorization: sensitive } },
    ...fields,
    response: { data: sensitive, ...fields.response },
  });

  test(`daily Web comparison reports a safe diagnostic for ${label}`, async () => {
    const { task, output, compare } = resolveSource(dailyEvent, {
      status: error,
    });
    await expectSafeError(
      task,
      `Failed to compare daily-build commit ${dailySha} with event commit ${sha} (${diagnostic}).`,
    );
    assert.deepEqual(output, {});
    assert.equal(compare.length, 1);
  });

  test(`daily Web font requests report a safe diagnostic for ${label}`, async () => {
    const lock = resolveDailyFonts(dailyEvent, { lockResponse: error });
    await expectSafeError(
      lock.task,
      `Unable to read brand font digests at commit ${sha} (lock request failed: ${diagnostic}).`,
    );
    assert.deepEqual(lock.output, {});
    assert.deepEqual(lock.lists, []);

    const listing = resolveDailyFonts(dailyEvent, { artifacts: error });
    await expectSafeError(
      listing.task,
      `Unable to list artifacts for daily-build run ${dailyRunId}, attempt 1 (${diagnostic}).`,
    );
    assert.deepEqual(listing.output, {});
    assert.equal(listing.lists.length, 1);
  });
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
    pages.if,
    expression(
      "always() && !cancelled() && needs.preview.outputs.test_artifact_name != ''",
    ),
  );
  assert.equal(
    webBundle.on.workflow_call.outputs.test_artifact_name.value,
    expression('jobs.build.outputs.test_artifact_name'),
  );
  assert.equal(
    bundles['web-bundle'].uses,
    './.github/workflows/release-web-bundle.yml',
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
  assert.equal(
    run(cwd, pagesGuard.run, { ARTIFACT_NAME: 'private-fonts-123' }).status,
    1,
  );
});

for (const { missing, env, diagnostic } of [
  {
    missing: 'ID',
    env: { ARTIFACT_ID: '', ARTIFACT_NAME: `app-monorepo-test-${sha}-42` },
    diagnostic: /^::error::.*artifact ID is missing\./mu,
  },
  {
    missing: 'name',
    env: { ARTIFACT_ID: '123', ARTIFACT_NAME: '' },
    diagnostic: /^::error::.*artifact name is missing\./mu,
  },
]) {
  test(`successful preview upload with missing ${missing} fails without exporting metadata`, (t) => {
    const publish = step(preview, 'Export preview artifact metadata');
    const result = run(fixture(t), publish.run, env);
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

test('manual, daily and bundle builds use validated versions and the resolved source', async (t) => {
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
    SOURCE_BRANCH: expression('inputs.source_branch'),
    SOURCE_SHA: expression('inputs.source_sha'),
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
      receiver: {},
      number: '2026121401',
      bundle: '20',
      commit: dailySha,
      ref: 'x',
    },
    ...[bundleParams, prParams].map((params) => ({
      label: params.build_source,
      receiver: {
        INPUT_BUILD_NUMBER: params.build_number,
        INPUT_BUILD_BUNDLE_VERSION: params.build_bundle_version,
      },
      checkoutRef: params.commit,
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
  const dispatchContext = { eventName: 'workflow_dispatch', repo, sha };
  for (const {
    label,
    receiver,
    number,
    bundle,
    commit,
    ref,
    checkoutRef,
  } of cases) {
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
    const resolution = resolveSource(
      label === 'daily' ? dailyEvent : dispatchContext,
      {
        checkoutRef,
        commit: checkoutRef,
        inputBranch: ref,
      },
    );
    await resolution.task;
    assert.deepEqual(
      resolution.output,
      {
        sha: commit,
        branch: ref,
        source_kind: label === 'daily' ? 'daily' : 'manual',
        mobile_store_eligible: 'false',
        ...(label === 'daily' ? { upstream_run_id: String(dailyRunId) } : {}),
      },
      label,
    );
    const sourceEnv = {
      SOURCE_BRANCH: resolution.output.branch,
      SOURCE_SHA: resolution.output.sha,
    };
    const resolved = success(cwd, source.run, sourceEnv);
    const delimiter = resolved.env.split('\n')[0].slice('BRANCH<<'.length);
    assert.equal(
      resolved.env,
      `BRANCH<<${delimiter}\n${ref}\n${delimiter}\nCOMMIT<<${delimiter}\n${commit}\n${delimiter}\n`,
      label,
    );
    const notification = success(
      cwd,
      step(web.jobs.notify, source.name).run,
      sourceEnv,
    );
    assert.equal(notification.env.split('\n')[4], commit, label);
    const endpoint = receiver.INPUT_BUILD_NUMBER
      ? 'app-bundle.onekeytest.com'
      : 'app.onekeytest.com';
    const urlEnv = {
      ...env,
      ...effective,
      TEST_ENDPOINT: endpoint,
      COMMIT: resolved.env.split('\n')[4],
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
    write(cwd, 'apps/web/web-build/index.html', '<html>fixture</html>');
    assert.equal(
      assignments(success(cwd, prepare.run, urlEnv).output).name,
      `app-monorepo-test-${commit}-${number}`,
      label,
    );
  }
});

test('Web source rejects inconsistent Bundle commit metadata', async () => {
  const { task, output } = resolveSource(
    { eventName: 'workflow_dispatch', repo, sha },
    {
      checkoutRef: dailySha,
      commit: sha,
    },
  );
  await assert.rejects(task, /commit must match the checkout SHA/u);
  assert.deepEqual(output, {});
});

for (const [label, gitResponse, title, warning] of [
  ['normal title', 'printf "Test release\\n"', 'Test release', false],
  ['empty title', 'return 0', '', false],
  [
    'failed lookup',
    'printf "partial title\\n"; echo "fixture git error" >&2; return 1',
    '',
    true,
  ],
]) {
  test(`Web commit title metadata handles ${label}`, (t) => {
    const cwd = fixture(t);
    write(cwd, '.env', `GITHUB_SHA=${sha}\n`);
    write(cwd, 'apps/web/package.json', JSON.stringify({ version: '1.2.3' }));

    const metadata = step(preview, 'Set up Web build metadata');
    const result = success(cwd, `git() { ${gitResponse}; }\n${metadata.run}`, {
      COMMIT: dailySha,
    });
    const delimiter = result.env
      .split('\n')[1]
      .slice('COMMIT_MESSAGE<<'.length);
    assert.ok(delimiter);
    assert.equal(
      result.env,
      `PKG_VERSION=1.2.3\nCOMMIT_MESSAGE<<${delimiter}\n${title}\n${delimiter}\nGITHUB_SHA=${dailySha}\nWORKFLOW_GITHUB_SHA=${dailySha}\n`,
    );
    assert.equal(
      result.log,
      warning
        ? `::warning::Web build metadata: failed to read commit title for ${dailySha}.\n`
        : '',
    );
    assert.equal(
      fs.readFileSync(path.join(cwd, '.env'), 'utf8'),
      `GITHUB_SHA=${dailySha}\nWORKFLOW_GITHUB_SHA=${dailySha}\n`,
    );
  });
}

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
  for (const SOURCE_SHA of ['', `${sha}\nOTHER=value`]) {
    const invalidSha = run(
      cwd,
      step(preview, 'Resolve branch and commit').run,
      {
        SOURCE_BRANCH: branch,
        SOURCE_SHA,
      },
    );
    assert.equal(invalidSha.status, 1, invalidSha.log);
    assert.match(
      invalidSha.log,
      /Missing or invalid resolved Web checkout SHA/u,
    );
    assert.equal(invalidSha.env, '');
  }
});
