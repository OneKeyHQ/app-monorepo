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
Set `BASE` to the verified branch name and review `git diff "origin/$BASE"...HEAD`.

### 3. Branch handling

Work on a feature branch. The PR base and branch starting point can differ.
If `x` or a release branch already has intended local commits, inspect
`git log --oneline "origin/$BASE"..HEAD`. Branch from the reviewed HEAD with
`git switch -c <feature-branch> HEAD` to preserve them. For new work, start
from the verified remote base. Isolate unrelated commits and check for an
existing PR for this head and base before creating another.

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
git push -u origin <branch-name>
```

Confirm the remote branch matches the validated commit. Run
`yarn agent:check --profile pr` before declaring readiness. If the gate changes
files, review and validate them again before publishing a new commit.

### 7. Extract Context and Intent (CRITICAL)

Before creating the PR, analyze the full conversation history to extract:

- **Intent**: Why were these changes made? What problem was being solved?
- **Root Cause**: If this is a bug fix, what was the root cause?
- **Design Decisions**: What approaches were considered? Why was this approach chosen?
- **Trade-offs**: Any compromises or known limitations?
- **Risk Areas**: Which parts of the change are riskiest or most complex?
- **Platform Impact**: Which platforms are affected (desktop/mobile/web/extension)?
- **Related Issues**: Any `OK-{number}` issue IDs mentioned in conversation

**Context extraction guidelines:**

1. **User intent** - Summarize the outcome for reviewers. Exclude private chat details, credentials and unrelated context.
2. **Problem diagnosis** - How was the problem identified and understood?
3. **Implementation rationale** - Why was this specific approach taken over alternatives?
4. **Constraints discussed** - Any constraints or requirements the user mentioned.
5. **Edge cases considered** - Any edge cases discussed during development.
6. **Security considerations** - Any security implications discussed.
7. **Performance considerations** - Any performance trade-offs discussed.

### 8. Create Pull Request with Context

```bash
gh pr create --base $BASE --title "<title>" --body "<description>"
```

Use the `$BASE` determined in step 2 (either `x` or `release/v{X.Y.Z}`).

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

### 9. Return PR URL

Verify the PR base and head SHA. Return the URL and distinguish local validation,
pending checks, required reviews and merge blockers. Use
`yarn agent:check --profile ci --pr <number>` for remote status.

## Important Notes

- Use conventional commit format: `type: description`
- Extract and append issue IDs (OK-{number}) to PR title
- **Context extraction is mandatory**: The PR description MUST reflect the conversation context. Do NOT create generic descriptions. The code review AI relies on this context to understand the intent behind changes.
- **All PR content MUST be in English**: title, body (summary, changes, test plan), branch name, and commit messages. Never use Chinese or other languages.
