'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  COMMENT_MARKER,
  applyL2Verification,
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

test('handles cross-file closed titles, distant same-file headings, historical vs actionable duplicates, core_feature type, severity mentions, pre-existing guard phrasing, HTML/backslash escaping, and same-account automated findings', () => {
  const fileA = 'packages/kit-bg/src/services/ServiceAlpha.ts';
  const fileB = 'packages/kit-bg/src/services/ServiceBeta.ts';
  const diffText = [
    `diff --git a/${fileA} b/${fileA}`,
    `--- a/${fileA}`,
    `+++ b/${fileA}`,
    '@@ -10,0 +11,3 @@',
    '+runAlphaPrimary();',
    '+runAlphaGuard();',
    '+runAlphaSecondary();',
    '@@ -119,0 +120,2 @@',
    '+runAlphaDistant();',
    '+runAlphaMention();',
    `diff --git a/${fileB} b/${fileB}`,
    `--- a/${fileB}`,
    `+++ b/${fileB}`,
    '@@ -10,0 +11,2 @@',
    '+runBetaPrimary();',
    '+runBetaSync();',
  ].join('\n');

  const prContext = {
    number: 15_050,
    headRefOid: 'head-sha-15050',
    title: 'feat: add cloud sync batch recovery',
    author: { login: 'sidmorizon' },
    files: [fileA, fileB],
    diffText,
    existingThreads: [
      // Closed decision on fileA ONLY — must NOT suppress same title on fileB (#2)
      {
        id: 'closed-fileA',
        isResolved: true,
        path: fileA,
        title: 'P1: [Handle null sync session on logout]',
        reviewerDecision: {
          id: 'dec-fileA',
          author: 'reviewer-bob',
          byPrAuthor: false,
          body: 'Final decision: fileA resets in caller.',
        },
      },
      // Open thread with same title on fileB -> must stay ACTIONABLE (#2)
      {
        id: 'open-fileB-same-title',
        isResolved: false,
        isOutdated: false,
        path: fileB,
        line: 11,
        diffSide: 'RIGHT',
        author: 'originalix',
        title: 'P1: [Handle null sync session on logout]',
        body: 'P1: [Handle null sync session on logout]\n\nLogout leaves null session pointer active and crashes the next session.',
      },
      // Same heading on distant lines (11 vs 120) of fileA -> BOTH stay ACTIONABLE (#3)
      {
        id: 'open-distant-1',
        isResolved: false,
        isOutdated: false,
        path: fileA,
        line: 11,
        diffSide: 'RIGHT',
        author: 'originalix',
        title: 'P1: [Handle null payload before persisting]',
        body: 'P1: [Handle null payload before persisting]\n\nNull payload throws and crashes sync recovery.',
      },
      {
        id: 'open-distant-2',
        isResolved: false,
        isOutdated: false,
        path: fileA,
        line: 120,
        diffSide: 'RIGHT',
        author: 'sidmorizon',
        title: '🟠 P1: Handle null payload before persisting',
        body: '🟠 P1: Handle null payload before persisting\n\nSeverity: `severe`\n\nNull payload throws in the distant retry handler.',
      },
      // Historical P0 + Actionable P1 with same title -> P1 must stay ACTIONABLE (#4)
      {
        id: 'open-historical-p0',
        isResolved: false,
        isOutdated: false,
        path: fileA,
        line: 13,
        diffSide: 'RIGHT',
        author: 'originalix',
        title: 'P0: [Verify token payload before signing]',
        body: 'P0: [Verify token payload before signing]\n\nThis predates this PR. Legacy path signs unverified payload.',
      },
      {
        id: 'open-actionable-p1',
        isResolved: false,
        isOutdated: false,
        path: fileA,
        line: 13,
        diffSide: 'RIGHT',
        author: 'sidmorizon',
        title: '🟠 P1: Verify token payload before signing',
        body: '🟠 P1: Verify token payload before signing\n\nSeverity: `severe`\n\nNew handler skips a pre-existing guard and signs unverified payload.',
      },
      // Mentions "P0" in body + mentions "pre-existing guard" -> must stay P1 and NOT pre-existing (#6, #7)
      {
        id: 'open-p1-mention-p0',
        isResolved: false,
        isOutdated: false,
        path: fileA,
        line: 121,
        diffSide: 'RIGHT',
        author: 'sidmorizon',
        title: '🟠 P1: Bypassed check on sync retry \\ <!<!---->--tag>',
        body: '🟠 P1: Bypassed check on sync retry \\ <!<!---->--tag>\n\nSeverity: `severe`\n\nUnlike the P0 issue in vault, this new code skips a pre-existing guard and causes retry crashes.',
      },
      // Automated CodexCN finding posted under PR author's own login -> MUST be retained (#10)
      {
        id: 'open-same-author-codexcn',
        isResolved: false,
        isOutdated: false,
        path: fileB,
        line: 12,
        diffSide: 'RIGHT',
        author: 'sidmorizon',
        title: '# [🟠 P1] 批量同步失败时未清理临时缓存',
        body: '# [🟠 P1] 批量同步失败时未清理临时缓存\n\n## Problem\n批量同步抛出异常后缓存未回滚，导致后续读取脏数据。',
      },
      // Plain self-note by PR author -> MUST still be ignored (#10)
      {
        id: 'open-same-author-plain',
        isResolved: false,
        isOutdated: false,
        path: fileB,
        line: 12,
        diffSide: 'RIGHT',
        author: 'sidmorizon',
        title: 'Note to reviewer: left this helper inline intentionally.',
        body: 'Note to reviewer: left this helper inline intentionally.',
      },
    ],
  };

  const triage = evaluatePrReviewThreads(prContext);
  const byId = Object.fromEntries(
    triage.items.map((item) => [item.sourceThreadId, item]),
  );

  // #5: feat: PR infers core_feature, not general
  assert.equal(triage.prType, 'core_feature');
  // #2: fileB keeps ACTIONABLE despite same-title closed thread on fileA
  assert.equal(byId['open-fileB-same-title'].triageBucket, 'ACTIONABLE');
  // #3: distant lines in same file are NOT collapsed
  assert.equal(byId['open-distant-1'].triageBucket, 'ACTIONABLE');
  assert.equal(byId['open-distant-2'].triageBucket, 'ACTIONABLE');
  // #4: historical P0 does NOT swallow actionable P1
  assert.equal(byId['open-historical-p0'].triageBucket, 'PRE_EXISTING');
  assert.equal(byId['open-actionable-p1'].triageBucket, 'ACTIONABLE');
  // #6 & #7: "pre-existing guard" is not historical, and body P0 mention does not promote P1 to P0
  assert.equal(byId['open-p1-mention-p0'].severity, 'P1');
  assert.equal(byId['open-p1-mention-p0'].isPreExisting, false);
  assert.equal(byId['open-p1-mention-p0'].triageBucket, 'ACTIONABLE');
  // #10: automated CodexCN finding under PR author's account is retained; plain author note is ignored
  assert.equal(byId['open-same-author-codexcn'].triageBucket, 'ACTIONABLE');
  assert.equal(byId['open-same-author-plain'], undefined);

  // #8 & #9: escaped backslash and neutralized HTML angle brackets
  const md = renderTriageComment(triage);
  assert.match(md, /\\\\ &lt;!&lt;!----&gt;--tag&gt;/);
  assert.doesNotMatch(md, /<!--tag/);
});

