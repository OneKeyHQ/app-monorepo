'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const {
  COMMENT_MARKER,
  evaluatePrReviewThreads,
  parseThreadToFinding,
  renderTriageComment,
} = require('./review-thread-triage');

test('parseThreadToFinding handles originalix, Devin, CodexCN, Codex App, and CodeQL formats', () => {
  const orig = parseThreadToFinding({
    id: 't-orig',
    path: 'packages/kit-bg/src/vaults/impls/tron/Vault.ts',
    line: 42,
    diffSide: 'RIGHT',
    isOutdated: false,
    author: 'originalix',
    title: 'P0: [Verify the final TRON batch before software signing]',
    body: [
      'P0: [Verify the final TRON batch before software signing]',
      '',
      'This predates this PR. `_buildBatchTransferTx` returns a server-built transaction without checking recipient or amount before signing.',
    ].join('\n'),
  });
  assert.equal(orig.severity, 'P0');
  assert.equal(orig.category, 'security');
  assert.equal(orig.isPreExisting, true);
  assert.equal(
    orig.title,
    'Verify the final TRON batch before software signing',
  );
  assert.equal(orig.sourcePipeline, 'originalix (AI)');

  const devin = parseThreadToFinding({
    id: 't-devin',
    path: 'packages/kit/src/components/TokenListView/TokenActionsView.tsx',
    line: 55,
    diffSide: 'RIGHT',
    isOutdated: false,
    author: 'sidmorizon',
    title: '🟠 P1: Bitcoin swaps ignore pay address changes',
    body: [
      '🟠 P1: Bitcoin swaps ignore pay address changes',
      '',
      'Severity: `severe`',
      '',
      'After a Wallet Home BTC handoff, `sourceAccountOverride` stays active and ignores user selection changes.',
      '<!-- github-pr-monitor:devin-finding-id=BUG_123 -->',
    ].join('\n'),
  });
  assert.equal(devin.severity, 'P1');
  assert.equal(devin.confidence, 'high');
  assert.equal(devin.isPreExisting, false);
  assert.equal(devin.title, 'Bitcoin swaps ignore pay address changes');
  assert.equal(devin.sourcePipeline, 'sidmorizon (Devin)');

  const codexCn = parseThreadToFinding({
    id: 't-cn',
    path: 'packages/kit/src/views/ApprovalManagement/pages/ApprovalList.tsx',
    line: 142,
    diffSide: 'RIGHT',
    isOutdated: false,
    author: 'sidmorizon',
    title: '# [🟠 P1] 审批弹窗需按当前钱包执行备份门槛',
    body: [
      '# [🟠 P1] 审批弹窗需按当前钱包执行备份门槛',
      '',
      '## Problem',
      '审批请求仍以全局钱包列表是否为空判断资格，导致未备份 HD 钱包绕过门槛。',
    ].join('\n'),
  });
  assert.equal(codexCn.severity, 'P1');
  assert.equal(codexCn.category, 'security');
  assert.equal(codexCn.title, '审批弹窗需按当前钱包执行备份门槛');
  assert.equal(codexCn.sourcePipeline, 'sidmorizon (CodexCN)');

  const codeql = parseThreadToFinding({
    id: 't-codeql',
    path: 'packages/kit/src/views/Earn/EarnText.tsx',
    line: 12,
    diffSide: 'RIGHT',
    isOutdated: false,
    author: 'github-advanced-security',
    title: '## CodeQL / Incomplete multi-character sanitization',
    body: '## CodeQL / Incomplete multi-character sanitization\n\nThis string may still contain `<script`, which causes an HTML element injection vulnerability.',
  });
  assert.equal(codeql.severity, 'P0');
  assert.equal(codeql.confidence, 'high');
  assert.equal(codeql.category, 'security');
  assert.equal(codeql.sourcePipeline, 'CodeQL');
});

