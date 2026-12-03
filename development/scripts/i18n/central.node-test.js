const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const zlib = require('node:zlib');

const {
  LOCALE_ROOT,
  fromPullRequest,
  githubApi,
  resolveToken,
  fromRelease,
  loadLocalSettings,
  localeDestination,
  sourceFromRelease,
  writeLocaleFiles,
} = require('./central');
const { run: pull } = require('./i18n-pull');
const { buildCentralDeletePlan } = require('./i18n-unused');
const {
  CentralClient,
  blobSha,
  toStableJson,
  translationId,
  translationRecords,
} = require('./workflow-client-central');

const REPO = '/repos/OneKeyHQ/onekey-i18n';

// Stored (uncompressed) ZIP, enough for tests; the reader also handles deflate.
function createZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const nameBytes = Buffer.from(name);
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04_03_4b_50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02_01_4b_50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06_05_4b_50, 0);
  end.writeUInt16LE(centrals.length / 2, 8);
  end.writeUInt16LE(centrals.length / 2, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

// Routes: "GET /path" -> value or () => value; "POST /path" -> (body) => value;
// "DOWNLOAD url" -> Buffer.
function fakeApi(routes) {
  const calls = [];
  const lookup = (key) => {
    if (!(key in routes)) {
      if (key.startsWith(`GET ${REPO}/git/ref/heads/`) && routes.refHead)
        return () => ({ object: { sha: routes.refHead() } });
      const error = new Error(`unexpected ${key}`);
      error.status = 404;
      throw error;
    }
    return routes[key];
  };
  return {
    calls,
    async get(endpoint) {
      calls.push(['GET', endpoint]);
      const value = lookup(`GET ${endpoint}`);
      return typeof value === 'function' ? value() : value;
    },
    async request(method, endpoint, body) {
      if (method === 'GET') return this.get(endpoint);
      calls.push([method, endpoint, body]);
      return lookup(`${method} ${endpoint}`)(body);
    },
    async download(url) {
      calls.push(['DOWNLOAD', url]);
      return lookup(`DOWNLOAD ${url}`);
    },
  };
}

function sourceFixture() {
  return {
    tag: 'app-latest',
    version: '2026.11.12.1',
    commit: 'c1',
    files: {
      'project.json': toStableJson({
        name: 'Monorepo v5',
        slug: 'app',
        source: { baseLanguage: 'en_US' },
        languages: [
          { iso: 'en_US', name: 'English' },
          { iso: 'zh_CN', name: 'Chinese Simplified' },
        ],
      }),
      'keys.json': toStableJson({
        'global::cancel': { id: 1, platforms: ['web'] },
        'global::ok': { id: 5, platforms: ['web'] },
        'dup@@2': { id: 2, name: 'dup' },
        'dup@@3': { id: 3, name: 'dup' },
        'old::title': { id: 4, archived: true },
      }),
      'locales/en_US.json': toStableJson({
        'global::cancel': 'Cancel',
        'global::ok': 'OK',
      }),
      'locales/zh_CN.json': toStableJson({}),
      'review.json': toStableJson({
        zh_CN: { reviewed: ['global::ok'], unverified: [] },
      }),
    },
  };
}

// Files a createCommitOnBranch call adds, as { path, text }.
const commitAdditions = (body) =>
  body.variables.input.fileChanges.additions.map((item) => ({
    path: item.path,
    text: Buffer.from(item.contents, 'base64').toString('utf8'),
  }));

function commitRoutes({
  main = 'c1',
  listing,
  base = 'main',
  proposalHead = 'c2abcdef0123',
} = {}) {
  const bodies = {};
  return {
    bodies,
    routes: {
      refHead: () => proposalHead,
      [`GET ${REPO}/git/ref/heads/${base}`]: { object: { sha: main } },
      ...(listing
        ? {
            [`GET ${REPO}/contents/projects/app?ref=${main}`]: listing.root,
            [`GET ${REPO}/contents/projects/app/locales?ref=${main}`]:
              listing.locales,
          }
        : {}),
      'POST /graphql': (body) => {
        bodies.commit = body;
        return {
          data: { createCommitOnBranch: { commit: { oid: 'c2abcdef0123' } } },
        };
      },
      [`POST ${REPO}/git/refs`]: (body) => {
        bodies.ref = body;
        return {};
      },
      [`POST ${REPO}/pulls`]: (body) => {
        bodies.pull = body;
        return {
          number: 9,
          state: 'open',
          base: { ref: base },
          head: { sha: proposalHead },
          html_url: 'https://github.com/OneKeyHQ/onekey-i18n/pull/9',
        };
      },
    },
  };
}

test('reads release source data through the interface the workflow expects', async () => {
  const client = new CentralClient({
    api: fakeApi({}),
    source: sourceFixture(),
  });
  const project = await client.project();
  assert.equal(project.name, 'Monorepo v5');
  assert.deepEqual(
    project.languages.map((item) => item.lang_iso),
    ['en_US', 'zh_CN'],
  );

  const key = await client.findKey('global.cancel');
  assert.equal(key.key_id, 'global::cancel');
  assert.deepEqual(
    translationRecords(key, { en_US: 'en_US', zh_CN: 'zh_CN' }),
    {
      en_US: { id: translationId('global::cancel', 'en_US'), value: 'Cancel' },
      zh_CN: { id: translationId('global::cancel', 'zh_CN'), value: '' },
    },
  );
  await assert.rejects(client.findKey('dup'), /Ambiguous/);
  // Archived keys are not found, but preview can still see that the name is
  // taken; i18n:unused lists them as missing instead of blocking deletion.
  assert.equal(await client.findKey('old.title'), null);
  assert.deepEqual(await client.archivedRefs('old.title'), ['old::title']);
  assert.deepEqual(await client.archivedRefs('global.cancel'), []);
  const deletion = await buildCentralDeletePlan({
    client,
    unused: [{ key: 'old.title' }, { key: 'global.cancel' }],
  });
  assert.deepEqual(
    [deletion.toDelete, deletion.missing, deletion.ambiguous],
    [
      [{ key: 'global.cancel', ref: 'global::cancel' }],
      [{ key: 'old.title' }],
      [],
    ],
  );
  assert.equal(await client.findKey('missing__title'), null);
  const id = encodeURIComponent(translationId('global::cancel', 'en_US'));
  const { data } = await client.request('GET', `/translations/${id}`);
  assert.equal(data.translation.translation, 'Cancel');
  await assert.rejects(client.request('DELETE', '/keys'), /Unsupported/);
});

test('edits commit canonical files to a new onekey-i18n branch and open a PR', async () => {
  const { routes, bodies } = commitRoutes();
  const api = fakeApi(routes);
  const client = new CentralClient({ api, source: sourceFixture() });
  await client.create(
    {
      key: 'travel_mode__title',
      translations: { en_US: 'Travel Mode', zh_CN: '旅行模式' },
    },
    { en_US: 'en_US', zh_CN: 'zh_CN' },
  );
  await client.updateTranslation(
    translationId('global::cancel', 'zh_CN'),
    '取消',
  );
  await client.remove('global::ok');

  const proposal = await client.finalize({
    title: 'feat: app copy from feat/x',
    body: 'b',
    branchHint: 'app-feat-x',
  });
  assert.equal(proposal.number, 9);
  assert.equal(proposal.commit, 'c2abcdef0123');
  assert.match(proposal.branch, /^i18n\/app-feat-x-[0-9a-f]{7}$/);
  // onekey-i18n stores no key count, so adding and removing keys leaves
  // project.json alone, and two copy PRs don't conflict there.
  assert.deepEqual(proposal.files, [
    'keys.json',
    'locales/en_US.json',
    'locales/zh_CN.json',
    'review.json',
  ]);
  // The branch starts at main and gets one commit through GraphQL, which
  // GitHub signs; main requires signed commits.
  assert.deepEqual(bodies.ref, {
    ref: `refs/heads/${proposal.branch}`,
    sha: 'c1',
  });
  const input = bodies.commit.variables.input;
  assert.deepEqual(input.branch, {
    repositoryNameWithOwner: 'OneKeyHQ/onekey-i18n',
    branchName: proposal.branch,
  });
  assert.equal(input.expectedHeadOid, 'c1');
  assert.deepEqual(input.message, { headline: 'feat: app copy from feat/x' });
  const additions = commitAdditions(bodies.commit);
  assert.deepEqual(
    additions.map((item) => item.path),
    proposal.files.map((file) => `projects/app/${file}`),
  );
  assert.equal(bodies.pull.head, proposal.branch);
  assert.equal(bodies.pull.base, 'main');

  const written = Object.fromEntries(
    proposal.files.map((file, index) => [file, additions[index].text]),
  );
  for (const text of Object.values(written))
    assert.equal(text, toStableJson(JSON.parse(text)));
  const keys = JSON.parse(written['keys.json']);
  assert.deepEqual(keys.travel_mode__title, { platforms: ['web'] });
  assert.equal(keys['global::ok'], undefined);
  assert.deepEqual(JSON.parse(written['locales/zh_CN.json']), {
    'global::cancel': '取消',
    travel_mode__title: '旅行模式',
  });
  assert.deepEqual(JSON.parse(written['review.json']).zh_CN.reviewed, []);
  assert.equal(await client.finalize({ title: 't' }), null);
});

test('finalize refuses to overwrite files main changed after the release', async () => {
  const source = sourceFixture();
  const entry = (file, sha) => ({ path: `projects/app/${file}`, sha });
  const listing = (zhSha) => ({
    root: ['project.json', 'keys.json', 'review.json'].map((file) =>
      entry(file, blobSha(source.files[file])),
    ),
    locales: [
      entry('locales/en_US.json', blobSha(source.files['locales/en_US.json'])),
      entry('locales/zh_CN.json', zhSha),
    ],
  });

  const moved = new CentralClient({
    api: fakeApi(
      commitRoutes({ main: 'c9', listing: listing('deadbeef') }).routes,
    ),
    source: sourceFixture(),
  });
  await moved.updateTranslation(
    translationId('global::cancel', 'zh_CN'),
    '取消',
  );
  await assert.rejects(
    moved.finalize({ title: 't' }),
    /main changed locales\/zh_CN\.json after app-latest 2026\.11\.12\.1/,
  );

  const untouched = commitRoutes({
    main: 'c9',
    listing: listing(blobSha(source.files['locales/zh_CN.json'])),
  });
  const client = new CentralClient({
    api: fakeApi(untouched.routes),
    source: sourceFixture(),
  });
  await client.updateTranslation(
    translationId('global::cancel', 'zh_CN'),
    '取消',
  );
  assert.equal((await client.finalize({ title: 't' })).number, 9);
  assert.equal(untouched.bodies.ref.sha, 'c9');
  assert.equal(untouched.bodies.commit.variables.input.expectedHeadOid, 'c9');
});

test('finalize can open the PR against another onekey-i18n branch', async () => {
  const base = 'feat/per-project-releases';
  const { routes, bodies } = commitRoutes({ main: 'c7', base });
  const client = new CentralClient({
    api: fakeApi(routes),
    source: { ...sourceFixture(), commit: 'c7' },
    base,
  });
  await client.updateTranslation(
    translationId('global::cancel', 'zh_CN'),
    '取消',
  );
  await client.finalize({ title: 't' });
  assert.equal(bodies.commit.variables.input.expectedHeadOid, 'c7');
  assert.equal(bodies.pull.base, base);
});

test('finalize with a key reuses the PR an earlier run of the plan opened', async () => {
  const branch = 'i18n/app-feat-x-0123456789ab';
  const lookup = `GET ${REPO}/pulls?state=open&base=main&head=${encodeURIComponent(
    `OneKeyHQ:${branch}`,
  )}`;
  const proposal = {
    title: 't',
    branchHint: 'app-feat-x',
    key: '0123456789ab',
  };
  const edit = (client) =>
    client.updateTranslation(translationId('global::cancel', 'zh_CN'), '取消');
  // The git blob id of the edited file, as the branch would hold it.
  const zhFile = 'projects/app/locales/zh_CN.json';
  const probe = new CentralClient({
    api: fakeApi({}),
    source: sourceFixture(),
  });
  await edit(probe);
  const zhSha = blobSha(probe.fileText('locales/zh_CN.json'));
  const comparison = (overrides) => ({
    behind_by: 3,
    commits: [{ sha: 'c5' }],
    ahead_by: 1,
    files: [{ filename: zhFile, sha: zhSha }],
    ...overrides,
  });

  // GitHub opened the PR but its answer was lost: the rerun finds that PR and
  // reuses it while its branch still holds exactly this change.
  const openPr = (compared, base = 'main') =>
    fakeApi({
      ...commitRoutes().routes,
      refHead: () => compared.commits.at(-1).sha,
      [`GET ${REPO}/pulls/7`]: {
        number: 7,
        state: 'open',
        base: { ref: base },
        html_url: 'https://github.com/OneKeyHQ/onekey-i18n/pull/7',
        user: { login: 'originalix' },
        head: { sha: compared.commits.at(-1).sha },
      },
      [lookup.replace('base=main', `base=${encodeURIComponent(base)}`)]: [
        {
          number: 7,
          html_url: 'https://github.com/OneKeyHQ/onekey-i18n/pull/7',
          user: { login: 'originalix' },
          head: { sha: compared.commits.at(-1).sha },
        },
      ],
      [`GET ${REPO}/compare/${base}...${branch}`]: compared,
    });
  const opened = openPr(comparison({}));
  const rerun = new CentralClient({ api: opened, source: sourceFixture() });
  await edit(rerun);
  // A legacy upload needs no new request, even if it exceeds today's cap.
  rerun.maxCommitBytes = 1;
  assert.deepEqual(await rerun.finalize(proposal), {
    number: 7,
    url: 'https://github.com/OneKeyHQ/onekey-i18n/pull/7',
    author: 'originalix',
    branch,
    commit: 'c5',
    files: ['locales/zh_CN.json'],
  });
  assert.deepEqual(
    opened.calls.filter(([method]) => method !== 'GET'),
    [],
  );

  // The lookup must select the configured target, including encoded branch names.
  const customBase = 'release/test';
  const customApi = openPr(comparison({}), customBase);
  const customClient = new CentralClient({
    api: customApi,
    source: sourceFixture(),
    base: customBase,
  });
  await edit(customClient);
  assert.equal((await customClient.finalize(proposal)).number, 7);
  assert.equal(
    customApi.calls.some(([method]) => method !== 'GET'),
    false,
  );

  // Copy pushed to that PR since: the rerun stops instead of adopting it.
  for (const compared of [
    comparison({ ahead_by: 2, commits: [{ sha: 'c5' }, { sha: 'c6' }] }),
    comparison({
      files: [
        { filename: zhFile, sha: zhSha },
        { filename: 'projects/app/keys.json', sha: 'b8' },
      ],
    }),
  ]) {
    const appended = openPr(compared);
    const retry = new CentralClient({ api: appended, source: sourceFixture() });
    await edit(retry);
    await assert.rejects(
      retry.finalize(proposal),
      /PR #7 \(i18n\/app-feat-x-0123456789ab\) no longer holds exactly this plan's change/,
    );
    assert.deepEqual(
      appended.calls.filter(([method]) => method !== 'GET'),
      [],
    );
  }

  // The branch exists without a PR. It is used as is when it is one commit
  // holding exactly this change, even if main has moved on since (behind_by);
  // with anything else on it, it is left alone and apply stops.
  const existingBranch = (compared) => {
    const { routes, bodies } = commitRoutes({
      proposalHead: compared.ahead_by === 0 ? 'c2abcdef0123' : 'c8',
    });
    const api = fakeApi({
      ...routes,
      [lookup]: [],
      [lookup.replace('&base=main', '')]: [],
      [`POST ${REPO}/git/refs`]: () => {
        throw Object.assign(new Error('Reference already exists'), {
          status: 422,
        });
      },
      [`GET ${REPO}/compare/main...${branch}`]: comparison({
        commits: [{ sha: 'c8' }],
        ...compared,
      }),
      [`PATCH ${REPO}/git/refs/heads/${branch}`]: () => ({}),
    });
    return {
      api,
      bodies,
      client: new CentralClient({ api, source: sourceFixture() }),
    };
  };
  const same = existingBranch({});
  await edit(same.client);
  const result = await same.client.finalize(proposal);
  assert.deepEqual(
    [result.number, result.branch, result.commit, same.bodies.pull.head],
    [9, branch, 'c8', branch],
  );
  assert.equal(same.bodies.commit, undefined);
  // An earlier run created the branch but not its commit: the branch is
  // fast-forwarded to main if main moved on, then gets the commit.
  for (const tip of ['c1', 'c0']) {
    const empty = existingBranch({
      ahead_by: 0,
      commits: [],
      files: [],
      merge_base_commit: { sha: tip },
    });
    await edit(empty.client);
    const resumed = await empty.client.finalize(proposal);
    assert.deepEqual(
      [resumed.commit, empty.bodies.commit.variables.input.expectedHeadOid],
      ['c2abcdef0123', 'c1'],
    );
    assert.deepEqual(
      empty.api.calls.filter(([method]) => method === 'PATCH'),
      tip === 'c1'
        ? []
        : [
            [
              'PATCH',
              `${REPO}/git/refs/heads/${branch}`,
              { sha: 'c1', force: false },
            ],
          ],
    );
    assert.equal(empty.bodies.pull.head, branch);
  }
  for (const compared of [
    { ahead_by: 2, commits: [{ sha: 'c8' }, { sha: 'c9' }] },
    { files: [{ filename: zhFile, sha: 'b7' }] },
    {
      files: [
        { filename: zhFile, sha: zhSha },
        { filename: 'projects/app/keys.json', sha: 'b8' },
      ],
    },
  ]) {
    const other = existingBranch(compared);
    await edit(other.client);
    await assert.rejects(
      other.client.finalize(proposal),
      /already exists without an open PR and holds other content/,
    );
    assert.equal(other.bodies.pull, undefined);
    assert.equal(
      other.api.calls.some(([method]) => !['GET', 'POST'].includes(method)),
      false,
    );
  }
});

test('a plan that adds a key can be rerun after its PR failed to open', async (t) => {
  t.mock.timers.enable({
    apis: ['Date'],
    now: Date.parse('2026-11-17T00:00:00Z'),
  });
  const branch = 'i18n/app-feat-x-0123456789ab';
  const proposal = {
    title: 't',
    branchHint: 'app-feat-x',
    key: '0123456789ab',
  };
  const lookup = `GET ${REPO}/pulls?state=open&base=main&head=${encodeURIComponent(
    `OneKeyHQ:${branch}`,
  )}`;
  const addKey = (client) =>
    client.create(
      {
        key: 'travel_mode__title',
        translations: { en_US: 'Travel Mode', zh_CN: '旅行模式' },
      },
      { en_US: 'en_US', zh_CN: 'zh_CN' },
    );

  // First run: the branch is created, then opening the PR fails.
  const first = commitRoutes();
  const run1 = new CentralClient({
    api: fakeApi({
      ...first.routes,
      [lookup]: [],
      [`POST ${REPO}/pulls`]: () => {
        throw Object.assign(new Error('HTTP 502'), { status: 502 });
      },
    }),
    source: sourceFixture(),
  });
  await addKey(run1);
  await assert.rejects(run1.finalize(proposal), /502/);

  // The rerun, a second later, builds the same files and opens the PR from
  // the branch the first run left.
  t.mock.timers.tick(1000);
  const second = commitRoutes({ proposalHead: 'c8' });
  const run2 = new CentralClient({
    api: fakeApi({
      ...second.routes,
      [lookup]: [],
      [lookup.replace('&base=main', '')]: [],
      [`POST ${REPO}/git/refs`]: () => {
        throw Object.assign(new Error('Reference already exists'), {
          status: 422,
        });
      },
      [`GET ${REPO}/compare/main...${branch}`]: {
        ahead_by: 1,
        behind_by: 0,
        commits: [{ sha: 'c8' }],
        files: commitAdditions(first.bodies.commit).map((item) => ({
          filename: item.path,
          sha: blobSha(item.text),
        })),
      },
    }),
    source: sourceFixture(),
  });
  await addKey(run2);
  const result = await run2.finalize(proposal);
  assert.deepEqual(
    [result.number, result.commit, second.bodies.pull.head],
    [9, 'c8', branch],
  );
});

test('a client bound to a commit reads that commit instead of the release', async () => {
  const { files } = sourceFixture();
  const project = `${REPO}/contents/projects/app`;
  const entry = (name) => ({
    type: 'file',
    name: name.split('/').pop(),
    path: `projects/app/${name}`,
  });
  const api = fakeApi({
    [`GET ${project}?ref=c2`]: [
      ...['project.json', 'keys.json', 'review.json'].map(entry),
      { type: 'dir', name: 'locales', path: 'projects/app/locales' },
    ],
    [`GET ${project}/locales?ref=c2`]: [
      'locales/en_US.json',
      'locales/zh_CN.json',
    ].map(entry),
    ...Object.fromEntries(
      Object.entries(files).map(([name, text]) => [
        `DOWNLOAD ${project}/${name}?ref=c2`,
        Buffer.from(text),
      ]),
    ),
  });
  const client = new CentralClient({ api, ref: 'c2' });
  const key = await client.findKey('global.cancel');
  assert.equal(key.key_id, 'global::cancel');
  assert.equal(client.source.commit, 'c2');
  assert.equal(
    api.calls.some(([, endpoint]) => endpoint.includes('/releases/')),
    false,
  );
});

test('pulls the release of a channel into the locale directory', async (t) => {
  const exported = {
    'json/en_US.json': '{\n  "global.cancel": "Cancel"\n}',
    'json/zh_CN.json': '{\n  "global.cancel": "取消"\n}',
    'enum/translations.ts':
      "export enum ETranslations {\n  global_cancel = 'global.cancel',\n}\n",
    'localeJsonMap.ts': 'export const LOCALES = {};\n',
  };
  const zip = createZip(exported);
  const manifest = {
    version: '2026.11.13.2',
    commit: 'c1',
    assets: [{ name: 'app.zip', sha256: sha256(zip) }],
  };
  const release = (
    tag,
    sums = `${sha256(zip)}  app.zip\n`,
    described = manifest,
  ) => ({
    [`GET ${REPO}/releases/tags/${tag}`]: {
      html_url: `https://github.com/OneKeyHQ/onekey-i18n/releases/tag/${tag}`,
      assets: ['app.zip', 'SHA256SUMS', 'manifest.json'].map((name) => ({
        name,
        url: `${tag}:${name}`,
      })),
    },
    [`DOWNLOAD ${tag}:app.zip`]: zip,
    [`DOWNLOAD ${tag}:SHA256SUMS`]: Buffer.from(sums),
    [`DOWNLOAD ${tag}:manifest.json`]: Buffer.from(JSON.stringify(described)),
  });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-app-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, LOCALE_ROOT, 'json'), { recursive: true });
  fs.writeFileSync(path.join(root, LOCALE_ROOT, 'json/stale.json'), '{}');

  const latest = await fromRelease({ api: fakeApi(release('app-latest')) });
  assert.deepEqual(
    { tag: latest.tag, version: latest.version, commit: latest.commit },
    { tag: 'app-latest', version: '2026.11.13.2', commit: 'c1' },
  );
  assert.equal(
    latest.url,
    'https://github.com/OneKeyHQ/onekey-i18n/releases/tag/app-latest',
  );
  assert.equal(writeLocaleFiles(root, latest), 4);
  assert.equal(
    fs.existsSync(path.join(root, LOCALE_ROOT, 'json/stale.json')),
    false,
  );
  assert.equal(
    fs.readFileSync(path.join(root, LOCALE_ROOT, 'json/zh_CN.json'), 'utf8'),
    exported['json/zh_CN.json'],
  );

  // ONEKEY_I18N_CHANNEL=test reads the release an onekey-i18n branch publishes.
  const previous = process.env.ONEKEY_I18N_CHANNEL;
  t.after(() => {
    if (previous === undefined) delete process.env.ONEKEY_I18N_CHANNEL;
    else process.env.ONEKEY_I18N_CHANNEL = previous;
  });
  process.env.ONEKEY_I18N_CHANNEL = 'test';
  const branchBuild = await fromRelease({
    api: fakeApi(release('app-test')),
  });
  assert.equal(branchBuild.tag, 'app-test');
  delete process.env.ONEKEY_I18N_CHANNEL;

  // A read caught in the middle of a release update is retried once.
  const racing = release('app-latest');
  const stale = createZip({ 'json/en_US.json': '{}' });
  let downloads = 0;
  Object.defineProperty(racing, 'DOWNLOAD app-latest:app.zip', {
    enumerable: true,
    get: () => ((downloads += 1) === 1 ? stale : zip),
  });
  await fromRelease({ api: fakeApi(racing), retryDelayMs: 0 });
  assert.equal(downloads, 2);

  // The command says which credentials and which release it used.
  const logs = [];
  await pull(['--output-root', root], {
    api: {
      ...fakeApi(release('app-latest')),
      identity: async () => ({ source: 'gh auth token', login: 'originalix' }),
    },
    log: (line) => logs.push(line),
  });
  assert.deepEqual(logs.slice(0, 2), [
    'GitHub access: gh auth token, GitHub user originalix',
    'Release: https://github.com/OneKeyHQ/onekey-i18n/releases/tag/app-latest (app-latest 2026.11.13.2, commit c1)',
  ]);
  assert.match(logs[2], /^Pulled 4 files into /);

  // Files that never match SHA256SUMS are rejected.
  await assert.rejects(
    fromRelease({
      api: fakeApi(release('app-latest', `${'0'.repeat(64)}  app.zip\n`)),
      retryDelayMs: 0,
    }),
    /does not match SHA256SUMS/,
  );

  // The version and commit it reports must describe the archive it pulled: a
  // manifest read before its update is read once more, and one that never
  // matches (or is malformed) is refused.
  const outdated = {
    version: '2026.11.13.1',
    commit: 'c0',
    assets: [{ name: 'app.zip', sha256: '0'.repeat(64) }],
  };
  const updating = release('app-latest');
  let manifests = 0;
  Object.defineProperty(updating, 'DOWNLOAD app-latest:manifest.json', {
    enumerable: true,
    get: () =>
      Buffer.from(JSON.stringify((manifests += 1) === 1 ? outdated : manifest)),
  });
  const updated = await fromRelease({
    api: fakeApi(updating),
    retryDelayMs: 0,
  });
  assert.deepEqual(
    [manifests, updated.version, updated.commit],
    [2, '2026.11.13.2', 'c1'],
  );
  for (const described of [
    { ...manifest, assets: outdated.assets },
    { ...manifest, assets: {} },
    null,
  ]) {
    await assert.rejects(
      fromRelease({
        api: fakeApi(release('app-latest', undefined, described)),
        retryDelayMs: 0,
      }),
      /app\.zip of app-latest does not match manifest\.json/,
    );
  }
});