test('keeps non-severe Devin findings at P2, catches "This bug already existed", avoids security on fallback bypass, and deduplicates nearby substring matches despite distant peer', () => {
  const nonSevere = parseThreadToFinding({
    id: 'non-severe-devin',
    path: 'packages/kit/src/views/Swap/SwapPanel.tsx',
    line: 20,
    diffSide: 'RIGHT',
    isOutdated: false,
    author: 'sidmorizon',
    title: 'Retry loop bypasses the fallback path',
    body: [
      'Retry loop bypasses the fallback path',
      '',
      'Severity: `non-severe`',
      '',
      'This bug already existed. A retry bypasses the fallback path and shows a blank state.',
    ].join('\n'),
  });
  assert.equal(nonSevere.severity, 'P2');
  assert.equal(nonSevere.isPreExisting, true);
  assert.notEqual(nonSevere.category, 'security');

  const file = 'packages/kit/src/views/Swap/useSwapQuote.ts';
  const diffText = [
    `diff --git a/${file} b/${file}`,
    `--- a/${file}`,
    `+++ b/${file}`,
    '@@ -10,0 +11,3 @@',
    '+fetchPrimaryQuote();',
    '+applyPrimaryQuote();',
    '+commitPrimaryQuote();',
    '@@ -120,0 +121,2 @@',
    '+fetchDistantQuote();',
    '+applyDistantQuote();',
  ].join('\n');
  const triage = evaluatePrReviewThreads({
    number: 15_060,
    headRefOid: 'head-15060',
    title: 'fix: stabilize swap quote updates',
    author: { login: 'dev-a' },
    files: [file],
    diffText,
    existingThreads: [
      {
        id: 'distant-first',
        isResolved: false,
        isOutdated: false,
        path: file,
        line: 121,
        diffSide: 'RIGHT',
        author: 'originalix',
        title: 'P1: [Stale quote overwrites active swap]',
        body: 'P1: [Stale quote overwrites active swap]\n\nRace condition causes stale quote to overwrite active swap.',
      },
      {
        id: 'nearby-a',
        isResolved: false,
        isOutdated: false,
        path: file,
        line: 11,
        diffSide: 'RIGHT',
        author: 'sidmorizon',
        title: '🟠 P1: Stale quote overwrites active swap',
        body: '🟠 P1: Stale quote overwrites active swap\n\nSeverity: `severe`\n\nRace condition causes stale quote to overwrite active swap.',
      },
      {
        id: 'nearby-b',
        isResolved: false,
        isOutdated: false,
        path: file,
        line: 12,
        diffSide: 'RIGHT',
        author: 'originalix',
        title: 'P1: [Stale quote overwrites active swap on network change]',
        body: 'P1: [Stale quote overwrites active swap on network change]\n\nRace condition causes stale quote to overwrite active swap.',
      },
    ],
  });
  const byId = Object.fromEntries(
    triage.items.map((item) => [item.sourceThreadId, item]),
  );
  assert.equal(byId['distant-first'].triageBucket, 'ACTIONABLE');
  const nearbyBuckets = [
    byId['nearby-a'].triageBucket,
    byId['nearby-b'].triageBucket,
  ].toSorted();
  assert.deepEqual(nearbyBuckets, ['ACTIONABLE', 'CROSS_BOT_DUPLICATE']);
});

