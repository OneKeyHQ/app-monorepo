---
name: 1k-state-management
description: "Jotai state patterns: globalAtom, contextAtom, EAtomNames, persistence. Excludes React patterns."
allowed-tools: Read, Grep, Glob, Write, Edit
---

# OneKey State Management

OneKey uses two standard Jotai atom patterns. Read the live helpers instead of
guessing wrapper signatures.

## Atom Organization

- **Global / persistent / cross-feature state** (`packages/kit-bg/src/states/jotai/atoms/`):
  define with [globalAtom](../../../packages/kit-bg/src/states/jotai/utils/index.ts)
  and register a key in [EAtomNames](../../../packages/kit-bg/src/states/jotai/atomNames.ts).
  Consume through the generated `useAtom()` / `get()` / `set()` accessors on
  the atom object rather than raw `jotai` hooks.
- **Feature-scoped / session state** (`packages/kit/src/states/jotai/contexts/<feature>/`):
  define with [createJotaiContext](../../../packages/kit/src/states/jotai/utils/createJotaiContext.tsx)
  (`contextAtom`, `contextAtomComputed`, `contextAtomMethod`) and export the
  generated hooks from the context module.

## Restrictions

- Never import `atom`, `useAtom`, or `useSetAtom` directly from `jotai`
  (enforced by [Oxlint](../../../.oxlintrc.json)).
- Never create atom directories under `packages/kit/src/views/` or standalone
  atom files inside component directories.
- Do not mix `globalAtom` and `contextAtom` patterns without architectural
  justification.
- For cross-runtime persistence and hydration, apply the
  [runtime and storage rules](../../../CLAUDE.md#runtime-and-storage).
