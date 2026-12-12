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

Inspect `git status --short`, `git diff` and `git diff --cached`. Preserve unrelated
changes and existing staged hunks. If unrelated work could be included or
auto-fixed, use an isolated worktree. Stage only reviewed paths, using
`git add -p` for mixed files.

```bash
git add -- <task-files>
git diff --cached
yarn agent:check --profile commit
```

The gate can modify tracked and untracked files. Inspect unstaged and staged
diffs again. Re-stage intended fixes and rerun validation if the index changed.
Only commit the reviewed index after checks pass.

```bash
git commit -m "feat: add user profile page"
```

### Pushing and Creating PR
```bash
git push -u origin feat/my-new-feature
# Then create PR via GitHub UI or gh CLI
```

### Rebasing on Latest x
```bash
git fetch origin
git rebase origin/x
```
