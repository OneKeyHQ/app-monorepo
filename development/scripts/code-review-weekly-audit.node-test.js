'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const {
  classifyReviewSource,
  classifyThreadClosure,
  linkPostMergeEscapes,
  scorePrEngineeringHealth,
  runWeeklyAudit,
  renderMarkdownReport,
} = require('./code-review-weekly-audit');

test('classifyReviewSource honors reviewer-meta header and distinguishes emoji Devin vs Codex formats', () => {
  assert.equal(
    classifyReviewSource(
      { login: 'originalix' },
      '<!-- reviewer-meta: engine=CustomAuditBot model=gpt-6.2 -->\nP1: [Test]',
    ),
    'CustomAuditBot',
  );
  assert.equal(
    classifyReviewSource(
      { login: 'sidmorizon' },
      '🟠 P1: USD.AI skips the Earn risk gate',
    ),
    'Devin',
  );
  assert.equal(
    classifyReviewSource(
      { login: 'sidmorizon' },
      '# 🟠 P1 跳过真实性验证\n## Problem\nDetails',
    ),
    'Codex CLI CN',
  );
  assert.equal(
    classifyReviewSource(
      { login: 'sidmorizon' },
      '### [P2] Keep listener wrapper cache in sync',
    ),
    'Codex CLI EN',
  );
});

test('4-state closure separates commit-verified fixes without reply (#15201), duplicate spam (#15129), rebuttals, and true silent closes', () => {
  const commits = [
    {
      oid: '65f491e5',
      ts: Date.parse('2026-12-14T04:01:25Z'),
      headline: 'fix: verify USD.AI swaps and vault calls before signing',
    },
  ];

  // No-reply non-outdated thread with matching post-comment fix commit -> commit_verified_no_reply
  const commitVerified = classifyThreadClosure(
    {
      isResolved: true,
      isOutdated: false,
      path: 'packages/kit-bg/src/vaults/impls/evm/settings.ts',
      comments: {
        nodes: [
          {
            author: { login: 'originalix' },
            createdAt: '2026-12-14T03:37:58Z',
            body: 'P0: [Verify standard USD.AI calls before signing]\nDetails...',
          },
        ],
      },
    },
    { commits },
  );
  assert.equal(commitVerified.state, 'commit_verified_no_reply');

  // No-reply non-outdated thread with NO matching later commit -> true_silent_close
  const trueSilent = classifyThreadClosure(
    {
      isResolved: true,
      isOutdated: false,
      path: 'packages/kit/src/views/Keyless/DeleteAccount.tsx',
      comments: {
        nodes: [
          {
            author: { login: 'originalix' },
            createdAt: '2026-12-14T05:00:00Z',
            body: 'P1: [Guard OTP expiry timer]\nDetails...',
          },
        ],
      },
    },
    { commits },
  );
  assert.equal(trueSilent.state, 'true_silent_close');

  // Duplicate bot spam -> duplicate_spam
  const dup = classifyThreadClosure(
    {
      isResolved: true,
      isOutdated: false,
      path: 'packages/kit/src/views/Confirm/index.tsx',
      comments: {
        nodes: [
          {
            author: { login: 'github-actions' },
            createdAt: '2026-12-11T09:33:41Z',
            body: '<!-- onekey-pr-arch-brief-inline:ROOT-02:NEEDS_VERIFY --> **[ROOT-02] P1**',
          },
        ],
      },
    },
    { isDuplicateSpam: true },
  );
  assert.equal(dup.state, 'duplicate_spam');

  // Standard decision prefix rebuttal -> evidenced_rebuttal + prefix detected
  const rebuttal = classifyThreadClosure({
    isResolved: true,
    isOutdated: false,
    path: 'packages/kit/src/views/Swap/index.tsx',
    comments: {
      nodes: [
        {
          author: { login: 'github-actions' },
          createdAt: '2026-12-12T08:00:00Z',
          body: '<!-- onekey-pr-arch-brief-inline:BUILD-02:NEEDS_VERIFY --> **[BUILD-02] P1**',
        },
        {
          author: { login: 'dev' },
          createdAt: '2026-12-12T08:10:00Z',
          body: 'Final decision: 排除，本 PR 未新增依赖。',
        },
      ],
    },
  });
  assert.equal(rebuttal.state, 'evidenced_rebuttal');
  assert.equal(rebuttal.hasStandardDecisionPrefix, true);
});

