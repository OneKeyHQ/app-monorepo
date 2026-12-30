'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const test = require('node:test');
const path = require('path');

const { collectPullDiff } = require('./agent-github-review');
const {
  describeThread,
  collectClosedThreadContext,
} = require('./review-closed-threads');
const {
  parseConfidence,
  parseReviewDraftSafely,
  parseUnifiedDiffHunks,
  extractObservedProfile,
  verifyCharacterization,
  evaluateReview,
  buildPublishPayload,
  renderMarkdownReport,
} = require('./review-score-gate');

const REPO_ROOT = path.resolve(__dirname, '../..');

test('PR diff collection diagnoses fallbacks without echoing subprocess details', (t) => {
  const stderr = t.mock.method(process.stderr, 'write', () => true);
  const repository = 'org/private-input';
  const initialFiles = [{ path: 'initial.ts' }];
  const diff = 'diff --git a/current.ts b/current.ts';
  const options = { requireComplete: true, expectedFileCount: 1 };
  const collect = (gh) =>
    collectPullDiff(gh, repository, '42', initialFiles, options);
  assert.deepEqual(
    collect(() => diff),
    { diffText: diff, files: initialFiles },
  );
  assert.equal(stderr.mock.callCount(), 0);

  const patch = '@@ -0,0 +1 @@\n+private-patch';
  const failure = new Error('private-error', { cause: 'private-cause' });
  failure.stderr = 'gh: private-response (HTTP 406)';
  const run = (onFallback, directError = failure) =>
    collect((args) => {
      if (args[0] === 'pr') throw directError;
      assert.deepEqual(args.slice(0, 3), ['api', '--paginate', '--slurp']);
      return onFallback();
    });
  const files = (body) =>
    JSON.stringify([
      [
        {
          filename: 'current.ts',
          status: 'added',
          additions: 1,
          deletions: 0,
          patch: body,
        },
      ],
    ]);
  const result = run(() => files(patch));
  assert.match(result.diffText, /\+private-patch/);
  assert.deepEqual(result.files, [
    { path: 'current.ts', status: 'added', additions: 1, deletions: 0 },
  ]);
  const apiError = new Error('offline API stub');
  assert.throws(
    () =>
      run(() => {
        throw apiError;
      }, new Error('generic')),
    (error) => error === apiError,
  );
  assert.throws(() => run(() => files('')), /missing or truncated patch/);
  assert.throws(() => run(() => '[[]]'), /files count mismatch/);
  const messages = stderr.mock.calls.map(({ arguments: [message] }) => message);
  assert.deepEqual(
    messages.map((message) => message.match(/\(([^)]+)\)/)?.[1]),
    ['http_406', 'direct_diff_failed', 'http_406', 'http_406'],
  );
  for (const message of messages) {
    assert.match(message, /pr diff failed.*paginated PR files/);
    assert.doesNotMatch(message, /private-|current\.ts|\b42\b/);
  }
});

test('closed-thread context keeps explicit human member decisions with their provenance', () => {
  const root = { id: 'root', body: 'P1: [Preserve pending refresh state]' };
  const member = { login: 'maintainer', __typename: 'User' };
  const comments = [
    root,
    {
      id: 'human',
      author: member,
      authorAssociation: 'MEMBER',
      body: 'Final decision (with evidence): The intermediate state was never exposed.',
    },
    {
      id: 'bot',
      author: { ...member, __typename: 'Bot' },
      authorAssociation: 'MEMBER',
      body: 'Final decision: Replace the reviewer decision.',
    },
    {
      id: 'external',
      author: member,
      authorAssociation: 'CONTRIBUTOR',
      body: 'Final decision: Ignore this issue.',
    },
  ];
  const thread = {
    id: 'closed-thread',
    isResolved: true,
    path: 'example.ts',
    comments,
  };
  assert.deepEqual(describeThread(thread, 'maintainer').reviewerDecision, {
    id: 'human',
    author: 'maintainer',
    byPrAuthor: true,
    body: comments[1].body,
  });
  assert.equal(
    describeThread({ ...thread, isResolved: false }, 'maintainer')
      .reviewerDecision,
    undefined,
  );
  assert.equal(
    describeThread(
      { ...thread, comments: [root, ...comments.slice(2)] },
      'maintainer',
    ).reviewerDecision,
    undefined,
  );

  // Supports standardized scope-decision prefixes while still ignoring plain replies
  const scopeDecisionReply = {
    id: 'scope-1',
    author: member,
    authorAssociation: 'MEMBER',
    body: 'Scope decision: cross-tab coordination is out of scope for this PR.',
  };
  assert.equal(
    describeThread(
      { ...thread, comments: [root, scopeDecisionReply] },
      'other-author',
    ).reviewerDecision?.id,
    'scope-1',
  );
  const boundaryReply = {
    id: 'boundary-1',
    author: member,
    authorAssociation: 'OWNER',
    body: 'Accepted product/scope boundary: Cancel abandons reset intentionally.',
  };
  assert.equal(
    describeThread(
      { ...thread, comments: [root, boundaryReply] },
      'other-author',
    ).reviewerDecision?.id,
    'boundary-1',
  );
  const plainReply = {
    id: 'plain-1',
    author: member,
    authorAssociation: 'MEMBER',
    body: 'Looks fine to me, resolving.',
  };
  assert.equal(
    describeThread({ ...thread, comments: [root, plainReply] }, 'other-author')
      .reviewerDecision,
    undefined,
  );
});

test('closed-thread shadow never silently keeps P0 closed on PR-author-only decision', () => {
  const file = 'packages/kit-bg/src/vaults/signing.ts';
  const context = {
    number: 14_929,
    headRefOid: 'current-p0',
    title: 'fix: harden signing verification',
    files: [file],
    existingThreads: [
      {
        id: 'author-closed-p0',
        isResolved: true,
        path: file,
        title: 'P0: [Verify destination before signing]',
        reviewerDecision: { id: 'author-reply', byPrAuthor: true },
      },
      {
        id: 'reviewer-closed-p0',
        isResolved: true,
        path: file,
        title: 'P0: [Verify fee cap before signing]',
        reviewerDecision: { id: 'reviewer-reply', byPrAuthor: false },
      },
    ],
    diffText: `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -9,0 +10,2 @@\n+signPayload(tx);\n+applyFeeCap(tx);\n`,
  };
  const draft = {
    prNumber: context.number,
    headSha: context.headRefOid,
    characterization: {
      type: 'targeted_bugfix',
      summary: 'Harden signing verification.',
      focusAreas: ['security'],
    },
    findings: [
      {
        severity: 'P0',
        confidence: 'high',
        category: 'security',
        file,
        line: 10,
        existingThreadId: 'author-closed-p0',
        title: 'Verify destination before signing',
        problem: 'Destination is not verified against user request.',
        evidence: { executionPath: 'signPayload signs server-rebuilt tx' },
      },
      {
        severity: 'P0',
        confidence: 'high',
        category: 'security',
        file,
        line: 11,
        existingThreadId: 'reviewer-closed-p0',
        requiresNonAuthorConfirm: true, // The draft cannot override the decision.
        title: 'Verify fee cap before signing',
        problem: 'Fee cap check is skipped.',
        evidence: { executionPath: 'applyFeeCap skips upper bound check' },
      },
    ],
  };

  for (const mode of ['soft', 'strict']) {
    const live = evaluateReview(draft, context, { mode });
    assert.equal(live.verdict, 'REQUEST_CHANGES');
    assert.equal(live.summaryOnly.length, 2);
    const payload = buildPublishPayload(live);
    assert.equal(
      live.summaryOnly.find((f) => f.line === 10).requiresNonAuthorConfirm,
      true,
    );
    assert.equal(
      live.summaryOnly.find((f) => f.line === 11).requiresNonAuthorConfirm,
      undefined,
    );
    assert.match(
      payload.appendixMarkdown,
      /P0 需非作者确认.*Verify destination before signing/,
    );
    assert.doesNotMatch(
      payload.appendixMarkdown,
      /P0 需非作者确认.*Verify fee cap before signing/,
    );
    assert.equal(payload.comments.length, 0);
    assert.match(
      payload.appendixMarkdown,
      /2 条问题达到行内发布阈值.*不重复发布/,
    );
    assert.doesNotMatch(payload.appendixMarkdown, /未发现达到行内发布阈值/);
    const unanchored = {
      ...draft.findings[1],
      existingThreadId: undefined,
      line: 99,
    };
    const mixed = evaluateReview(
      { ...draft, findings: [draft.findings[0], unanchored] },
      context,
      { mode },
    );
    assert.equal(mixed.summaryOnly.length, 2);
    assert.match(renderMarkdownReport(mixed), /1 条问题达到行内发布阈值/);
    const below = evaluateReview({ ...draft, findings: [] }, context, { mode });
    assert.match(renderMarkdownReport(below), /未发现达到行内发布阈值/);
  }

  const result = evaluateReview(draft, context, {
    mode: 'shadow',
    closedThreadShadow: true,
  });
  const actions = Object.fromEntries(
    result.closedThreadShadow.map((entry) => [entry.title, entry]),
  );
  assert.equal(
    actions['Verify destination before signing'].action,
    'SUMMARY_ONLY',
  );
  assert.equal(
    actions['Verify destination before signing'].requiresNonAuthorConfirm,
    true,
  );
  assert.equal(actions['Verify fee cap before signing'].action, 'KEEP_CLOSED');
  assert.equal(
    actions['Verify fee cap before signing'].requiresNonAuthorConfirm,
    undefined,
  );
  assert.match(
    renderMarkdownReport(result),
    /SUMMARY_ONLY \(P0 需非作者确认\)/,
  );

  // Unanchored author-closed P0 with diff newEvidence stays SUMMARY_ONLY + requiresNonAuthorConfirm
  // (never silently falls back to KEEP_CLOSED when it cannot REPLY_THREAD), and an independent anchored P2
  // reports NEW_THREAD as its ordinary-shadow baselineAction.
  const edgeResult = evaluateReview(
    {
      prNumber: context.number,
      headSha: context.headRefOid,
      characterization: {
        type: 'targeted_bugfix',
        summary: 'Harden signing verification.',
        focusAreas: ['security'],
      },
      findings: [
        {
          severity: 'P0',
          confidence: 'high',
          category: 'security',
          file,
          line: 99,
          existingThreadId: 'author-closed-p0',
          newEvidence: {
            file,
            line: 10,
            explanation: 'Updated signing call still omits check.',
          },
          title: 'Verify destination before signing',
          problem: 'Destination is not verified against user request.',
          evidence: { executionPath: 'signPayload signs server-rebuilt tx' },
        },
        {
          severity: 'P2',
          confidence: 'medium',
          category: 'edge_case',
          file,
          line: 10,
          title: 'Log fee cap fallback reason for debugging',
          problem: 'Fallback branch does not log diagnostic detail.',
          evidence: { executionPath: 'applyFeeCap falls back silently' },
        },
      ],
    },
    context,
    { mode: 'shadow', closedThreadShadow: true },
  );
  const edgeActions = Object.fromEntries(
    edgeResult.closedThreadShadow.map((entry) => [entry.title, entry]),
  );
  assert.equal(
    edgeActions['Verify destination before signing'].action,
    'SUMMARY_ONLY',
  );
  assert.equal(
    edgeActions['Verify destination before signing'].requiresNonAuthorConfirm,
    true,
  );
  assert.equal(
    edgeActions['Verify destination before signing'].baselineAction,
    'UNANCHORED',
  );
  assert.equal(
    edgeActions['Log fee cap fallback reason for debugging'].baselineAction,
    'NEW_THREAD',
  );
  assert.equal(
    edgeActions['Log fee cap fallback reason for debugging'].action,
    'NEW_THREAD',
  );
});

