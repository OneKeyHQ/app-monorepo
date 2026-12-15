#!/usr/bin/env node
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

const fullSha = /^[0-9a-f]{40}$/;

function git(...args) {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    assert.fail(`Git ${args[0]} failed while verifying the release baseline.`);
  }
}

function releaseBaseline(tip, remote, branch) {
  if (
    !fullSha.test(tip) ||
    !branch?.startsWith('release/v') ||
    branch === 'release/v'
  ) {
    assert.fail('Expected the pinned release commit and release branch.');
  }
  git('check-ref-format', `refs/heads/${branch}`);
  if (git('rev-parse', '--verify', `${tip}^{commit}`) !== tip) {
    assert.fail('The pinned release tip must be a commit.');
  }

  const entry = git('ls-tree', tip, '--', 'RELEASES.json');
  let latest;
  if (entry) {
    if (!/^100(?:644|755) blob [0-9a-f]{40}\tRELEASES\.json$/.test(entry)) {
      assert.fail('The release record must be a regular file.');
    }
    const records = JSON.parse(git('show', `${tip}:RELEASES.json`));
    if (!Array.isArray(records)) assert.fail('Invalid release records.');
    const seen = new Set();
    for (const record of records) {
      if (
        !Number.isSafeInteger(record?.seq) ||
        record.seq < 1 ||
        record.seq === Number.MAX_SAFE_INTEGER ||
        seen.has(record.seq) ||
        typeof record.commit !== 'string' ||
        !fullSha.test(record.commit)
      ) {
        assert.fail('Invalid or duplicate release record.');
      }
      seen.add(record.seq);
      if (!latest || record.seq > latest.seq) latest = record;
    }
  }

  let base;
  if (latest) {
    const ref = `${latest.commit}^{commit}`;
    try {
      base = git('rev-parse', '--verify', ref);
    } catch {
      // A release-only checkout can lack the recorded build branch.
      git('fetch', '--no-tags', '--', remote, latest.commit);
      base = git('rev-parse', '--verify', ref);
    }
    if (base !== latest.commit)
      assert.fail('The recorded baseline must be a commit.');
  } else {
    const version = branch.slice('release/v'.length);
    git('fetch', '--no-tags', '--', remote, `refs/tags/v${version}`);
    base = git('rev-parse', '--verify', 'FETCH_HEAD^{commit}');
  }
  if (!fullSha.test(base)) assert.fail('Invalid baseline commit.');
  const fork = git('merge-base', base, tip);
  if (fork !== base) {
    // Historical bundles were also published from release/vX.Y.Z-<fork SHA>.
    const cut = `refs/heads/${branch}-${fork.slice(0, 7)}`;
    if (
      !latest ||
      fork === tip ||
      git('ls-remote', '--exit-code', '--refs', '--', remote, cut) !==
        `${base}\t${cut}`
    ) {
      assert.fail(
        'The baseline is not a verified release or cut-branch commit.',
      );
    }
  }
  process.stdout.write(`${base} ${latest ? latest.seq + 1 : 1}\n`);
}

try {
  releaseBaseline(...process.argv.slice(2));
} catch (error) {
  const reason =
    error instanceof SyntaxError
      ? 'Invalid JSON in the pinned release records.'
      : error.message;
  process.stderr.write(`Cannot verify the release baseline. ${reason}\n`);
  process.exitCode = 1;
}