test('evaluatePrReviewThreads triages actionable, closed-thread duplicates, P0 author-only confirms, cross-bot duplicates, and pre-existing threads', () => {
  const fileA = 'packages/kit-bg/src/vaults/signing.ts';
  const fileB = 'packages/kit/src/views/Swap/useSwapAccount.ts';
  const diffText = [
    `diff --git a/${fileA} b/${fileA}`,
    `--- a/${fileA}`,
    `+++ b/${fileA}`,
    '@@ -10,0 +11,4 @@',
    '+signBatch(tx);',
    '+applyFeeCap(tx);',
    '+keepLegacyPath(tx);',
    '+sanitizeUrl(url);',
    `diff --git a/${fileB} b/${fileB}`,
    `--- a/${fileB}`,
    `+++ b/${fileB}`,
    '@@ -20,0 +21,2 @@',
    '+syncAccountOverride(next);',
    '+renderVoiceOverHint();',
  ].join('\n');

  const prContext = {
    number: 15_058,
    headRefOid: 'head-sha-15058',
    title: 'fix: harden signing and swap account override',
    author: { login: 'pr-author' },
    files: [fileA, fileB],
    diffText,
    existingThreads: [
      // 1. Resolved thread decided by non-author reviewer
      {
        id: 'closed-non-author',
        isResolved: true,
        path: fileA,
        title: 'P1: [Keep legacy migration path untouched]',
        reviewerDecision: {
          id: 'dec-1',
          author: 'reviewer-bob',
          byPrAuthor: false,
          body: 'Scope decision: handled separately.',
        },
      },
      // 2. Resolved P0 thread closed only by PR author
      {
        id: 'closed-author-p0',
        isResolved: true,
        path: fileA,
        title: 'P0: [Verify destination before signing]',
        reviewerDecision: {
          id: 'dec-2',
          author: 'pr-author',
          byPrAuthor: true,
          body: 'Final decision: out of scope.',
        },
      },
      // 3. Re-raised unresolved thread matching #1 (should become CLOSED_DUPLICATE)
      {
        id: 'open-dup-closed',
        isResolved: false,
        isOutdated: false,
        path: fileA,
        line: 13,
        diffSide: 'RIGHT',
        author: 'originalix',
        title: 'P1: [Keep legacy migration path untouched]',
        body: 'P1: [Keep legacy migration path untouched]\n\nLegacy cleanup leaves old file behind and causes startup mismatch.',
      },
      // 4. Re-raised P0 matching #2 (author-only decision -> must surface CLOSED_P0_CONFIRM)
      {
        id: 'open-p0-author-closed',
        isResolved: false,
        isOutdated: false,
        path: fileA,
        line: 11,
        diffSide: 'RIGHT',
        author: 'originalix',
        title: 'P0: [Verify destination before signing]',
        body: 'P0: [Verify destination before signing]\n\nServer-rebuilt transaction can change recipient before software signing.',
      },
      // 5. Genuine actionable high-signal P1 on fileB
      {
        id: 'open-actionable',
        isResolved: false,
        isOutdated: false,
        path: fileB,
        line: 21,
        diffSide: 'RIGHT',
        author: 'sidmorizon',
        title: '🟠 P1: Stale swap override ignores account switch',
        body: '🟠 P1: Stale swap override ignores account switch\n\nSeverity: `severe`\n\nSwitching pay address causes a race condition that overwrites the selected account.',
      },
      // 6. Pre-existing issue
      {
        id: 'open-preexisting',
        isResolved: false,
        isOutdated: false,
        path: fileA,
        line: 14,
        diffSide: 'RIGHT',
        author: 'originalix',
        title: 'P1: [Sanitize legacy telemetry URL]',
        body: 'P1: [Sanitize legacy telemetry URL]\n\nThis predates this PR. Telemetry still logs opaque URLs.',
      },
      // 7. A11y nit on non-a11y PR
      {
        id: 'open-a11y-noise',
        isResolved: false,
        isOutdated: false,
        path: fileB,
        line: 22,
        diffSide: 'RIGHT',
        author: 'sidmorizon',
        title: '🟡 P2: VoiceOver button lacks focus ring',
        body: '🟡 P2: VoiceOver button lacks focus ring\n\nScreen reader users may miss the focus ring.',
      },
    ],
  };

  const triage = evaluatePrReviewThreads(prContext);
  const byId = Object.fromEntries(
    triage.items.map((item) => [item.sourceThreadId, item]),
  );

  assert.equal(triage.totalThreadsEvaluated, 5);
  assert.equal(byId['open-dup-closed'].triageBucket, 'CLOSED_DUPLICATE');
  assert.equal(byId['open-p0-author-closed'].triageBucket, 'CLOSED_P0_CONFIRM');
  assert.equal(byId['open-p0-author-closed'].requiresNonAuthorConfirm, true);
  assert.equal(byId['open-actionable'].triageBucket, 'ACTIONABLE');
  assert.equal(byId['open-preexisting'].triageBucket, 'PRE_EXISTING');
  assert.equal(byId['open-a11y-noise'].triageBucket, 'LOW_SIGNAL');

  const md = renderTriageComment(triage, { noiseCommentCount: 2 });
  assert.ok(md.startsWith(COMMENT_MARKER));
  assert.match(md, /🔴 高优待处理/);
  assert.match(md, /⚠️ P0 需非作者确认/);
  assert.match(md, /🔁 命中已关闭线程裁决/);
  assert.match(md, /📜 历史遗留/);
  assert.match(md, /2\*\* 条外部 Bot 报错\/禁用提示/);
});

