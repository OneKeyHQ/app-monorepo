'use strict';

const { execFileSync } = require('node:child_process');

const {
  fetchReviewThreads,
  getThreads,
  threadComments,
} = require('./agent-github-review');

const REPOSITORY_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const PR_FIELDS = 'number,title,body,baseRefOid,headRefOid,author,labels,files';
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

function collectClosedThreadContext(repository, prNumber) {
  if (
    !/^[\w.-]+\/[\w.-]+$/.test(repository) ||
    !Number.isSafeInteger(prNumber) ||
    prNumber < 1
  ) {
    throw new Error('Expected --github-repo OWNER/REPO and --pr NUMBER.');
  }
  const gh = (args) =>
    execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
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
  const diffText = gh(['pr', 'diff', pr, '--repo', repository]);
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
    diffText,
    existingThreads: getThreads(threads.data).map((thread) =>
      describeThread(thread, metadata.author?.login),
    ),
  };
}

module.exports = { collectClosedThreadContext, describeThread };
