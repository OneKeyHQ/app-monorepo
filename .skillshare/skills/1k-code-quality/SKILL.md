---
name: 1k-code-quality
description: Validation gates (agent:check), Oxlint, oxfmt, tsc diagnostics, CSpell. Excludes dev launch/git.
allowed-tools: Read, Grep, Glob
---

# Code quality

Follow the [repository checks](../../../CLAUDE.md#git-and-checks).
Inspect unstaged and untracked files first. The local profiles can rewrite them.
For exact commands and scope check [agent-check](../../../development/scripts/agent-check.js)
and [package scripts](../../../package.json). Use GitHub directly when even
local log writes are out of scope.

## Diagnostics

Start with the failing command in `node_modules/.cache/agent-checks`.
For a read-only lint reproduction on a single file, set `FILE` and run

```bash
npx oxlint --tsconfig ./tsconfig.json --type-aware "$FILE" --deny-warnings
```

- Use [Oxlint rules and package overrides](../../../.oxlintrc.json) and the
  [CI runner](../../../development/lint/eslint.js) for effective checks.
  Reserve full `yarn lint` for CI. Check for auto-fixes before using other aliases.
- Fix typos at the source. For a verified technical term or externally owned
  spelling, check [CSpell dictionaries](../../../cspell.json) before adding
  a narrow exception. Never edit generated keys to silence spellcheck.
- Check the installed compiler before writing AST tools. For native TypeScript
  builds use `oxc-parser`, `@babel/parser` or `@swc/core` instead of the classic TS API.
- For skills, run `yarn lint:agent-context`. See [discovery and budget settings](../../../development/lint/agent-context.config.json).
- For change-based self-testing and selective bug-fix case recording, see [self-testing checklist](../1k-retrospective/references/self-testing.md).
