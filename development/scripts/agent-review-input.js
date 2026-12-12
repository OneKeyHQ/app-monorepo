'use strict';

const { execFileSync } = require('node:child_process');

const {
  fetchReviewThreads,
  getThreads,
  threadComments,
} = require('./agent-github-review');
const { COMMENT_MARKER, parseArchBriefComment } = require('./pr-arch-brief');

const repo = 'OneKeyHQ/app-monorepo';

function projectComment(comment) {
  const author = comment.author ?? comment.user;
  const association = comment.authorAssociation ?? comment.author_association;
  const include =
    (author?.__typename ?? author?.type) === 'User' &&
    ['MEMBER', 'OWNER'].includes(association);
  return {
    id: comment.databaseId ?? comment.id,
    login: author?.login,
    association,
    body: include ? comment.body : null,
  };
}

function currentBrief(comments, pr) {
  for (const comment of comments) {
    const trusted =
      comment.user?.type === 'Bot' &&
      comment.user.login === 'github-actions[bot]' &&
      comment.body?.startsWith(COMMENT_MARKER);
    const brief = trusted && parseArchBriefComment(comment.body);
    if (
      brief &&
      brief.prNumber === pr.number &&
      brief.headSha === pr.head.sha &&
      brief.baseSha === pr.base.sha
    )
      return brief;
  }
  return null;
}

function github(...args) {
  return JSON.parse(
    execFileSync('gh', ['api', ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 20 * 1024 * 1024,
    }),
  );
}

function collectReviewInput(number, includeResolved, api = github) {
  if (!Number.isSafeInteger(number) || number < 1)
    throw new Error('Invalid PR number');
  const pull = `repos/${repo}/pulls/${number}`;
  const pr = api(pull);
  const pages = (endpoint) => api('--paginate', '--slurp', endpoint).flat();
  const issues = pages(`repos/${repo}/issues/${number}/comments`);
  const reviews = pages(`${pull}/reviews`);
  const result = fetchReviewThreads({
    owner: 'OneKeyHQ',
    repo: 'app-monorepo',
    prNumber: number,
    runJsonCommand: (_dir, _name, _cmd, args) => {
      const data = api(...args.slice(1));
      return { ok: !data.errors?.length, data };
    },
  });
  if (!result.ok) throw new Error('Incomplete review threads');
  const latest = api(pull);
  if (
    pr.number !== number ||
    pr.head.sha !== latest.head.sha ||
    pr.base.sha !== latest.base.sha
  )
    throw new Error('PR changed during review');
  return {
    head: pr.head.sha,
    base: pr.base.sha,
    brief: currentBrief(issues, pr),
    comments: issues.map(projectComment),
    reviews: reviews.map(projectComment),
    threads: getThreads(result.data)
      .filter((thread) => includeResolved || !thread.isResolved)
      .map(({ id, path, line, isResolved, isOutdated, comments }) => ({
        id,
        path,
        line,
        isResolved,
        isOutdated,
        comments: threadComments({ comments }).map(projectComment),
      })),
  };
}

if (require.main === module) {
  try {
    const input = collectReviewInput(
      Number(process.argv[2]),
      process.argv[3] === '--all',
    );
    process.stdout.write(JSON.stringify(input, null, 2));
  } catch {
    // Never relay raw GitHub responses to the model on errors.
    process.stderr.write(
      'Review read incomplete. Check PR number, access and current SHAs.\n',
    );
    process.exitCode = 1;
  }
}

module.exports = { collectReviewInput };