test('release source data must match its manifest too', async () => {
  const zip = createZip(sourceFixture().files);
  const routes = (assets) => ({
    [`GET ${REPO}/releases/tags/app-latest`]: {
      html_url:
        'https://github.com/OneKeyHQ/onekey-i18n/releases/tag/app-latest',
      assets: ['app.source.zip', 'SHA256SUMS', 'manifest.json'].map((name) => ({
        name,
        url: `app-latest:${name}`,
      })),
    },
    'DOWNLOAD app-latest:app.source.zip': zip,
    'DOWNLOAD app-latest:SHA256SUMS': Buffer.from(
      `${sha256(zip)}  app.source.zip\n`,
    ),
    'DOWNLOAD app-latest:manifest.json': Buffer.from(
      JSON.stringify({ version: '2026.11.16.1', commit: 'c1', assets }),
    ),
  });
  const source = await sourceFromRelease({
    api: fakeApi(routes([{ name: 'app.source.zip', sha256: sha256(zip) }])),
  });
  assert.deepEqual([source.version, source.commit], ['2026.11.16.1', 'c1']);
  await assert.rejects(
    sourceFromRelease({
      api: fakeApi(routes([{ name: 'app.zip', sha256: sha256(zip) }])),
      retryDelayMs: 0,
    }),
    /app\.source\.zip of app-latest does not match manifest\.json/,
  );
});

