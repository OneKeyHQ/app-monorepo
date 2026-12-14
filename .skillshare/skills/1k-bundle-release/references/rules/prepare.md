# Prepare Workflow

Prepares the release branch for bundle CI by writing `BUILD_NUMBER` to `.env.version`, then commits and pushes after user confirmation.

## Pre-flight Checks

### 1. Detect release branch

Use [shared release branch detection](../../SKILL.md#release-branch-detection-shared)
and retain `PR_REPO`, `BASE_REMOTE`, `BASE_REF` and `X_REF`.

### 2. Working tree clean

```bash
git status --porcelain
```

Must be empty. If not, tell the user to commit or stash first.

### 3. Fetch and compare the verified release

```bash
git fetch -- "$BASE_REMOTE" "refs/heads/$RELEASE_BRANCH:$BASE_REF"
```

Stop if the fetch fails. If the current branch is different, offer to switch
to `RELEASE_BRANCH`. After confirmation, switch to the local release branch if
it exists, or create it from `BASE_REF` with
`git switch -c "$RELEASE_BRANCH" "$BASE_REF"`.

```bash
git log --oneline "HEAD..$BASE_REF"
```

If the verified release ref has new commits, warn the user and update from
that ref before preparing the release.

## Step 1: Get BUILD_NUMBER from user

Ask the user for the `BUILD_NUMBER` value (the native App Shell build number this bundle targets).

Validate:
- Non-empty, digits only
- Format: `YYYYMMDD##` (e.g., `2026031801`)

If invalid, explain the expected format and ask again.

## Step 2: Write to .env.version

Read `.env.version`. Append `BUILD_NUMBER=<value>` before the trailing comment line. If `BUILD_NUMBER=` already exists, replace it.

Before:
```
# VERSION: https://semver.org/

VERSION=6.1.0

# Will auto add BUILD_NUMBER and BUNDLE_VERSION variable at CI job. Must give an empty line at end of this file.
```

After:
```
# VERSION: https://semver.org/

VERSION=6.1.0

BUILD_NUMBER=2026031801

# Will auto add BUILD_NUMBER and BUNDLE_VERSION variable at CI job. Must give an empty line at end of this file.
```

## Step 3: Show diff and confirm

Show the diff and target branch, then wait for user confirmation:

```
=== Prepare Bundle Release ===

Branch: $RELEASE_BRANCH
BUILD_NUMBER: 2026031801

Diff:
  (git diff .env.version output)

Proceed with commit and push to $PR_REPO on $RELEASE_BRANCH? (y/n)
```

Do NOT proceed without explicit user confirmation.

## Step 4: Commit and push

Verify that the effective push remote `RELEASE_PUSH_REMOTE` points to the
release repository `PR_REPO` before pushing the authorized release branch.

```bash
git add .env.version
git commit -m "chore: set BUILD_NUMBER=$BUILD_NUMBER for bundle release"
git push -- "$RELEASE_PUSH_REMOTE" "HEAD:refs/heads/$RELEASE_BRANCH"
```

## Step 5: Output

```
=== Bundle Release Prepared ===

Branch: $RELEASE_BRANCH
BUILD_NUMBER: 2026031801
Commit: abc1234

.env.version updated and pushed.
Next step: trigger release-app-bundles workflow via workflow_dispatch on this branch.
```
