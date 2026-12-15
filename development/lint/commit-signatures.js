/* cspell:words gpgsig */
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
// header offline and let GitHub verify the actual signatures in PR lint.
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

function prCommits(data, head) {
  const pages = data
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const commits = pages.flatMap((page) => page.commits);
  const shas = new Set(commits.map(({ sha }) => sha));
  if (
    !commits.length ||
    pages.some(({ total }) => total !== commits.length) ||
    shas.size !== commits.length ||
    commits.some(({ sha }) => !/^[a-f0-9]{40}$/u.test(sha)) ||
    !shas.has(head)
  ) {
    throw new Error('Incomplete PR commit comparison. Re-run lint.');
  }
  return commits.map(({ sha, verified, reason }) => ({
    sha,
    signed: verified === true,
    reason,
  }));
}

function checkSignatures(commits) {
  const failures = commits.filter(({ signed }) => !signed);
  if (failures.length) {
    throw new Error(
      [
        'Commits without a valid signature:',
        ...failures.map(
          ({ sha, reason }) =>
            `  ${sha.slice(0, 12)} (${reason || 'unverified'})`,
        ),
        'Sign every commit, including merges. Use git commit -S for new commits.',
      ].join('\n'),
    );
  }
  console.log(`Checked signatures on ${commits.length} commit(s).`);
}

function main() {
  if (process.env.GITHUB_EVENT_NAME === 'schedule') {
    console.log('No PR commits to check on scheduled runs.');
    return;
  }
  if (process.env.GITHUB_EVENT_NAME === 'pull_request') {
    const file = path.join(process.env.RUNNER_TEMP, 'commit-signatures.jsonl');
    checkSignatures(
      prCommits(
        fs.readFileSync(file, 'utf8'),
        git('rev-parse', 'HEAD^2').trim(),
      ),
    );
    return;
  }
  checkSignatures(localCommits(process.env.ONEKEY_SIGNATURE_BASE));
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