function l2Fixture(t) {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'review-triage-l2-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const file = 'handler.ts';
  fs.writeFileSync(
    path.join(repoRoot, file),
    'callAlpha();\ncallBeta();\ncallGamma();\ncallDelta();\n',
  );
  fs.writeFileSync(path.join(repoRoot, 'caller.ts'), 'if (!session) return;\n');
  const rootThread = (id, line, title, attributes = {}) => ({
    id,
    path: file,
    line,
    diffSide: 'RIGHT',
    author: 'chatgpt-codex-connector',
    title,
    body: `${title}\n\nThis causes a crash when the runtime initializes the session.`,
    ...attributes,
  });
  return {
    repoRoot,
    context: {
      number: 15_058,
      headRefOid: 'abc123',
      author: { login: 'dev' },
      body: 'AUTHOR_PR_EXPLANATION',
      title: 'fix: initialize session',
      files: [file, 'unrelated.ts'],
      diffText: [
        'diff --git a/handler.ts b/handler.ts',
        '--- a/handler.ts',
        '+++ b/handler.ts',
        '@@ -1,0 +1,3 @@',
        '+callAlpha();',
        '+callBeta();',
        '+callGamma();',
        '@@ -4 +4 @@',
        '-callOldDelta();',
        '+callDelta();',
        'diff --git a/unrelated.ts b/unrelated.ts',
        '--- a/unrelated.ts',
        '+++ b/unrelated.ts',
        '@@ -1,0 +1 @@',
        '+OTHER_FILE_HUNK',
      ].join('\n'),
      existingThreads: [
        rootThread('confirm', 1, 'P1: Alpha runtime crash', {
          replies: [{ body: 'AUTHOR_THREAD_REPLY' }],
        }),
        rootThread('refute', 2, 'P1: Beta session failure'),
        rootThread('human', 3, 'P1: Gamma external contract'),
        rootThread('p0-summary', 4, 'P0: Delta caller crash', {
          diffSide: 'LEFT',
        }),
      ],
    },
  };
}

function response(output) {
  return { ok: true, json: async () => ({ status: 'completed', output }) };
}

