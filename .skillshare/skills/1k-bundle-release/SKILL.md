---
name: 1k-bundle-release
description: Bundle release workflow — checkout, prepare, pr, diff-check, audit, publish, sync.
allowed-tools: Bash, Read, Write, Edit, Grep, Glob
disable-model-invocation: true
---

# Release Branch Management

Manages the bundle release workflow: developers branch from `release/*`, PRs target `release/*` directly, and after publishing, changes sync back to `x` via rebase.

## Context

OneKey ships periodic App Shell releases (tagged `v{X.Y.Z}` on the `x` branch). After each App Shell release, a release branch (`release/v{X.Y.Z}`) is created from the tag. Develop bundle features on branches based on the intended release. Target that release in the PR. After bundle publishing, changes are synced back to `x` via rebase.

**Release branch auto-detection:** All subcommands use the shared detection logic below to determine the release branch. On a `release/v*` branch it's used directly; otherwise the latest release branch is discovered from the remote.

## Release Tools (Shared)

Before any checkout, edit or commit, resolve `RELEASE_TOOLS_DIR` to the absolute
`scripts` directory of a trusted bundle-release skill installation pinned to a
reviewed revision. A verified tool worktree fixed to that revision also works.
The directory and its resolved files must be independent of the target checkout.
Verify their provenance and keep the revision fixed through the workflow. Stop if
the installation, revision or a required helper cannot be verified. Do not use
copies from the branch being modified or from PR content.

For each subcommand, resolve the directory from the pinned installation again
before using it. Check the files needed by the subcommand before any mutations.
Verify `resolve-publish-baseline.cjs` for `publish`. Recheck the pinned revision and
required files before publication. Run the helpers with the target repository worktree as the current directory,
even after switching branches.

```bash
[[ "$RELEASE_TOOLS_DIR" = /* ]] &&
  test -f "$RELEASE_TOOLS_DIR/resolve-release-branch.sh" &&
  test -r "$RELEASE_TOOLS_DIR/resolve-release-branch.sh" &&
  test -f "$RELEASE_TOOLS_DIR/verify-release-branch.sh" &&
  test -r "$RELEASE_TOOLS_DIR/verify-release-branch.sh"
```

## Publication boundary

The bundled helpers only prepare local commits or verify existing remote refs.
A ref update requires separate authorization and a trusted host operation that
atomically enforces the destination repository, full branch ref, expected old
SHA (or absence), validated new SHA, and exact authorized set of open PRs
across all base repositories. Use an empty set for a new PR or release
preparation. Identify an authorized existing PR by base repository and number.

An API lookup followed by a Git push leaves a race even when the SHA stays
unchanged. If the host cannot enforce all conditions in the update, stop with
the local commit and report the missing guarantee. Never substitute a direct
push or retry a rejected update. After publication, independently verify the
remote ref and PR identity before continuing.

## Release Branch Detection (Shared)

