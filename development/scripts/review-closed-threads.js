'use strict';

const { execFileSync } = require('node:child_process');

const {
  collectPullDiff,
  fetchReviewThreads,
  getThreads,
  threadComments,
} = require('./agent-github-review');

const REPOSITORY_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const PR_FIELDS =
  'number,title,body,baseRefOid,headRefOid,author,labels,changedFiles,files';
const EXPLICIT_DECISION_RE =
  /^\s*(?:\*\*)?(?:(?:Final decision|Scope decision|Accepted product\/scope boundary|Decision)\b|最终结论|范围结论)\s*(?:\([^)\n]*\)\s*)?(?:\*\*)?[:：](?:\*\*)?\s*\S/i;

function describeThread(thread, prAuthor) {
  const [root, ...replies] = threadComments(thread);
  const decision =
    thread.isResolved &&
    replies.findLast(
      (reply) =>
        reply.author?.__typename === 'User' &&
        REPOSITORY_ASSOCIATIONS.has(reply.authorAssociation) &&
        EXPLICIT_DECISION_RE.test(reply.body ?? ''),
    );
  return {
    id: thread.id,
    isResolved: thread.isResolved,
    isOutdated: Boolean(thread.isOutdated),
    path: thread.path,
    line: thread.line ?? null,
    startLine: thread.startLine ?? null,
    diffSide: thread.diffSide || 'RIGHT',
    author: root?.author?.login || '',
    authorType: root?.author?.__typename || '',
    title: root?.body?.split(/\r?\n/, 1)[0],
    body: root?.body || '',
    originalCommit: root?.originalCommit?.oid ?? null,
    replyCount: replies.length,
    ...(decision && {
      reviewerDecision: {
        id: decision.id,
        author: decision.author.login,
        byPrAuthor: decision.author.login === prAuthor,
        body: decision.body,
      },
    }),
  };
}

function runGh(args) {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
  });
}

function reviewHistory(threads, repository, head, gh) {
  // Multiple bots or comments reviewing the same revision count as one wave.
  const prior = threads
    .map((t) => threadComments(t)[0])
    .filter(
      (root) =>
        root?.author?.__typename === 'Bot' &&
        root.originalCommit?.oid &&
        root.originalCommit.oid !== head,
    )
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
  const revisions = new Set(prior.map((root) => root.originalCommit.oid));
  const reviewWave = revisions.size + 1;
  if (reviewWave < 3) return { reviewWave };
  const previous = prior[0].originalCommit.oid;
  try {
    const { status, files } = JSON.parse(
      gh(['api', `repos/${repository}/compare/${previous}...${head}`]),
    );
    // GitHub caps compare results at 300 files. Diverged histories and
    // partial comparisons cannot prove that a finding predates the push.
    if (
      status === 'ahead' &&
      Array.isArray(files) &&
      files.length < 300 &&
      files.every((f) => f.filename)
    ) {
      return {
        reviewWave,
        latestPushFiles: files.flatMap((f) =>
          [f.filename, f.previous_filename].filter(Boolean),
        ),
      };
    }
  } catch {
    process.stderr.write(
      'Review comparison unavailable. Skipping wave decay.\n',
    );
  }
  return { reviewWave };
}

function collectClosedThreadContext(repository, prNumber, gh = runGh) {
  if (
    !/^[\w.-]+\/[\w.-]+$/.test(repository) ||
    !Number.isSafeInteger(prNumber) ||
    prNumber < 1
  ) {
    throw new Error('Expected --github-repo OWNER/REPO and --pr NUMBER.');
  }
  const pr = String(prNumber);
  const view = (fields) =>
    JSON.parse(gh(['pr', 'view', pr, '--repo', repository, '--json', fields]));
  const metadata = view(PR_FIELDS);
  const [owner, repo] = repository.split('/');
  const threads = fetchReviewThreads({
    owner,
    repo,
    prNumber,
    runJsonCommand: (_logDir, _name, _command, args) => {
      try {
        return { ok: true, data: JSON.parse(gh(args)) };
      } catch (error) {
        return { ok: false, error: error.message };
      }
    },
  });
  if (!threads.ok) {
    throw new Error(threads.error);
  }
  const diff = collectPullDiff(gh, repository, pr, metadata.files, {
    requireComplete: true,
    expectedFileCount: metadata.changedFiles,
  });
  const nodes = getThreads(threads.data);
  const history = reviewHistory(nodes, repository, metadata.headRefOid, gh);
  const current = view('baseRefOid,headRefOid');
  if (
    current.headRefOid !== metadata.headRefOid ||
    current.baseRefOid !== metadata.baseRefOid
  ) {
    throw new Error(
      'PR base or head changed during collection. Collect context again.',
    );
  }
  return {
    ...metadata,
    ...history,
    ...diff,
    existingThreads: nodes.map((thread) =>
      describeThread(thread, metadata.author?.login),
    ),
  };
}

module.exports = { collectClosedThreadContext, describeThread };
