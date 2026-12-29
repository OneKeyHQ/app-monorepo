---
name: 1k-cross-platform
description: Platform files (.native/.web/.desktop), platformEnv, appStorage, OS/SDK targets. Excludes repo structure.
allowed-tools: Read, Grep, Glob, Bash
---

# Cross-platform changes

Keep shared logic in the base module. For platform-specific implementations,
follow the sibling file suffixes and verify which module the target bundler resolves.
Use [platformEnv](../../../packages/shared/src/platformEnv.ts) for runtime checks.
Its values can reach DApps. Keep sensitive data out.

- Apply the [runtime and storage rules](../../../CLAUDE.md#runtime-and-storage).
  For ordinary non-sensitive preferences import
  [appStorage](../../../packages/shared/src/storage/appStorage.ts) without a platform suffix.
  Reserve direct native AsyncStorage access for background migration.
- Check the relevant boundary on each affected target. Extension workers can
  restart and have CSP and permission limits. On mobile check native module
  lifetime, WebViews and deep links. On desktop check IPC privileges. On web
  check origin and storage restrictions.
- Run the changed behavior on every affected platform, including consumers of
  shared code. Verify the result in the relevant runtime. Report any platform
  you could not exercise as untested and explain why.
- For build tools and device compatibility, use the
  [version sources](references/platform-requirements.md).