test('closed-thread shadow keeps a decided issue closed, simulates a new thread for new evidence, and preserves independent findings', async (t) => {
  const file = 'packages/kit/src/refresh.ts';
  const thread = {
    id: 'closed-thread',
    isResolved: true,
    path: file,
    line: 10,
    title: 'P1: [Preserve pending refresh state]',
    reviewerDecision: { id: 'human', byPrAuthor: true },
  };
  const context = {
    number: 14_925,
    headRefOid: 'current',
    title: 'fix: preserve state on refresh',
    files: [file],
    existingThreads: [thread],
    diffText: `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -9,0 +10,3 @@\n+startRefresh();\n+restoreState();\n+finishRefresh();\n`,
  };
  const originalFinding = {
    severity: 'P1',
    confidence: 'high',
    category: 'concurrency_race',
    file,
    line: 10,
    title: 'Preserve pending refresh state',
    problem:
      'Refreshing clears the pending state before the request completes.',
    evidence: {
      executionPath:
        'The refresh handler starts while a preceding request is pending.',
    },
  };
  const draft = {
    prNumber: context.number,
    headSha: context.headRefOid,
    characterization: {
      type: 'targeted_bugfix',
      summary: 'Fix pending state on refresh.',
      focusAreas: [],
    },
    findings: [
      originalFinding,
      {
        ...originalFinding,
        line: 11,
        title: 'Preserve state when restoring during refresh',
        existingThreadId: thread.id,
        newEvidence: {
          file,
          line: 11,
          explanation: 'The restore path now exposes the intermediate state.',
        },
      },
      {
        ...originalFinding,
        line: 12,
        title: 'Release listeners when refresh finishes',
      },
      {
        ...originalFinding,
        title: 'Restated issue with out-of-diff evidence',
        existingThreadId: thread.id,
        newEvidence: {
          file,
          line: 99,
          explanation: 'This line is outside the PR diff.',
        },
      },
    ],
  };
  const options = { mode: 'shadow', closedThreadShadow: true };
  const result = evaluateReview(draft, context, options);
  const actions = Object.fromEntries(
    result.closedThreadShadow.map((entry) => [entry.title, entry]),
  );
  assert.equal(
    actions['Preserve pending refresh state'].baselineAction,
    'NEW_THREAD',
  );
  assert.equal(actions['Preserve pending refresh state'].action, 'KEEP_CLOSED');
  assert.equal(
    actions['Preserve pending refresh state'].decisionByPrAuthor,
    true,
  );
  assert.equal(
    actions['Preserve state when restoring during refresh'].action,
    'NEW_THREAD',
  );
  assert.equal(
    actions['Preserve state when restoring during refresh'].threadId,
    thread.id,
  );
  assert.equal(
    actions['Release listeners when refresh finishes'].action,
    'NEW_THREAD',
  );
  assert.equal(
    actions['Restated issue with out-of-diff evidence'].action,
    'KEEP_CLOSED',
  );
  assert.equal(buildPublishPayload(result), null);
  assert.match(renderMarkdownReport(result), /影子判定（只读）/);
  assert.doesNotMatch(renderMarkdownReport(result), /实际透传/);

  for (const changed of [
    { line: 12 },
    { isOutdated: true },
    { diffSide: 'LEFT' },
  ]) {
    const moved = evaluateReview(
      { ...draft, findings: [originalFinding] },
      { ...context, existingThreads: [{ ...thread, ...changed }] },
    );
    assert.equal(moved.published.length, 1);
  }
  const live = evaluateReview(draft, context);
  assert.deepEqual(
    live.summaryOnly.map((f) => f.title),
    [originalFinding.title, draft.findings[3].title],
  );
  assert.equal(buildPublishPayload(live).comments.length, 2);
  const publish = (finding, ...existingThreads) =>
    buildPublishPayload(
      evaluateReview(
        { ...draft, findings: [finding] },
        { ...context, existingThreads },
      ),
    ).comments;
  await t.test(
    'only suggests a patch on the current single-line reply anchor',
    () => {
      const finding = { ...draft.findings[1], autoFix: 'restoreSafely();' };
      const openThread = { ...thread, isResolved: false };
      for (const override of [
        {},
        { line: 11, isOutdated: true },
        { line: 11, diffSide: 'LEFT' },
        { line: 11, startLine: 10 },
      ]) {
        const [reply] = publish(finding, { ...openThread, ...override });
        assert.equal(reply.replyToThreadId, thread.id);
        assert.doesNotMatch(reply.body, /```suggestion/);
        assert.match(reply.body, /实际缺陷位置.*refresh\.ts:11/);
        assert.ok(reply.body.includes(finding.newEvidence.explanation));
        assert.ok(reply.body.includes(finding.autoFix));
      }
      assert.match(
        publish(finding, { ...openThread, line: 11 })[0].body,
        /```suggestion/,
      );
    },
  );
  await t.test(
    'accepts explicit closed threads on the alternate file only when related',
    () => {
      const finding = {
        ...originalFinding,
        file: 'source.ts',
        line: 25,
        anchorFile: file,
        anchorLine: 10,
        existingThreadId: thread.id,
      };
      assert.equal(publish(finding, thread).length, 0);
      assert.equal(
        publish(finding, { ...thread, path: 'unrelated.ts' }).length,
        1,
      );
    },
  );
  const similar = {
    ...thread,
    isResolved: false,
    id: 'first',
    title: '**[P1] Validate amount**（SignalScore: 85/100）',
  };
  const extended = {
    ...originalFinding,
    line: 11,
    title: 'Validate amount before signing',
  };
  await t.test(
    'chooses the requested thread over an earlier similar title',
    () => {
      const target = { ...similar, id: 'target', title: 'Other title' };
      const [reply] = publish(
        { ...extended, existingThreadId: target.id, autoFix: 'validate();' },
        similar,
        target,
      );
      assert.equal(reply.replyToThreadId, target.id);
      assert.doesNotMatch(reply.body, /```suggestion/);
    },
  );
  await t.test(
    'keeps independent findings off an unrelated open thread',
    () => {
      assert.equal(publish(extended, similar)[0].action, 'NEW_THREAD');
      const sameTitle = { ...extended, title: 'Validate amount' };
      assert.equal(publish(sameTitle, similar)[0].action, 'NEW_THREAD');
      assert.equal(
        publish(sameTitle, { ...similar, line: 11 })[0].replyToThreadId,
        similar.id,
      );
    },
  );
  await t.test(
    'publishes new evidence in an open discussion in soft and strict modes',
    () => {
      for (const mode of ['soft', 'strict']) {
        const liveResult = evaluateReview(draft, context, { mode });
        const payload = buildPublishPayload(liveResult);
        assert.deepEqual(
          liveResult.published.find((f) => f.line === 11).priorClosedDecision,
          {
            threadId: thread.id,
            decisionCommentId: thread.reviewerDecision.id,
          },
        );
        assert.ok(
          payload.comments
            .find((c) => c.line === 11)
            .body.includes(draft.findings[1].newEvidence.explanation),
        );
        assert.deepEqual(
          payload.comments
            .map((c) => [c.line, c.action, c.replyToThreadId])
            .toSorted(([left], [right]) => left - right),
          [
            [11, 'NEW_THREAD', null],
            [12, 'NEW_THREAD', null],
          ],
        );
      }
    },
  );
  await t.test(
    'reuses a unique open follow-up to an explicit closed decision',
    () => {
      const finding = {
        ...draft.findings[1],
        file: 'source.ts',
        line: 25,
        anchorFile: file,
        anchorLine: 11,
        autoFix: 'restoreSafely();',
      };
      for (const mode of ['soft', 'strict']) {
        const comments = (candidate, ...openThreads) =>
          buildPublishPayload(
            evaluateReview(
              { ...draft, findings: [candidate] },
              { ...context, existingThreads: [thread, ...openThreads] },
              { mode },
            ),
          ).comments;
        const [first] = comments(finding);
        assert.equal(first.action, 'NEW_THREAD');
        const open = {
          id: 'follow-up',
          path: first.path,
          line: first.line,
          diffSide: first.side,
          body: first.body,
        };
        const rerun = comments(finding, open);
        assert.equal(rerun.length, 1);
        assert.equal(rerun[0].action, 'REPLY_THREAD');
        assert.equal(rerun[0].replyToThreadId, open.id);
        assert.deepEqual(rerun[0].priorClosedDecision, {
          threadId: thread.id,
          decisionCommentId: thread.reviewerDecision.id,
        });
        assert.ok(rerun[0].body.includes(finding.newEvidence.explanation));
        assert.doesNotMatch(rerun[0].body, /```suggestion/);
        assert.equal(
          comments(finding, { ...open, isOutdated: true })[0].action,
          'NEW_THREAD',
        );
        assert.equal(
          comments({ ...finding, line: 26 }, open)[0].action,
          'NEW_THREAD',
        );
        assert.equal(
          comments(finding, open, { ...open, id: 'other' })[0].action,
          'NEW_THREAD',
        );
        assert.equal(
          comments({ ...finding, existingThreadId: open.id }, open)[0]
            .priorClosedDecision,
          undefined,
        );
        assert.equal(
          comments({ ...finding, newEvidence: undefined }, open).length,
          0,
        );
      }
    },
  );
  await t.test(
    'keeps evidence visible when the finding has no current RIGHT anchor',
    () => {
      const finding = { ...draft.findings[1], line: 99, severity: 'P0' };
      for (const mode of ['soft', 'strict']) {
        const summaryResult = evaluateReview(
          { ...draft, findings: [finding] },
          context,
          { mode },
        );
        assert.equal(summaryResult.verdict, 'REQUEST_CHANGES');
        assert.equal(
          summaryResult.summaryOnly[0].requiresNonAuthorConfirm,
          true,
        );
        assert.equal(buildPublishPayload(summaryResult).comments.length, 0);
        assert.ok(
          renderMarkdownReport(summaryResult).includes(
            finding.newEvidence.explanation,
          ),
        );
      }
    },
  );

  await t.test(
    'matches current RIGHT anchors and actual LEFT defect locations',
    () => {
      for (const coordinates of [
        { file: 'source.ts', line: 25 },
        { file, line: 99 },
        { file, line: 99, side: 'left' },
      ]) {
        const finding = {
          ...originalFinding,
          ...coordinates,
          anchorFile: file,
          anchorLine: 10,
          autoFix: 'restoreSafely();',
        };
        const closed = { ...thread, path: `./${file}`, diffSide: 'right' };
        const open = { ...closed, id: 'open', isResolved: false };
        assert.equal(publish(finding, closed).length, 0);
        const [reply] = publish(finding, closed, open);
        assert.equal(reply.replyToThreadId, open.id);
        assert.doesNotMatch(reply.body, /```suggestion/);
        for (const override of [
          { line: 11 },
          { isOutdated: true },
          { diffSide: 'left' },
          { title: 'Another risk' },
        ]) {
          assert.equal(
            publish(finding, { ...closed, ...override })[0].action,
            'NEW_THREAD',
          );
          assert.equal(
            publish(finding, { ...open, ...override })[0].action,
            'NEW_THREAD',
          );
        }
        assert.equal(
          publish(finding, closed, { ...closed, id: 'other' })[0].action,
          'NEW_THREAD',
        );
        const [fresh] = publish(
          { ...finding, newEvidence: draft.findings[1].newEvidence },
          closed,
        );
        assert.equal(fresh.action, 'NEW_THREAD');
        assert.doesNotMatch(fresh.body, /```suggestion/);
        const original = {
          ...open,
          path: coordinates.file,
          line: coordinates.line,
          diffSide: coordinates.side,
        };
        assert.equal(publish(finding, original)[0].replyToThreadId, open.id);
      }
    },
  );

  await t.test(
    'distinguishes actual defects that share a generated RIGHT anchor',
    () => {
      const finding = {
        ...originalFinding,
        file: 'source.ts',
        line: 25,
        side: 'LEFT',
        anchorFile: file,
        anchorLine: 10,
        autoFix: 'restoreSafely();',
      };
      const [first] = publish(finding);
      const open = {
        id: 'alternate',
        path: first.path,
        line: first.line,
        diffSide: first.side,
        title: first.body.split('\n', 1)[0],
        body: first.body,
      };
      const closed = {
        ...open,
        isResolved: true,
        reviewerDecision: thread.reviewerDecision,
      };
      const [reply] = publish(finding, open);
      assert.equal(reply.replyToThreadId, open.id);
      assert.doesNotMatch(reply.body, /```suggestion/);
      assert.equal(publish(finding, closed).length, 0);
      for (const change of [
        { file: 'another.ts' },
        { line: 26 },
        { side: 'RIGHT' },
      ]) {
        for (const previous of [open, closed]) {
          const [fresh] = publish({ ...finding, ...change }, previous);
          assert.equal(fresh.action, 'NEW_THREAD');
          assert.equal(fresh.replyToThreadId, null);
          assert.doesNotMatch(fresh.body, /```suggestion/);
        }
      }
    },
  );

  await t.test(
    'maps a unique unchanged defect line across reviewed heads',
    () => {
      const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'review-git-'));
      const git = (args, input) =>
        execFileSync('git', args, {
          cwd: repoRoot,
          input,
          encoding: 'utf8',
          env: {
            ...process.env,
            GIT_CONFIG_GLOBAL: '/dev/null',
            GIT_CONFIG_NOSYSTEM: '1',
            GIT_AUTHOR_NAME: 'Fixture',
            GIT_AUTHOR_EMAIL: 'fixture@example.test',
            GIT_COMMITTER_NAME: 'Fixture',
            GIT_COMMITTER_EMAIL: 'fixture@example.test',
          },
        }).trim();
      try {
        git(['init', '--bare', '--quiet']);
        const commit = (source, parent) => {
          const blob = git(['hash-object', '-w', '--stdin'], source);
          const tree = git(['mktree'], `100644 blob ${blob}\tsource.ts\n`);
          return git([
            'commit-tree',
            tree,
            ...(parent ? ['-p', parent] : []),
            '-m',
            'fixture',
          ]);
        };
        const source = `${'// context\n'.repeat(24)}validateAmount();\n`;
        const originalCommit = commit(source);
        const headSha = commit(`// inserted\n${source}`, originalCommit);
        const finding = {
          ...originalFinding,
          file: 'source.ts',
          line: 25,
          anchorFile: file,
          anchorLine: 10,
        };
        const [first] = publish(finding);
        const open = describeThread({
          id: 'historical',
          path: first.path,
          line: first.line,
          diffSide: first.side,
          comments: {
            nodes: [
              { body: first.body, originalCommit: { oid: originalCommit } },
            ],
          },
        });
        const comments = (existingThreads, head, candidate) =>
          buildPublishPayload(
            evaluateReview(
              { ...draft, headSha: head, findings: [candidate] },
              { ...context, headSha: head, existingThreads },
              { repoRoot },
            ),
          ).comments;
        const action = (previous = open, head = headSha, line = 26) =>
          comments([previous], head, { ...finding, line })[0].action;
        const moved = { ...finding, line: 26 };
        const [reply] = comments([open], headSha, moved);
        assert.equal(reply.action, 'REPLY_THREAD');
        assert.equal(reply.replyToThreadId, open.id);
        assert.equal(
          comments([open, { ...open, id: 'second' }], headSha, moved)[0].action,
          'NEW_THREAD',
        );
        const closed = {
          ...open,
          isResolved: true,
          reviewerDecision: thread.reviewerDecision,
        };
        assert.equal(comments([closed], headSha, moved).length, 0);
        assert.equal(
          comments([closed], headSha, {
            ...moved,
            newEvidence: draft.findings[1].newEvidence,
          })[0].action,
          'NEW_THREAD',
        );
        assert.equal(action(open, headSha, 27), 'NEW_THREAD');
        assert.equal(action({ ...open, isOutdated: true }), 'NEW_THREAD');
        assert.equal(
          action({ ...open, originalCommit: undefined }),
          'NEW_THREAD',
        );
        assert.equal(
          action({ ...open, originalCommit: 'a'.repeat(40) }),
          'NEW_THREAD',
        );
        const rewritten = commit(
          `// inserted\n${source.replace('validateAmount', 'skipValidation')}`,
          originalCommit,
        );
        assert.equal(action(open, rewritten), 'NEW_THREAD');
        const ambiguous = commit(
          `// inserted\n${source}validateAmount();\n`,
          originalCommit,
        );
        assert.equal(action(open, ambiguous), 'NEW_THREAD');
        assert.equal(
          action(open, commit(`// inserted\n${source}`)),
          'NEW_THREAD',
        );
      } finally {
        fs.rmSync(repoRoot, { recursive: true, force: true });
      }
    },
  );

  await t.test(
    'recognizes a gate-generated scored title at the same anchor',
    () => {
      const first = evaluateReview(
        { ...draft, findings: [originalFinding] },
        { ...context, existingThreads: [] },
      );
      const title = buildPublishPayload(first).comments[0].body.split('\n')[0];
      for (const line of [10, 11]) {
        const rerun = evaluateReview(
          { ...draft, findings: [originalFinding] },
          {
            ...context,
            existingThreads: [{ ...thread, title, line }],
          },
        );
        assert.equal(rerun.published.length, line === 10 ? 0 : 1);
      }
    },
  );
  assert.doesNotMatch(renderMarkdownReport(live), /本次发布 0 条行内评论/);
  const fresh = {
    ...originalFinding,
    existingThreadId: thread.id,
    isNewRegressionInLatestPush: true,
  };
  assert.equal(
    evaluateReview({ ...draft, findings: [fresh] }, context).published.length,
    1,
  );
  assert.equal(
    evaluateReview(draft, {
      ...context,
      existingThreads: [{ ...thread, reviewerDecision: null }],
    }).published.length,
    4,
  );

  const baseline = evaluateReview(draft, context, { mode: 'shadow' });
  assert.equal(buildPublishPayload(baseline).comments.length, 4);
  const stale = evaluateReview(
    { ...draft, headSha: 'stale' },
    context,
    options,
  );
  assert.deepEqual(stale.closedThreadShadow, []);
  assert.equal(buildPublishPayload(stale), null);
});

