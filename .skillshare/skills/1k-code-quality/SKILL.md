---
name: 1k-code-quality
description: OneKey validation profiles, Oxlint, oxfmt, TypeScript 7 tooling and failed-check diagnostics.
allowed-tools: Read, Grep, Glob
---

# Code Quality

Use the [repository checks](../../../CLAUDE.md#git-and-checks). Both the commit
and PR profiles run `oxlint --fix` and `oxfmt` on matching modified and untracked
files, including unstaged edits. Protect unrelated changes. For read-only review
use the CI profile (writes logs) or query GitHub directly if no writes are allowed.

## Diagnostics

- Start with the failing command in `node_modules/.cache/agent-checks`.
  Use [fix-lint.md](references/rules/fix-lint.md) for lint diagnostics and
  [code-quality.md](references/rules/code-quality.md) for spellcheck.
- `yarn lint` is for CI. `yarn eslint` runs a legacy full-tree fix.
  `yarn lint:only` and `yarn oxlint` also modify files. Avoid them for diagnosis.
- For a read-only check, substitute the actual file path below.

```bash
npx oxlint --tsconfig ./tsconfig.json --type-aware "$FILE" --deny-warnings
```

`tsc` uses TypeScript 7's native compiler. The classic TypeScript JS API is
unavailable. For source analysis use `oxc-parser`, `@babel/parser` or `@swc/core`.
Run targeted behavior tests separately from lint and types.

## Agent Context Harness

`yarn lint:agent-context` enforces repository skill discovery and startup
context budgets. Configuration lives in
`development/lint/agent-context.config.json`. When adding or restructuring a
skill, keep detailed guidance in references, use Codex explicit policy for
operational workflows, and stay within the configured catalog and instruction
budgets.

## Related Skills

- `/1k-sentry` - Sentry error analysis and fixes
- `/1k-app-upgrade-test` - Test version creation workflow
- `/1k-coding-patterns` - General coding patterns
