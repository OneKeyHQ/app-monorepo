# Official OTA Base Release Approval Records (iOS, Android & Desktop)

[手动提基线 PR 与发版参数说明](../ota-base-manifests/MANUAL.zh-CN.md) · Manual pin PRs do not require a GitHub App.

Live publication of official iOS, Android, and Desktop OTA base bundles to GHCR
(`ghcr.io/onekeyhq/ota-base-bundle:v<appVersion>-<platform>-<12hex>`, pinned by
immutable `@sha256:...` manifest digest) via
[release-ota-base-archive.yml](../workflows/release-ota-base-archive.yml)
is triggered automatically when a merged, PR/CODEOWNERS-reviewed formal release
confirmation record is pushed onto a protected release branch
(`refs/heads/x` or `refs/heads/release/*` — **never `v*` tags or `hotfix/*`**)
at:

```text
.github/ota-base-approvals/v<appVersion>-<platform>.json
```

Supported `<platform>` values: `ios`, `android`, `desktop`.

> [!IMPORTANT]
> Desktop archival is **never** triggered automatically by `daily-build`,
> `daily-build-dev`, or `release-desktop-all.yml` build completion alone.
> Merging `.github/ota-base-approvals/v<appVersion>-desktop.json` (binding the
> exact confirmed `desktopReleaseRunId`, `sourceCommit`, and optional
> `buildNumber` / `rendererPackageSha256`) is the explicit formal release
> confirmation signal for Desktop.

## Trust Boundary & Enforced Controls

- This mechanism verifies a **PR-reviewed repository approval record** merged
  onto a protected release branch (`x` or `release/*`) — it does **not**
  directly poll App Store Connect or Google Play Console APIs.
- `refs/tags/v*` is **explicitly rejected** for live mobile archival because
  tag creation rules (`Auto-imported tag create protections`) do not bind
  tagged commits to branch PR/CODEOWNERS review history.
- **Two-stage GHCR publication & digest-pinned activation**:
  - Only the live `archive-base` job in
    [release-ota-base-archive.yml](../workflows/release-ota-base-archive.yml)
    grants `GITHUB_TOKEN` `packages: write` and logs in to GHCR with
    `GITHUB_TOKEN` + ORAS (no separate GHCR PAT or username secret required),
    gated by the protected environment `ota-base-archive-publish` and protected
    branches `refs/heads/x` or `refs/heads/release/*`.
  - Read-only dry-runs (`archive-base-dry-run` for desktop and
    `archive-mobile-dry-run` for mobile) and all hot-update workflows stay
    strictly `packages: read` and do not use `ota-base-archive-publish`.
  - Each archived build pushes to a content/build-scoped OCI tag
    (`v<appVersion>-<platform>-<12hex>`) so another build for the same version
    cannot block or overwrite the official baseline, and emits the immutable
    `manifestDigest` (`sha256:<64-hex>`) and ready-to-commit `pinnedRecord` JSON
    for `.github/ota-base-manifests/v<appVersion>-<platform>.json`.
  - Hot-update workflows (`release-native-bundle.yml` and
    `release-desktop-bundle.yml`) never pull mutable `:tag` references, never
    trust unreviewed `inputs.checkout_ref` files, and accept no manual digest
    override inputs. They fetch `development/scripts/ota-base-bundle-oci.js` and
    `.github/ota-base-manifests/v<appVersion>-<platform>.json` strictly from
    protected branch `x` and pull exclusively by immutable `@sha256:...` digest.
  - **Automated digest-pin PR identity (required because repository Actions
    `can_approve_pull_request_reviews=false`)**:
    - Default `GITHUB_TOKEN` is rejected by GitHub when creating PRs
      (`can_approve_pull_request_reviews=false`) and does not trigger required
      `pull_request` CI checks on `x`.
    - After GHCR archival succeeds, `archive-base` mints a short-lived
      installation token via `actions/create-github-app-token` scoped strictly
      to this repository with minimal permissions (`contents: write`,
      `pull-requests: write`) and runs `development/scripts/ota-base-pin-pr.js`
      to open or idempotently update a single-file PR targeting `x`
      (`.github/ota-base-manifests/v<appVersion>-<platform>.json`) using
      GitHub-signed commits and strict fast-forward updates (`force: false`).
    - If the GitHub App credentials are not configured on
      `ota-base-archive-publish`, the step **fails loudly** (`exit 1`) with an
      actionable error instead of silently skipping PR creation.
    - Required one-time setup on Repository Settings → Environments →
      `ota-base-archive-publish`:
      - **Deployment branches and tags**: _Selected branches and tags_ allowing
        only `x` and `release/*` (disallow all tags including `v*`, and disallow
        `hotfix/*`).
      - **Required reviewers**: `@OneKeyHQ/big-fe-reviewer` or release admins.
      - **Dedicated GitHub App** installed only on `OneKeyHQ/app-monorepo` with
        minimal permissions: `Contents: Read and write`,
        `Pull requests: Read and write` (no workflows, packages, or admin).
      - **Environment variable**: `OTA_BASE_PIN_PR_APP_CLIENT_ID` (GitHub App
        Client ID).
      - **Environment secret**: `OTA_BASE_PIN_PR_APP_PRIVATE_KEY` (GitHub App
        PEM private key).
    - Before the first archive or after rotating the PEM, dispatch
      [Check OTA pin GitHub App](../workflows/check-ota-pin-app.yml) on protected
      `x` and approve the environment request. Confirm the token step succeeds.
      A skipped job does not verify the installation. This checks credential
      presence and requests the same repository and permissions as the live job
      without checking out code, publishing a package or creating a PR.
      If issuance fails, verify the Client ID belongs to the PEM's App and
      approve the requested permissions on its repository installation.
    - Automated PRs **never** enable auto-merge and always require human
      `@OneKeyHQ/big-fe-reviewer` CODEOWNERS approval and manual merge on `x`.
