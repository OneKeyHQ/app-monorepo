# Mobile Official OTA Base Approval Records

Live publication of official iOS and Android OTA base bundles to GHCR
(`ghcr.io/onekeyhq/ota-base-bundle:v<appVersion>-<platform>`) via
[release-ota-base-archive.yml](../workflows/release-ota-base-archive.yml)
is **rejected fail-closed** unless dispatched from a protected release branch
(`refs/heads/x` or `refs/heads/release/*` — **never `v*` tags or `hotfix/*`**)
containing a merged, PR-reviewed release approval record at:

```text
.github/ota-base-approvals/v<appVersion>-<platform>.json
```

## Trust Boundary & Enforced Controls

- This mechanism verifies a **PR-reviewed repository approval record** merged
  onto a protected release branch (`x` or `release/*`) — it does **not**
  directly poll App Store Connect or Google Play Console APIs.
- `refs/tags/v*` is **explicitly rejected** for live mobile archival because
  tag creation rules (`Auto-imported tag create protections`) do not bind
  tagged commits to branch PR/CODEOWNERS review history.
- **Registry write access is enforced outside the dispatched workflow
  revision**:
  - No workflow job grants `GITHUB_TOKEN` `packages: write` (all jobs remain
    `packages: read`).
  - Live GHCR publication runs exclusively inside the GitHub protected
    environment `ota-base-archive-publish`, which authenticates `oras login`
    using the environment-scoped secret `OTA_BASE_GHCR_PUBLISH_TOKEN` and
    variable `OTA_BASE_GHCR_PUBLISH_USERNAME`.
  - Required one-time repository/org administrator setup before live archival:
    1. **GHCR Package Settings** (`ghcr.io/onekeyhq/ota-base-bundle` → Package
       settings → Manage Actions access): ensure repository `GITHUB_TOKEN`
       does **not** have `Write` access (keep `Read`-only); grant `Write` only
       to the dedicated OTA publisher bot/service account or GitHub App.
    2. **Protected Environment** (Repository Settings → Environments →
       `ota-base-archive-publish`):
       - **Deployment branches and tags**: set to _Selected branches and tags_
         allowing **only** branch patterns `x` and `release/*` (disallow all
         tags including `v*`, and disallow `hotfix/*`).
       - **Required reviewers** (recommended): `@OneKeyHQ/big-fe-reviewer` or
         release admins.
       - **Environment secret**: `OTA_BASE_GHCR_PUBLISH_TOKEN` (least-privilege
         token with `write:packages` scoped to
         `ghcr.io/onekeyhq/ota-base-bundle`).
       - **Environment variable**: `OTA_BASE_GHCR_PUBLISH_USERNAME` (publisher
         account username, or `x-access-token` for an installation token).
  - Read-only dry-runs (`archive-base-dry-run` for desktop and
    `archive-mobile-dry-run` for mobile) do not use `ota-base-archive-publish`
    and never receive GHCR write credentials.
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

1. Run `release-ota-base-archive.yml` on `x` or `release/*` with `dry_run: true`
   for the target `platform`, `app_version`, `source_commit`, and
   `eas_build_id`. Record the verified `packageSha256` printed in the summary.
   (If a superseded approval record for an earlier `buildId` already exists on
   the branch, dry-run automatically runs hash-only for the replacement
   `eas_build_id` without requiring the old record to be deleted first; live
   publication still requires merging an updated reviewed approval record.)
2. Once the store build has passed release approval, open a PR targeting `x` or
   `release/*` adding `.github/ota-base-approvals/v<appVersion>-<platform>.json`
   with `approvedBy` set to the reviewing approver's GitHub handle, obtain
   `@OneKeyHQ/big-fe-reviewer` approval on the final PR head, and merge.
3. Dispatch `release-ota-base-archive.yml` on that protected branch with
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
