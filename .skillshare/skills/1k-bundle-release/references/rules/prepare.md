# Prepare Workflow

Prepares the release branch for bundle CI by writing `BUILD_NUMBER` to `.env.version`, then creates a local commit after user confirmation.

## Pre-flight Checks

### 1. Detect release branch

Use [shared release branch detection](../../SKILL.md#release-branch-detection-shared)
and retain `PR_REPO`, `BASE_REMOTE`, `BASE_REF` and `X_REF`.

### 2. Pin the verified release baseline

Check the pinned release tools first, including `prepare-release-branch.sh`.
Fetch the release branch and record its full commit SHA as `BASE_SHA`.

```bash
test -f "$RELEASE_TOOLS_DIR/prepare-release-branch.sh" &&
  test -r "$RELEASE_TOOLS_DIR/prepare-release-branch.sh" &&
  git fetch -- "$BASE_REMOTE" "refs/heads/$RELEASE_BRANCH:$BASE_REF" &&
  BASE_SHA=$(git rev-parse --verify "$BASE_REF^{commit}") &&
  bash "$RELEASE_TOOLS_DIR/prepare-release-branch.sh" check "$RELEASE_BRANCH" "$BASE_SHA"
```

Stop if the worktree or index is dirty, HEAD is detached, the local branch name
differs from `RELEASE_BRANCH`, or its tip differs from `BASE_SHA` in either
direction. This command never switches branches or edits a file. If the owner
declines switching, stop. After a separate authorized checkout or safe
fast-forward, restart this preflight and pin the newly fetched SHA.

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

Record the Git blob SHA of the edited file using
`APPROVED_BLOB=$(git hash-object --path=.env.version -- .env.version)`.
Show the corresponding diff and target branch, verify the blob still matches,
then wait for user confirmation:

```
=== Prepare Bundle Release ===

Branch: $RELEASE_BRANCH
BUILD_NUMBER: 2026031801

Diff:
  (git diff .env.version output)

Create the local release commit on $RELEASE_BRANCH? (y/n)
```

Do NOT proceed without explicit user confirmation.

## Step 4: Commit locally

The pinned helper verifies the exact approved build-number change and the
commit's sole parent and tree. Stop on any failure.

```bash
validated_sha=$(bash "$RELEASE_TOOLS_DIR/prepare-release-branch.sh" commit "$RELEASE_BRANCH" \
  "$BASE_SHA" "$BUILD_NUMBER" "$APPROVED_BLOB")
```

Report the local SHA. For an authorized release branch update follow the
[publication boundary](../../SKILL.md#publication-boundary) with `BASE_SHA`
as the expected tip. Only trigger bundle CI after verifying the remote release
branch points to `validated_sha` and the user authorized that action.