test('applies L2 to L0 high-priority findings and renders each verdict with the original finding', async (t) => {
  const { repoRoot, context } = l2Fixture(t);
  const triage = evaluatePrReviewThreads(context, { repoRoot });
  assert.equal(
    triage.items.find((item) => item.sourceThreadId === 'p0-summary')
      .gateDecision,
    'SUMMARY_ONLY',
  );
  const calls = [];
  const fetchImpl = async (_url, request) => {
    const { input } = JSON.parse(request.body);
    const { claim, diffHunk } = JSON.parse(input[0].content);
    assert.doesNotMatch(
      request.body,
      /AUTHOR_PR_EXPLANATION|AUTHOR_THREAD_REPLY|OTHER_FILE_HUNK/,
    );
    if (claim.includes('Delta')) {
      assert.match(diffHunk, /-callOldDelta\(\)/);
      assert.doesNotMatch(diffHunk, /callAlpha/);
    } else {
      assert.match(diffHunk, /callAlpha/);
      assert.doesNotMatch(diffHunk, /callOldDelta/);
    }
    if (input.length === 1) {
      calls.push(claim);
      return response([
        {
          type: 'function_call',
          name: 'read_file_lines',
          arguments: JSON.stringify({
            path: 'caller.ts',
            startLine: 1,
            endLine: 1,
          }),
          call_id: 'read-caller',
        },
      ]);
    }
    assert.match(input.at(-1).output, /if \(!session\) return;/);
    let result = {
      verdict: 'CONFIRMED',
      confirmedPath: [
        {
          file: 'handler.ts',
          line: claim.includes('Delta') ? 4 : 1,
          reason: 'The runtime calls the handler directly.',
        },
      ],
      counterEvidence: [],
      decisionQuestion: null,
    };
    if (claim.includes('Beta')) {
      result = {
        ...result,
        verdict: 'REFUTED',
        confirmedPath: [],
        counterEvidence: [
          {
            file: 'caller.ts',
            line: 1,
            reason: 'The guard returns before invocation.',
          },
        ],
      };
    }
    if (claim.includes('Gamma')) {
      result = {
        ...result,
        verdict: 'NEEDS_HUMAN',
        confirmedPath: [],
        decisionQuestion: 'May the external service omit a session?',
      };
    }
    return response([
      {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: JSON.stringify(result) }],
      },
    ]);
  };
  await applyL2Verification(triage, context, {
    repoRoot,
    apiKey: 'mock',
    fetchImpl,
  });
  const byId = Object.fromEntries(
    triage.items.map((item) => [item.sourceThreadId, item]),
  );
  assert.equal(byId.confirm.triageAction, 'MUST_FIX');
  assert.equal(byId['p0-summary'].triageAction, 'MUST_FIX');
  assert.equal(byId.refute.triageBucket, 'DISPUTED');
  assert.equal(byId.human.triageBucket, 'ACTIONABLE');
  assert.equal(byId.human.triageAction, 'MUST_FIX');
  assert.equal(triage.counts.actionable, 3);
  assert.equal(triage.counts.l2Confirmed, 2);
  assert.equal(triage.counts.disputed, 1);
  assert.equal(triage.counts.needsHuman, 1);
  assert.equal(calls.length, 4);

  const markdown = renderTriageComment(triage);
  assert.match(
    markdown,
    /L2 Verifier:\*\* ✅ Confirmed \*\*2\*\* · 🔍 Disputed \*\*1\*\* · ⚖️ Needs Human Decision \*\*1\*\*/,
  );
  const [actionableMd, disputedMd] = markdown.split(
    '#### 🔍 Disputed (L2 Refuted — 待确认)',
  );
  assert.match(actionableMd, /✅ L2 Confirmed · handler\.ts:1/);
  assert.doesNotMatch(actionableMd, /Beta session failure/);
  assert.match(
    actionableMd,
    /Gamma external contract.*L2 待人工核验：May the external service omit a session\?/,
  );
  assert.match(
    disputedMd,
    /Beta session failure.*caller\.ts:1 · The guard returns before invocation/,
  );
  // Actionable NEEDS_HUMAN items stay inline in high-priority table without duplicating a second table.
  assert.doesNotMatch(disputedMd, /#### ⚖️ Needs Human Decision/);
  assert.match(markdown, /<!-- onekey-review-l2-cache:[A-Za-z0-9+/=]+ -->$/);
});