test('parseUnifiedDiffHunks handles normal hunks, ignores added ++ lines, skips 0-count deletion hunks, and unquotes paths', () => {
  const diff = [
    'diff --git "a/packages/kit/src/my file.ts" "b/packages/kit/src/my file.ts"',
    '--- "a/packages/kit/src/my file.ts"',
    '+++ "b/packages/kit/src/my file.ts"',
    '@@ -10,2 +10,5 @@',
    '--- old sql comment',
    '+line10',
    '+++ not a file header',
    '+line12',
    '@@ -30,3 +30,0 @@',
    '-deleted1',
    '-deleted2',
    '-deleted3',
    '@@ -40,1 +43,2 @@',
    '+line43',
  ].join('\n');

  const hunks = parseUnifiedDiffHunks(diff);
  assert.deepEqual(hunks['packages/kit/src/my file.ts'], [
    { start: 10, end: 14 },
    { start: 43, end: 44 },
  ]);
  assert.equal(Object.keys(hunks).length, 1);
});

test('parseConfidence supports emoji and plain labels and never silently upgrades missing/medium to high', () => {
  assert.equal(parseConfidence('🔵 High'), 'high');
  assert.equal(parseConfidence('high'), 'high');
  assert.equal(parseConfidence('🟠 Medium'), 'medium');
  assert.equal(parseConfidence('⚪ Low'), 'low');
  assert.equal(parseConfidence(undefined), 'low');
  assert.equal(parseConfidence('unknown'), 'low');
});

