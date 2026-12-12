# Checkout Workflow

Creates a development branch from the verified release branch. Use [shared release branch detection](../../SKILL.md#release-branch-detection-shared).

## Pre-flight Checks

### 1. Detect release branch

Follow the shared detection and confirmation rules above.

If no release branch is found, stop:

> "No release branch found on origin. Has the App Shell been released and the branch created?"

### 2. Working tree is clean

```bash
git status --porcelain
```

If not empty, stop:

> "You have uncommitted changes. Please commit or stash them before switching branches."

### 3. Verify release branch exists on remote

Verify the selected branch exists on origin before branching. Stop if no ref matches.

```bash
git ls-remote --exit-code --heads origin "refs/heads/$RELEASE_BRANCH"
```

## Step 1: Get branch name

If the user provided a branch name as argument (e.g., `/1k-bundle-release checkout feat/new-swap`), use it directly.

If no argument, ask:

> "Enter the name for your new branch (e.g., `feat/new-swap`, `fix/swap-crash`):"

## Step 2: Fetch the latest remote release branch and checkout

```bash
git fetch origin "$RELEASE_BRANCH"
git checkout -b <branch-name> "origin/$RELEASE_BRANCH"
```

This does not branch from a local `release/*` branch. It fetches the latest remote tip first and then creates the new branch directly from `origin/$RELEASE_BRANCH`, so the new branch always starts from the latest fetched release branch.

## Step 3: Output

```
=== Branch Created ===

Base: origin/$RELEASE_BRANCH (latest)
New branch: <branch-name>

You're now on <branch-name>, based on the latest $RELEASE_BRANCH.
When ready, create a PR targeting $RELEASE_BRANCH.
```
