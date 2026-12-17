const assert = require('node:assert/strict');
const { test } = require('node:test');

const { proposalFor, stripJiraKeys } = require('./workflow-apply');

const APPROVAL = 'abcdef0123456789abcdef0123456789';

const planOn = (branch) => ({
  approval: APPROVAL,
  mode: 'module',
  workspace: { branch },
  entries: [{ key: 'global.ok' }],
});

// The onekey-i18n branch finalize names after a proposal with a key.
const centralBranch = ({ branchHint, key }) => `i18n/${branchHint}-${key}`;

test('stripJiraKeys removes OK issue keys as whole tokens only', () => {
  const cases = [
    ['yikzero/ok66559-hotfix-v680', 'yikzero/hotfix-v680', ['OK-66559']],
    ['yikzero/OK-68119-pro2', 'yikzero/pro2', ['OK-68119']],
    ['feat/ok-1-x', 'feat/x', ['OK-1']],
    ['fix_ok-12_y', 'fix_y', ['OK-12']],
    // Dots around a key must not leave `..`, which no git ref may contain.
    ['feat/release.OK-123.v680', 'feat/release.v680', ['OK-123']],
    ['ok-1-ok-2-x', 'x', ['OK-1', 'OK-2']],
    // Removing a key can join the separators around another one.
    ['feat/OK-OK-123-456', 'feat', ['OK-123', 'OK-456']],
    ['yikzero/ok-123', 'yikzero', ['OK-123']],
    ['OK-123', '', ['OK-123']],
    // Without a key the name is left exactly as it was.
    ['feat/x', 'feat/x', []],
    ['feat/a--b', 'feat/a--b', []],
    ['yikzero/hotfix-v6.8.0', 'yikzero/hotfix-v6.8.0', []],
    ['yikzero/hotfix-v680', 'yikzero/hotfix-v680', []],
    ['yikzero/book-12', 'yikzero/book-12', []],
    ['yikzero/ok-12a', 'yikzero/ok-12a', []],
    ['yikzero/token-ok', 'yikzero/token-ok', []],
    ['yikzero/beta2-es2022', 'yikzero/beta2-es2022', []],
  ];
  for (const [branch, stripped, keys] of cases)
    assert.deepEqual(stripJiraKeys(branch), { branch: stripped, keys }, branch);
});

test('the onekey-i18n proposal carries Jira keys only in its body', () => {
  const cases = [
    [
      'yikzero/ok66559-hotfix-v680',
      'feat: app copy from yikzero/hotfix-v680',
      'app-yikzero-hotfix-v680',
      ['OK-66559'],
    ],
    [
      'yikzero/OK-68119-pro2',
      'feat: app copy from yikzero/pro2',
      'app-yikzero-pro2',
      ['OK-68119'],
    ],
    ['feat/ok-1-x', 'feat: app copy from feat/x', 'app-feat-x', ['OK-1']],
    [
      'yikzero/ok-123',
      'feat: app copy from yikzero',
      'app-yikzero',
      ['OK-123'],
    ],
    ['OK-123', 'feat: app copy from plan-abcdef012345', 'app', ['OK-123']],
    ['feat/x', 'feat: app copy from feat/x', 'app-feat-x', []],
    [
      'yikzero/hotfix-v6.8.0',
      'feat: app copy from yikzero/hotfix-v6.8.0',
      'app-yikzero-hotfix-v6.8.0',
      [],
    ],
    [
      'feat/OK-OK-123-456',
      'feat: app copy from feat',
      'app-feat',
      ['OK-123', 'OK-456'],
    ],
    // Not a key itself, but the hint's separator rewrite would make `OK-123`.
    ['feat/OK/123', 'feat: app copy from feat/OK/123', 'app', []],
    ['yikzero/ok-12a', 'feat: app copy from plan-abcdef012345', 'app', []],
    [
      'feat/release.OK-123.v680',
      'feat: app copy from feat/release.v680',
      'app-feat-release.v680',
      ['OK-123'],
    ],
  ];
  for (const [branch, title, branchHint, keys] of cases) {
    const proposal = proposalFor(planOn(branch));
    assert.equal(proposal.title, title, branch);
    assert.equal(proposal.branchHint, branchHint, branch);
    assert.equal(proposal.key, 'abcdef012345');
    for (const text of [
      proposal.title,
      proposal.branchHint,
      centralBranch(proposal),
    ])
      assert.doesNotMatch(text, /(?<![a-z0-9])ok-?\d+(?![a-z0-9])/i, text);
    const lines = proposal.body.split('\n');
    assert.deepEqual(
      lines.filter((line) => line.startsWith('Jira: ')),
      keys.map((key) => `Jira: https://onekeyhq.atlassian.net/browse/${key}`),
      branch,
    );
    // Outside its Jira lines the body names no key either.
    assert.doesNotMatch(
      lines.filter((line) => !line.startsWith('Jira: ')).join('\n'),
      /(?<![a-z0-9])ok-?\d+(?![a-z0-9])/i,
      branch,
    );
    assert(lines.includes('- `global.ok`'));
  }
  assert.equal(
    proposalFor(planOn('feat/x')).body,
    [
      'Copy for app-monorepo branch `feat/x` (module mode, approval `abcdef012345`).',
      '',
      '- `global.ok`',
      '',
    ].join('\n'),
  );
  assert.equal(
    proposalFor(planOn('OK-123')).body,
    [
      'Copy for app-monorepo (module mode, approval `abcdef012345`).',
      '',
      'Jira: https://onekeyhq.atlassian.net/browse/OK-123',
      '',
      '- `global.ok`',
      '',
    ].join('\n'),
  );
});

test('a plan key that would complete a key in the branch hint is not used', () => {
  const proposal = proposalFor({
    ...planOn('feat/ok'),
    approval: `1234${APPROVAL}`,
  });
  assert.equal(proposal.title, 'feat: app copy from feat/ok');
  assert.equal(centralBranch(proposal), 'i18n/app-1234abcdef01');
});

test('a proposal names the branch and title an earlier apply gave the plan', () => {
  assert.deepEqual(proposalFor(planOn('feat/x')).previous, []);
  assert.deepEqual(
    proposalFor(planOn('yikzero/ok66559-hotfix-v680')).previous,
    [
      {
        branchHint: 'app-yikzero-ok66559-hotfix-v680',
        title: 'feat: app copy from yikzero/ok66559-hotfix-v680',
      },
    ],
  );
  assert.deepEqual(proposalFor(planOn('feat/OK/123')).previous, [
    { branchHint: 'app-feat-OK-123', title: 'feat: app copy from feat/OK/123' },
  ]);
});

test('a rerun of the same plan names the same onekey-i18n branch', () => {
  for (const branch of ['yikzero/ok66559-hotfix-v680', 'OK-123', 'feat/x'])
    assert.equal(
      centralBranch(proposalFor(planOn(branch))),
      centralBranch(proposalFor(planOn(branch))),
    );
  assert.equal(
    centralBranch(proposalFor(planOn('yikzero/ok66559-hotfix-v680'))),
    'i18n/app-yikzero-hotfix-v680-abcdef012345',
  );
  // Another plan from the same branch still gets a branch of its own.
  assert.notEqual(
    centralBranch(proposalFor(planOn('feat/x'))),
    centralBranch(
      proposalFor({ ...planOn('feat/x'), approval: `0${APPROVAL}` }),
    ),
  );
});
