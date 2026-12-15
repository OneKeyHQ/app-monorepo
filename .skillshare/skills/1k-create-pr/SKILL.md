---
name: 1k-create-pr
description: Create a OneKey app-monorepo pull request from reviewed changes or an existing feature branch.
disable-model-invocation: true
---

# Create OneKey App PR

Automates the complete PR creation workflow for OneKey app-monorepo changes.

## Workflow

Creating a PR ends at returning its URL. Updating the branch, enabling auto-merge
and merging each require explicit authorization for that action and PR. Do not
infer those permissions from a request to publish a branch or open a PR.

### 1. Inspect the branch

Complete the [shared release tool preflight](../1k-bundle-release/SKILL.md#release-tools-shared)
before switching branches, editing or committing. Keep the target Git worktree as
the current directory when invoking the pinned helpers.

Check `git status --short --branch`, the index, unstaged changes and untracked
files. Preserve unrelated work and follow the snapshot rules in the
[commit workflow](../1k-dev-commands/references/git-workflow.md#committing-changes).

### 2. Determine the base

Verify the intended base repository (`PR_REPO` as `owner/repo`) and its unique
fetch remote (`BASE_REMOTE`) by matching the effective fetch URL's host and
repository. Verify SSH aliases through trusted configuration. Use the requested
target and default to `x` for ordinary development. For bundle work, pass
`BASE_REMOTE` to the [shared release branch detection](../1k-bundle-release/SKILL.md#release-branch-detection-shared)
and confirm any inferred target. Set `BASE` to the verified branch, then fetch
and compare against that exact remote branch.

```bash
BASE_REF="refs/remotes/$BASE_REMOTE/$BASE"
git fetch -- "$BASE_REMOTE" "refs/heads/$BASE:$BASE_REF" &&
  git diff "$BASE_REF"...HEAD
```

### 3. Branch handling

Work on a feature branch. The PR base and branch starting point can differ.
If `x` or a release branch already has intended local commits, inspect
`git log --oneline "$BASE_REF"..HEAD`. Branch from the reviewed HEAD with
`git switch -c <feature-branch> HEAD` to preserve them. For new work, start
from the verified remote base. Isolate unrelated commits. The shared publish
helper checks for open PRs before any push.

### 4. Stage the intended changes

Follow the [commit workflow](../1k-dev-commands/references/git-workflow.md#committing-changes).
Stage only reviewed paths or hunks. Skip staging and committing when the
intended changes are already committed.
If the original index contains unrelated staged changes, assemble the intended
hunks in an isolated worktree and leave the original index intact.

### 5. Validate and commit

Validate the reviewed index using `yarn agent:check --profile commit` through
the shared commit workflow, including snapshot isolation when required.
Stop on failure. Commit only in the worktree whose index passed verification.
For an isolated commit, record the original feature branch as `HEAD_BRANCH`
before isolating the index and run Steps 6–8 from the validated worktree. If it
was removed, reopen its retained commit in a detached worktree and verify the
full SHA before continuing.

As part of validation, record the full commit SHA as `expected_sha` and verify
its tree and parent match the validated index and base commit. If the commit
is already present, record its full SHA before reviewing it and use that SHA
for the reviewed diff.

### 6. Push to remote

Verify the head repository (`HEAD_REPO`) and its unique effective push remote
(`PUSH_REMOTE`) independently of the base fetch remote. Privately verify its
single effective push URL (`PUSH_URL`), including SSH aliases, and stop on
ambiguous or unverified destinations. Set `HEAD_BRANCH` to the verified feature
branch. Check the remote branch for divergence. Use `PUBLISH_MODE=check` if
the remote branch already matches the validated SHA, or `PUBLISH_MODE=push`
if publishing the unpublished or ahead branch is authorized.

Use the [shared publish helper](../1k-bundle-release/scripts/publish-release-branch.sh).
In push mode it checks every open PR with this head repository and exact
branch, including other base branches and repositories. Creation authorization alone leaves
`EXISTING_PR_URL` empty. For a separately authorized update, pass the verified
URL of that exact matching PR. In check mode, the URL of a verified matching PR
can be passed to reuse it without updating it. Any additional affected PR stops
the push. Stop on lookup, local state, push or remote SHA verification failures.

```bash
bash "$RELEASE_TOOLS_DIR/publish-release-branch.sh" \
  "$PR_REPO" "$BASE" "$HEAD_REPO" "$HEAD_BRANCH" "$PUSH_REMOTE" "$PUBLISH_MODE" \
  "$expected_sha" "$PUSH_URL" "${EXISTING_PR_URL:-}"
```

Set `PR_HEAD` to the verified remote branch (use `owner:branch` for a fork).

### 7. Create the PR

Use the reviewed changes and user intent to prepare `TITLE` and `BODY`.
Exclude private chat details, credentials and unrelated context.
If a matching PR already exists, use its verified URL as `PR_URL` and skip creation.

```bash
PR_URL=$(gh pr create --repo "$PR_REPO" --base "$BASE" --head "$PR_HEAD" --title "$TITLE" --body "$BODY")
```

On failure, check for an existing PR before retrying. Stop if the URL is missing or belongs to another repository.

**Issue ID handling:**
- Extract `OK-{number}` from commit summary/description and conversation history
- Append to PR title: `fix: description(OK-49185)`
- No space before opening parenthesis

**PR Body Template:**

The PR body MUST use this template. Omit sections that don't apply (don't write "N/A").

```markdown
## Summary
<1-3 bullet points describing WHAT changed>

## Intent & Context
<WHY these changes were made. What problem was being solved? What was the user's original request or the bug report that triggered this work?>

## Root Cause
<For bug fixes: What was the root cause? How was it diagnosed?>

## Design Decisions
<Key decisions made during implementation and WHY. Alternatives considered and reasons for the chosen approach.>

## Changes Detail
<Brief description of each significant file change and its purpose>

## Risk Assessment
- **Risk Level**: Low / Medium / High
- **Affected Platforms**: Extension / Mobile / Desktop / Web
- **Risk Areas**: <Which parts of the change are riskiest?>

## Test plan
- [ ] <Testing steps to verify the changes>
```

### 8. Verify the published PR

Use the returned URL to avoid selecting another PR for the branch.
Check the base and validated commit before running the readiness gate.

```bash
actual=$(gh pr view "$PR_URL" --json baseRefName,headRefOid --jq '[.baseRefName, .headRefOid] | join(" ")') &&
  test "$actual" = "$BASE $expected_sha" &&
  GH_REPO="$PR_REPO" yarn agent:check --profile pr --pr "$PR_URL"
```

Return the URL even if verification fails. Report any mismatch, pending checks,
required reviews or blockers. If the gate edits files, review and revalidate
before publishing any further changes. For remote-only follow-up use
`GH_REPO="$PR_REPO" yarn agent:check --profile ci --pr "$PR_URL"`.

## Important Notes

- Use conventional commit format: `type: description`
- Extract and append issue IDs (OK-{number}) to PR title
- **Context extraction is mandatory**: The PR description MUST reflect the conversation context. Do NOT create generic descriptions. The code review AI relies on this context to understand the intent behind changes.
- **All PR content MUST be in English**: title, body (summary, changes, test plan), branch name, and commit messages. Never use Chinese or other languages.
