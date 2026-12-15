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
    base = git('rev-parse', '--verify', `${latest.commit}^{commit}`);
    if (base !== latest.commit)
      assert.fail('The recorded baseline must be a commit.');
  } else {
    const version = branch.slice('release/v'.length);
    git('fetch', '--no-tags', '--', remote, `refs/tags/v${version}`);
    base = git('rev-parse', '--verify', 'FETCH_HEAD^{commit}');
  }
  if (!fullSha.test(base)) assert.fail('Invalid baseline commit.');
  git('merge-base', '--is-ancestor', base, tip);
  console.log(`${base} ${latest ? latest.seq + 1 : 1}`);
}

try {
  releaseBaseline(...process.argv.slice(2));
} catch (error) {
  const reason =
    error instanceof SyntaxError
      ? 'Invalid JSON in the pinned release records.'
      : error.message;
  console.error(`Cannot verify the release baseline. ${reason}`);
  process.exitCode = 1;
}
