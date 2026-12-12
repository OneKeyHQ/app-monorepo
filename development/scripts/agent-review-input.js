'use strict';

const { execFileSync } = require('node:child_process');

const {
  fetchReviewThreads,
  getThreads,
  projectComment,
  threadComments,
} = require('./agent-github-review');
const { COMMENT_MARKER, parseArchBriefComment } = require('./pr-arch-brief');

const repo = 'OneKeyHQ/app-monorepo';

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
    ) {
      // Even authenticated briefs can quote discussion in ledger and gate notes.
      return {
        schema: brief.schema,
        prNumber: brief.prNumber,
        headSha: brief.headSha,
        baseSha: brief.baseSha,
        items: (brief.items || []).map(
          ({ ruleId, status, owner, severity, files }) => ({
            ruleId,
            status,
            owner,
            severity,
            files,
          }),
        ),
      };
    }
  }
  return null;
}

const failures = {
  number: 'Invalid PR number. Use a positive integer.',
  changed: 'PR changed during review. Refresh both refs and retry.',
  incomplete: 'Incomplete review threads. Retry the read before making edits.',
  access:
    'GitHub read failed. Check gh authentication, access and connectivity.',
};

function github(...args) {
  return JSON.parse(
    execFileSync('gh', ['api', ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 20 * 1024 * 1024,
      timeout: 60_000,
    }),
  );
}

function collectReviewInput(number, includeResolved, api = github) {
  if (!Number.isSafeInteger(number) || number < 1)
    throw new Error(failures.number);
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
      return { ok: true, data: api(...args.slice(1)) };
    },
  });
  if (!result.ok) throw new Error(failures.incomplete);
  const latest = api(pull);
  if (
    pr.number !== number ||
    pr.head.sha !== latest.head.sha ||
    pr.base.sha !== latest.base.sha
  )
    throw new Error(failures.changed);
  return {
    head: pr.head.sha,
    base: pr.base.sha,
    brief: currentBrief(issues, pr),
    comments: issues.map(projectComment),
    reviews: reviews.map(projectComment),
    threads: getThreads(result.data)
      .filter((thread) => includeResolved || !thread.isResolved)
      .map((thread) => ({
        id: thread.id,
        path: thread.path,
        line: thread.line,
        startLine: thread.startLine,
        diffSide: thread.diffSide,
        isResolved: thread.isResolved,
        isOutdated: thread.isOutdated,
        comments: threadComments(thread).map(projectComment),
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
  } catch (error) {
    const safe = Object.values(failures).includes(error.message)
      ? error.message
      : failures.access;
    process.stderr.write(`${safe}\n`);
    process.exitCode = 1;
  }
}

module.exports = { collectReviewInput };
