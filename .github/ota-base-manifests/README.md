# Pinned Official OTA Base Manifests

[手动提基线 PR 与发版参数说明](./MANUAL.zh-CN.md) · Manual pin PRs do not require a GitHub App.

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
   - Triggered automatically when a PR/CODEOWNERS-reviewed formal release
     confirmation record `.github/ota-base-approvals/v<appVersion>-<platform>.json`
     (`ios`, `android`, or `desktop`) is merged onto protected branch `x` or
     `release/*`, or manually via `workflow_dispatch` for retries/dry-runs.
     Desktop archival never auto-triggers on `daily-build`, `daily-build-dev`,
     or `release-desktop-all` build completion.
   - Only the live `archive-base` job holds `packages: write` on `GITHUB_TOKEN`,
     gated by the protected environment `ota-base-archive-publish` and protected
     branches `refs/heads/x` or `refs/heads/release/*` (never tags or
     `hotfix/*`).
   - Dry-run and target-discovery jobs (`resolve-targets`,
     `archive-base-dry-run`, `archive-mobile-dry-run`) stay strictly read-only
     with no publish environment.
   - Archival verifies official build provenance first:
     - **iOS / Android**: verified merged PR + time-of-approval CODEOWNERS
       review for `.github/ota-base-approvals/v<appVersion>-<platform>.json`,
       locked `eas build:view <buildId> --json` (`status=FINISHED`,
       `buildProfile=production-store`, skip-GPG disabled), and `packageSha256`
       match.
     - **Desktop**: verified merged PR + time-of-approval CODEOWNERS review for
       `.github/ota-base-approvals/v<appVersion>-desktop.json` (on push
       triggers), verified succeeded `release-desktop-all.yml` run on a
       protected release branch with bound `windows-release-signing` deployment
       approval, and verified renderer/provenance artifact digests.
   - Each archived build is pushed to a **content/build-scoped OCI tag**
     (`v<appVersion>-<platform>-<12hex>`) so another build for the same version
     never blocks or overwrites the official baseline. Because hot-update CI
     pulls strictly by immutable `@sha256:...` digest from `x` and cross-checks
     every file/provenance hash, tag writes elsewhere in the repo cannot alter
     pinned digests or activate any baseline without CODEOWNERS PR review.
   - Re-running archival for the identical build resolves the exact build tag
     first, verifies by its immutable digest, and returns idempotently
     (`pushed: false`) with the exact same `manifestDigest`.
2. **Automated Digest-Pin PR & Human CODEOWNERS Review on `x`**:
   - After archival succeeds, `archive-base` mints a dedicated GitHub App
     installation token (configured via `vars.OTA_BASE_PIN_PR_APP_CLIENT_ID` and
     `secrets.OTA_BASE_PIN_PR_APP_PRIVATE_KEY` in `ota-base-archive-publish`,
     downscoped to `contents: write` + `pull-requests: write` on this repo) and
     runs `development/scripts/ota-base-pin-pr.js sync`.
   - Why a dedicated GitHub App is required: repository Actions setting
     `can_approve_pull_request_reviews` is `false` (blocking `GITHUB_TOKEN` from
     opening PRs), and `GITHUB_TOKEN` PRs do not trigger required `pull_request`
     CI checks on `x`. Commits via the GitHub Contents API with the App token
     are also GitHub-signed (`Verified`), satisfying `requiresCommitSignatures`.
   - The automation opens or idempotently updates a single-file PR on
     `ota-base-manifest/v<appVersion>-<platform>` -> `x` using strict
     fast-forward ref updates (`force: false`, never overwriting non-automated
     or concurrent commits), **never enables auto-merge**, and requires human
     `@OneKeyHQ/big-fe-reviewer` CODEOWNERS approval and manual merge.
   - If the GitHub App credentials are missing, the job fails loudly with exact
     setup instructions (no silent skip) while printing the archived
     `pinnedRecord` JSON in the step summary.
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

## Minimal Admin Setup (`ota-base-archive-publish` Environment)

1. Create a dedicated GitHub App installed **only** on `OneKeyHQ/app-monorepo`
   with repository permissions:
   - **Contents**: `Read and write`
   - **Pull requests**: `Read and write`
   - All other permissions: `No access` (no workflows, packages, or admin).
2. In Repository Settings → Environments → `ota-base-archive-publish`:
   - **Deployment branches and tags**: Selected branches `x` and `release/*`
     only.
   - **Required reviewers**: `@OneKeyHQ/big-fe-reviewer` or release admins.
   - **Environment variable**: `OTA_BASE_PIN_PR_APP_CLIENT_ID` (App Client ID).
   - **Environment secret**: `OTA_BASE_PIN_PR_APP_PRIVATE_KEY` (App private key
     PEM).

## Acceptance & Operator Checklist

1. **Formal release confirmation (iOS, Android, Desktop)**: Optionally run
   `release-ota-base-archive.yml` with `dry_run: true`, then merge a
   `@OneKeyHQ/big-fe-reviewer`-approved PR adding
   `.github/ota-base-approvals/v<appVersion>-<platform>.json` onto `x` or
   `release/*`.
2. **Automatic archival & pin PR**: Approve the triggered
   `ota-base-archive-publish` environment gate. Verify the job archives to GHCR
   with `GITHUB_TOKEN` and automatically opens/updates a single-file PR on
   `ota-base-manifest/v<appVersion>-<platform>` -> `x` (without auto-merge).
3. **Human CODEOWNERS review & merge on `x`**: Confirm CI checks run on the
   generated PR, review the digest/provenance table, approve as
   `@OneKeyHQ/big-fe-reviewer`, and merge manually.
4. **Verify hot-update CI**: Run `release-native-bundle.yml` /
   `release-desktop-bundle.yml` — confirm:
   - With a valid pinned record on `x`: resolver is fetched from `x`, base is
     pulled strictly by `@sha256:...` digest, and diff bundle is produced
     alongside full bundle.
   - Without a pinned record on `x` (or with an unpullable/mismatched record):
     workflow emits `::warning::` and succeeds full-only without breaking upload
     or signature checks.

## Diff verification

The mobile archive uses the locked EAS CLI with a temporary static Expo
project derived from `apps/mobile/app.json`. The release checks still require
the approved build identity and package digest. Android indexes only
split-safe, allowlisted media and fonts staged under `base-bundle/.android-res`.
Unknown or density-dependent resources travel in the diff when needed.

For a generated diff, CI validates the four descriptors, checks the base
metadata digest and reconstructs from the archived files alone. Any file
or byte mismatch with the full ZIP stops artifact upload. The step summary
reports byte counts and reuse, patch and change counts. Ratios above 5%
produce a warning because larger updates can legitimately exceed that size.
Older checkouts without the verifier continue full-only.

The isolated QA upload job checks the returned platform, SHA-256 and size
against each downloaded ZIP. A pair must have distinct URLs and the same
server-assigned version, which can differ from the CI bundle version.
An invalid receipt fails the job after upload. Check the server before retrying.
