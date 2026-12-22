# Pinned Official OTA Base Manifests

This directory stores **CODEOWNERS-reviewed, immutable digest records** that bind
each shipped app shell `(appVersion, platform)` (`>= 6.8.0`) to its exact
official GHCR OCI base artifact (`ghcr.io/onekeyhq/ota-base-bundle@sha256:...`):

```text
.github/ota-base-manifests/v<appVersion>-<platform>.json
```

> [!NOTE]
> Only commit real records produced by an approved live run of
> [release-ota-base-archive.yml](../workflows/release-ota-base-archive.yml).
> Never commit placeholder or unverified baseline JSON files.

## Trust Boundary & Enforced Controls

1. **Archival write path (`release-ota-base-archive.yml`)**:
   - Only the live `archive-base` job holds `packages: write` on `GITHUB_TOKEN`,
     gated by the protected environment `ota-base-archive-publish` and protected
     branches `refs/heads/x` or `refs/heads/release/*` (never tags or
     `hotfix/*`).
   - Dry-run jobs (`archive-base-dry-run`, `archive-mobile-dry-run`) stay
     strictly `packages: read` with no publish environment.
   - Archival verifies official build provenance first:
     - **iOS / Android**: verified merged PR + time-of-approval CODEOWNERS
       review for `.github/ota-base-approvals/v<appVersion>-<platform>.json`,
       locked `eas build:view <buildId> --json` (`status=FINISHED`,
       `buildProfile=production-store`, skip-GPG disabled), and `packageSha256`
       match.
     - **Desktop**: verified succeeded `release-desktop-all.yml` run on a
       protected release branch with bound `windows-release-signing` deployment
       approval and verified renderer/provenance artifact digests.
   - Each archived build is pushed to a **content/build-scoped OCI tag**
     (`v<appVersion>-<platform>-<12hex>`) so another build for the same version
     never blocks or overwrites the official baseline. Re-running archival for
     the identical build resolves the exact build tag first, verifies by its
     immutable digest, and returns idempotently (`pushed: false`) with the exact
     same `manifestDigest`.
   - The job summary prints the exact `manifestDigest`, `pinnedRecordPath`, and
     ready-to-commit `pinnedRecord` JSON.
2. **PR / CODEOWNERS Pinning on `x`**:
   - Open a PR targeting `x` adding or updating
     `.github/ota-base-manifests/v<appVersion>-<platform>.json` with the exact
     `pinnedRecord` emitted by `archive-base`.
   - Because `/.github/` is owned by `@OneKeyHQ/big-fe-reviewer` in
     [CODEOWNERS](../CODEOWNERS) and `x` enforces required code-owner reviews,
     no build can become the active hot-update baseline without review.
3. **Hot-Update Read Path (`release-native-bundle.yml`, `release-desktop-bundle.yml`)**:
   - Hot-update workflows stay strictly read-only (`packages: read`) and accept
     **no manual base-digest override inputs**.
   - Before reading any record, each hot-update workflow fetches
     `development/scripts/ota-base-bundle-oci.js` from protected branch `x` via
     `gh api` into `$RUNNER_TEMP` (never executing the resolver from the
     `inputs.checkout_ref` workspace).
   - That trusted resolver reads
     `.github/ota-base-manifests/v<appVersion>-<platform>.json?ref=x` via
     `gh api`, pulls **exclusively by immutable `@sha256:...` digest** (never by
     mutable `:tag`), and cross-checks `metadataSha256`, `baseBundleSha256`,
     optional `assetIndexSha256`, `sourceCommit`, `buildId`, and
     `packageSha256`.
   - If the resolver cannot be fetched, the pinned record is missing on `x`,
     validation fails, or GHCR digest pull fails, the workflow emits a
     `::warning::`, cleans temporary files, and continues with the full-only
     bundle build, GPG signing, and upload intact.

## Record Schema (`schemaVersion: 1`)

```json
{
  "schemaVersion": 1,
  "appVersion": "6.9.0",
  "platform": "ios",
  "registry": "ghcr.io",
  "repository": "onekeyhq/ota-base-bundle",
  "manifestDigest": "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "publishedReference": "ghcr.io/onekeyhq/ota-base-bundle@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "metadataSha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "baseBundleSha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "sourceCommit": "0123456789abcdef0123456789abcdef01234567",
  "buildId": "00000000-0000-0000-0000-000000000000",
  "buildNumber": "2026122001",
  "profile": "production-store",
  "project": "@onekeyhq/onekey-wallet",
  "packageSha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "hermesBytecodeVersion": 99
}
```

Android records also include `"assetIndexSha256"` (64-char SHA-256 hex of
`base-asset-index.json`).

## Acceptance & Operator Checklist

1. **Pre-archival (Mobile only)**: Run `release-ota-base-archive.yml` with
   `dry_run: true`, merge `.github/ota-base-approvals/v<appVersion>-<platform>.json`
   to `x` or `release/*` with `@OneKeyHQ/big-fe-reviewer` approval.
2. **Live archival (iOS, Android, Desktop)**: Dispatch
   `release-ota-base-archive.yml` on protected `x` or `release/*` with
   `dry_run: false`, approve the `ota-base-archive-publish` environment gate,
   and copy the emitted `pinnedRecord` JSON from the step summary.
3. **Pin baseline on `x`**: Open a PR targeting `x` committing
   `.github/ota-base-manifests/v<appVersion>-<platform>.json`, obtain
   `@OneKeyHQ/big-fe-reviewer` approval, and merge.
4. **Verify hot-update CI**: Run `release-native-bundle.yml` /
   `release-desktop-bundle.yml` — confirm:
   - With a valid pinned record on `x`: resolver is fetched from `x`, base is
     pulled strictly by `@sha256:...` digest, and diff bundle is produced
     alongside full bundle.
   - Without a pinned record on `x` (or with an unpullable/mismatched record):
     workflow emits `::warning::` and succeeds full-only without breaking upload
     or signature checks.