test('PR previews wait for CI and come from the i18n-preview artifact', async () => {
  const inner = createZip({ 'json/en_US.json': '{}' });
  const outer = createZip({
    'app/app.zip': inner,
    'app/SHA256SUMS': `${sha256(inner)}  app.zip\n`,
  });
  let polls = 0;
  // Another workflow for the same head succeeds first, without the preview.
  const other = {
    id: 76,
    status: 'completed',
    conclusion: 'success',
    html_url: 'run:76',
  };
  const routes = {
    [`GET ${REPO}/pulls/12`]: { head: { sha: 'h1' } },
    [`GET ${REPO}/actions/runs?event=pull_request&head_sha=h1`]: () => {
      polls += 1;
      return {
        workflow_runs:
          polls === 1
            ? [other, { id: 77, status: 'in_progress' }]
            : [
                other,
                {
                  id: 77,
                  status: 'completed',
                  conclusion: 'success',
                  html_url: 'run:77',
                },
              ],
      };
    },
    [`GET ${REPO}/actions/runs/76/artifacts`]: { artifacts: [] },
    [`GET ${REPO}/actions/runs/77/artifacts`]: {
      artifacts: [
        {
          name: 'i18n-preview',
          expired: false,
          archive_download_url: 'artifact:77',
        },
      ],
    },
    'DOWNLOAD artifact:77': outer,
  };
  await assert.rejects(
    fromPullRequest({ pr: 12, api: fakeApi(routes) }),
    /not ready yet/,
  );
  polls = 0;
  const result = await fromPullRequest({
    pr: 12,
    wait: true,
    intervalMs: 1,
    api: fakeApi(routes),
  });
  assert.deepEqual(
    { source: result.source, pr: result.pr, commit: result.commit },
    { source: 'pr', pr: 12, commit: 'h1' },
  );
  assert.equal(result.runUrl, 'run:77');
  assert.deepEqual(Object.keys(result.files), ['json/en_US.json']);

  // Every run finished and none uploaded the preview.
  await assert.rejects(
    fromPullRequest({
      pr: 12,
      wait: true,
      intervalMs: 1,
      api: fakeApi({
        ...routes,
        [`GET ${REPO}/actions/runs?event=pull_request&head_sha=h1`]: {
          workflow_runs: [other],
        },
      }),
    }),
    /have no i18n-preview artifact/,
  );

  // apply passes the commit it created: a PR head that moved since is refused
  // before anything is downloaded, and the same head is pulled as usual.
  const moved = fakeApi(routes);
  await assert.rejects(
    fromPullRequest({ pr: 12, commit: 'h0', wait: true, api: moved }),
    /onekey-i18n PR #12 has moved to h1 since h0/,
  );
  assert.deepEqual(
    moved.calls.map(([kind, endpoint]) => `${kind} ${endpoint}`),
    [`GET ${REPO}/pulls/12`],
  );

  // A PR closed without merging is refused before anything is downloaded.
  const closed = fakeApi({
    ...routes,
    [`GET ${REPO}/pulls/12`]: {
      state: 'closed',
      merged_at: null,
      head: { sha: 'h1' },
    },
  });
  await assert.rejects(
    fromPullRequest({ pr: 12, commit: 'h1', wait: true, api: closed }),
    /onekey-i18n PR #12 was closed without merging/,
  );
  assert.deepEqual(
    closed.calls.map(([kind, endpoint]) => `${kind} ${endpoint}`),
    [`GET ${REPO}/pulls/12`],
  );
  polls = 0;
  const pinned = await fromPullRequest({
    pr: 12,
    commit: 'h1',
    wait: true,
    intervalMs: 1,
    api: fakeApi(routes),
  });
  assert.equal(pinned.commit, 'h1');
});