test('Rail A PR Engineering Health rewards clean single-focus PRs, penalizes multi-ticket bundling, caps P0 security, and exempts release syncs', () => {
  const clean = scorePrEngineeringHealth(
    {
      number: 1,
      title: 'fix: guard swap quote timeout (OK-69100)',
      additions: 80,
      deletions: 20,
      files: [
        {
          path: 'packages/kit/src/views/Swap/quote.ts',
          additions: 80,
          deletions: 20,
        },
      ],
      comments: { nodes: [] },
    },
    [],
    [],
  );
  assert.equal(clean.total, 100);
  assert.equal(clean.grade, 'S');

  const bundledWithP0 = scorePrEngineeringHealth(
    {
      number: 2,
      title:
        'fix: Perps, Swap, Earn and Market bugs (OK-69101, OK-69102, OK-69103)',
      additions: 1800,
      deletions: 200,
      files: [
        {
          path: 'packages/kit/src/views/Perp/a.ts',
          additions: 400,
          deletions: 50,
        },
        {
          path: 'packages/kit/src/views/Swap/b.ts',
          additions: 400,
          deletions: 50,
        },
        {
          path: 'packages/kit/src/views/Earn/c.ts',
          additions: 500,
          deletions: 50,
        },
        {
          path: 'packages/kit/src/views/Market/d.ts',
          additions: 500,
          deletions: 50,
        },
      ],
      comments: { nodes: [] },
    },
    [
      {
        domain: 'security',
        priority: 'P0',
        closure: { state: 'explicit_fix' },
      },
      {
        domain: 'logging',
        priority: 'P1',
        closure: { state: 'explicit_fix' },
      },
    ],
    [{ number: 99, kind: 'revert', title: 'revert: #2' }],
  );
  assert.ok(bundledWithP0.dimensions.scopePurity <= 7);
  assert.ok(bundledWithP0.dimensions.loggingObservability <= 7);
  assert.ok(
    bundledWithP0.total <= 59,
    'Confirmed P0 security must cap total <= 59',
  );

  const syncPr = scorePrEngineeringHealth(
    {
      number: 3,
      title: 'chore: sync release/v6.8.0 round 4 to x (OK-1, OK-2, OK-3)',
      additions: 5000,
      deletions: 1000,
      files: [
        {
          path: 'packages/kit/src/views/Perp/a.ts',
          additions: 1000,
          deletions: 100,
        },
        {
          path: 'packages/kit/src/views/Swap/b.ts',
          additions: 1000,
          deletions: 100,
        },
        {
          path: 'packages/kit/src/views/Earn/c.ts',
          additions: 1000,
          deletions: 100,
        },
        {
          path: 'packages/kit/src/views/Market/d.ts',
          additions: 2000,
          deletions: 700,
        },
      ],
      comments: { nodes: [] },
    },
    [],
    [],
  );
  assert.equal(syncPr.dimensions.scopePurity, 25);
  assert.equal(syncPr.dimensions.deliveryHygiene, 15);
});

test('runWeeklyAudit tracks 7-day post-merge escapes, wave>=3 nitpick penalty, and renders dual-track markdown', () => {
  const windowPrs = [
    {
      number: 15_500,
      title: 'feat: add swap guard (OK-70001)',
      baseRefName: 'x',
      author: { login: 'alice' },
      mergedBy: { login: 'bob' },
      createdAt: '2026-12-10T01:00:00Z',
      mergedAt: '2026-12-10T10:00:00Z',
      additions: 120,
      deletions: 20,
      commits: { totalCount: 5 },
      reviews: {
        nodes: [{ author: { login: 'bob' }, state: 'APPROVED' }],
      },
      comments: { nodes: [] },
      reviewThreads: {
        nodes: [
          {
            isResolved: true,
            isOutdated: true,
            path: 'packages/kit/src/views/Swap/a.ts',
            comments: {
              nodes: [
                {
                  author: { login: 'originalix' },
                  createdAt: '2026-12-10T02:00:00Z',
                  body: 'P1: [Guard quote nonce]\nRace condition on quote.',
                },
              ],
            },
          },
          {
            isResolved: true,
            isOutdated: false,
            path: 'packages/kit/src/views/Swap/a.ts',
            comments: {
              nodes: [
                {
                  author: { login: 'sidmorizon' },
                  createdAt: '2026-12-10T03:00:00Z',
                  body: '### [P2] Edge case nitpick wave 2',
                },
                {
                  author: { login: 'alice' },
                  createdAt: '2026-12-10T03:05:00Z',
                  body: 'Fixed in commit abcdef1.',
                },
              ],
            },
          },
          {
            isResolved: true,
            isOutdated: false,
            path: 'packages/kit/src/views/Swap/a.ts',
            comments: {
              nodes: [
                {
                  author: { login: 'sidmorizon' },
                  createdAt: '2026-12-10T04:00:00Z',
                  body: '### [P2] Over-defensive style nitpick in wave 3',
                },
                {
                  author: { login: 'alice' },
                  createdAt: '2026-12-10T04:05:00Z',
                  body: 'Final decision: 排除，过度防御。',
                },
              ],
            },
          },
        ],
      },
    },
  ];

  const postMergePrs = [
    {
      number: 15_599,
      title: 'revert: revert #15500 swap guard regression',
      createdAt: '2026-12-12T05:00:00Z',
      mergedAt: '2026-12-12T06:00:00Z',
      body: 'Reverts #15500 due to production issue.',
    },
  ];

  const escapes = linkPostMergeEscapes(windowPrs, postMergePrs);
  assert.equal(escapes.get(15_500)?.length, 1);
  assert.equal(escapes.get(15_500)[0].kind, 'revert');

  const report = runWeeklyAudit(windowPrs, { postMergePrs });
  assert.equal(report.summary.totalEscapes, 1);
  const codexEn = report.botScorecard.find((b) => b.source === 'Codex CLI EN');
  assert.equal(codexEn.wave3PlusNitpicks, 1);
  assert.equal(codexEn.missedEscapes, 1);

  const md = renderMarkdownReport(report);
  assert.match(md, /Dual-Track Code Review Weekly Audit/);
  assert.match(md, /Wave≥3 追细节/);
  assert.match(md, /revert:#15599/);
});