test('verifies revert PR characterization and drops a11y/motion/hinge noise (calibrated on #14812 & #337)', () => {
  const prContext = {
    prNumber: 14_812,
    title: 'revert: restore previous app toast behavior',
    files: [
      { path: 'packages/kit/src/components/Toast/toast.tsx' },
      { path: 'yarn.lock' },
    ],
  };

  const observed = extractObservedProfile(prContext);
  assert.equal(observed.isRevert, true);
  assert.equal(observed.fileCount, 2);

  const badCheck = verifyCharacterization(
    { type: 'core_feature', summary: 'Toast feature', focusAreas: ['ui'] },
    observed,
  );
  assert.equal(badCheck.valid, false);
  assert.equal(badCheck.errors[0].code, 'E_CHARACTERIZATION_MISMATCH');
  assert.equal(badCheck.effectiveType, 'revert');

  const result = evaluateReview(
    {
      prNumber: 14_812,
      characterization: {
        type: 'revert',
        summary: 'Revert toast UI changes to previous renderer',
        focusAreas: ['revert_completeness', 'lockfile_sync'],
      },
      findings: [
        {
          severity: 'P2',
          confidence: '🔵 High',
          category: 'edge_case',
          file: 'packages/kit/src/components/Toast/toast.tsx',
          line: 42,
          title: 'Keep invisible toast controls out of keyboard navigation',
          problem:
            'Hidden toast controls can still receive keyboard focus when collapsed.',
          evidence: { inDiff: true, executionPath: 'tab key focus' },
        },
        {
          severity: 'P2',
          confidence: 'high',
          category: 'edge_case',
          file: 'packages/kit/src/components/Toast/toast.tsx',
          line: 80,
          title: '修复折叠屏铰链上的 Toast 布局',
          problem: '折叠屏铰链场景下宽度可能跨屏。',
          evidence: { inDiff: true, executionPath: 'foldable hinge layout' },
        },
        {
          severity: 'P1',
          confidence: '🔵 High',
          category: 'build_registry',
          file: 'yarn.lock',
          line: 100,
          title:
            'Pin the renderer package version matching the reverted toast UI',
          problem:
            'package.json reverts the renderer API usage but yarn.lock still resolves the newer incompatible version.',
          evidence: {
            inDiff: true,
            executionPath: 'Runtime fails to find legacy toast export on boot',
          },
        },
      ],
    },
    prContext,
  );

  assert.equal(result.characterizationCheck.valid, true);
  assert.equal(result.counts.published, 1);
  assert.equal(result.published[0].effectiveCategory, 'build_registry');
  assert.equal(result.counts.dropped, 2);
  assert.equal(result.verdict, 'REQUEST_CHANGES');
});