test('locale files are never written outside the locale directory', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-app-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const stale = path.join(root, LOCALE_ROOT, 'json/stale.json');
  fs.mkdirSync(path.dirname(stale), { recursive: true });
  fs.writeFileSync(stale, '{}');
  for (const name of [
    '../escape.json',
    '..\\escape.json',
    'json\\..\\..\\escape.json',
  ]) {
    assert.throws(
      () =>
        writeLocaleFiles(root, {
          source: 'release',
          commit: 'x',
          files: { 'json/en_US.json': '{}', [name]: '{}' },
        }),
      /Unsafe path/,
    );
  }
  // Every file is checked before anything is deleted or written.
  assert.equal(fs.existsSync(stale), true);
  assert.equal(
    fs.existsSync(path.join(root, LOCALE_ROOT, 'json/en_US.json')),
    false,
  );

  // Windows also treats backslashes and drive-relative names as paths.
  const windowsRoot = 'C:\\repo\\packages\\shared\\src\\locale';
  for (const name of ['json\\..\\..\\escape.json', 'D:escape.json']) {
    assert.throws(
      () => localeDestination(windowsRoot, name, path.win32),
      /Unsafe path/,
    );
  }
  assert.equal(
    localeDestination(windowsRoot, 'json/en_US.json', path.win32),
    `${windowsRoot}\\json\\en_US.json`,
  );
  assert.equal(
    localeDestination('/repo/locale', 'json/en_US.json', path.posix),
    '/repo/locale/json/en_US.json',
  );
});