Complete the [shared tool preflight](#release-tools-shared) first.

First verify the base repository (`PR_REPO`, as `owner/repo`) and select its
unique local fetch remote (`BASE_REMOTE`). Match the effective fetch URL's
GitHub host and repository, resolving any SSH alias through trusted local
configuration. Stop if identity or remote selection is ambiguous. Use the same
remote for release discovery, fetches and comparisons against the release base.

Pass the explicit release target if supplied. The shared helper otherwise uses
the current release branch or discovers the latest non-mock release on the
verified remote. Explicit and current release targets must exist on that
remote. Stop when the helper fails or returns no branch.

```bash
RELEASE_BRANCH=$(bash "$RELEASE_TOOLS_DIR/resolve-release-branch.sh" \
  "$BASE_REMOTE" "${REQUESTED_RELEASE_BRANCH:-}")
```

For an inferred target that the user has not already confirmed, ask:

> "Detected release branch: `$RELEASE_BRANCH`. Proceed? (y/n)"

If the user wants a different branch, let them specify it manually.

Keep `PR_REPO` and `BASE_REMOTE` for the rest of the workflow. Set the full
remote-tracking refs before running the selected guide:

```bash
BASE_REF="refs/remotes/$BASE_REMOTE/$RELEASE_BRANCH"
X_REF="refs/remotes/$BASE_REMOTE/x"
```

Fetch the refs the guide needs from `BASE_REMOTE`. Stop if a fetch fails,
even when a cached ref exists. Use `BASE_REF` and `X_REF` for release and
`x` comparisons, even if there are local branches with the same names.
For the full App Shell baseline in `diff-check` and `audit`, fetch the tag
from the same base repository and resolve the fetched commit immediately.
Stop if either command fails. For `publish`, use the
[publish baseline helper](references/rules/publish.md#verify-the-release-tip-before-releasesjson-commit)
after pinning the verified release tip. It fetches the tag only for a first release.

```bash
VERSION="${RELEASE_BRANCH#release/v}"
git fetch --no-tags -- "$BASE_REMOTE" "refs/tags/v$VERSION" &&
  tag_sha=$(git rev-parse --verify 'FETCH_HEAD^{commit}')
```

Verify push destinations independently. Keep the selected head repository
and push remote when the head lives in a fork.

## Quick Reference

| No. | Subcommand | When to use | Guide |
|-----|------------|-------------|-------|
| `1` | `checkout` | Start working on a bundle release feature | [checkout.md](references/rules/checkout.md) |
| `2` | `prepare` | Set BUILD_NUMBER before triggering CI | [prepare.md](references/rules/prepare.md) |
| `3` | `pr` | Create a PR from the current branch to `release/*` | [pr.md](references/rules/pr.md) |
| `4` | `diff-check` | Before publishing — quick changeset review | [diff-check.md](references/rules/diff-check.md) |
| `5` | `audit` | Before publishing — full security & supply-chain audit | [audit.md](references/rules/audit.md) |
| `6` | `publish` | Diff check passed — record release | [publish.md](references/rules/publish.md) |
| `7` | `sync` | After publishing — rebase to x | [sync.md](references/rules/sync.md) |

## Subcommand Routing

Parse the argument passed to this skill:

- **`checkout [branch-name]`** or **`1 [branch-name]`** → Read and follow [checkout.md](references/rules/checkout.md)
- **`prepare`** or **`2`** → Read and follow [prepare.md](references/rules/prepare.md)
- **`pr`** or **`3`** → Read and follow [pr.md](references/rules/pr.md)
- **`diff-check`** or **`4`** → Read and follow [diff-check.md](references/rules/diff-check.md)
- **`audit`** or **`5`** → Read and follow [audit.md](references/rules/audit.md)
- **`publish`** or **`6`** → Read and follow [publish.md](references/rules/publish.md)
- **`sync`** or **`7`** → Read and follow [sync.md](references/rules/sync.md)
- **No argument** → Show this numbered quick reference and ask the user to reply with either the subcommand name or its number

## Typical Release Flow

```
/1k-bundle-release checkout feat/my-fix   ← Branch from release/* to start work
  ... develop ...
/1k-bundle-release prepare                ← Set BUILD_NUMBER
/1k-bundle-release pr                     ← Create PR targeting release/*
  ... QA verifies, merge ...
/1k-bundle-release diff-check             ← Quick changeset review
/1k-bundle-release audit                  ← Full security audit (optional, recommended)
/1k-bundle-release publish                ← Record release in RELEASES.json (via PR)
/1k-bundle-release sync                   ← Rebase changes to x
```

These steps are designed to run in sequence, but each can also run independently.

## Key Files

| File | Location | Purpose |
|------|----------|---------|
| Version source | Auto-detected from current branch or remote `release/v*` branches | Determines release branch name |
| Release tracking | `RELEASES.json` (release branch root) | Each entry: seq, commit SHA, date, PR list, notes |

## Related Skills

- `/1k-dev-commands` — Branch naming, commit conventions
- [Commit workflow](../1k-dev-commands/references/git-workflow.md#committing-changes) — Stage and validate release changes
