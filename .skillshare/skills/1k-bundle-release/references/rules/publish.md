# Publish Workflow

Finalizes a release by recording it in `RELEASES.json` and committing the tracking file. This creates the audit trail and provides the commit SHA for triggering CI.

## Pre-flight Checks

### 1. Detect release branch

Use [shared release branch detection](../../SKILL.md#release-branch-detection-shared)
and retain `PR_REPO`, `BASE_REMOTE`, `BASE_REF` and `X_REF`.

### 2. Working tree clean

```bash
git status --porcelain
```

Only `RELEASES.json` may have changes (or nothing — both are fine).

## Step 1: Collect Release Information

### Verify the release tip (before RELEASES.json commit)

Fetch the verified release ref and stop on failure.

```bash
git fetch -- "$BASE_REMOTE" "refs/heads/$RELEASE_BRANCH:$BASE_REF" &&
  commit_sha=$(git rev-parse --verify "$BASE_REF^{commit}") &&
  release_baseline=$(node "$RELEASE_TOOLS_DIR/resolve-publish-baseline.cjs" \
    "$commit_sha" "$BASE_REMOTE" "$RELEASE_BRANCH") &&
  read -r base_sha seq <<< "$release_baseline"
```

The helper reads `RELEASES.json` at the pinned commit and selects the commit
from the highest sequence number. The baseline must be in the pinned tip's
history, except for a recorded build from a release cut branch. For that case,
the verified remote's `release/vX.Y.Z-<first seven digits of the merge base>`
must still point to the exact recorded commit. Keep that commit as the diff
baseline. Only a missing record file or a valid empty array uses the
App Shell tag, fetched from `BASE_REMOTE` and resolved immediately from
`FETCH_HEAD`. Stop if the branch fetch, record validation or baseline
verification fails. Cached tags cannot replace the verified remote tag.

If the current branch is different, offer to switch to `RELEASE_BRANCH`. After
confirmation, switch to the local release branch if it exists, or create it
from `BASE_REF` with `git switch -c "$RELEASE_BRANCH" "$BASE_REF"`. Stop if the
local branch tip differs from the verified ref. Update the local branch from
that ref before recording a release.

```bash
test "$(git rev-parse --verify HEAD)" = "$commit_sha" &&
  short_sha=$(git rev-parse --short "$commit_sha")
```

This is the last code-change commit. It becomes the `commit` field in RELEASES.json and the baseline for the next diff-check.

### Included PRs

Compare patches against the verified baseline. A cut branch can contain the
same fixes under different commit IDs.

```bash
git log --cherry-pick --right-only --no-merges --oneline "$base_sha...$commit_sha"
git log --right-only --merges --oneline "$base_sha...$commit_sha"
```

Collect PR numbers from the first list. For merge PRs, include the merge number
only when its changes contribute a remaining patch or a new conflict resolution.
Check the net diff and prior `RELEASES.json` entries for squashes and reverts.
Deduplicate the included PRs and use that list for release notes.

### Sequence number

Use the sequence from the baseline helper. It increments the highest recorded
sequence or starts at 1 for a first release.

### Release notes

Ask the user:

> "Please provide release notes, or press Enter to auto-generate from PR titles:"

If the user skips, auto-generate by joining PR titles:

```
Fix swap page crash (#1234), Add token search (#1256)
```

## Step 2: Update RELEASES.json

Use the records from the pinned release tip (or initialize `[]` for the first
release). Verify that any working copy edits preserve the existing entries and
agree with the pinned baseline, tip and sequence before recording the new entry:

```json
{
  "seq": 3,
  "commit": "abc1234def5678...",
  "date": "2026-03-15T10:30:00Z",
  "prs": ["#1234", "#1256", "#1260"],
  "notes": "Fix swap page crash, add token search, fix discovery banner width"
}
```

Field details:
- **seq**: auto-incremented
- **commit**: full SHA of the last code commit (before this RELEASES.json update)
- **date**: ISO 8601 UTC, current time
- **prs**: array of PR number strings with `#` prefix
- **notes**: user-provided or auto-generated

Write the updated JSON with 2-space indentation.

## Step 3: Create branch, commit, and open PR

Never push directly to the release branch. Create a PR instead.

### Create a branch and commit

Verify the authorized `HEAD_REPO`, `PUSH_REMOTE` and its single effective
`PUSH_URL` independently. Use the [shared publishing checks](pr.md#5-check-existing-prs-before-publishing-the-head-branch)
before continuing. Stop on failure. Set `PR_HEAD` to the release record branch,
qualified as `owner:branch` for a fork.

```bash
release_branch_name="chore/release-${seq}"
git checkout -b "$release_branch_name"
git add RELEASES.json
git commit -m "chore: release #$seq" &&
  expected_sha=$(git rev-parse --verify HEAD)
```

### Create PR targeting the release branch

Review the release record at `expected_sha`. Stop if publication or the remote
SHA verification fails.

```bash
bash "$RELEASE_TOOLS_DIR/verify-release-branch.sh" \
  "$PR_REPO" "$RELEASE_BRANCH" "$HEAD_REPO" "$release_branch_name" "$PUSH_REMOTE" \
  "$expected_sha" "$PUSH_URL" &&
  gh pr create \
  --repo "$PR_REPO" \
  --base "$RELEASE_BRANCH" \
  --head "$PR_HEAD" \
  --title "chore: release #$seq" \
  --body "$(cat <<'EOF'
## Summary
- Record release #$seq in RELEASES.json
- Commit: $short_sha
- PRs included: $pr_list

## Release Notes
$notes
EOF
)"
```

After PR is created, switch back to the release branch:

```bash
git checkout "$RELEASE_BRANCH"
```

After the PR is merged, the release is finalized.

## Step 4: Output

```
=== Release #$seq PR Created ===

📦 Commit: $short_sha ($RELEASE_BRANCH)
📋 PRs: #1234, #1256, #1260
📝 Notes: $notes
🔗 PR: $pr_url

Merge the PR, then trigger CI build via workflow_dispatch on branch: $RELEASE_BRANCH

Next step: /1k-bundle-release sync (sync changes to x)
```

The `commit` SHA in RELEASES.json refers to a release-branch commit. Use the
verified release ref when comparing against it after sync.