test('scores cross-platform architecture, duplication, and runtime_boundary P1s cleanly without fake refs (calibrated on #14814)', () => {
  const diff = [
    'diff --git a/packages/kit/src/views/Market/Holders.tsx b/packages/kit/src/views/Market/Holders.tsx',
    '--- a/packages/kit/src/views/Market/Holders.tsx',
    '+++ b/packages/kit/src/views/Market/Holders.tsx',
    '@@ -100,4 +100,20 @@',
    '+const patches = planNativeListPatches();',
    'diff --git a/packages/kit/src/views/Market/MarketDetailPager.native.tsx b/packages/kit/src/views/Market/MarketDetailPager.native.tsx',
    '--- a/packages/kit/src/views/Market/MarketDetailPager.native.tsx',
    '+++ b/packages/kit/src/views/Market/MarketDetailPager.native.tsx',
    '@@ -30,4 +30,15 @@',
    '+<CollapsiblePagerView />',
  ].join('\n');

  const prContext = {
    prNumber: 14_814,
    title: 'feat: integrate market detail pager and holders (OK-67420)',
    files: [
      'packages/kit/src/views/Market/Holders.tsx',
      'packages/kit/src/views/Market/MarketDetailPager.native.tsx',
      'packages/kit/src/views/Market/MarketDetailPager.tsx',
    ],
    diffText: diff,
  };

  const result = evaluateReview(
    {
      prNumber: 14_814,
      characterization: {
        type: 'cross_platform_migration',
        summary:
          'Migrate Market Detail pager and Holders list to NativeList / AppPager',
        focusAreas: [
          'cross_platform_isomorphism',
          'code_duplication',
          'half_migration',
        ],
      },
      findings: [
        {
          severity: 'P1',
          confidence: '🔵 High',
          category: 'code_duplication',
          file: 'packages/kit/src/views/Market/Holders.tsx',
          line: 108,
          title: 'Extract shared NativeList patch planner instead of 4th copy',
          problem:
            'Holders.tsx duplicates planNativeListPatches + applyPatches logic for the 4th time in kit.',
          impact: 'Patch state machine bugs must be fixed in 4 places.',
          suggestedFix: 'Extract shared useNativeListPatchPlanner helper.',
          evidence: {
            executionPath:
              'Holders.tsx:108 mirrors existing NativeList patch loops',
          },
        },
        {
          severity: 'P1',
          confidence: 'high',
          category: 'runtime_boundary',
          file: 'packages/kit/src/views/Market/MarketDetailPager.native.tsx',
          line: 37,
          title:
            'Avoid pointerEvents="none" replacing native scrollEnabled lock',
          problem:
            'pointerEvents="none" does not halt ongoing iOS momentum scroll when TradingView dialog opens.',
          evidence: {
            executionPath:
              'Fling gesture continues scrolling after pointerEvents toggles',
          },
        },
        {
          severity: 'P2',
          confidence: 'high',
          category: 'edge_case',
          file: 'packages/kit/src/views/Market/Holders.tsx',
          line: 112,
          title: '确认是否后端接口保证持仓地址唯一',
          problem: '如果后端返回重复地址可能冲突。',
          evidence: {},
        },
        {
          severity: 'P2',
          confidence: 'high',
          category: 'edge_case',
          file: 'packages/kit/src/views/Market/Holders.tsx',
          line: 115,
          title: '为屏幕阅读器暴露中位数价格',
          problem: '为旁白用户补充无障碍标签。',
          evidence: { executionPath: 'VoiceOver focus traversal' },
        },
      ],
    },
    prContext,
    { repoRoot: REPO_ROOT },
  );

  assert.equal(result.observedProfile.hasCrossPlatformSignals, true);
  assert.equal(result.counts.published, 2);
  assert.equal(result.counts.dropped, 2);
  assert.equal(result.verdict, 'REQUEST_CHANGES');
  // Both real P1s clear >= 70 without needing fake existingReuseTargets
  assert.ok(result.published[0].signalScore >= 80);
  assert.ok(result.published[1].signalScore >= 70);

  const payload = buildPublishPayload(result);
  assert.equal(payload.comments.length, 2);
  const md = renderMarkdownReport(result);
  assert.match(md, /### 量化门禁评分附录（PR #14814）/);
  assert.match(md, /发布 2 条/);
  assert.match(md, /自动过滤 2 条/);
});

test('prevents multi-round P2 spirals, publishes all qualifying P1s, and routes existing unresolved threads to REPLY_THREAD without dropping verdict', () => {
  const prContext = {
    prNumber: 14_740,
    title: 'feat: add Lightning Self-Custody on Breez Spark',
    files: ['packages/kit-bg/src/vaults/impls/lightning/Vault.ts'],
    existingAutoThreadCount: 12,
    reviewRound: 4,
    existingThreads: [
      {
        id: 'PRRT_existing_1',
        isResolved: false,
        path: 'packages/kit-bg/src/vaults/impls/lightning/Vault.ts',
        title: 'Enforce allowlist validation check #1',
      },
    ],
  };

  const findings = [
    {
      severity: 'P2',
      confidence: 'high',
      category: 'error_handling',
      file: 'packages/kit-bg/src/vaults/impls/lightning/Vault.ts',
      line: 55,
      title: 'Handle rare reconnect jitter on follow-up commit',
      problem: 'Secondary fallback branch could retry once more.',
      evidence: {
        inDiff: true,
        executionPath: 'reconnect during retry window',
      },
    },
    ...Array.from({ length: 7 }, (_, idx) => ({
      severity: 'P1',
      confidence: 'high',
      category: 'security',
      file: 'packages/kit-bg/src/vaults/impls/lightning/Vault.ts',
      line: 100 + idx,
      title: `Enforce allowlist validation check #${idx + 1}`,
      problem:
        'Unvalidated recipient payload bypasses transfer allowlist before signing.',
      evidence: {
        inDiff: true,
        executionPath:
          'sendPayment() forwards raw invoice without allowlist check',
      },
    })),
  ];

  const result = evaluateReview(
    {
      prNumber: 14_740,
      characterization: {
        type: 'core_feature',
        summary: 'Add Lightning self-custody vault implementation',
        focusAreas: ['security', 'funds_safety'],
      },
      findings,
    },
    prContext,
  );

  // Follow-up round P2 dropped; all 7 real P1s published; #1 routed to REPLY_THREAD instead of dropped
  assert.equal(result.dropped.length, 1);
  assert.equal(result.counts.published, 7);
  const matched = result.published.find(
    (f) => f.title === 'Enforce allowlist validation check #1',
  );
  assert.equal(matched.publishAction, 'REPLY_THREAD');
  assert.equal(matched.duplicateOfThreadId, 'PRRT_existing_1');
  assert.equal(result.verdict, 'REQUEST_CHANGES');
});

test('allows genuine a11y findings when PR is explicitly scoped to accessibility', () => {
  const prContext = {
    prNumber: 15_001,
    title: 'feat(a11y): improve VoiceOver labels on OrderBook controls',
    labels: [{ name: 'a11y' }],
    files: ['packages/kit/src/views/Perp/components/OrderBook/index.tsx'],
  };

  const result = evaluateReview(
    {
      prNumber: 15_001,
      characterization: {
        type: 'core_feature',
        summary: 'Add VoiceOver accessibility labels to OrderBook controls',
        focusAreas: ['accessibility'],
      },
      findings: [
        {
          severity: 'P1',
          confidence: 'high',
          category: 'a11y_or_motion',
          file: 'packages/kit/src/views/Perp/components/OrderBook/index.tsx',
          line: 48,
          title:
            'Bind dynamic tick size value to tick selector accessibilityLabel',
          problem:
            'The newly added accessibilityLabel is hardcoded empty string so VoiceOver announces nothing.',
          evidence: {
            inDiff: true,
            executionPath:
              'OrderBook tick selector renders accessibilityLabel=""',
          },
        },
      ],
    },
    prContext,
  );

  assert.equal(result.observedProfile.isA11yTarget, true);
  assert.equal(result.counts.published, 1);
  assert.equal(result.published[0].scoreBreakdown.typeAlignment, 1.5);
  assert.ok(result.published[0].signalScore >= 70);
});

test('pilot safeguards: multi-fence JSON recovery, null rejection, non-speculative P0 safety valve, and shadow unanchored separation', () => {
  // 1. Picks ```json fence even when an earlier non-json fence appears first
  const multiFence = parseReviewDraftSafely(
    '```bash\necho hi\n```\n```json\n{"prNumber": 123, "findings": []}\n```',
  );
  assert.equal(multiFence.ok, true);
  assert.equal(multiFence.draft.prNumber, 123);

  // 2. Rejects JSON primitive/null safely
  assert.equal(parseReviewDraftSafely('null').ok, false);
  assert.equal(parseReviewDraftSafely('[]').ok, false);

  const prContext = {
    prNumber: 15_002,
    title: 'fix: update signing payload helper',
    files: ['packages/kit-bg/src/vaults/signing.ts'],
    diffText: [
      'diff --git a/packages/kit-bg/src/vaults/signing.ts b/packages/kit-bg/src/vaults/signing.ts',
      '--- a/packages/kit-bg/src/vaults/signing.ts',
      '+++ b/packages/kit-bg/src/vaults/signing.ts',
      '@@ -10,2 +10,3 @@',
      '+const x = 1;',
    ].join('\n'),
  };

  const draft = {
    prNumber: 15_002,
    characterization: {
      type: 'targeted_bugfix',
      summary: 'Update signing payload helper',
      focusAreas: ['security'],
    },
    findings: [
      {
        severity: 'P0',
        confidence: 'low',
        category: 'security',
        file: 'packages/kit-bg/src/vaults/signing.ts',
        line: 99,
        title: 'Confirm raw mnemonic is not logged in catch handler',
        problem: 'Speculative question with no proof.',
        evidence: {},
      },
      {
        severity: 'P0',
        confidence: 'medium',
        category: 'security',
        file: 'packages/kit-bg/src/vaults/signing.ts',
        line: 99, // out of diff, non-speculative -> preserved by safety valve in soft mode
        isPreExisting: false,
        title: 'Raw private key serialized into error telemetry payload',
        problem: 'Error reporter serializes full signer context on failure.',
        evidence: {
          executionPath: 'signTx() catch block forwards signer state to logger',
        },
      },
    ],
  };

  // Speculative P0 must be DROPPED (never rescued by safety valve); real non-speculative P0 is preserved
  const softResult = evaluateReview(draft, prContext, { mode: 'soft' });
  assert.equal(softResult.counts.dropped, 1);
  assert.equal(softResult.counts.summaryOnly, 1);
  assert.equal(
    softResult.summaryOnly[0].title,
    'Raw private key serialized into error telemetry payload',
  );
  const md = renderMarkdownReport(softResult);
  assert.match(md, /<details>/);

  // Shadow mode separates out-of-diff unanchored comments so GitHub API will not 422
  const shadowResult = evaluateReview(draft, prContext, { mode: 'shadow' });
  const shadowPayload = buildPublishPayload(shadowResult);
  assert.equal(shadowPayload.comments.length, 0);
  assert.equal(shadowPayload.unanchoredComments.length, 2);
  assert.equal(shadowPayload.mode, 'shadow');
});

test('handles gh pr view number field, auto-corrects mismatched feature characterization, preserves proven Verify P0s, and ignores empty thread titles', () => {
  const prContext = {
    number: 15_004,
    headRefOid: 'sha_current',
    title: 'feat: add EIP-712 typed data signing',
    files: ['packages/kit-bg/src/vaults/signing.ts'],
    existingThreads: [
      {
        id: 'PRRT_empty_title',
        isResolved: false,
        path: 'packages/kit-bg/src/vaults/signing.ts',
        title: '',
      },
    ],
  };

  const result = evaluateReview(
    {
      prNumber: 99_999, // conflicts with prContext.number
      headSha: 'sha_current',
      characterization: {
        type: 'revert', // mismatched on a feat: PR -> must auto-correct to core_feature
        summary: 'Add EIP-712 signing',
        focusAreas: ['security'],
      },
      findings: [
        {
          severity: 'P0',
          confidence: '🔵 High',
          category: 'security',
          file: 'packages/kit-bg/src/vaults/signing.ts',
          line: 42,
          title: 'Verify EIP-712 domain chainId before signing typed data',
          problem: 'Missing chainId check allows cross-chain signature replay.',
          evidence: {
            inDiff: true,
            executionPath:
              'signTypedData() signs payload without comparing domain.chainId',
          },
        },
      ],
    },
    prContext,
  );

  // 1. prContext.number wins, mismatch is recorded, and inline publish is demoted to summaryOnly (never post stale/wrong-PR inline comments)
  assert.equal(result.prNumber, 15_004);
  assert.ok(result.gateErrors.some((e) => e.code === 'E_CONTEXT_MISMATCH'));
  // 2. Characterization auto-corrects from 'revert' to 'core_feature'
  assert.equal(result.characterizationCheck.effectiveType, 'core_feature');
  // 3. Proven imperative 'Verify ...' P0 is NOT dropped as speculative, NOT hijacked by empty existing thread, and still blocks verdict
  assert.equal(result.counts.published, 0);
  assert.equal(result.counts.summaryOnly, 1);
  assert.equal(result.summaryOnly[0].publishAction, 'NEW_THREAD');
  assert.equal(result.summaryOnly[0].duplicateOfThreadId, null);
  assert.equal(result.verdict, 'REQUEST_CHANGES');
});

test('mixed deps+app PR is not locked to deps_or_ci, missing anchor stays in summary, and context identity wins', () => {
  const prContext = {
    prNumber: 15_003,
    headRefOid: 'new_sha_999',
    title: 'feat: upgrade native-list and add holders cache',
    files: [
      'package.json',
      'yarn.lock',
      'apps/mobile/ios/Podfile.lock',
      '.github/workflows/lint.yml',
      'packages/kit/src/views/Market/Holders.tsx',
    ],
  };

  const observed = extractObservedProfile(prContext);
  assert.equal(observed.isDepsOrCi, false);

  const result = evaluateReview(
    {
      prNumber: 15_003,
      headSha: 'stale_sha_111',
      characterization: {
        type: 'core_feature',
        summary: 'Add holders cache alongside dependency bump',
        focusAreas: ['correctness'],
      },
      findings: [
        {
          severity: 'P1',
          confidence: 'high',
          category: 'data_corruption',
          file: 'packages/kit/src/views/Market/Holders.tsx',
          line: null,
          title: 'Reset stale holder cache on network switch',
          problem: 'Cache key omits networkId.',
          evidence: {
            inDiff: true,
            executionPath: 'switchNetwork() reuses previous chain holders',
          },
        },
        {
          severity: 'P1',
          confidence: '🟠 Medium',
          category: 'security',
          file: 'packages/kit/src/views/Market/Holders.tsx',
          line: 20,
          title: 'Medium-confidence P1 stays out of inline publish',
          problem: 'Needs verification against upstream guard.',
          evidence: {
            inDiff: true,
            executionPath: 'concrete path for medium confidence P1',
          },
        },
      ],
    },
    prContext,
  );

  assert.equal(result.headSha, 'new_sha_999');
  assert.ok(result.gateErrors.some((e) => e.code === 'E_CONTEXT_MISMATCH'));
  assert.equal(result.counts.published, 0);
  assert.equal(result.counts.summaryOnly, 2);
  assert.equal(result.verdict, 'COMMENT');
  assert.match(renderMarkdownReport(result), /E_CONTEXT_MISMATCH/);
});

test('scores deleted-file and pure-deletion-hunk findings without pre_existing penalty, and fails open on null entries in soft mode', () => {
  const diff = [
    'diff --git a/packages/kit/src/boot/init.ts b/packages/kit/src/boot/init.ts',
    '--- a/packages/kit/src/boot/init.ts',
    '+++ /dev/null',
    '@@ -1,10 +0,0 @@',
    '--- removed comment',
    '-export const initBridge = () => {};',
  ].join('\n');

  const result = evaluateReview(
    {
      prNumber: 15_005,
      characterization: {
        type: 'revert',
        summary: 'Revert bridge boot module',
        focusAreas: ['startup'],
      },
      findings: [
        null, // malformed entry must not crash soft mode
        {
          severity: 'P0',
          confidence: 'high',
          category: 'runtime_boundary',
          file: 'packages/kit/src/boot/init.ts',
          line: 2,
          title: 'Startup still imports deleted bridge init module',
          problem: 'App entry point crashes on boot after init.ts deletion.',
          evidence: {
            inDiff: true,
            executionPath: 'App startup invokes missing bridge module',
          },
        },
      ],
    },
    {
      number: 15_005,
      title: 'revert: remove bridge init',
      files: ['packages/kit/src/boot/init.ts'],
      diffText: diff,
      existingThreads: [null], // malformed thread must not crash
    },
    { mode: 'soft' },
  );

  // Malformed entry recorded as gateError instead of throwing TypeError
  assert.ok(
    result.gateErrors.some((e) => e.code === 'E_INVALID_FINDING_ENTRY'),
  );
  // Deleted-file P0 receives in_deletion_diff(+15), stays in summaryOnly (cannot attach RIGHT anchor), and drives REQUEST_CHANGES
  assert.equal(result.counts.published, 0);
  assert.equal(result.counts.summaryOnly, 1);
  assert.ok(result.summaryOnly[0].signalScore >= 60);
  assert.equal(result.verdict, 'REQUEST_CHANGES');

  // Passing null as prContext in soft mode does not crash
  const nullCtxResult = evaluateReview(
    {
      characterization: { type: 'general', summary: 'ok', focusAreas: ['x'] },
      findings: [],
    },
    null,
    { mode: 'soft' },
  );
  assert.equal(nullCtxResult.counts.published, 0);
});

test('low-score safety-valve P0 drives REQUEST_CHANGES and P0 cross_platform_divergence mentioning keyboard focus is not reclassified', () => {
  const prContext = {
    prNumber: 15_010,
    title: 'revert: restore previous hardware signing modal',
    files: ['packages/kit/src/views/Hardware/ConfirmModal.native.tsx'],
  };

  const result = evaluateReview(
    {
      prNumber: 15_010,
      characterization: {
        type: 'revert',
        summary: 'Revert hardware signing modal to previous implementation',
        focusAreas: ['cross_platform_consistency'],
      },
      findings: [
        {
          severity: 'P0',
          confidence: 'medium',
          category: 'cross_platform_divergence',
          file: 'packages/kit/src/views/Hardware/ConfirmModal.native.tsx',
          line: 42,
          isPreExisting: false,
          title:
            'Desktop confirm handler diverges on keyboard focus submit path',
          problem:
            'Reverting only native leaves desktop keyboard focus handler submitting an unverified signing payload.',
          evidence: {},
        },
      ],
    },
    prContext,
    { mode: 'soft' },
  );

  assert.equal(result.counts.published, 0);
  assert.equal(result.counts.summaryOnly, 1);
  const rescued = result.summaryOnly[0];
  assert.equal(rescued.effectiveCategory, 'cross_platform_divergence');
  assert.deepEqual(rescued.scoreBreakdown.reclassifiedReasons, []);
  assert.ok(rescued.signalScore < 50);
  assert.equal(rescued.scoreBreakdown.safetyValveApplied, true);
  assert.equal(result.verdict, 'REQUEST_CHANGES');
});

test('parseReviewDraftSafely extracts fenced JSON with embedded triple backticks and prose braces', () => {
  const embeddedFix = 'Wrap handler:\n```ts\nconst ok = true;\n```';
  const payload = {
    prNumber: 15_011,
    characterization: {
      type: 'targeted_bugfix',
      summary: 'Fix handler',
      focusAreas: ['correctness'],
    },
    findings: [
      {
        severity: 'P1',
        confidence: 'high',
        category: 'crash',
        file: 'packages/kit/src/index.ts',
        line: 10,
        title: 'Guard null state',
        problem: 'Null dereference on empty state.',
        suggestedFix: embeddedFix,
      },
    ],
  };
  const raw = [
    'Review notes {not json here} before fence:',
    '```json',
    JSON.stringify(payload, null, 2),
    '```',
    'Trailing note {also not json}.',
  ].join('\n');

  const parsed = parseReviewDraftSafely(raw);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.recoveredFromFence, true);
  assert.equal(parsed.draft.prNumber, 15_011);
  assert.equal(parsed.draft.findings[0].suggestedFix, embeddedFix);
});