test('keeps one actionable representative per cross-bot duplicate, matches emoji/markdown closed headings, and strips HTML markers from titles', () => {
  const file = 'packages/kit/src/views/Swap/useSwapAccount.ts';
  const diffText = [
    `diff --git a/${file} b/${file}`,
    `--- a/${file}`,
    `+++ b/${file}`,
    '@@ -10,0 +11,4 @@',
    '+syncSwapOverride(next);',
    '+refreshCapabilities();',
    '+checkBackupGate();',
    '+renderRow();',
  ].join('\n');

  const prContext = {
    number: 15_059,
    headRefOid: 'head-sha-15059',
    title: 'fix: sync swap account override and capabilities',
    author: { login: 'pr-author' },
    files: [file],
    diffText,
    existingThreads: [
      // Closed Devin-format thread (raw heading retains emoji + severity)
      {
        id: 'closed-devin',
        isResolved: true,
        path: file,
        title: '🟠 P1: Cached capabilities block funded swaps',
        reviewerDecision: {
          id: 'dec-devin',
          author: 'reviewer-alice',
          byPrAuthor: false,
          body: 'Final decision: intentional caching window.',
        },
      },
      // Closed CodexCN-format thread (raw heading retains # [🟠 P1])
      {
        id: 'closed-cn',
        isResolved: true,
        path: file,
        title: '# [🟠 P1] 审批弹窗需按当前钱包执行备份门槛',
        reviewerDecision: {
          id: 'dec-cn',
          author: 'reviewer-alice',
          byPrAuthor: false,
          body: '最终结论：已在独立路由层校验。',
        },
      },
      // Re-raised Devin thread (should match closed-devin despite emoji heading)
      {
        id: 'open-devin-rerun',
        isResolved: false,
        isOutdated: false,
        path: file,
        line: 12,
        diffSide: 'RIGHT',
        author: 'sidmorizon',
        title: '🟠 P1: Cached capabilities block funded swaps',
        body: '🟠 P1: Cached capabilities block funded swaps\n\nSeverity: `severe`\n\nCached list blocks newly supported chains.',
      },
      // Re-raised CodexCN thread (should match closed-cn despite markdown/emoji heading)
      {
        id: 'open-cn-rerun',
        isResolved: false,
        isOutdated: false,
        path: file,
        line: 13,
        diffSide: 'RIGHT',
        author: 'sidmorizon',
        title: '# [🟠 P1] 审批弹窗需按当前钱包执行备份门槛',
        body: '# [🟠 P1] 审批弹窗需按当前钱包执行备份门槛\n\n审批请求仍以全局钱包列表判断资格，导致绕过门槛。',
      },
      // Two bots flag the exact same actionable P1 (plus embedded bloat marker in title)
      {
        id: 'dup-bot-a',
        isResolved: false,
        isOutdated: false,
        path: file,
        line: 11,
        diffSide: 'RIGHT',
        author: 'sidmorizon',
        title:
          '🟠 P1: Stale swap override ignores account switch <!-- onekey-pr-review-bloat-gate -->',
        body: '🟠 P1: Stale swap override ignores account switch <!-- onekey-pr-review-bloat-gate -->\n\nSeverity: `severe`\n\nSwitching pay address causes a race condition that overwrites the selected account.',
      },
      {
        id: 'dup-bot-b',
        isResolved: false,
        isOutdated: false,
        path: file,
        line: 11,
        diffSide: 'RIGHT',
        author: 'originalix',
        title: 'P1: [Stale swap override ignores account switch]',
        body: 'P1: [Stale swap override ignores account switch]\n\nSwitching pay address causes a race condition that overwrites the selected account.',
      },
    ],
  };

  const triage = evaluatePrReviewThreads(prContext);
  const byId = Object.fromEntries(
    triage.items.map((item) => [item.sourceThreadId, item]),
  );

  assert.equal(byId['open-devin-rerun'].triageBucket, 'CLOSED_DUPLICATE');
  assert.equal(byId['open-cn-rerun'].triageBucket, 'CLOSED_DUPLICATE');

  // Exactly ONE of the two cross-bot duplicates remains ACTIONABLE; the other is CROSS_BOT_DUPLICATE
  const dupBuckets = [
    byId['dup-bot-a'].triageBucket,
    byId['dup-bot-b'].triageBucket,
  ].toSorted();
  assert.deepEqual(dupBuckets, ['ACTIONABLE', 'CROSS_BOT_DUPLICATE']);

  const md = renderTriageComment(triage);
  assert.doesNotMatch(md, /<!-- onekey-pr-review-bloat-gate -->/);
});
