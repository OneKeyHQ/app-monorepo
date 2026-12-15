---
name: 1k-app-upgrade-test
description: Create test versions to verify app auto-update functionality and version migration.
allowed-tools: Read, Grep, Glob, Write, Edit, Bash
disable-model-invocation: true
---

# Test Version Creation

Use the mobile release workflows to build the fixed upgrade-test version for app upgrade and version migration testing.

## Version and Build Number

Use `9906.17.2` as the app version for every upgrade-test build. Do not derive it from the production version being tested or invent new `990x` versions; keeping one fixed test version prevents ad-hoc `990x` entries from crowding production `6.x` releases in App Store Connect.

Because in-app update detection (`resolveUpdateDecision`) only treats a strictly higher app semver as a full app-shell update (equal app versions only compare JS bundle versions), start in-app full-package upgrade tests from a lower app version (such as a production release or `6.x` daily build). To re-test an in-app full upgrade, reinstall a lower starting version rather than bumping `9906.17.2`. Increasing only `BUILD_NUMBER` on `9906.17.2` still covers store/overwrite installs (Google Play, TestFlight) and JS bundle updates.

Use `YYYYMMDDNN` for the build number. Keep today's UTC date (`date -u +%Y%m%d`, matching daily CI) and increase only the last two digits (`01–99`). Check the build being upgraded from, today's `daily-build` runs (including queued/in-progress runs), and the latest build on each target store track. Choose the lowest unused same-day build number higher than those builds.

If no higher number is available today, stop and report the blocker; never use a future date to make the build number higher. A future-dated Android `versionCode` can block later daily builds from being accepted by Google Play.

Because `.github/workflows/daily-build.yml` allocates `YYYYMMDD01..99` sequentially from UTC daily runs (including the scheduled `19:30 UTC` build and manual dispatches), prepare the test branch right before triggering the build and avoid running across the `19:30 UTC` window.

## Workflow

1. Select a build number and recheck today's daily runs and the relevant store tracks. Follow the [build number checks](references/rules/upgrade-test-version.md#step-1-select-the-build-number).
2. Create `v9906.17.2-${BUILD_NUMBER}` at the current default-branch commit after the upgrade workflow changes are deployed. Push the branch at that commit with no additional commits. The mobile workflows verify that the upstream commit is equal to or an ancestor of their event commit.
3. Trigger `daily-build` on the test branch with GPG verification enabled. The branch supplies the build number for the UTC day, and the mobile workflows apply `9906.17.2` when building their event commit. This path generates internal mobile builds.
4. For a store overwrite test, use the [explicit mobile store submission](references/rules/upgrade-test-version.md#step-3-approve-a-store-overwrite-test). Check the target store build number again and prepare dedicated devices, test data backups and lower-version packages before confirming recovery.

## Detailed Guide

For comprehensive test version creation workflow with examples, see [upgrade-test-version.md](references/rules/upgrade-test-version.md).

Topics covered:
- Version number format and conventions
- Build number selection
- Protected mobile store submission and device recovery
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