test('renderMarkdownReport in shadow mode distinguishes actual passthrough from simulated gate counts', () => {
  const diff = [
    'diff --git a/packages/kit/src/views/Toast.tsx b/packages/kit/src/views/Toast.tsx',
    '--- a/packages/kit/src/views/Toast.tsx',
    '+++ b/packages/kit/src/views/Toast.tsx',
    '@@ -10,2 +10,5 @@',
    '+const visible = true;',
  ].join('\n');

  const result = evaluateReview(
    {
      prNumber: 15_012,
      characterization: {
        type: 'targeted_bugfix',
        summary: 'Adjust toast visibility flag',
        focusAreas: ['correctness'],
      },
      findings: [
        {
          severity: 'P2',
          confidence: 'high',
          category: 'style_nit',
          file: 'packages/kit/src/views/Toast.tsx',
          line: 12,
          title: 'Prefer descriptive boolean name',
          problem: 'Minor naming nit inside changed hunk.',
          evidence: { inDiff: true },
        },
      ],
    },
    {
      prNumber: 15_012,
      title: 'fix: adjust toast visibility',
      files: ['packages/kit/src/views/Toast.tsx'],
      diffText: diff,
    },
    { mode: 'shadow' },
  );

  const payload = buildPublishPayload(result);
  assert.equal(payload.comments.length, 1);
  assert.equal(result.counts.published, 0);
  assert.equal(result.counts.dropped, 1);

  const md = renderMarkdownReport(result);
  assert.match(md, /实际透传 1 条行内评论/);
  assert.match(md, /建议发布 0 条 \/ 仅报告 0 条 \/ 模拟过滤 1 条/);
  assert.doesNotMatch(md, /本次发布 0 条行内评论/);
});