- Active GitHub branch protection rules on `x` and `release/*` enforce
  `requiresCodeOwnerReviews: true` (matching `/.github/ @OneKeyHQ/big-fe-reviewer`
  in [CODEOWNERS](../CODEOWNERS)), `dismissesStaleReviews: true`,
  `requiresCommitSignatures: true`, `restrictsPushes: true`, and
  `release-ready-merge-gate` on `release/*`.
- Because `github.ref_protected` and `CODEOWNERS` alone do not prove an
  individual commit was reviewed (for example if an admin bypasses branch
  protection), `release-ota-base-archive.yml` runs
  `archive-ota-base-bundle.js verify-mobile-approval` before logging in to GHCR
  and directly verifies via the GitHub API:
  1. `ref` is `refs/heads/x` or `refs/heads/release/*` and the branch is
     protected on GitHub, with both the checked-out commit and `sourceCommit`
     in that branch's history.
  2. The commit that last modified `.github/ota-base-approvals/v<appVersion>-<platform>.json`
     landed via a merged PR (`merge_commit_sha`) targeting that protected
     branch (`x` or `release/*`) and actually modified the approval file.
  3. That merged PR has `reviewDecision == "APPROVED"` and a non-stale
     `APPROVED` review on its final head commit from an independent human
     reviewer (`author.__typename == "User"`, not the PR author) whose login
     matches `approvedBy` in the approval record AND whose **final-head
     `APPROVED` review itself** carries verified time-of-approval CODEOWNERS
     authority for `.github/ota-base-approvals/v<appVersion>-<platform>.json`
     per [CODEOWNERS](../CODEOWNERS) (via GitHub's `onBehalfOf` team
     attestation on that final `APPROVED` review or direct `@user` ownership —
     never inferred from branch rules, current org team membership lookups, or
     older/comment/dismissed reviews, and failing closed when time-of-approval
     authority is absent).
  4. `eas build:view <buildId> --json` matches `platform`, `appVersion`,
     `buildId`, owner-qualified/UUID `project`, `sourceCommit`, and optional
     `buildNumber` with `status=FINISHED`, `buildProfile=production-store`,
     and `ONEKEY_ALLOW_SKIP_GPG_VERIFICATION` disabled.
  5. The SHA-256 of the downloaded `.ipa` / `.aab` binary strictly equals
     `packageSha256` in the approval record before any GHCR upload occurs.

## Publication Flow

1. **Dry-run verification** (optional pre-check): Run
   `release-ota-base-archive.yml` manually on `x` or `release/*` with
   `dry_run: true` for the target `platform`, `app_version`, `source_commit`,
   and `eas_build_id` (mobile) or `desktop_release_run_id` (desktop). Record the
   verified `packageSha256` printed in the summary.
2. **Formal release confirmation PR**: Once the release build has been confirmed
   for production, open a PR targeting `x` or `release/*` adding
   `.github/ota-base-approvals/v<appVersion>-<platform>.json` (one or all three
   platforms may be merged together) with `approvedBy` set to the reviewing
   approver's GitHub handle, obtain `@OneKeyHQ/big-fe-reviewer` approval on the
   final PR head, and merge.
3. **Automatic archival & digest-pin PR**: Merging onto `x` or `release/*`
   automatically triggers `release-ota-base-archive.yml`, resolves the added or
   modified approval target(s), pauses for `ota-base-archive-publish`
   environment approval, verifies provenance + builds/extracts the base bundle,
   pushes to GHCR via `GITHUB_TOKEN`, and opens/updates the single-file
   digest-pin PR to `x` for `.github/ota-base-manifests/v<appVersion>-<platform>.json`.
4. **Human CODEOWNERS review & merge**: Review and manually merge the generated
   digest-pin PR on `x` (see [../ota-base-manifests/README.md](../ota-base-manifests/README.md)).
   Manual `workflow_dispatch` remains available for retries and dry-runs.

## Record Schemas (`schemaVersion: 1`)

### Mobile (`v<appVersion>-ios.json` / `v<appVersion>-android.json`)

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

### Desktop (`v<appVersion>-desktop.json`)

```json
{
  "schemaVersion": 1,
  "platform": "desktop",
  "appVersion": "6.9.0",
  "desktopReleaseRunId": "12345678901",
  "sourceCommit": "0123456789abcdef0123456789abcdef01234567",
  "buildNumber": "2026122001",
  "rendererPackageSha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "approvedBy": "@release-approver",
  "approvedAt": "2026-12-21T00:00:00Z",
  "releaseRef": "https://github.com/OneKeyHQ/app-monorepo/releases/tag/v6.9.0"
}
```
