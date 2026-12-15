/* cspell:words basehead gpgsig */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function git(...args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

// Local keyrings usually lack other contributors' keys. Check for a signature
// header offline and let GitHub verify the actual signatures for PR checks.
function localCommits(base = 'origin/x') {
  const baseSha = git(
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${base}^{commit}`,
  ).trim();
  const shallowFile = git('rev-parse', '--git-path', 'shallow').trim();
  const boundaries = new Set(
    fs.existsSync(shallowFile)
      ? fs.readFileSync(shallowFile, 'utf8').split('\n')
      : [],
  );
  return git('rev-list', '--header', `${baseSha}..HEAD`)
    .split('\0')
    .filter(Boolean)
    .map((record) => {
      const [headers] = record.split('\n\n', 1);
      const [sha] = headers.split('\n', 1);
      if (boundaries.has(sha)) {
        throw new Error(
          'Incomplete commit history. Fetch more history before checking signatures.',
        );
      }
      return {
        sha,
        signed: /^gpgsig(?:-sha256)? -----BEGIN /mu.test(headers),
        reason: 'unsigned',
      };
    });
}

function isCommitSha(sha) {
  return typeof sha === 'string' && /^[a-f0-9]{40}$/u.test(sha);
}

function comparisonError(detail) {
  return new Error(`Incomplete PR commit comparison. ${detail}`);
}

function readComparisonFile(file) {
  let data;
  try {
    data = fs.readFileSync(file, 'utf8').trim();
  } catch {
    throw comparisonError('Could not read the comparison file.');
  }
  if (!data) {
    throw comparisonError('The comparison file is empty.');
  }
  return data.split('\n').map((line, index) => {
    try {
      return JSON.parse(line);
    } catch {
      throw comparisonError(`Invalid JSON on page ${index + 1}.`);
    }
  });
}

function prCommits(pages, head) {
  if (!isCommitSha(head)) {
    throw comparisonError('Expected head SHA is missing or invalid.');
  }
  if (!pages.length) {
    throw comparisonError('No comparison pages were returned.');
  }

  const expected = pages[0]?.total;
  const commits = pages.flatMap((page, index) => {
    const number = index + 1;
    if (!Number.isSafeInteger(page?.total) || page.total < 0) {
      throw comparisonError(`Page ${number} has an invalid total.`);
    }
    if (page.total !== expected) {
      throw comparisonError(
        `Page ${number} declares ${page.total} commit(s). Page 1 declares ${expected}.`,
      );
    }
    if (!Array.isArray(page.commits)) {
      throw comparisonError(`Page ${number} has an invalid commit list.`);
    }
    return page.commits;
  });
  if (commits.length !== expected) {
    throw comparisonError(
      `Expected ${expected} commit(s), received ${commits.length}.`,
    );
  }
  if (!commits.length) {
    throw comparisonError('The comparison returned no commits.');
  }

  const shas = new Set();
  for (const [index, commit] of commits.entries()) {
    const sha = commit?.sha;
    if (!isCommitSha(sha)) {
      throw comparisonError(`Commit ${index + 1} has an invalid SHA.`);
    }
    if (shas.has(sha)) {
      throw comparisonError(`Duplicate commit SHA ${sha.slice(0, 12)}.`);
    }
    shas.add(sha);
  }
  if (!shas.has(head)) {
    throw comparisonError(`Expected head ${head.slice(0, 12)} is missing.`);
  }
  return commits.map(({ sha, verified, reason }) => ({
    sha,
    signed: verified === true,
    reason,
  }));
}

// Only GitHub's documented reason codes can appear in the log.
const verificationReasons = new Set([
  'bad_email',
  'expired_key',
  'gpgverify_error',
  'gpgverify_unavailable',
  'invalid',
  'malformed_signature',
  'no_user',
  'not_signing_key',
  'unknown_key',
  'unknown_signature_type',
  'unsigned',
  'unverified_email',
  'valid',
]);

function checkSignatures(commits) {
  const failures = commits.filter(({ signed }) => !signed);
  if (failures.length) {
    throw new Error(
      [
        'Commits without a valid signature:',
        ...failures.map(
          ({ sha, reason }) =>
            `  ${sha.slice(0, 12)} (${verificationReasons.has(reason) ? reason : 'unverified'})`,
        ),
        'Sign every commit, including merges. Use git commit -S for new commits.',
      ].join('\n'),
    );
  }
  console.log(`Checked signatures on ${commits.length} commit(s).`);
}

async function checkPullRequest(github, context) {
  const pr = context.payload?.pull_request;
  const base = pr?.base?.sha;
  const head = pr?.head?.sha;
  if (!isCommitSha(base) || !isCommitSha(head)) {
    throw comparisonError('Event base or head SHA is missing or invalid.');
  }

  const pages = [];
  try {
    // SHA-pinned comparison includes merges and keeps the range fixed across pages.
    for await (const { data } of github.paginate.iterator(
      github.rest.repos.compareCommitsWithBasehead,
      { ...context.repo, basehead: `${base}...${head}`, per_page: 100 },
    )) {
      pages.push({
        total: data?.total_commits,
        commits: Array.isArray(data?.commits)
          ? data.commits.map((commit) => ({
              sha: commit?.sha,
              verified: commit?.commit?.verification?.verified,
              reason: commit?.commit?.verification?.reason,
            }))
          : undefined,
      });
    }
  } catch {
    throw comparisonError(
      `Could not read Compare API page ${pages.length + 1}.`,
    );
  }
  checkSignatures(prCommits(pages, head));
}

function main() {
  if (process.env.GITHUB_EVENT_NAME === 'schedule') {
    console.log('No PR commits to check on scheduled runs.');
    return;
  }
  if (process.env.GITHUB_EVENT_NAME === 'pull_request') {
    const file = path.join(process.env.RUNNER_TEMP, 'commit-signatures.jsonl');
    checkSignatures(
      prCommits(readComparisonFile(file), git('rev-parse', 'HEAD^2').trim()),
    );
    return;
  }
  checkSignatures(localCommits(process.env.ONEKEY_SIGNATURE_BASE));
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { checkPullRequest };
