#!/usr/bin/env bash
set -euo pipefail

build_number="$INPUT_BUILD_NUMBER"
bundle_version="$INPUT_BUNDLE_VERSION"
if [[ "$DIRECT_DISPATCH" == true ]]; then
  bundle_version="$BUILD_BUNDLE_VERSION"
elif [[ ! "$build_number" =~ ^[0-9]+$ ]]; then
  echo '::error::Invalid caller build number.'
  exit 1
fi
if [[ ! "$bundle_version" =~ ^[0-9]+$ ]]; then
  echo '::error::Invalid desktop bundle version.'
  exit 1
fi

if [[ "$DIRECT_DISPATCH" == true || "$BUILD_SOURCE" == bundle-dev || -n "$TARGET_APP_VERSION" || -n "$TARGET_BUILD_NUMBER" ]]; then
  if [[ "$TARGET_APP_VERSION" != "$BUILD_APP_VERSION" || -z "$TARGET_APP_VERSION" || ! "$TARGET_BUILD_NUMBER" =~ ^[1-9][0-9]*$ ]]; then
    echo '::error::The target desktop shell does not match the candidate app version or has no valid build number.'
    exit 1
  fi
  if [[ -f .env.version ]]; then
    fixed_build_number=$(sed -n 's/^BUILD_NUMBER=//p' .env.version)
    if [[ -n "$fixed_build_number" && "$TARGET_BUILD_NUMBER" != "$fixed_build_number" ]]; then
      echo '::error::The target desktop shell conflicts with the fixed release build number.'
      exit 1
    fi
  fi
  build_number="$TARGET_BUILD_NUMBER"
fi

printf 'BUILD_NUMBER=%s\nBUILD_BUNDLE_VERSION=%s\n' "$build_number" "$bundle_version" >> "$GITHUB_ENV"
# Avoid in-place sed flags so this works with both GNU and BSD sed.
renderer_env=$(sed -e "s/^BUNDLE_VERSION=.*/BUNDLE_VERSION=$bundle_version/" -e "s/^CI_BUILD_NUMBER=.*/CI_BUILD_NUMBER=$build_number/" .env)
printf '%s\n' "$renderer_env" > .env
