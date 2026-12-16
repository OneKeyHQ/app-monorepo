# Creating Upgrade Test Version

Use this procedure for internal upgrade builds and iOS or Android store overwrite tests.

## Workflow

### Step 1: Select the Build Number

Follow the [version and build number rule](../../SKILL.md#version-and-build-number) and verify all three sources before setting `BUILD_NUMBER`:

1. **Today's `daily-build` runs (GitHub Actions, UTC)** — query the same endpoint used by `.github/workflows/daily-build.yml` (include queued and in-progress runs):

   ```bash
   TODAY=$(date -u +%Y-%m-%d)
   gh api --paginate "repos/OneKeyHQ/app-monorepo/actions/workflows/daily-build.yml/runs?created=${TODAY}&per_page=100" \
     --jq '.workflow_runs[] | [.id, .run_number, .head_branch, .status, (.conclusion // "-"), .created_at] | @tsv'
   ```

   - The sequence is the run number minus today's first run number plus one. If the first run was `100` and the latest is `107`, the next sequence is `09`. Canceled and failed runs occupy their sequence. A rerun keeps the original run number and UTC date.
   - For test-branch runs started before this allocation check was deployed, inspect the emitted build number for historical overrides:

     ```bash
     gh run view <run_id> --repo OneKeyHQ/app-monorepo --log | grep -E 'WORKFLOW_BUILD_NUMBER=|\$build_number='
     ```

   - Also check remote branches already prepared for today:

     ```bash
     git ls-remote --heads origin "v9906.17.2-${TODAY//-/}*"
     ```

2. **Upgrade source build** — confirm the starting package version and build number from the QA package, the app's About screen, or the Slack build notification (`VersionCode`). For in-app full-package update tests, the starting app version must be lower than `9906.17.2` (reinstall a lower version such as a production release or `6.x` daily build to re-test; do not create a new `990x` app version).
3. **Target store tracks** — check the highest `versionCode` on Google Play Console (e.g., Internal testing) and the highest Build number under `9906.17.2` in App Store Connect / TestFlight (or recent EAS submit results). If you do not have store console access, report which CI/Slack sources you checked and ask an operator with console access to confirm no higher build exists on the target track.

On UTC date `20260113`, if the next allocation is `2026011308` and the starting build and store builds are all below it, use `2026011308`. If the next allocation is too low, wait for daily runs to advance the sequence and recheck. If the sequence has reached `99` or the highest build already uses a later date, wait until a later UTC day has an eligible allocation.

**Pre-trigger re-check:** Prepare the branch right before triggering the build, avoid the `19:30 UTC` scheduled `daily-build` window, and re-run the query immediately before triggering the workflow. If the next allocation changed, create a branch for the new allocation at the default-branch commit. If another run takes the sequence before the dispatch, CI fails before writing build parameters. Recheck the allocation and dispatch a new run with the matching branch.

### Step 2: Prepare and Run the Internal Mobile Build

Create `v9906.17.2-${BUILD_NUMBER}` at the current default-branch commit after the upgrade workflow changes are deployed. Push that branch with no new commits. The mobile source resolver compares the test branch SHA with the downstream event SHA and rejects divergent or newer test commits. The release builds use the event commit and its font lock.

Trigger `daily-build` on the test branch with GPG verification enabled. This produces a build-parameter artifact and triggers the internal iOS and Android builds. The workflows apply the fixed app version and selected build number to Expo and the native configuration.

### Step 3: Approve a Store Overwrite Test

Use dedicated test devices and test accounts. Make and verify a backup of any test data needed after reinstalling the lower-version app. Have the lower-version package available and document the recovery steps before submitting. The in-app updater treats a remote `6.x` version as stale while `9906.17.2` is installed. Restore the lower starting version by reinstalling it, then restore the test data if needed.

Immediately before submitting, verify the build number exceeds the latest version code or build number on the target Play Internal or TestFlight track and that no other run has already used it. Use a new branch and upstream run if the number is no longer available.

Manually run `release-ios` or `release-android` on the protected default branch for each platform being submitted. Set `upgrade_run_id` to the successful `daily-build` run ID, set `upgrade_store_build_number` to the exact build number in that run's branch name and parameters, and enable `upgrade_recovery_confirmed`. Keep GPG verification enabled and startup profiling off. Approval verifies the original run's UTC allocation, including runs created before the branch check was deployed. The release workflow rebuilds the pinned dispatch commit for the approved build number and can submit that build to the configured test track.
