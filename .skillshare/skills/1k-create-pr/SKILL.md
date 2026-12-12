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

Check `git status --short --branch`, the index, unstaged changes and untracked
files. Preserve unrelated work. Use an isolated worktree if the index or
worktree contains unrelated changes the validation tools could rewrite.

### 2. Determine the base

Use the requested target. Default to `x` for ordinary development. For bundle
work, use [release branch detection](../1k-bundle-release/SKILL.md#release-branch-detection-shared)
and verify the intended release against the branch history. Ask if ambiguous.
Set `PR_REPO` to the verified base repository (`owner/repo`) and `BASE` to the
target branch. Review `git diff "origin/$BASE"...HEAD`, substituting the base
remote if `origin` is a fork.

### 3. Branch handling

Work on a feature branch. The PR base and branch starting point can differ.
If `x` or a release branch already has intended local commits, inspect
`git log --oneline "origin/$BASE"..HEAD`. Branch from the reviewed HEAD with
`git switch -c <feature-branch> HEAD` to preserve them. For new work, start
from the verified remote base. Isolate unrelated commits and check for an
existing PR for this head and base. Updating an existing PR requires authorization.

### 4. Stage the intended changes

Follow the [commit workflow](../1k-dev-commands/references/git-workflow.md#committing-changes).
Stage only reviewed paths or hunks. Skip staging and committing when the
intended changes are already committed.

### 5. Validate and commit

```bash
yarn agent:check --profile commit
```

Inspect auto-fixes, re-stage only intended changes and repeat validation if the
index changed. Check `git diff --cached` before committing. Stop on failures.

### 6. Push to remote

```bash
expected_sha=$(git rev-parse HEAD) && git push -u origin HEAD
```

Confirm the remote branch matches `expected_sha`. Set `PR_HEAD` to
the pushed branch (use `owner:branch` for a fork).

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
