# Mobile Official OTA Base Approval Records

Live publication of official iOS and Android OTA base bundles to GHCR
(`ghcr.io/onekeyhq/ota-base-bundle:v<appVersion>-<platform>`) via
[release-ota-base-archive.yml](../workflows/release-ota-base-archive.yml)
is **rejected fail-closed** unless a committed release approval record exists
on the checked-out protected release ref (`x`, `release/*`, or `v*` tag) at:

```text
.github/ota-base-approvals/v<appVersion>-<platform>.json
```

## Trust Boundary

- This mechanism verifies a **repository-reviewed approval record** committed
  to the protected release ref — it does **not** directly poll App Store
  Connect or Google Play Console APIs.
- [CODEOWNERS](../CODEOWNERS) assigns `/.github/` to `@OneKeyHQ/big-fe-reviewer`.
  Enforcing reviewer approval before merge relies on the repository's branch
  and tag protection rules requiring CODEOWNERS review (and the `release-ready`
  merge gate on `release/*`) on protected release refs.
- Before pushing to GHCR, `release-ota-base-archive.yml` and
  `development/scripts/archive-ota-base-bundle.js` verify:
  1. The approval file is a git-tracked, unmodified, non-symlink file on the
     checked-out protected release ref.
  2. `sourceCommit` is an ancestor of (or identical to) the protected ref HEAD.
  3. `eas build:view <buildId> --json` matches the approval record's `platform`,
     `appVersion`, `buildId`, owner-qualified/UUID `project`, `sourceCommit`,
     and optional `buildNumber`, with `status=FINISHED`,
     `buildProfile=production-store`, and `ONEKEY_ALLOW_SKIP_GPG_VERIFICATION`
     disabled.
  4. The SHA-256 of the downloaded `.ipa` / `.aab` artifact strictly equals
     `packageSha256` in the approval record before any GHCR upload occurs.

## Publication Flow

1. Run `release-ota-base-archive.yml` on a protected ref with `dry_run: true`
   for the target `platform`, `app_version`, `source_commit`, and
   `eas_build_id`. Record the verified `packageSha256` printed in the summary.
2. Once the store build has passed release approval, open a PR adding
   `.github/ota-base-approvals/v<appVersion>-<platform>.json` and merge it onto
   the protected release ref under the repository's required code-owner review
   rules.
3. Dispatch `release-ota-base-archive.yml` on that protected ref with
   `dry_run: false`.

## Record Schema (`schemaVersion: 1`)

```json
{
  "schemaVersion": 1,
  "platform": "ios",
  "appVersion": "6.9.0",
  "buildId": "00000000-0000-0000-0000-000000000000",
  "project": "@onekeyhq/onekey-wallet",
  "sourceCommit": "0123456789abcdef0123456789abcdef01234567",
  "buildNumber": "2026122001",
  "packageSha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "approvedBy": "@release-approver",
  "approvedAt": "2026-12-21T00:00:00Z",
  "storeReleaseRef": "https://appstoreconnect.apple.com/..."
}
```
