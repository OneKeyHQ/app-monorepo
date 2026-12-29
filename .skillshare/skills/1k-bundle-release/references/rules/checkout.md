# Checkout Workflow

Creates a development branch from the verified release branch. Use [shared release branch detection](../../SKILL.md#release-branch-detection-shared).

## Pre-flight Checks

### 1. Detect release branch

Verify `BASE_REMOTE` and pass it to the shared detection and confirmation rules above.

If no release branch is found, stop:

> "No release branch found on the verified base remote. Has the App Shell been released and the branch created?"

### 2. Working tree is clean

```bash
git status --porcelain
```

If not empty, stop:

> "You have uncommitted changes. Please commit or stash them before switching branches."

## Step 1: Get branch name

If the user provided a branch name as argument (e.g., `/1k-bundle-release checkout feat/new-swap`), use it directly.

If no argument, ask:

> "Enter the name for your new branch (e.g., `feat/new-swap`, `fix/swap-crash`):"

## Step 2: Fetch the latest remote release branch and checkout

```bash
BASE_REF="refs/remotes/$BASE_REMOTE/$RELEASE_BRANCH"
git fetch -- "$BASE_REMOTE" "refs/heads/$RELEASE_BRANCH:$BASE_REF" &&
  git checkout -b <branch-name> "$BASE_REF"
```

Start the feature branch from the freshly fetched release tip. Stop if the
fetch fails.

## Step 3: Output

```
=== Branch Created ===

Base: $BASE_REMOTE/$RELEASE_BRANCH (latest)
New branch: <branch-name>

You're now on <branch-name>, based on the latest $RELEASE_BRANCH.
When ready, create a PR targeting $RELEASE_BRANCH.
```

Continue to resolve release helpers from the
[shared pinned tool installation](../../SKILL.md#release-tools-shared) after
checkout. Older release branches can lack the helper files entirely.