test('.env fills only unset ONEKEY_I18N_* settings', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-env-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.env');
  fs.writeFileSync(
    file,
    [
      '# i18n',
      'ONEKEY_I18N_TOKEN="from-dotenv" # read-only',
      'export ONEKEY_I18N_CHANNEL=test # trying a branch',
      'ONEKEY_I18N_BASE=feat/x',
      'ONEKEY_I18N_EMPTY=',
      'GH_TOKEN=release-token',
    ].join('\n'),
  );
  const env = { ONEKEY_I18N_BASE: 'main' };
  assert.deepEqual(loadLocalSettings({ env, file }), [
    'ONEKEY_I18N_TOKEN',
    'ONEKEY_I18N_CHANNEL',
  ]);
  // The shell wins, and other .env entries such as GH_TOKEN stay unread.
  assert.deepEqual(
    [
      env.ONEKEY_I18N_TOKEN,
      env.ONEKEY_I18N_CHANNEL,
      env.ONEKEY_I18N_BASE,
      env.ONEKEY_I18N_EMPTY,
      env.GH_TOKEN,
    ],
    ['from-dotenv', 'test', 'main', undefined, undefined],
  );
  assert.deepEqual(resolveToken({ env }), {
    token: 'from-dotenv',
    source: 'ONEKEY_I18N_TOKEN from .env',
  });
  assert.deepEqual(
    loadLocalSettings({ env: {}, file: path.join(dir, 'missing') }),
    [],
  );
});

