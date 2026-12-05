---
name: 1k-app-upgrade-test
description: Create test versions to verify app auto-update functionality and version migration.
allowed-tools: Read, Grep, Glob, Write, Edit, Bash
disable-model-invocation: true
---

# Test Version Creation

Automates creation of test version branches with hardcoded build configurations for testing app upgrade functionality and version migration flows.

## Version and Build Number

Use `9906.17.2` as the app version for every upgrade-test build. Do not derive it from the production version being tested.

Use `YYYYMMDDNN` for the build number. Keep today's UTC date (`date -u +%Y%m%d`, matching daily CI) and increase only the last two digits (`01–99`). Check the build being upgraded from, today's issued builds, and the latest build on each target store track. Choose the lowest unused same-day build number higher than those builds.

If no higher number is available today, stop and report the blocker; never use a future date to make the build number higher. A future-dated Android `versionCode` can block later daily builds from being accepted by Google Play.

## Workflow

### Step 1: Select the Build Number

Set `BUILD_NUMBER` to the number selected above. If the UTC date changes before the build starts, select a new number for that day.

### Step 2: Create Branch

```bash
TEST_BRANCH="v9906.17.2-${BUILD_NUMBER}"
git switch -c "$TEST_BRANCH"
```

### Step 3: Modify Configuration Files

Update these files in order:

1. **`.env.version`**
   - Set `VERSION=9906.17.2`

2. **`.github/actions/shared-env/action.yml`**
   - Set `BUILD_NUMBER` to the selected build number

3. **`.github/workflows/release-android.yml`**
   - Hardcode BUILD_NUMBER in "Write .env.version" step

4. **`.github/workflows/release-ios.yml`**
   - Hardcode BUILD_NUMBER in "Write .env.version" step

5. **`.github/workflows/daily-build.yml`**
   - Hardcode BUILD_NUMBER in "Setup ENV" step

6. **`apps/mobile/android/app/build.gradle`**
   - Set `versionCode` to the selected build number and `versionName` to `9906.17.2`

### Step 4: Commit and Push

Follow the [validation and push steps](references/rules/upgrade-test-version.md#step-4-commit-and-push) for the test branch.

## Files to Modify

| File | What to Update |
|------|----------------|
| `.env.version` | VERSION |
| `.github/actions/shared-env/action.yml` | Hardcode BUILD_NUMBER, remove conditionals |
| `.github/workflows/release-android.yml` | Hardcode BUILD_NUMBER in .env.version write |
| `.github/workflows/release-ios.yml` | Hardcode BUILD_NUMBER in .env.version write |
| `.github/workflows/daily-build.yml` | Hardcode BUILD_NUMBER in Setup ENV step |
| `apps/mobile/android/app/build.gradle` | versionCode, versionName |

## Detailed Guide

For comprehensive test version creation workflow with examples, see [upgrade-test-version.md](references/rules/upgrade-test-version.md).

Topics covered:
- Version number format and conventions
- Build number selection
- Step-by-step file modification instructions
- Configuration file examples
- Git workflow for test versions
- QA testing considerations

## When to Use This Skill

- Creating test builds for QA upgrade testing
- Testing version migration flows
- Verifying app upgrade functionality
- Creating release candidates with specific build numbers
- Testing version-specific features or fixes

## Related Skills

- `/1k-dev-commands` - Git and development workflow conventions
- `/1k-dev-commands` - Build and release commands
