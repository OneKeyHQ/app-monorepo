# OneKey agent instructions

TypeScript / React Native monorepo for mobile, desktop, web and extension.
Use `.skillshare/skills` for task-specific workflows.

## Code and dependencies

- Preserve existing behavior outside the requested change. Isolate platform fixes
  with platform files or `Platform.select`. Avoid fallback `never[]`, avoidable
  `any` and unjustified `@ts-ignore`. Comment non-obvious logic in English.
- Keep identifiers locale-independent. Use [CoreSDKLoader](packages/shared/src/hardware/coreSdkLoader.ts)
  for runtime SDK access and [localDb](packages/kit-bg/src/dbs/local/localDb.ts)
  for background DB access. See [Oxlint restrictions](.oxlintrc.json).
- Never hand-edit generated translations (`translations.ts`, `localeJsonMap.ts`,
  locale JSON). Use `1k-i18n` for synchronization.
- Follow `1k-patch-package-workflow` for third-party patches. Exclude build artifacts.

## Import hierarchy

Allowed OneKey dependencies per package under `@onekeyhq/`:

- `shared` → none
- `components` → `shared`
- `core` → `shared` for runtime imports
- `kit-bg` → `shared`, `core` only (never `components` or `kit`)
- `kit` → `shared`, `components`, `kit-bg`
- Apps → all packages

## Runtime and storage

For native, storage, state, memory, startup or crash analysis, identify the
target platform first.

- iOS, Android and extension run `main` and `bg` in isolated JS heaps.
  They initialize independently and ship version-locked. Check native vs JS
  compatibility. Identify the runtime(s), initialization order, JS copies per
  runtime and ownership of native resources (MMKV, DB and singletons may be shared).
- Desktop and web run `main` and `bg` in a single JS runtime/thread.
  Account for separate native and process resources.
- Bump `LOCAL_DB_VERSION` in `packages/kit-bg/src/dbs/local/consts.ts` for Realm
  schema changes (including optional fields), IndexedDB store/index changes
  or version-gated migrations. Name the change and align schemas. Type-only
  edits and SimpleDB/serialized fields alone need compatibility review but no bump.

## Security

- Never commit or log secrets, keys, seeds, mnemonics, or sensitive user data.
- Do not bypass authentication, validation, CSP, transaction verification, or
  risk checks.
- Keep hardware-wallet communication in background processes.
- Do not modify cryptographic functions without deep security review.
- Use `stringUtils.stableStringify()` for deterministic crypto/hash/signature
  serialization; never raw `JSON.stringify()` on those paths.

## Verification

- For logic changes, apply the relevant [self-testing checks](.skillshare/skills/1k-retrospective/references/self-testing.md). Cover the happy path and applicable edge cases, reproduce the original bug in a regression test for fixes, and require passing targeted tests before reporting completion.
- Before reporting non-trivial code changes complete, require passing applicable lint and TypeScript checks for the actual delivery, including unstaged and new files. Use equivalent read-only checks when auto-fixes are prohibited. Report any unavailable checks and the resulting verification gap.
- Launch RN through `1k-dev-commands` Mobile DevSession. Direct mobile scripts
  are for native rebuilds or diagnosis. Report every `ONEKEY_USER_NOTICE` or
  `userNoticeRequired: true` even on successful fallback. Do not describe fallback as a clean cache hit.
- For Electron, DApp, UI, startup or interaction fixes, first establish platform,
  repro, actual failure and expected pass conditions. Verify active state,
  rendered content, URL/title readiness and logs as applicable.
- Triage review feedback before editing (`1k-address-pr-review`). New UI, flows
  or copy require `Needs Decision`. For clustered P0/P1s or `yarn check:bloat`
  failures, refactor the shared boundary.

## Git and checks

- Default base `x`. Never work directly on `x`. Use `type: short description`
  without tool attribution or `Co-Authored-By`.
- Use Yarn and oxfmt. Run targeted tests for relevant risks. Avoid root `yarn test`.
- Run `yarn agent:check --profile commit` before commit and
  `yarn agent:check --profile pr` before PR readiness. Both can auto-fix files.
  Never commit failing checks. For remote status use
  `yarn agent:check --profile ci --pr <number>` (writes logs).
- See `1k-code-quality` for diagnostics and TypeScript tooling.
  Follow `apps/cli/AGENTS.md` for CLI work. External wallet skills live in
  `https://github.com/OneKeyHQ/onekey-wallet-skills`.
