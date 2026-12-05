# Creating Upgrade Test Version

Automates the creation of test version branches with hardcoded build configurations for testing app upgrade functionality and version migration flows.

## Workflow

### Step 1: Select the Build Number

Follow the [version and build number rule](../../SKILL.md#version-and-build-number) and set `BUILD_NUMBER` to the selected value.

For example, on UTC date `20260113`, if the highest relevant build number is `2026011307`, choose `2026011308`. If the highest is `2026011399` or already has a later date, there is no valid number for that day.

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

Run the validation checklist below and stage only the test-build configuration files. Commit and push the test branch only as authorized.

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

Before pushing, verify:
- [ ] Branch name contains `9906.17.2` and the selected build number
- [ ] `.env.version` sets `VERSION=9906.17.2`
- [ ] Build number uses today's UTC date and exceeds the checked build numbers without overflowing the two-digit suffix
- [ ] Build number conditionals removed from shared-env
- [ ] Build number hardcoded in release-android workflow
- [ ] Build number hardcoded in release-ios workflow
- [ ] Build number hardcoded in daily-build workflow
- [ ] Android `versionCode` is the selected build number and `versionName` is `"9906.17.2"`
