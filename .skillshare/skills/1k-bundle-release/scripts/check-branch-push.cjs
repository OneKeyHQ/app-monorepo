#!/usr/bin/env node
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');

const query = `
  query($owner: String!, $name: String!, $ref: String!, $cursor: String) {
    repository(owner: $owner, name: $name) {
      nameWithOwner
      visibility
      ref(qualifiedName: $ref) {
        prefix
        name
        target { oid }
        associatedPullRequests(first: 100, after: $cursor, states: [OPEN]) {
          totalCount
          pageInfo { hasNextPage endCursor }
          nodes {
            number
            state
            repository { nameWithOwner }
            baseRefName
            headRepository { nameWithOwner }
            headRefName
          }
        }
      }
    }
  }
`;

const repositoryName = /^[\w.-]+\/[\w.-]+$/;

function requireEvidence(
  condition,
  message = 'Incomplete head ref PR lookup.',
) {
  assert.ok(condition, message);
}

function verifyPush(
  headRepo,
  ref,
  pushUrl,
  baseRepo,
  allowedUrl = '',
  allowedBase = '',
) {
  requireEvidence(
    repositoryName.test(headRepo) && repositoryName.test(baseRepo),
  );
  requireEvidence(ref.startsWith('refs/heads/'));
  const branch = ref.slice('refs/heads/'.length);
  const [owner, name] = headRepo.split('/');
  const allowed = allowedUrl.match(
    /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/([1-9]\d*)$/i,
  );
  requireEvidence(
    !allowedUrl || allowed?.[1].toLowerCase() === baseRepo.toLowerCase(),
    'Expected authorization for a PR in the verified base repository.',
  );

  // Ref.associatedPullRequests is keyed by the head ref across base repositories.
  // Public fork networks are publicly visible. A private/internal network can
  // conceal sibling PRs, even in a successful authenticated API response.
  const seen = new Set();
  const cursors = new Set();
  let match = false;
  let count;
  let tip;
  let cursor;
  do {
    const args = [
      'api',
      'graphql',
      '--hostname',
      'github.com',
      '-f',
      `query=${query}`,
      '-f',
      `owner=${owner}`,
      '-f',
      `name=${name}`,
      '-f',
      `ref=${ref}`,
    ];
    if (cursor) args.push('-f', `cursor=${cursor}`);
    let response;
    try {
      response = JSON.parse(
        execFileSync('gh', args, {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        }),
      );
    } catch {
      assert.fail('Could not query open PRs for the verified head ref.');
    }
    const repo = response?.data?.repository;
    requireEvidence(
      !response?.errors &&
        repo?.nameWithOwner?.toLowerCase() === headRepo.toLowerCase(),
    );
    requireEvidence(
      repo.visibility === 'PUBLIC',
      'Complete PR visibility is required for pushes. The head repository must be in a public fork network.',
    );
    const remoteRef = repo.ref;
    if (remoteRef === null && !cursor && !allowed) {
      // A new branch has no Ref node. Confirm absence independently against
      // the verified push destination before treating the association as empty.
      const remote = spawnSync(
        'git',
        ['ls-remote', '--exit-code', '--refs', '--', pushUrl, ref],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
      requireEvidence(remote.status === 2 && remote.stdout === '');
      return;
    }
    requireEvidence(
      remoteRef?.prefix === 'refs/heads/' && remoteRef.name === branch,
    );
    requireEvidence(/^[0-9a-f]{40}$/.test(remoteRef.target?.oid ?? ''));
    tip ??= remoteRef.target.oid;
    const prs = remoteRef.associatedPullRequests;
    requireEvidence(
      tip === remoteRef.target.oid &&
        Number.isSafeInteger(prs?.totalCount) &&
        prs.totalCount >= 0 &&
        Array.isArray(prs.nodes) &&
        typeof prs.pageInfo?.hasNextPage === 'boolean',
    );
    count ??= prs.totalCount;
    requireEvidence(count === prs.totalCount);
    for (const pr of prs.nodes) {
      const base = pr?.repository?.nameWithOwner;
      const head = pr?.headRepository?.nameWithOwner;
      requireEvidence(
        typeof base === 'string' &&
          repositoryName.test(base) &&
          typeof head === 'string' &&
          repositoryName.test(head) &&
          Number.isSafeInteger(pr.number) &&
          pr.number > 0 &&
          pr.state === 'OPEN' &&
          typeof pr.baseRefName === 'string' &&
          pr.baseRefName &&
          typeof pr.headRefName === 'string' &&
          pr.headRefName,
      );
      const identity = `${base.toLowerCase()}/pull/${pr.number}`;
      requireEvidence(!seen.has(identity));
      seen.add(identity);
      if (
        head.toLowerCase() === headRepo.toLowerCase() &&
        pr.headRefName === branch
      ) {
        requireEvidence(
          allowed &&
            base.toLowerCase() === baseRepo.toLowerCase() &&
            String(pr.number) === allowed[2] &&
            (!allowedBase || pr.baseRefName === allowedBase),
          `Existing PR requires separate update authorization: https://github.com/${base}/pull/${pr.number}`,
        );
        match = true;
      }
    }
    requireEvidence(seen.size <= count);
    cursor = prs.pageInfo.hasNextPage ? prs.pageInfo.endCursor : null;
    if (prs.pageInfo.hasNextPage) {
      requireEvidence(
        typeof cursor === 'string' &&
          cursor &&
          !cursors.has(cursor) &&
          prs.nodes.length > 0 &&
          seen.size < count,
      );
      cursors.add(cursor);
    }
  } while (cursor);
  requireEvidence(seen.size === count);
  requireEvidence(
    !allowed || match,
    'The authorized PR was missing from the head ref lookup.',
  );
}

try {
  verifyPush(...process.argv.slice(2));
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