test('the shared read-only token is never used for writes', async () => {
  const env = {
    ONEKEY_I18N_TOKEN: 'shared-read',
    GH_TOKEN: 'own',
    OP_RUN_LOADED: 'LOKALISE_TOKEN ONEKEY_I18N_TOKEN',
  };
  assert.deepEqual(resolveToken({ env }), {
    token: 'shared-read',
    source: 'ONEKEY_I18N_TOKEN from 1Password (yarn op)',
  });
  assert.deepEqual(resolveToken({ write: true, env }), {
    token: 'own',
    source: 'GH_TOKEN environment variable',
  });

  const seen = [];
  const api = githubApi({
    token: 'shared-read',
    writeToken: 'own',
    fetchImpl: async (url, init) => {
      seen.push(`${init.method} ${init.headers.Authorization}`);
      return new Response('{}', { status: 200 });
    },
  });
  await api.get(`${REPO}/git/ref/heads/main`);
  await api.request('POST', `${REPO}/git/blobs`, { content: 'x' });
  assert.deepEqual(seen, ['GET Bearer shared-read', 'POST Bearer own']);
});

test('a write the token cannot make explains the access it needs', async () => {
  const api = githubApi({
    token: 'r',
    writeToken: 'w',
    fetchImpl: async () => new Response('{}', { status: 404 }),
  });
  await assert.rejects(
    api.request('POST', `${REPO}/pulls`, {}),
    /needs write access to OneKeyHQ\/onekey-i18n/,
  );
});

test('identity names the token source and its GitHub account', async () => {
  const api = githubApi({
    token: 'r',
    fetchImpl: async (url, init) =>
      url.endsWith('/user') && init.headers.Authorization === 'Bearer r'
        ? Response.json({ login: 'originalix' })
        : new Response('{}', { status: 404 }),
  });
  assert.deepEqual(await api.identity(), {
    source: 'token argument',
    login: 'originalix',
  });
});

