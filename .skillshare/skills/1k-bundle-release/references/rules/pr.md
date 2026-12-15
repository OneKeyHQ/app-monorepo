# PR Workflow

Creates a PR from the current development branch to the verified release branch. Use [shared release branch detection](../../SKILL.md#release-branch-detection-shared).

## Pre-flight Checks

### 1. Verify the target release

Verify `PR_REPO` and `BASE_REMOTE` first, then pass the remote to shared
release detection to set `RELEASE_BRANCH`. Confirm the intended release when
the target was inferred. Check `current_branch=$(git branch --show-current)`.

If `current_branch` is empty, stop:

> "Cannot determine the current branch. Ensure you're not in detached HEAD state."

If `current_branch` is `x` or any `release/*` branch, stop:

> "You're on `$current_branch`. Switch to your feature branch before creating a PR."

### 2. Working tree is clean

```bash
git status --porcelain
```

If not empty, stop:

> "You have uncommitted changes. Please commit or stash them before creating the PR."

### 3. Fetch the verified release branch

```bash
BASE_REF="refs/remotes/$BASE_REMOTE/$RELEASE_BRANCH"
git fetch -- "$BASE_REMOTE" "refs/heads/$RELEASE_BRANCH:$BASE_REF"
```

Stop if the fetch fails.

### 4. Confirm the branch is based on the latest remote release branch

Record the full commit SHA before checking it and retain it for publishing.

```bash
expected_sha=$(git rev-parse --verify HEAD) &&
  git merge-base --is-ancestor "$BASE_REF" "$expected_sha"
```

If the check fails, warn that the current branch lacks the latest
`$BASE_REMOTE/$RELEASE_BRANCH`. Continue only if the user intentionally wants
to resolve the drift in the PR.

### 5. Check existing PRs before publishing the head branch

Independently verify `HEAD_REPO`, its unique effective `PUSH_REMOTE` and its
single effective `PUSH_URL`, including SSH aliases. Check the full
`refs/heads/$current_branch` on that repository. Stop on divergence.
Use `PUBLISH_MODE=check` if the remote branch already matches `expected_sha`. Use
`PUBLISH_MODE=push` for an unpublished or ahead branch only with authorization.

The [publish helper](../../scripts/publish-release-branch.sh) checks for an open
PR with the verified head repository and branch. In check mode it only looks
for an existing PR targeting the requested base repository and branch. In
push mode it checks every open PR associated with the exact head ref, including
other target branches and repositories. Updating an existing PR requires
separate authorization for its base repository and PR number. An additional PR,
a missing authorized PR, or an incomplete lookup stops the push.

The check uses GitHub's [Ref.associatedPullRequests](https://docs.github.com/en/graphql/reference/objects#ref)
connection, which lists PRs with the queried ref as their head. The helper
requires complete pagination and a public head repository. [Public fork networks](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/working-with-forks/about-permissions-and-visibility-of-forks)
are publicly visible. A private or internal network can hide affected PRs, so
publication stops if coverage cannot be established.

```bash
bash "$RELEASE_TOOLS_DIR/publish-release-branch.sh" \
  "$PR_REPO" "$RELEASE_BRANCH" "$HEAD_REPO" "$current_branch" "$PUSH_REMOTE" "$PUBLISH_MODE" \
  "$expected_sha" "$PUSH_URL"
```

Continue only after the helper verifies that the full remote branch ref points
to `expected_sha`.
Set `PR_HEAD` to the verified head branch, qualified as `owner:branch` for a fork.

## Step 1: Create the PR

```bash
gh pr create --repo "$PR_REPO" --base "$RELEASE_BRANCH" --head "$PR_HEAD" --fill
```

If the user wants a custom title or body, collect it first and replace `--fill` with explicit `--title` and `--body`.

## Step 2: Output

```
=== Release PR Created ===

Base: $RELEASE_BRANCH
Head: $current_branch
PR: $PR_URL

Reviewers can now validate the change directly on $RELEASE_BRANCH.
```
