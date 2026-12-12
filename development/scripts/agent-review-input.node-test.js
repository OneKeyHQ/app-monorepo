const assert = require('node:assert/strict');
const { test } = require('node:test');

const { collectReviewInput } = require('./agent-review-input');
const {
  COMMENT_MARKER,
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
    gateSignals: {},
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
    mockApi({ issues: [...issues, brief({})] }),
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
