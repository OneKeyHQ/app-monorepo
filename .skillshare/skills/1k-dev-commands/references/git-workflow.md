# OneKey Git Usage Guidelines

## Branch Management
- **Main branch**: `x` - This is the primary development branch
- **Workflow**: `x` → create feature branch → develop → PR back to `x`
- For bundle PRs, target the verified `release/v*` branch using [release branch detection](../../1k-bundle-release/SKILL.md#release-branch-detection-shared).
- **NEVER** work directly on the `x` branch → ALWAYS create feature branches

## Branch Naming
- Feature branches: `feat/description` or `feature/description`
- Bug fixes: `fix/description`
- Refactoring: `refactor/description`

## Commit Message Format
Use Conventional Commits format:
- `feat:` - New features
- `fix:` - Bug fixes
- `refactor:` - Code refactoring
- `perf:` / `optimize:` - Performance improvements
- `chore:` - Build, version, or non-code changes
- `docs:` - Documentation only

**Format**: `type: short description`
- Use lowercase
- Keep first line under 72 characters
- Include issue number if applicable: `fix: resolve login bug OK-12345`

**IMPORTANT - Claude Code commits**:
- Do NOT include "Generated with Claude Code" link
- Do NOT include "Co-Authored-By: Claude" signature
- Commit message should be indistinguishable from human-written commits

## PR Naming Convention
Follow the same format as commit messages:
- `feat: add dark mode support`
- `fix: resolve authentication timeout issue`
- `refactor: simplify payment processing logic`

## Common Git Commands

### Creating a Feature Branch
```bash
git fetch origin x
git checkout -b feat/my-new-feature origin/x
```

### Committing Changes

Inspect `git status --short`, `git diff` and `git diff --cached` before staging.
Identify every intended file and hunk, including in files that already contain
unrelated staged hunks. If the original index contains unrelated staged
changes, use a fresh detached worktree at the reviewed `HEAD` to assemble,
validate and commit the intended changes. Leave the original worktree and its
index intact.

For a mixed index, transfer only the intended file changes and hunks. To select
mixed hunks interactively, apply the candidate changes to the isolated worktree
without staging them and use `git add -p` there. Review its staged diff and
capture that selection as a binary patch. If the isolated worktree now has
unselected content, carry only the staged patch into a fresh detached worktree
for validation and commit. Preserve the reviewed base commit across both steps.

Use isolation also when unstaged or untracked content could affect validation
or be changed by auto-fixes, including when its effect is uncertain. This
includes related unstaged hunks and dependencies in other files. If the original
index contains only reviewed changes, it can supply the staged patch directly.

Capture the reviewed index using
`git diff --cached --binary --full-index --no-ext-diff --no-textconv --no-renames HEAD --`.
Apply it with `git apply --index` in the fresh validation worktree and verify
its staged diff matches the captured patch. Use dependencies for its lockfile
and isolate mutable caches.

Run `yarn agent:check --profile commit` in that snapshot, or in the original
worktree when its validation inputs already match an index containing only
intended changes. If checks apply auto-fixes, review and stage only approved
fixes in the selected index. Recreate the snapshot and rerun validation whenever
the index changes or auto-fixes cause the checked worktree to differ from the
index. Stop if the exact snapshot fails.

Immediately before committing, confirm that `HEAD` and the staged binary diff
still match the validated snapshot. Commit in the worktree with that index and
record the full commit SHA. Verify its tree and parent against the validated
snapshot. For an isolated commit, record the
original intended feature branch before detaching and retain a local ref for the
verified result before removing the worktree.

```bash
git commit -m "feat: add user profile page"
```

### Pushing and Creating PR

Use the [shared release tool preflight](../../1k-bundle-release/SKILL.md#release-tools-shared)
before committing changes that will be published. Follow the
[create-PR publication workflow](../../1k-create-pr/SKILL.md#6-push-to-remote)
for verified remote identity, divergence, authorization and existing PR checks.

For an isolated commit, run the publish helper from the worktree whose `HEAD`
is the verified commit. If that worktree was removed, open a detached worktree
from the retained ref and verify its full SHA. Pass the original feature branch
as `HEAD_BRANCH` and the full validated commit as `expected_sha`.

```bash
bash "$RELEASE_TOOLS_DIR/publish-release-branch.sh" \
  "$PR_REPO" "$BASE" "$HEAD_REPO" "$HEAD_BRANCH" "$PUSH_REMOTE" "$PUBLISH_MODE" \
  "$expected_sha" "$PUSH_URL" "${EXISTING_PR_URL:-}"
```

Create the PR from the verified remote branch only after its remote SHA
matches `expected_sha`. Keep the original branch tip, index and worktree intact.

### Rebasing on Latest x
```bash
git fetch origin
git rebase origin/x
```
