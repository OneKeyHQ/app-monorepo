const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { collectReviewInput } = require('./agent-review-input');
const {
  COMMENT_MARKER,
  parseAuthorizedWaivers,
  buildFindingLedger,
  encodeBriefPayload,
  SCHEMA_VERSION,
} = require('./pr-arch-brief');

const pr = { number: 5, head: { sha: 'head' }, base: { sha: 'base' } };
const member = {
  user: { type: 'User', login: 'dev' },
  author_association: 'MEMBER',
  body: 'ok',
};
const external = {
  ...member,
  author_association: 'COLLABORATOR',
  body: 'excluded',
  extra: 'excluded',
};

function mockApi({
  issues = [],
  reviews = [],
  threads = [],
  replies = [],
  latest = pr,
  fail = false,
} = {}) {
  let reads = 0;
  return (...args) => {
    if (args[0] === 'graphql') {
      if (fail) return { errors: [{}] };
      if (args.includes('commentCursor=more')) {
        return { data: { node: { comments: { nodes: replies } } } };
      }
      return {
        data: {
          repository: { pullRequest: { reviewThreads: { nodes: threads } } },
        },
      };
    }
    if (args[0] === '--paginate') {
      assert.equal(args[1], '--slurp');
      const rows = args[2].endsWith('/reviews') ? reviews : issues;
      return [rows.slice(0, 1), rows.slice(1)];
    }
    reads += 1;
    return reads === 1 ? pr : latest;
  };
}

test('each REST author and paginated GraphQL reply is filtered independently', () => {
  const rows = [
    member,
    { ...member, author_association: 'OWNER' },
    external,
    { ...external, user: null },
    { ...member, user: { type: 'Bot' }, body: 'excluded' },
    { ...external, author_association: 'NONE' },
    { ...external, author_association: null },
  ];
  const nodes = rows.map(
    ({ user, body, author_association: authorAssociation }) => ({
      author: user && { __typename: user.type, login: user.login },
      body,
      authorAssociation,
    }),
  );
  const threads = [
    {
      id: 't',
      diffSide: 'LEFT',
      startLine: 5,
      line: 7,
      comments: {
        nodes: nodes.slice(0, 1),
        pageInfo: { hasNextPage: true, endCursor: 'more' },
      },
    },
    { id: 'resolved', isResolved: true, comments: { nodes: [] } },
  ];
  const api = mockApi({
    issues: rows,
    reviews: rows,
    threads,
    replies: nodes.slice(1),
  });
  const result = collectReviewInput(5, false, api);
  assert.equal(result.threads.length, 1);
  assert.equal(result.threads[0].diffSide, 'LEFT');
  assert.equal(result.threads[0].startLine, 5);
  for (const list of [
    result.reviews,
    result.comments,
    result.threads[0].comments,
  ]) {
    assert.deepEqual(
      list.map((row) => row.body),
      ['ok', 'ok', null, null, null, null, null],
    );
  }
  assert.doesNotMatch(JSON.stringify(result), /excluded/);
  assert.equal(collectReviewInput(5, true, api).threads.length, 2);
});

test('only the current structured architecture payload is retained', () => {
  const payload = {
    schema: SCHEMA_VERSION,
    prNumber: 5,
    headSha: 'head',
    baseSha: 'base',
    items: [
      {
        ruleId: 'OBS-01',
        severity: 'P1',
        status: 'FAIL',
        owner: 'fixer',
        files: ['test.js'],
      },
    ],
  };
  function brief(change, type = 'Bot') {
    return {
      user: { type, login: 'github-actions[bot]' },
      body: `${COMMENT_MARKER}\nexcluded\n<!-- onekey-arch-brief-json:${encodeBriefPayload({ ...payload, ...change })} -->`,
    };
  }
  const issues = [
    brief({ headSha: 'other' }),
    brief({ baseSha: 'other' }),
    brief({ prNumber: 6 }),
    brief({}, 'User'),
  ];
  assert.equal(collectReviewInput(5, false, mockApi({ issues })).brief, null);
  const result = collectReviewInput(
    5,
    false,
    mockApi({
      issues: [
        ...issues,
        brief({
          items: [{ ...payload.items[0], finding: 'excluded' }],
          gateSignals: { waived: [{ reason: 'excluded' }] },
          ledger: [{ resolutionNote: 'excluded' }],
          summary: { oneLineIntent: 'excluded' },
        }),
      ],
    }),
  );
  assert.deepEqual(result.brief, payload);
  assert.doesNotMatch(JSON.stringify(result), /excluded/);
});

test('fail closed on invalid input, incomplete reads or moving refs', () => {
  assert.throws(() => collectReviewInput(-1, false, mockApi()), /Invalid/);
  assert.throws(
    () => collectReviewInput(5, false, mockApi({ fail: true })),
    /Incomplete/,
  );
  for (const key of ['head', 'base']) {
    assert.throws(
      () =>
        collectReviewInput(
          5,
          false,
          mockApi({ latest: { ...pr, [key]: { sha: 'new' } } }),
        ),
      /changed/,
    );
  }
});

