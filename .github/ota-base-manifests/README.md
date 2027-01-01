# Pinned Official OTA Base Manifests

[Manual baseline PRs and workflow inputs](#manual-baseline-prs) · [Diff verification](#diff-verification)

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

## Manual baseline PRs

If the archive summary already contains a **Ready-to-Commit Pinned Record**,
[open the pin PR](#open-the-pin-pr). You can do this without a GitHub App.

For a new release, merge the approval PR first. CI then archives the approved
build to GHCR. A second PR pins the resulting digest on `x` for future OTA
updates. Each manual PR can cover all three platforms. Repeat both steps only
for platforms whose shipped build changes, even when the version stays the same.
Routine OTA updates reuse the existing pins.

**Replacing a build on `release/*`?** First check the approval file for the
same version and platform on `x`. A missing file is allowed. If `x` approves
a different build, CI skips archival on push and rejects manual retries.
Ensure the replacement source commit is in the target branch history, then
update the conflicting approval through a reviewed PR to `x` before pinning
the replacement. You can use the archive produced by that merge.

### Verify the release build

Open [release-ota-base-archive](https://github.com/OneKeyHQ/app-monorepo/actions/workflows/release-ota-base-archive.yml)
and select **Run workflow** on the protected `x` or `release/*` branch containing
the release commit. Run once per platform. Start with `dry_run=true` to obtain
`packageSha256` from the summary. Use the confirmed production build. Daily
and QA builds are ineligible.

| Workflow input           | Approval JSON field   | Value                                                                                                                                      |
| ------------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `platform`               | `platform`            | `ios`, `android` or `desktop`. Use `desktop` in the filename too.                                                                          |
| `app_version`            | `appVersion`          | App version such as `6.9.0` (minimum `6.8.0`). Add the `v` prefix only in filenames.                                                       |
| `source_commit`          | `sourceCommit`        | Full 40-character Git SHA used to build the shipped installer.                                                                             |
| `build_number`           | `buildNumber`         | Optional native build number (Android `versionCode`). Store it as a numeric string.                                                        |
| `eas_build_id`           | `buildId`             | Mobile only. Use each platform’s finished `production-store` EAS build ID.                                                                 |
| `expected_eas_project`   | `project`             | Mobile only. The input defaults to [app.json](../../apps/mobile/app.json). The approval record requires `@owner/slug` or the project UUID. |
| `desktop_release_run_id` | `desktopReleaseRunId` | Desktop only. Copy the digits after `/actions/runs/` in the approved `release-desktop-all` run URL. Store them as a string.                |
| `dry_run`                | —                     | `true` verifies the build without publishing or producing a pin. Use `false` for live archival.                                            |
| `skip_pin_pr`            | —                     | Set to `true` on a manual live run to skip automatic PR creation. Release and environment approvals still apply.                           |

### Merge the release approval PR

Create or replace `.github/ota-base-approvals/v<appVersion>-<platform>.json`
using the [approval record examples](../ota-base-approvals/README.md#record-schemas-schemaversion-1).
Keep `schemaVersion` at `1`. Fill in the fields above and the release details below.

- **iOS and Android** — Copy the IPA or AAB `packageSha256` from the dry run and
  set `storeReleaseRef` to the corresponding store release URL.
- **Desktop** — Copy the dry run’s `packageSha256` into the recommended optional
  `rendererPackageSha256` field. It identifies the renderer contents. Set
  `releaseRef` to the official release URL.
- **All platforms** — Set `approvedBy` to the independent CODEOWNER’s GitHub
  handle and `approvedAt` to the actual approval time in ISO 8601 with a time zone.
  That reviewer must approve the final PR head.

Merge into the protected branch containing the release commit. Ask an environment
reviewer to approve `ota-base-archive-publish` and check the `archive-base` job
for each platform.

> [!IMPORTANT]
> A merge triggers automatic PR creation by default. If archival succeeded and
> only **Check OTA base pin PR GitHub App configuration** failed, you can still
> use the summary. To rerun without the App, select **Run workflow** on the
> same branch with the same build inputs, `dry_run=false` and `skip_pin_pr=true`.
> CI reuses the verified archive for an identical build. Stop if archival failed,
> the approval was superseded or the record is incomplete.

### Open the pin PR

1. Branch from the latest `origin/x`. In each live run’s **Summary**, find
   **Official OTA Base Archival**. Copy the complete JSON object under
   **Ready-to-Commit Pinned Record** to **Repository Pin Path**. Replace the
   entire file verbatim. For example, a three-platform release updates these files.

   ```text
   .github/ota-base-manifests/v6.9.0-ios.json
   .github/ota-base-manifests/v6.9.0-android.json
   .github/ota-base-manifests/v6.9.0-desktop.json
   ```

2. Compare `appVersion`, `platform`, `sourceCommit`, `buildId`, `buildNumber`
   (if present) and `packageSha256` with the current approval. Desktop uses
   `gh-run-<desktopReleaseRunId>` for `buildId`.
3. Match `manifestDigest` to **Immutable OCI Manifest Digest** and confirm
   `publishedReference` ends in `@<manifestDigest>`. Preserve `metadataSha256`,
   `baseBundleSha256`, Android’s `assetIndexSha256` and all other generated fields.
4. Commit only the changed pin files and open a PR targeting **`x`**. Link the
   approval PR and the archival runs. Merge after CI passes and
   `@OneKeyHQ/big-fe-reviewer` approves.

### Verify the next OTA update

Check `release-native-bundle` or `release-desktop-bundle` for the digest pulled
from the pin on `x`. Look for **Verified … OTA diff** and the size ratio in
the summary. For paired QA uploads, review the **Check QA bundle pairing** step.
A missing or invalid pin can produce a successful full-only build.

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

## GitHub App setup for automatic pin PRs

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

## Diff verification

The mobile archive uses the locked EAS CLI with a temporary static Expo
project derived from `apps/mobile/app.json`. CI reads the project UUID from
`app.id` and builds `@owner/slug` from `app.ownerAccount.name` and `app.slug`.
Older `project` and `projectId` records remain supported. The release checks
still require the approved build identity and package digest. Android indexes only
split-safe, allowlisted media and fonts staged under `base-bundle/.android-res`.
Unknown or density-dependent resources travel in the diff when needed.

Once CI stages a verified base, the platform must generate and verify a diff
before uploading any bundle. Generation errors and checkouts missing either
script fail the build. Full-only uploads remain available without a verified base.

CI validates the four descriptors, checks the base
metadata digest and reconstructs from the archived files alone. Any file
or byte mismatch with the full ZIP stops artifact upload. The step summary
reports byte counts, the diff-to-full ratio and file counts. Only the compressed
diff ZIP size determines whether CI requires confirmation.

When a diff ZIP is present, the QA upload job checks that the full and diff
bundles have distinct URLs and the same server-assigned version. This version
can differ from the CI bundle version. If pairing fails, check the uploaded
files on the server before retrying.

### Confirm a diff larger than 10 MiB

A verified diff up to and including 10,485,760 bytes uploads automatically.
Above that limit CI stops the affected platform before artifact and QA upload.

1. Check the byte count and file counts in the failed job summary. Investigate
   unexpected growth before approving the build.
2. Select **Run workflow** on the same commit and keep the same PR number if
   applicable. For an automatic daily build, run the corresponding native or
   desktop bundle workflow manually on the same source revision.
3. Paste the summary's `confirm_large_diff` value into the matching input.
   For multiple platforms, join the values with commas and no spaces.

Each value binds the platform, checked-out commit and ZIP size rounded up to
whole MiB. A different commit or rounded size needs a new confirmation.
**Re-run failed jobs** keeps the original inputs and cannot grant approval.
A fresh dispatch rebuilds the bundles and reruns all integrity checks.
