# Mobile Official OTA Base Approval Records

Live publication of official iOS and Android OTA base bundles to GHCR
(`ghcr.io/onekeyhq/ota-base-bundle:v<appVersion>-<platform>-<12hex>`, pinned by
immutable `@sha256:...` manifest digest) via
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
  - Recommended environment setup (Repository Settings → Environments →
    `ota-base-archive-publish`):
    - **Deployment branches and tags**: _Selected branches and tags_ allowing
      only `x` and `release/*` (disallow all tags including `v*`, and disallow
      `hotfix/*`).
    - **Required reviewers**: `@OneKeyHQ/big-fe-reviewer` or release admins.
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
   `dry_run: false` and approve the `ota-base-archive-publish` environment gate.
4. Copy the emitted `pinnedRecord` JSON from the `archive-base` job summary into
   `.github/ota-base-manifests/v<appVersion>-<platform>.json`, open a PR
   targeting `x`, obtain `@OneKeyHQ/big-fe-reviewer` approval, and merge (see
   [../ota-base-manifests/README.md](../ota-base-manifests/README.md)).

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