test('waivers and verification replies require a human member or owner', () => {
  for (const [type, association, accepted] of [
    ['User', 'MEMBER', true],
    ['User', 'OWNER', true],
    ['User', 'COLLABORATOR', false],
    ['Bot', 'MEMBER', false],
    [null, 'MEMBER', false],
    ['User', null, false],
  ]) {
    const waivers = parseAuthorizedWaivers([
      {
        user: { login: 'reviewer', type },
        author_association: association,
        body: 'Waive OBS-01: sample',
      },
    ]);
    assert.equal(waivers.length, Number(accepted));
    const ledger = buildFindingLedger(
      [{ ruleId: 'OBS-01', status: 'NEEDS_VERIFY', files: ['test.js'] }],
      {
        priorContext: {
          reviewThreads: [
            {
              path: 'test.js',
              ruleId: 'OBS-01',
              author: 'github-actions',
              authorType: 'Bot',
              replies: [
                {
                  authorType: type,
                  authorAssociation: association,
                  author: 'reviewer',
                  body: 'Conclusion: confirmed',
                },
              ],
            },
          ],
        },
      },
    );
    assert.equal(ledger[0].state, accepted ? 'ACKNOWLEDGED' : 'OPEN');
  }
});

// Runs in a separate Node process with no GitHub requests or credentials.
function installFixture() {
  const cp = require('node:child_process');
  const io = require('node:fs');
  const write = io.writeFileSync;
  // Inspect every write, including logs overwritten during the same run.
  io.writeFileSync = (file, data, ...options) => {
    if (
      String(data).includes('withheld-marker') ||
      (file.endsWith('.log') && String(data).includes('member-marker'))
    ) {
      process.stderr.write('fixture detected unsafe write');
    }
    return write(file, data, ...options);
  };
  cp.spawnSync = (command, args) => {
    if (command !== 'gh' || args.includes('POST'))
      throw new Error('Unexpected invocation');
    const denied = {
      databaseId: 123,
      body: 'withheld-marker',
      authorAssociation: 'COLLABORATOR',
      author: { login: 'guest', __typename: 'User' },
    };
    const allowed = {
      ...denied,
      authorAssociation: 'MEMBER',
      body: 'member-marker',
    };
    const nodes = [allowed, denied].map((comment, i) => ({
      id: `thread-${i}`,
      path: 'file.js',
      line: 9,
      comments: { nodes: i === 0 ? [denied, comment] : [comment] },
    }));
    const responses = {
      repo: { owner: { login: 'OneKeyHQ' }, name: 'app-monorepo' },
      view: {
        state: 'OPEN',
        reviews: [{ ...denied, state: 'CHANGES_REQUESTED' }],
      },
      checks: [],
      graphql: {
        data: { repository: { pullRequest: { reviewThreads: { nodes } } } },
      },
      api: [[denied], [allowed]],
    };
    let key = args[1];
    if (args[0] === 'repo') key = 'repo';
    if (args.includes('--paginate')) key = 'api';
    return {
      status: 0,
      stdout: JSON.stringify(responses[key]),
      stderr: 'withheld-marker',
    };
  };
}

test('polling and listing preserve unresolved metadata without leaking raw responses to logs', (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'review-cli-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const run = (script, ...args) => {
    const res = spawnSync(
      process.execPath,
      [
        '-e',
        `(${installFixture.toString()})();require(process.argv[1]);`,
        path.join(__dirname, script),
        '--pr',
        '5',
        ...args,
      ],
      { cwd, encoding: 'utf8', env: { PATH: process.env.PATH } },
    );
    assert.doesNotMatch(
      res.stdout + res.stderr,
      /withheld-marker|fixture detected unsafe write/,
    );
    if (!args.includes('--thread')) assert.match(res.stdout, /member-marker/);
    return res;
  };
  const poll = run(
    'agent-check.js',
    '--profile',
    'ci',
    '--json-file',
    'poll.json',
  );
  assert.equal(poll.status, 1);
  const { remote } = JSON.parse(
    fs.readFileSync(path.join(cwd, 'poll.json'), 'utf8'),
  );
  assert.equal(remote.review.threads.unresolved, 2);
  assert.equal(remote.review.inlineComments.count, 2);
  assert.deepEqual(remote.review.changesRequestedBy, ['guest']);
  assert.equal(
    remote.review.threads.active[1].latestComment.bodyWithheld,
    true,
  );
  assert.equal(remote.review.threads.active[0].hasWithheldComments, true);
  assert.equal(run('agent-review-thread.js', '--list').status, 0);
  const write = run(
    'agent-review-thread.js',
    '--thread',
    'thread-0',
    '--reply',
    'reply',
  );
  assert.equal(write.status, 1);
  assert.match(write.stderr, /contains withheld comments/);
  const files = fs
    .readdirSync(cwd, { recursive: true })
    .filter((f) => /\.(log|json)$/u.test(f));
  assert.ok(files.some((f) => f.endsWith('gh-review-threads.log')));
});