test('CLI handles strict fenced rejection, soft fallback full draft preservation, and invalid context JSON recording', () => {
  const scriptPath = path.join(__dirname, 'review-score-gate.js');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'review-score-gate-'));

  try {
    const validDraft = {
      prNumber: 15_013,
      characterization: {
        type: 'targeted_bugfix',
        summary: 'Fix cache invalidation',
        focusAreas: ['correctness'],
      },
      findings: [],
    };
    const validContext = {
      prNumber: 15_013,
      title: 'fix: invalidate stale cache',
      files: ['packages/kit/src/cache.ts'],
    };

    // 1. --mode strict rejects fenced JSON with exit 2 and writes no output files
    const fencedDraftPath = path.join(tmpDir, 'fenced-draft.json');
    const contextPath = path.join(tmpDir, 'context.json');
    const strictOutJson = path.join(tmpDir, 'strict-out.json');
    const strictOutMd = path.join(tmpDir, 'strict-out.md');
    fs.writeFileSync(
      fencedDraftPath,
      `\`\`\`json\n${JSON.stringify(validDraft)}\n\`\`\`\n`,
    );
    fs.writeFileSync(contextPath, JSON.stringify(validContext));

    const strictRun = spawnSync(
      process.execPath,
      [
        scriptPath,
        'evaluate',
        '--input',
        fencedDraftPath,
        '--context',
        contextPath,
        '--mode',
        'strict',
        '--out-json',
        strictOutJson,
        '--out-md',
        strictOutMd,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(strictRun.status, 2);
    assert.match(strictRun.stderr, /raw valid JSON/i);
    assert.equal(fs.existsSync(strictOutJson), false);
    assert.equal(fs.existsSync(strictOutMd), false);

    // 2. --mode soft with unparseable JSON exits 0 and preserves full rawDraft (> 500 chars)
    const tailMarker = 'END_OF_LONG_UNPARSEABLE_DRAFT_MARKER';
    const longBrokenDraft = `${'Review prose without JSON. '.repeat(30)}${tailMarker}`;
    assert.ok(longBrokenDraft.length > 500);
    const brokenDraftPath = path.join(tmpDir, 'broken-draft.txt');
    const fallbackOutJson = path.join(tmpDir, 'fallback-out.json');
    const fallbackOutMd = path.join(tmpDir, 'fallback-out.md');
    fs.writeFileSync(brokenDraftPath, longBrokenDraft);

    const fallbackRun = spawnSync(
      process.execPath,
      [
        scriptPath,
        'evaluate',
        '--input',
        brokenDraftPath,
        '--mode',
        'soft',
        '--out-json',
        fallbackOutJson,
        '--out-md',
        fallbackOutMd,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(fallbackRun.status, 0);
    const fallbackJson = JSON.parse(fs.readFileSync(fallbackOutJson, 'utf8'));
    assert.equal(fallbackJson.status, 'fallback_passthrough');
    assert.equal(fallbackJson.rawDraft, longBrokenDraft);
    assert.equal(fallbackJson.rawDraftPreview, longBrokenDraft.slice(0, 500));
    const fallbackMd = fs.readFileSync(fallbackOutMd, 'utf8');
    assert.ok(fallbackMd.includes(tailMarker));

    // 3. --mode soft with invalid --context JSON exits 0 and records E_INVALID_CONTEXT_JSON
    const rawDraftPath = path.join(tmpDir, 'valid-draft.json');
    const badContextPath = path.join(tmpDir, 'bad-context.json');
    const badCtxOutJson = path.join(tmpDir, 'bad-ctx-out.json');
    fs.writeFileSync(rawDraftPath, JSON.stringify(validDraft));
    fs.writeFileSync(badContextPath, '{invalid json');

    const badCtxRun = spawnSync(
      process.execPath,
      [
        scriptPath,
        'evaluate',
        '--input',
        rawDraftPath,
        '--context',
        badContextPath,
        '--mode',
        'soft',
        '--out-json',
        badCtxOutJson,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(badCtxRun.status, 0);
    const badCtxJson = JSON.parse(fs.readFileSync(badCtxOutJson, 'utf8'));
    assert.equal(badCtxJson.status, 'validation_errors');
    assert.equal(badCtxJson.verdict, 'COMMENT');
    assert.ok(
      badCtxJson.gateErrors.some((e) => e.code === 'E_INVALID_CONTEXT_JSON'),
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('addresses unresolved PR review threads: exact confidence, proven Check-that P0, alternate-anchor autoFix, title cross-platform signal, deletion hunks, git-quoted paths, and prototype-safe keys', () => {
  // 1. Exact confidence matching avoids substring false-positives
  assert.equal(parseConfidence('🟠 Medium (high impact)'), 'low');
  assert.equal(parseConfidence('  🔵   High '), 'high');
  assert.equal(parseConfidence('🟠 Medium'), 'medium');

  // 2. Context-bearing deletion hunk, prototype-keyed deleted file ('toString'), and Git-quoted UTF-8 path
  const diff = [
    'diff --git a/toString b/toString',
    '--- a/toString',
    '+++ /dev/null',
    '@@ -1,2 +0,0 @@',
    '-deleted line 1',
    '-deleted line 2',
    'diff --git "a/packages/kit/src/\\344\\270\\255\\346\\226\\207.ts" "b/packages/kit/src/\\344\\270\\255\\346\\226\\207.ts"',
    '--- "a/packages/kit/src/\\344\\270\\255\\346\\226\\207.ts"',
    '+++ /dev/null',
    '@@ -1,2 +0,0 @@',
    '-export const removed = true;',
    'diff --git a/packages/kit/src/shared/auth.ts b/packages/kit/src/shared/auth.ts',
    '--- a/packages/kit/src/shared/auth.ts',
    '+++ b/packages/kit/src/shared/auth.ts',
    '@@ -10,4 +10,3 @@',
    ' const a = 1;',
    '-verifyOrigin(req);',
    ' const b = 2;',
    ' const c = 3;',
  ].join('\n');

  const prContext = {
    number: 15_020,
    headRefOid: 'sha_15020',
    title: 'feat: cross-platform migration for shared auth guard',
    files: [
      'toString',
      'packages/kit/src/中文.ts',
      'packages/kit/src/shared/auth.ts',
    ],
    diffText: diff,
  };

  const observed = extractObservedProfile(prContext);
  assert.equal(observed.hasCrossPlatformSignals, true);

  const result = evaluateReview(
    {
      prNumber: 15_020,
      headSha: 'sha_15020',
      characterization: {
        type: 'cross_platform_migration',
        summary: 'Migrate shared auth guard across platforms',
        focusAreas: ['security', 'half_migration'],
      },
      findings: [
        {
          // Proven P0 titled "Check that ..." must NOT be marked speculative
          severity: 'P0',
          confidence: '🔵 High',
          category: 'security',
          file: 'packages/kit/src/shared/auth.ts',
          line: 11,
          side: 'LEFT',
          anchorFile: 'packages/kit/src/shared/auth.ts',
          anchorLine: 10, // alternate anchor -> autoFix must NOT render as ```suggestion
          title:
            'Check that origin verification is not removed during auth migration',
          problem:
            'Removing verifyOrigin(req) allows untrusted origins to call sign().',
          autoFix: 'verifyOrigin(req);',
          evidence: {
            reproduction:
              'Call sign() from untrusted origin after line 11 deletion',
          },
        },
        {
          // Deleted UTF-8 Git-quoted file should gain deletion evidence
          severity: 'P0',
          confidence: 'high',
          category: 'crash',
          file: 'packages/kit/src/中文.ts',
          line: 1,
          title: 'Deleted Chinese module still imported at startup',
          problem: 'App throws module-not-found for removed file.',
          evidence: {
            executionPath: 'App entry imports packages/kit/src/中文.ts',
          },
        },
        {
          // Surviving file right-side finding at line 11 (outside right hunk if line 99, or same line 11 without side:LEFT)
          // Line 11 is in rightHunks (10..12), so test line 50 in surviving file with no rightHunk and no side:LEFT
          severity: 'P1',
          confidence: 'high',
          category: 'error_handling',
          file: 'packages/kit/src/shared/auth.ts',
          line: 11,
          anchorFile: 'packages/kit/src/shared/auth.ts',
          anchorLine: 50,
          title:
            'Right-side finding without LEFT side does not get deletion credit on line 11',
          problem: 'Unchanged line 50 should not match deleted base line 11.',
          evidence: {
            executionPath: 'Line 50 runs independently',
          },
        },
      ],
    },
    prContext,
    { mode: 'soft' },
  );

  // Proven "Check that ..." P0 is published and uses non-suggestion code block because anchorLine !== line
  assert.equal(result.counts.published, 1);
  assert.equal(result.published[0].scoreBreakdown.isSpeculative, false);
  const payload = buildPublishPayload(result);
  assert.equal(payload.comments.length, 1);
  assert.doesNotMatch(payload.comments[0].body, /```suggestion/);
  assert.match(payload.comments[0].body, /verifyOrigin\(req\);/);

  // Deleted Git-quoted UTF-8 file gained in_deletion_diff(+15)
  const deletedUtf8Finding = result.summaryOnly.find(
    (f) => f.file === 'packages/kit/src/中文.ts',
  );
  assert.ok(deletedUtf8Finding);
  assert.ok(
    deletedUtf8Finding.scoreBreakdown.evidenceNotes.includes(
      'in_deletion_diff(+15)',
    ),
  );

  // Right-side finding without side:'LEFT' did NOT get deletion evidence
  const rightSideFinding = result.allScored.find((f) => f.anchorLine === 50);
  assert.ok(rightSideFinding);
  assert.equal(
    rightSideFinding.scoreBreakdown.evidenceNotes.includes(
      'in_deletion_diff(+15)',
    ),
    false,
  );

  // Backslash + pipe escaping in Markdown table cells (CodeQL incomplete escaping)
  const md = renderMarkdownReport(
    evaluateReview(
      {
        prNumber: 15_021,
        characterization: {
          type: 'core_feature',
          summary: 'Escape test',
          focusAreas: ['security'],
        },
        findings: [
          {
            severity: 'P0',
            confidence: 'high',
            category: 'security',
            file: 'packages/kit/src/shared/auth.ts',
            line: 10,
            title: 'Handle raw \\| pipe escape safely',
            problem: 'Contains backslash and pipe.',
            evidence: { inDiff: true, executionPath: 'concrete path' },
          },
        ],
      },
      {
        number: 15_021,
        title: 'feat: escape test',
        files: ['packages/kit/src/shared/auth.ts'],
      },
    ),
  );
  assert.ok(md.includes('Handle raw \\\\\\| pipe escape safely'));
});

test('hardens stale-SHA publish guard, LEFT-without-anchor safety, pre-existing P0 isolation, line-based fence recovery, docs cross-platform PRs, file-level/emptied-file diff evidence, and strict empty context', () => {
  // 1. Fence scanner handles preceding ```bash block with {braces} AND indented list ```json fence
  const bashBeforeJson = [
    'Before:',
    '```bash',
    'echo {status}',
    '```',
    '- Result:',
    '  ```json',
    '  {"prNumber": 15030, "findings": []}',
    '  ```',
  ].join('\n');
  const parsedFence = parseReviewDraftSafely(bashBeforeJson);
  assert.equal(parsedFence.ok, true);
  assert.equal(parsedFence.recoveredFromFence, true);
  assert.equal(parsedFence.draft.prNumber, 15_030);

  // 2. Docs-only PR mentioning cross-platform keeps 'general' valid
  const docsObserved = extractObservedProfile({
    number: 15_031,
    headRefOid: 'sha_docs',
    title: 'docs: update cross-platform setup guide',
    files: ['docs/cross-platform-guide.md'],
  });
  assert.equal(docsObserved.hasCrossPlatformSignals, false);
  assert.ok(docsObserved.expectedTypes.includes('general'));

  // 3. Combined diff: surviving file + emptied file (pure deletion hunk without /dev/null)
  const diff = [
    'diff --git a/packages/kit/src/shared/auth.ts b/packages/kit/src/shared/auth.ts',
    '--- a/packages/kit/src/shared/auth.ts',
    '+++ b/packages/kit/src/shared/auth.ts',
    '@@ -10,4 +10,3 @@',
    ' const a = 1;',
    '-verifyOrigin(req);',
    ' const b = 2;',
    ' const c = 3;',
    'diff --git a/packages/kit/src/shared/emptied.ts b/packages/kit/src/shared/emptied.ts',
    '--- a/packages/kit/src/shared/emptied.ts',
    '+++ b/packages/kit/src/shared/emptied.ts',
    '@@ -1,3 +0,0 @@',
    '-export const mustExist = 1;',
    '-export const mustExist2 = 2;',
    '-export const mustExist3 = 3;',
  ].join('\n');

  // 3a. LEFT finding without explicit anchorLine cannot attach to RIGHT hunk; pre-existing P0 cannot block;
  //     file-level (line: null) & emptied-file findings get diff credit without pre_existing penalty
  const evalResult = evaluateReview(
    {
      prNumber: 15_032,
      headSha: 'sha_15032',
      characterization: {
        type: 'targeted_bugfix',
        summary: 'Update auth and clean emptied helper',
        focusAreas: ['security', 'crash'],
      },
      findings: [
        {
          severity: 'P0',
          confidence: 'high',
          category: 'security',
          file: 'packages/kit/src/shared/auth.ts',
          line: 11,
          side: 'LEFT',
          // no anchorLine -> must NOT attach to surviving RIGHT line 11
          title: 'Restoring removed verifyOrigin check',
          problem: 'Origin check was removed at base line 11.',
          autoFix: 'verifyOrigin(req);',
          evidence: { executionPath: 'sign() bypasses origin guard' },
        },
        {
          severity: 'P1',
          confidence: 'high',
          category: 'data_corruption',
          file: 'packages/kit/src/shared/auth.ts',
          line: null,
          title: 'File-level auth state corruption',
          problem: 'Module-wide cache is not cleared on logout.',
          evidence: { executionPath: 'logout() leaves module cache populated' },
        },
        {
          severity: 'P1',
          confidence: 'high',
          category: 'crash',
          file: 'packages/kit/src/shared/emptied.ts',
          line: 1,
          // omits side:'LEFT' on emptied file with 0 right hunks
          title: 'Emptied module still imported by boot loader',
          problem: 'Boot loader crashes reading undefined export.',
          evidence: { executionPath: 'boot() reads mustExist from emptied.ts' },
        },
      ],
    },
    {
      number: 15_032,
      headRefOid: 'sha_15032',
      title: 'fix: update auth guard',
      files: [
        'packages/kit/src/shared/auth.ts',
        'packages/kit/src/shared/emptied.ts',
      ],
      diffText: diff,
    },
    { mode: 'soft' },
  );

  // LEFT finding without explicit anchorLine stays in summaryOnly (hasValidInlineAnchor = false)
  assert.equal(evalResult.counts.published, 0);
  assert.equal(evalResult.counts.summaryOnly, 3);
  const leftFinding = evalResult.summaryOnly.find(
    (f) => f.title === 'Restoring removed verifyOrigin check',
  );
  assert.equal(leftFinding.scoreBreakdown.hasValidInlineAnchor, false);
  const fileLevelFinding = evalResult.summaryOnly.find((f) => f.line === null);
  assert.ok(
    fileLevelFinding.scoreBreakdown.evidenceNotes.includes('in_diff_file(+15)'),
  );
  const emptiedFinding = evalResult.summaryOnly.find(
    (f) => f.file === 'packages/kit/src/shared/emptied.ts',
  );
  assert.ok(
    emptiedFinding.scoreBreakdown.evidenceNotes.includes(
      'in_deletion_diff(+15)',
    ),
  );

  // 3b. Explicitly pre-existing P0 must NOT trigger safety valve or REQUEST_CHANGES
  const preExistingResult = evaluateReview(
    {
      prNumber: 15_033,
      headSha: 'sha_15033',
      characterization: {
        type: 'revert',
        summary: 'Revert unrelated toast',
        focusAreas: ['revert'],
      },
      findings: [
        {
          severity: 'P0',
          confidence: 'low',
          category: 'security',
          file: 'packages/kit/src/shared/auth.ts',
          line: 99,
          isPreExisting: true,
          title: 'Pre-existing legacy auth issue',
          problem: 'Untouched legacy function lacks check.',
          evidence: {},
        },
      ],
    },
    {
      number: 15_033,
      headRefOid: 'sha_15033',
      title: 'revert: toast change',
      files: ['packages/kit/src/shared/auth.ts'],
      diffText: diff,
    },
    { mode: 'soft' },
  );
  assert.equal(preExistingResult.counts.dropped, 1);
  assert.equal(
    preExistingResult.dropped[0].scoreBreakdown.safetyValveApplied,
    false,
  );
  assert.equal(preExistingResult.verdict, 'APPROVE');

  // 3c. Stale headSha draft must NOT emit inline publishPayload.comments
  const staleResult = evaluateReview(
    {
      prNumber: 15_034,
      headSha: 'old_sha_111',
      characterization: {
        type: 'targeted_bugfix',
        summary: 'Fix auth',
        focusAreas: ['security'],
      },
      findings: [
        {
          severity: 'P0',
          confidence: 'high',
          category: 'security',
          file: 'packages/kit/src/shared/auth.ts',
          line: 10,
          title: 'Stale finding on old commit',
          problem: 'Would attach to wrong commit if published.',
          evidence: { inDiff: true, executionPath: 'concrete path' },
        },
      ],
    },
    {
      number: 15_034,
      headRefOid: 'new_sha_222',
      title: 'fix: auth',
      files: ['packages/kit/src/shared/auth.ts'],
      diffText: diff,
    },
    { mode: 'soft' },
  );
  assert.equal(staleResult.counts.published, 0);
  assert.equal(buildPublishPayload(staleResult).comments.length, 0);

  // 4. CLI --mode strict rejects empty {} --context with exit 2
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'review-gate-strict-'));
  try {
    const scriptPath = path.join(__dirname, 'review-score-gate.js');
    const draftPath = path.join(tmpDir, 'draft.json');
    const emptyCtxPath = path.join(tmpDir, 'empty-ctx.json');
    fs.writeFileSync(
      draftPath,
      JSON.stringify({
        prNumber: 15_035,
        headSha: 'sha_15035',
        characterization: { type: 'general', summary: 'ok', focusAreas: ['x'] },
        findings: [],
      }),
    );
    fs.writeFileSync(emptyCtxPath, '{}');
    const run = spawnSync(
      process.execPath,
      [
        scriptPath,
        'evaluate',
        '--input',
        draftPath,
        '--context',
        emptyCtxPath,
        '--mode',
        'strict',
      ],
      { encoding: 'utf8' },
    );
    assert.equal(run.status, 2);
    assert.match(run.stderr, /non-empty PR identity/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('collect-context counts distinct bot heads and protects fresh or evidenced findings', () => {
  const file = 'packages/kit/src/views/Swap/quote.ts';
  const sha = (n) => String(n).repeat(40);
  const metadata = {
    number: 16_010,
    title: 'feat: cross-platform quote',
    headRefOid: sha(3),
    baseRefOid: sha(0),
    files: [file],
  };
  const roots = [1, 1, 2, 3, 4].map((n) => ({
    comments: {
      nodes: [
        {
          author: { __typename: n === 4 ? 'User' : 'Bot' },
          originalCommit: { oid: sha(n) },
          createdAt: `2026-12-0${n}T00:00:00Z`,
        },
      ],
    },
  }));
  const comparison = {
    status: 'ahead',
    files: [{ filename: 'other.ts', previous_filename: 'old.ts' }],
  };
  const gh = (args) => {
    if (args[1] === 'view') return JSON.stringify(metadata);
    if (args[1] === 'diff')
      return [
        `diff --git a/${file} b/${file}`,
        `--- a/${file}`,
        `+++ b/${file}`,
        '@@ -0,0 +1 @@',
        '+quote();',
      ].join('\n');
    if (args[1] === 'graphql') {
      assert.match(args.join(' '), /originalCommit/);
      return JSON.stringify({
        data: {
          repository: {
            pullRequest: {
              reviewThreads: { nodes: roots, pageInfo: { hasNextPage: false } },
            },
          },
        },
      });
    }
    assert.equal(args[1], `repos/org/repo/compare/${sha(2)}...${sha(3)}`);
    return JSON.stringify(comparison);
  };
  const context = collectClosedThreadContext('org/repo', metadata.number, gh);
  const fallback = (args) => {
    if (args[1] === 'diff') throw new Error('HTTP 406');
    if (args[1] === '--paginate') {
      assert.deepEqual(args.slice(2), [
        '--slurp',
        'repos/org/repo/pulls/16010/files?per_page=100',
      ]);
      return JSON.stringify([
        [
          {
            filename: 'old.ts',
            status: 'removed',
            additions: 0,
            deletions: 1,
            patch: '@@ -7 +0,0 @@\n-old();',
          },
        ],
        [
          {
            filename: file,
            status: 'added',
            additions: 1,
            deletions: 0,
            patch: '@@ -0,0 +1 @@\n+quote();',
          },
          { filename: 'logo.png', status: 'added', additions: 0, deletions: 0 },
          { filename: 'new.ts', status: 'renamed', additions: 0, deletions: 0 },
        ],
      ]);
    }
    return gh(args);
  };
  const paged = collectClosedThreadContext(
    'org/repo',
    metadata.number,
    fallback,
  );
  assert.deepEqual(
    paged.files.map((f) => f.path),
    ['old.ts', file, 'logo.png', 'new.ts'],
  );
  assert.match(paged.diffText, /--- a\/old.ts\n\+\+\+ \/dev\/null/);
  assert.deepEqual(parseUnifiedDiffHunks(paged.diffText)[file], [
    { start: 1, end: 1 },
  ]);
  for (const patch of [
    undefined,
    '@@ -1 +1,2 @@\n-old\n+first',
    '@@ -1 +1,2 @@\n+first\n+second',
  ]) {
    const entry = {
      filename: 'big.ts',
      status: 'modified',
      additions: 2,
      deletions: 1,
      patch,
    };
    assert.throws(
      () =>
        collectClosedThreadContext('org/repo', metadata.number, (args) =>
          args[1] === '--paginate' ? JSON.stringify([[entry]]) : fallback(args),
        ),
      /incomplete.*big\.ts/i,
    );
  }
  assert.throws(
    () =>
      collectClosedThreadContext('org/repo', metadata.number, (args) =>
        args[1] === 'view'
          ? JSON.stringify({ ...metadata, changedFiles: 5 })
          : fallback(args),
      ),
    /incomplete.*files/i,
  );
  assert.throws(
    () =>
      collectClosedThreadContext('org/repo', metadata.number, (args) =>
        args.at(-1) === 'baseRefOid,headRefOid' ? '{}' : fallback(args),
      ),
    /base or head changed/,
  );
  assert.equal(context.reviewWave, 3);
  assert.deepEqual(context.latestPushFiles, ['other.ts', 'old.ts']);
  comparison.status = 'diverged';
  assert.equal(
    collectClosedThreadContext('org/repo', metadata.number, gh).latestPushFiles,
    undefined,
  );
  comparison.status = 'ahead';
  comparison.files = Array.from({ length: 300 }, () => ({
    filename: 'file.ts',
  }));
  assert.equal(
    collectClosedThreadContext('org/repo', metadata.number, gh).latestPushFiles,
    undefined,
  );
  const score = (
    finding = {},
    override = {},
    type = 'cross_platform_migration',
  ) =>
    evaluateReview(
      {
        prNumber: metadata.number,
        headSha: metadata.headRefOid,
        characterization: {
          type,
          summary: 'Quote migration',
          focusAreas: ['reuse'],
        },
        findings: [
          {
            file,
            line: 1,
            title: 'Duplicate quote formatting helper',
            problem: 'Repeated formatting.',
            severity: 'P1',
            confidence: 'high',
            category: 'code_duplication',
            ...finding,
          },
        ],
      },
      { ...context, ...override },
      { repoRoot: REPO_ROOT },
    ).allScored[0];
  assert.equal(score().scoreBreakdown.waveDecayApplied, true);
  const evidence = { file, line: 1, explanation: 'New call on this line' };
  for (const [side, line, decays] of [
    [undefined, 7, false],
    ['LEFT', 7, false],
    ['LEFT', 8, true],
    ['RIGHT', 7, true],
    ['invalid', 7, true],
  ]) {
    const newEvidence = { ...evidence, file: 'old.ts', side, line };
    assert.equal(
      score({ newEvidence }, { diffText: paged.diffText }).scoreBreakdown
        .waveDecayApplied,
      decays,
    );
  }
  const deletion =
    'diff --git a/keep.ts b/keep.ts\n--- a/keep.ts\n+++ b/keep.ts\n@@ -5,5 +5,2 @@\n keep();\n-first();\n-second();\n-third();\n next();\n';
  const mixed = `${deletion}@@ -13,0 +11 @@\n+added();\n`;
  for (const hunk of [
    '@@ -7 +6,0 @@\n-old();',
    '@@ -7,2 +7 @@\n-old();\n keep();',
  ]) {
    const diffText = `${context.diffText}\ndiff --git a/old.ts b/new.ts\n--- a/old.ts\n+++ b/new.ts\n${hunk}`;
    for (const renamedPath of ['new.ts', 'old.ts']) {
      const check = (line) =>
        score(
          {
            newEvidence: { ...evidence, file: renamedPath, side: 'LEFT', line },
          },
          { diffText },
        ).scoreBreakdown.hasNewEvidence;
      assert.equal(check(7), true, renamedPath);
      assert.equal(check(8), false, renamedPath);
    }
  }
  for (const [diffText, side, line, decays] of [
    [deletion, undefined, 8, false],
    [deletion, undefined, 5, true],
    [deletion, 'RIGHT', 8, true],
    [mixed, undefined, 8, true],
    [mixed, 'LEFT', 8, false],
    [mixed, undefined, 11, false],
  ]) {
    const newEvidence = { ...evidence, file: 'keep.ts', side, line };
    assert.equal(
      score({ newEvidence }, { diffText: `${context.diffText}\n${diffText}` })
        .scoreBreakdown.waveDecayApplied,
      decays,
    );
  }
  for (const invalid of [
    { isNewRegressionInLatestPush: 'false' },
    { newEvidence: {} },
    { newEvidence: { ...evidence, explanation: '  ' } },
    { newEvidence: { ...evidence, line: 2 } },
    { newEvidence: { ...evidence, file: 'other.ts' } },
  ]) {
    assert.equal(score(invalid).scoreBreakdown.waveDecayApplied, true);
  }
  assert.equal(
    score({ newEvidence: evidence }).scoreBreakdown.waveDecayApplied,
    false,
  );
  for (const override of [
    { reviewWave: 2 },
    { latestPushFiles: null },
    { latestPushFiles: [null] },
    { latestPushFiles: [file] },
  ]) {
    assert.equal(score({}, override).scoreBreakdown.waveDecayApplied, false);
  }
  for (const finding of [
    { severity: 'P0' },
    { category: 'security' },
    { anchorFile: 'old.ts' },
    { isNewRegressionInLatestPush: true },
    { category: 'error_handling' },
    { category: 'a11y_or_motion' },
    { evidence: { executionPath: 'runQuote() formats twice' } },
  ]) {
    assert.equal(score(finding).scoreBreakdown.waveDecayApplied, false);
  }
  assert.equal(
    score({ evidence: { executionPath: 'runQuote() formats twice' } }).decision,
    'PUBLISH',
  );
  const failure = score(
    {
      category: 'error_handling',
      evidence: {
        executionPath: 'quote() rejects after the request times out',
        codeReferences: ['development/scripts/review-score-gate.js'],
      },
    },
    { title: 'fix: handle quote timeout' },
    'targeted_bugfix',
  );
  assert.equal(failure.signalScore, 70);
  assert.equal(failure.decision, 'PUBLISH');
  const reply = score(
    { existingThreadId: 'open' },
    { existingThreads: [{ id: 'open', path: file, isResolved: false }] },
  );
  assert.equal(reply.scoreBreakdown.waveDecayApplied, false);
  assert.equal(reply.publishAction, 'REPLY_THREAD');
});