test('large signed commits resume exact batches after an interrupted or lost response', async () => {
  for (const failure of ['before', 'after']) {
    const branch = 'i18n/app-batched-approved';
    const commits = [];
    let refExists = false;
    let failed = false;
    let pullRequest = null;
    let otherTargetPull = null;
    const requests = [];
    const api = fakeApi({
      [`GET ${REPO}/git/ref/heads/${branch}`]: () => ({
        object: { sha: commits.at(-1).sha },
      }),
      [`GET ${REPO}/pulls/11`]: () => pullRequest,
      [`GET ${REPO}/pulls?state=open&head=${encodeURIComponent(`OneKeyHQ:${branch}`)}`]:
        () => (otherTargetPull ? [otherTargetPull] : []),
      [`GET ${REPO}/pulls?state=open&base=main&head=${encodeURIComponent(`OneKeyHQ:${branch}`)}`]:
        () => (pullRequest ? [pullRequest] : []),
      [`GET ${REPO}/git/ref/heads/main`]: { object: { sha: 'c1' } },
      [`POST ${REPO}/git/refs`]: () => {
        if (refExists)
          throw Object.assign(new Error('exists'), { status: 422 });
        refExists = true;
        return {};
      },
      [`GET ${REPO}/compare/main...${branch}`]: () => ({
        ahead_by: commits.length,
        merge_base_commit: { sha: 'c1' },
        commits,
        files: commits.flatMap((commit) => commit.files),
      }),
      'POST /graphql': (body) => {
        assert.ok(Buffer.byteLength(JSON.stringify(body)) <= 16 * 1024);
        const input = body.variables.input;
        assert.equal(input.expectedHeadOid, commits.at(-1)?.sha ?? 'c1');
        const interrupt = commits.length === 1 && !failed;
        if (interrupt && failure === 'before') {
          failed = true;
          throw new Error('interrupted before write');
        }
        const sha = `batch${commits.length + 1}`;
        const commit = {
          sha,
          parents: [{ sha: input.expectedHeadOid }],
          commit: {
            message: `${input.message.headline}\n\n${input.message.body}`,
            verification: { verified: true },
            tree: { sha: `tree-${sha}` },
          },
          files: commitAdditions(body).map((item) => ({
            filename: item.path,
            sha: blobSha(item.text),
          })),
        };
        commits.push(commit);
        requests.push(body);
        // Register commit reads for exact per-commit recovery checks.
        routes[`GET ${REPO}/commits/${sha}`] = commit;
        routes[`GET ${REPO}/git/trees/tree-${sha}?recursive=1`] = {
          truncated: false,
          tree: commit.files.map((file) => ({
            path: file.filename,
            sha: file.sha,
            mode: '100644',
            type: 'blob',
          })),
        };
        if (interrupt) {
          failed = true;
          throw new Error('response lost after write');
        }
        return { data: { createCommitOnBranch: { commit: { oid: sha } } } };
      },
      [`POST ${REPO}/pulls`]: () => {
        pullRequest = {
          number: 11,
          state: 'open',
          base: { ref: 'main' },
          head: { sha: commits.at(-1).sha },
          html_url: 'https://github.com/OneKeyHQ/onekey-i18n/pull/11',
        };
        return pullRequest;
      },
    });
    const routes = {};
    const originalGet = api.get.bind(api);
    api.get = (endpoint) => routes[`GET ${endpoint}`] ?? originalGet(endpoint);
    const makeClient = async () => {
      const client = new CentralClient({
        api,
        source: sourceFixture(),
        maxCommitBytes: 16 * 1024,
      });
      await client.updateTranslation(
        translationId('global::cancel', 'en_US'),
        'x'.repeat(8000),
      );
      await client.updateTranslation(
        translationId('global::cancel', 'zh_CN'),
        '中'.repeat(2600),
      );
      return client;
    };
    const proposal = {
      title: 'feat(app): batch copy',
      branchHint: 'app-batched',
      key: 'approved',
    };
    const first = await makeClient();
    const files = [...first.changed].toSorted();
    assert.equal(
      first.commitBatches(files, {
        branch,
        title: proposal.title,
        changeId: first.changeId(files, 64),
      }).length,
      2,
    );
    await assert.rejects(first.finalize(proposal), /interrupted|lost/);
    assert.equal(pullRequest, null);
    assert.equal(commits.length, failure === 'before' ? 1 : 2);
    // Recovery must not append commits to a head used by another target PR.
    otherTargetPull = {
      number: 12,
      html_url: 'https://github.com/OneKeyHQ/onekey-i18n/pull/12',
      base: { ref: 'release/test' },
    };
    const uploadsBeforeRecovery = requests.length;
    const otherTarget = await makeClient();
    await assert.rejects(
      otherTarget.finalize(proposal),
      /already has an open PR #12/,
    );
    assert.equal(requests.length, uploadsBeforeRecovery);
    assert.equal(otherTarget.changed.size, files.length);
    assert.equal(pullRequest, null);
    otherTargetPull = null;
    const saved = commits[0].commit;
    const tree = routes[`GET ${REPO}/git/trees/tree-batch1?recursive=1`];
    for (const verified of [false, undefined]) {
      saved.verification.verified = verified;
      await assert.rejects(
        (await makeClient()).finalize(proposal),
        /holds other content/,
      );
      assert.equal(requests.length, commits.length);
    }
    saved.verification.verified = true;
    for (const mode of ['100755', '120000']) {
      tree.tree[0].mode = mode;
      await assert.rejects(
        (await makeClient()).finalize(proposal),
        /holds other content/,
      );
    }
    tree.tree[0].mode = '100644';
    tree.truncated = true;
    await assert.rejects(
      (await makeClient()).finalize(proposal),
      /holds other content/,
    );
    tree.truncated = false;
    const originalMessage = saved.message;
    saved.message += '\nextra content';
    await assert.rejects(
      (await makeClient()).finalize(proposal),
      /holds other content/,
    );
    // GitHub currently returns no trailing newline; accept formatting whitespace too.
    saved.message = `${originalMessage}\n`;
    const retry = await makeClient();
    let digestCalls = 0;
    const computeDigest = retry.changeId.bind(retry);
    retry.changeId = (...args) => {
      digestCalls += 1;
      return computeDigest(...args);
    };
    const result = await retry.finalize(proposal);
    assert.equal(digestCalls, 1);
    assert.equal(result.commit, 'batch2');
    assert.equal(requests.length, 2);
    assert.equal(
      new Set(
        requests.flatMap((body) =>
          commitAdditions(body).map((item) => item.path),
        ),
      ).size,
      files.length,
    );
    const again = await makeClient();
    assert.equal((await again.finalize(proposal)).commit, 'batch2');
    assert.equal(requests.length, 2);
    // Reusing the same head must not accept a changed target or a closed PR.
    pullRequest.base.ref = 'other-target';
    const changedTarget = await makeClient();
    await assert.rejects(changedTarget.finalize(proposal), /must target main/);
    assert.equal(changedTarget.changed.size, files.length);
    pullRequest.base.ref = 'main';
    pullRequest.state = 'closed';
    pullRequest.merged = false;
    const closed = await makeClient();
    await assert.rejects(closed.finalize(proposal), /remain open or merged/);
    assert.equal(closed.changed.size, files.length);
    pullRequest.merged = true;
    assert.equal(
      (await (await makeClient()).finalize(proposal)).commit,
      'batch2',
    );
    pullRequest.state = 'open';
    pullRequest.merged = false;
    // The branch can move while the completed prefix is being inspected.
    const goodPull = pullRequest;
    pullRequest = null;
    const stableGet = api.get.bind(api);
    api.get = (endpoint) =>
      endpoint === `${REPO}/git/ref/heads/${branch}`
        ? { object: { sha: 'concurrent-edit' } }
        : stableGet(endpoint);
    await assert.rejects(
      (await makeClient()).finalize(proposal),
      /moved after verification/,
    );
    assert.equal(pullRequest, null);
    api.get = stableGet;
    // It can also move after the ref check but before POST /pulls responds.
    const stableRequest = api.request.bind(api);
    api.request = async (...args) => {
      const response = await stableRequest(...args);
      if (args[1] === `${REPO}/pulls`) response.head.sha = 'concurrent-edit';
      return response;
    };
    const raced = await makeClient();
    await assert.rejects(raced.finalize(proposal), /PR #11 .* needs review/);
    assert.equal(raced.changed.size, files.length);
    assert.equal(requests.length, 2);
    api.request = stableRequest;
    // A previously opened PR is also re-read before returning a receipt.
    await assert.rejects(
      (await makeClient()).finalize(proposal),
      /PR #11 .* needs review/,
    );
    pullRequest = goodPull;
    // An extra intermediate change cannot be hidden by the final tree.
    const originalFiles = commits[0].files;
    const compareGet = api.get.bind(api);
    api.get = (endpoint) =>
      endpoint.includes('/compare/')
        ? {
            ahead_by: commits.length,
            merge_base_commit: { sha: 'c1' },
            commits,
            files: [...originalFiles, ...commits[1].files],
          }
        : compareGet(endpoint);
    commits[0].files = [
      ...originalFiles,
      { filename: 'unrelated.txt', sha: 'other' },
    ];
    await assert.rejects(
      (await makeClient()).finalize(proposal),
      /no longer holds exactly/,
    );
    assert.equal(requests.length, 2);
  }
});

test('an oversized single file fails before creating a branch or uploading', async () => {
  const { routes } = commitRoutes();
  const api = fakeApi(routes);
  const client = new CentralClient({
    api,
    source: sourceFixture(),
    maxCommitBytes: 8192,
  });
  await client.updateTranslation(
    translationId('global::cancel', 'zh_CN'),
    '中'.repeat(3000),
  );
  await assert.rejects(
    client.finalize({ title: 't' }),
    /exceeds the signed commit request limit/,
  );
  assert.equal(
    api.calls.some(([method]) => method !== 'GET'),
    false,
  );
});

test('request sizing accepts an exact-fit file and preflights metadata before writes', async () => {
  const source = sourceFixture();
  source.commit = '1'.repeat(40);
  const branch = 'i18n/exact-fit-approved';
  const proposal = {
    title: 'feat: exact fit',
    branchHint: 'exact-fit',
    key: 'approved',
  };
  const { routes, bodies } = commitRoutes({ main: source.commit });
  routes[
    `GET ${REPO}/pulls?state=open&base=main&head=${encodeURIComponent(`OneKeyHQ:${branch}`)}`
  ] = [];
  const api = fakeApi(routes);
  const client = new CentralClient({ api, source });
  await client.updateTranslation(
    translationId('global::cancel', 'zh_CN'),
    '中'.repeat(1000),
  );
  const files = [...client.changed];
  const exactBytes = Buffer.byteLength(
    JSON.stringify(
      client.commitRequest({
        branch,
        parent: source.commit,
        title: proposal.title,
        files,
      }),
    ),
  );
  client.maxCommitBytes = exactBytes;
  const result = await client.finalize(proposal);
  assert.equal(result.number, 9);
  assert.equal(Buffer.byteLength(JSON.stringify(bodies.commit)), exactBytes);

  for (const overrides of [
    { maxCommitBytes: exactBytes - 1, title: proposal.title },
    { maxCommitBytes: exactBytes, title: `${proposal.title} extra metadata` },
  ]) {
    const rejectedApi = fakeApi(routes);
    const rejected = new CentralClient({
      api: rejectedApi,
      source,
      maxCommitBytes: overrides.maxCommitBytes,
    });
    await rejected.updateTranslation(
      translationId('global::cancel', 'zh_CN'),
      '中'.repeat(1000),
    );
    await assert.rejects(
      rejected.finalize({ ...proposal, title: overrides.title }),
      /exceeds the signed commit request limit/,
    );
    assert.equal(
      rejectedApi.calls.some(([method]) => method !== 'GET'),
      false,
    );
  }
});

test('finalize finds the PR a plan opened under its earlier branch name', async () => {
  const key = '0123456789ab';
  const legacy = `i18n/app-feat-ok-1-x-${key}`;
  const renamed = `i18n/app-feat-x-${key}`;
  const proposal = {
    title: 'feat: app copy from feat/x',
    branchHint: 'app-feat-x',
    key,
    previous: [
      {
        branchHint: 'app-feat-ok-1-x',
        title: 'feat: app copy from feat/ok-1-x',
      },
    ],
  };
  const lookup = (branch) =>
    `GET ${REPO}/pulls?state=open&base=main&head=${encodeURIComponent(
      `OneKeyHQ:${branch}`,
    )}`;
  const edit = (client) =>
    client.updateTranslation(translationId('global::cancel', 'zh_CN'), '取消');
  const probe = new CentralClient({
    api: fakeApi({}),
    source: sourceFixture(),
  });
  await edit(probe);
  const zhSha = blobSha(probe.fileText('locales/zh_CN.json'));
  const openPull = {
    number: 7,
    state: 'open',
    base: { ref: 'main' },
    html_url: 'https://github.com/OneKeyHQ/onekey-i18n/pull/7',
    user: { login: 'originalix' },
    head: { sha: 'c5' },
  };

  // An earlier version opened the PR under the old name but its answer was lost.
  const opened = fakeApi({
    ...commitRoutes().routes,
    refHead: () => 'c5',
    [lookup(renamed)]: [],
    [lookup(legacy)]: [openPull],
    [`GET ${REPO}/pulls/7`]: openPull,
    [`GET ${REPO}/compare/main...${legacy}`]: {
      behind_by: 0,
      ahead_by: 1,
      commits: [{ sha: 'c5' }],
      files: [{ filename: 'projects/app/locales/zh_CN.json', sha: zhSha }],
    },
  });
  const rerun = new CentralClient({ api: opened, source: sourceFixture() });
  await edit(rerun);
  const reused = await rerun.finalize(proposal);
  assert.equal(reused.number, 7);
  assert.equal(reused.branch, legacy);
  assert.deepEqual(
    opened.calls.filter(([method]) => method !== 'GET'),
    [],
  );

  // The old branch exists without a PR. Once it is shown to hold only this
  // change (all of it or none yet), the change is replayed under the new name
  // and title; the old branch is left alone.
  const legacyPulls = `GET ${REPO}/pulls?state=open&head=${encodeURIComponent(
    `OneKeyHQ:${legacy}`,
  )}`;
  const stranded = (compared, pulls = []) => {
    const { routes, bodies } = commitRoutes();
    const api = fakeApi({
      ...routes,
      [lookup(renamed)]: [],
      [lookup(legacy)]: [],
      [legacyPulls]: pulls,
      [`GET ${REPO}/compare/main...${legacy}`]: {
        behind_by: 0,
        ahead_by: 1,
        commits: [{ sha: 'c8' }],
        files: [{ filename: 'projects/app/locales/zh_CN.json', sha: zhSha }],
        merge_base_commit: { sha: 'c1' },
        ...compared,
      },
    });
    return {
      api,
      bodies,
      client: new CentralClient({ api, source: sourceFixture() }),
    };
  };
  for (const compared of [{}, { ahead_by: 0, commits: [], files: [] }]) {
    const replayed = stranded(compared);
    await edit(replayed.client);
    assert.equal((await replayed.client.finalize(proposal)).branch, renamed);
    assert.equal(replayed.bodies.ref.ref, `refs/heads/${renamed}`);
    assert.deepEqual(replayed.bodies.commit.variables.input.message, {
      headline: 'feat: app copy from feat/x',
    });
    assert.equal(replayed.bodies.pull.head, renamed);
    assert.equal(
      replayed.api.calls.some(
        ([method, endpoint]) => method !== 'GET' && endpoint.includes(legacy),
      ),
      false,
    );
  }
  for (const [compared, pulls, error] of [
    [
      { files: [{ filename: 'projects/app/locales/zh_CN.json', sha: 'b7' }] },
      [],
      /i18n\/app-feat-ok-1-x-0123456789ab from an earlier apply of this plan holds other content/,
    ],
    [
      {},
      [
        {
          number: 8,
          html_url: 'https://github.com/OneKeyHQ/onekey-i18n/pull/8',
        },
      ],
      /has an open PR #8/,
    ],
  ]) {
    const other = stranded(compared, pulls);
    await edit(other.client);
    await assert.rejects(other.client.finalize(proposal), error);
    assert.deepEqual(
      other.api.calls.filter(([method]) => method !== 'GET'),
      [],
    );
  }

  // No trace of the old name: the PR opens under the new one.
  const { routes, bodies } = commitRoutes();
  delete routes.refHead;
  const fresh = new CentralClient({
    api: fakeApi({
      ...routes,
      [lookup(renamed)]: [],
      [lookup(legacy)]: [],
      [`GET ${REPO}/git/ref/heads/${renamed}`]: {
        object: { sha: 'c2abcdef0123' },
      },
    }),
    source: sourceFixture(),
  });
  await edit(fresh);
  assert.equal((await fresh.finalize(proposal)).branch, renamed);
  assert.equal(bodies.ref.ref, `refs/heads/${renamed}`);
  assert.equal(bodies.pull.title, 'feat: app copy from feat/x');
});