test('preserves L0 priority and requests human review when refutation cites an unread line', async (t) => {
  const { repoRoot, context } = l2Fixture(t);
  const triage = evaluatePrReviewThreads(context, { repoRoot });
  const baseline = triage.items.map(({ triageBucket, triageAction }) => ({
    triageBucket,
    triageAction,
  }));
  const actionable = triage.counts.actionable;
  await applyL2Verification(triage, context, {
    repoRoot,
    apiKey: 'mock',
    fetchImpl: async () =>
      response([
        {
          type: 'message',
          role: 'assistant',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                verdict: 'REFUTED',
                confirmedPath: [],
                counterEvidence: [
                  { file: 'caller.ts', line: 1, reason: 'Guard exists.' },
                ],
                decisionQuestion: null,
              }),
            },
          ],
        },
      ]),
  });
  assert.deepEqual(
    triage.items.map(({ triageBucket, triageAction }) => ({
      triageBucket,
      triageAction,
    })),
    baseline,
  );
  assert.ok(
    triage.items.every((item) => item.l2?.issue === 'unobserved_evidence'),
  );
  assert.equal(triage.counts.actionable, actionable);
  assert.equal(triage.counts.disputed, 0);
  assert.equal(triage.counts.needsHuman, 4);
  const markdown = renderTriageComment(triage);
  assert.match(markdown, /Alpha runtime crash.*建议修复.*L2 待人工核验/);
  assert.match(markdown, /Needs Human Decision（保留 L0 优先级）/);
  assert.doesNotMatch(markdown, /L2 Refuted|Guard exists/);
});

test('routes a high-risk L0 finding without a usable diff hunk to human review without rendering :null', async (t) => {
  const { repoRoot, context } = l2Fixture(t);
  const p0 = context.existingThreads.find(
    (thread) => thread.id === 'p0-summary',
  );
  p0.isOutdated = true;
  p0.line = null;
  context.existingThreads = [p0];
  const triage = evaluatePrReviewThreads(context, { repoRoot });
  const [before] = structuredClone(triage.items);
  let requestCount = 0;
  await applyL2Verification(triage, context, {
    repoRoot,
    apiKey: 'mock',
    fetchImpl: async () => {
      requestCount += 1;
      throw new Error('Unexpected API request');
    },
  });
  const [item] = triage.items;
  assert.equal(requestCount, 0);
  assert.equal(item.triageAction, before.triageAction);
  assert.equal(item.triageBucket, before.triageBucket);
  assert.equal(item.l2?.status, 'SKIPPED_NO_CONTEXT');
  assert.equal(item.l2?.verdict, 'NEEDS_HUMAN');
  assert.equal(item.l2?.issue, 'missing_diff_context');
  assert.equal(triage.counts.needsHuman, 1);
  const markdown = renderTriageComment(triage);
  assert.match(markdown, /#### ⚖️ Needs Human Decision/);
  assert.match(markdown, /\| P0 \| handler\.ts \|/);
  assert.doesNotMatch(markdown, /handler\.ts:null/);
  // Standalone NEEDS_HUMAN item is not duplicated inside the secondary collapsible details block.
  assert.doesNotMatch(markdown, /非阻塞 \/ 重复 \/ 历史遗留明细/);
});

test('preserves already-verified verdicts when a later L2 request runs out of API quota', async (t) => {
  const { repoRoot, context } = l2Fixture(t);
  const triage = evaluatePrReviewThreads(context, { repoRoot });
  let calls = 0;
  await applyL2Verification(triage, context, {
    repoRoot,
    apiKey: 'mock',
    fetchImpl: async () => {
      calls += 1;
      if (calls === 2) {
        return { ok: false, status: 429, text: async () => 'quota exceeded' };
      }
      return response([
        {
          type: 'message',
          role: 'assistant',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                verdict: 'CONFIRMED',
                confirmedPath: [
                  {
                    file: 'handler.ts',
                    line: 4,
                    reason: 'Caller reaches line 4 directly.',
                  },
                ],
                decisionQuestion: null,
                counterEvidence: [],
              }),
            },
          ],
        },
      ]);
    },
  });
  assert.equal(triage.l2Verifier.status, 'partial');
  assert.equal(triage.l2Verifier.reason, 'api_rate_limited_or_quota');
  const byId = Object.fromEntries(
    triage.items.map((item) => [item.sourceThreadId, item]),
  );
  assert.equal(byId['p0-summary'].l2?.verdict, 'CONFIRMED');
  assert.equal(byId['p0-summary'].triageAction, 'MUST_FIX');
  assert.ok(
    triage.items.some(
      (item) =>
        item.l2?.status === 'SKIPPED_L2_ERROR' &&
        item.l2.error === 'api_rate_limited_or_quota',
    ),
  );
  assert.equal(triage.counts.l2Confirmed, 1);
  assert.equal(triage.l2Verifier.cache.verifiedThreads.length, 1);
  const markdown = renderTriageComment(triage);
  assert.match(
    markdown,
    /L2 Verifier:\*\* ✅ Confirmed \*\*1\*\*.*SKIPPED_L2_ERROR \*\*1\*\* · ⚠️ partial \(api_rate_limited_or_quota\)/,
  );
  assert.match(markdown, /✅ L2 Confirmed · handler\.ts:4/);
});
