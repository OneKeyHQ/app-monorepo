# Creating Upgrade Test Version

Automates the creation of test version branches with hardcoded build configurations for testing app upgrade functionality and version migration flows.

## Workflow

### Step 1: Select the Build Number

Follow the [version and build number rule](../../SKILL.md#version-and-build-number) and verify all three sources before setting `BUILD_NUMBER`:

1. **Today's `daily-build` runs (GitHub Actions, UTC)** — query the same endpoint used by `.github/workflows/daily-build.yml` (include queued/in-progress runs):

   ```bash
   TODAY=$(date -u +%Y-%m-%d)
   gh api "repos/OneKeyHQ/app-monorepo/actions/workflows/daily-build.yml/runs?created=${TODAY}&per_page=100" \
     --jq '.workflow_runs[] | [.id, .run_number, .head_branch, .status, (.conclusion // "-"), .created_at] | @tsv'
   ```

   - If `N` runs already exist today, the workflow's daily sequence has reached `01..N` (the next routine `daily-build` run will use `N + 1`).
   - For any non-`x` / test-branch run today (which may have hardcoded a higher suffix), inspect its emitted build number:

     ```bash
     gh run view <run_id> --repo OneKeyHQ/app-monorepo --log | grep -E 'WORKFLOW_BUILD_NUMBER=|\$build_number='
     ```

   - Also check remote branches already prepared for today:

     ```bash
     git ls-remote --heads origin "v9906.17.2-${TODAY//-/}*"
     ```

2. **Upgrade source build** — confirm the starting package version and build number from the QA package, the app's About screen, or the Slack build notification (`VersionCode`). For in-app full-package update tests, the starting app version must be lower than `9906.17.2` (reinstall a lower version such as a production release or `6.x` daily build to re-test; do not create a new `990x` app version).
3. **Target store tracks** — check the highest `versionCode` on Google Play Console (e.g., Internal testing) and the highest Build number under `9906.17.2` in App Store Connect / TestFlight (or recent EAS submit results). If you do not have store console access, report which CI/Slack sources you checked and ask an operator with console access to confirm no higher build exists on the target track.

For example, on UTC date `20260113`, if the highest relevant build number across those checks is `2026011307`, choose `2026011308`. If the highest is `2026011399` or already has a later date, there is no valid number for that day.

**Pre-trigger re-check:** Prepare the branch right before triggering the build, avoid the `19:30 UTC` scheduled `daily-build` window, and re-run the `gh api` query immediately before triggering the workflow. If the UTC date changed or any new/in-progress run claimed the chosen suffix in the meantime, bump `BUILD_NUMBER` to the new lowest unused same-day number and update the branch name and hardcoded files before starting the build.

### Step 2: Create and Checkout Branch

Include the selected build number in the branch name so multiple builds can use the same app version:

```bash
TEST_BRANCH="v9906.17.2-${BUILD_NUMBER}"
git switch -c "$TEST_BRANCH"
```

### Step 3: Modify Configuration Files

Modify the following files in order:

#### 3.1 Update `.env.version`

Set the fixed test version:

```
VERSION=9906.17.2
BUNDLE_VERSION=1
```

#### 3.2 Update `.github/actions/shared-env/action.yml`

In the "Setup ENV BUILD_NUMBER" steps, replace ALL build number logic with a hardcoded value. Remove the if/else conditions and simplify to:

```yaml
- name: Setup ENV BUILD_NUMBER
  shell: bash
  run: |
    echo "BUILD_NUMBER=<calculated_build_number>" >> $GITHUB_ENV
```

Remove both:
- "Setup ENV BUILD_NUMBER to 1" step
- "Setup ENV BUILD_NUMBER by workflow_run" step

Replace with single step that hardcodes the build number.

#### 3.3 Update `.github/workflows/release-android.yml`

In the "Write .env.version" step, change:

```yaml
echo "BUILD_NUMBER=${{ env.BUILD_NUMBER }}" >> .env.version
```

To:

```yaml
echo "BUILD_NUMBER=<calculated_build_number>" >> .env.version
```

#### 3.4 Update `.github/workflows/release-ios.yml`

Same as release-android. In the "Write .env.version" step, change:

```yaml
echo "BUILD_NUMBER=${{ env.BUILD_NUMBER }}" >> .env.version
```

To:

```yaml
echo "BUILD_NUMBER=<calculated_build_number>" >> .env.version
```

#### 3.5 Update `.github/workflows/daily-build.yml`

In the "Setup ENV" step, replace the BUILD_NUMBER calculation logic with a hardcoded value:

```yaml
- name: 'Setup ENV'
  run: |
    echo "Executed at: $(date '+%Y-%m-%d %H:%M:%S')"
    echo "BUILD_NUMBER=<calculated_build_number>" >> $GITHUB_ENV
```

This ensures the entire CI pipeline from source to downstream workflows uses the same build number.

#### 3.6 Update `apps/mobile/android/app/build.gradle`

In the `defaultConfig` block, set `versionCode` to the selected build number and `versionName` to `9906.17.2`. For the example build above:

```gradle
versionCode 2026011308
versionName "9906.17.2"
```

### Step 4: Commit and Push

Run the validation checklist below and stage only the test-build configuration files. Follow the [commit workflow](../../../1k-dev-commands/references/git-workflow.md#committing-changes), including `yarn agent:check --profile commit` and review of auto-fixes. Commit and push the test branch only as authorized.

```bash
git commit -m "chore: prepare upgrade test 9906.17.2 build ${BUILD_NUMBER}"
git push -u origin "$TEST_BRANCH"
```

## File Locations Summary

| File | Change |
|------|--------|
| `.env.version` | Update VERSION |
| `.github/actions/shared-env/action.yml` | Hardcode BUILD_NUMBER, remove conditionals |
| `.github/workflows/release-android.yml` | Hardcode BUILD_NUMBER in .env.version write |
| `.github/workflows/release-ios.yml` | Hardcode BUILD_NUMBER in .env.version write |
| `.github/workflows/daily-build.yml` | Hardcode BUILD_NUMBER in Setup ENV step |
| `apps/mobile/android/app/build.gradle` | Update versionCode and versionName |

## Validation Checklist

Before pushing and triggering the build, verify:
- [ ] Branch name contains `9906.17.2` and the selected build number
- [ ] `.env.version` sets `VERSION=9906.17.2`
- [ ] Build number uses today's UTC date and exceeds the checked build numbers without overflowing the two-digit suffix
- [ ] Re-checked today's `daily-build` runs (including queued/in-progress) and target store tracks right before triggering, avoiding the `19:30 UTC` scheduled run window
- [ ] For in-app full-package update testing, confirmed the starting app version is lower than `9906.17.2`
- [ ] Build number conditionals removed from shared-env
- [ ] Build number hardcoded in release-android workflow
- [ ] Build number hardcoded in release-ios workflow
- [ ] Build number hardcoded in daily-build workflow
- [ ] Android `versionCode` is the selected build number and `versionName` is `"9906.17.2"`
