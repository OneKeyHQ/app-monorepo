#!/usr/bin/env bash
set -euo pipefail

mode=${1:?Pass check or commit}
release_branch=${2:?Pass the verified release branch}
base_sha=${3:?Pass the full fetched release commit SHA}
ref="refs/heads/$release_branch"
file=.env.version

[[ "$release_branch" == release/v* ]] || exit 1
[[ "$base_sha" =~ ^[0-9a-f]{40}$ ]] || exit 1
git check-ref-format "$ref"

check_base() {
  test "$(git symbolic-ref -q HEAD)" = "$ref" &&
    test "$(git rev-parse --verify HEAD)" = "$base_sha"
}

if ! check_base; then
  printf '%s\n' 'Start on the verified release branch at its fetched tip.' >&2
  exit 1
fi
status=$(git status --porcelain --untracked-files=all)
if [ "$mode" = check ]; then
  test -z "$status"
  git cat-file -e "$base_sha:$file"
  exit
fi

test "$mode" = commit
build_number=${4:?Pass the confirmed build number}
approved_blob=${5:?Pass the confirmed .env.version blob SHA}
[[ "$build_number" =~ ^[0-9]{10}$ ]] || exit 1
[[ "$approved_blob" =~ ^[0-9a-f]{40}$ ]] || exit 1
test "$status" = " M $file"
test "$(git hash-object --path="$file" -- "$file")" = "$approved_blob"

check_base
git add -- "$file"
test "$(git rev-parse --verify ":$file")" = "$approved_blob"
test "$(git diff --cached --name-status --no-renames "$base_sha" --)" = $'M\t'"$file"
summary=$(git diff --cached --summary "$base_sha" --)
test -z "$summary"

# Preserve trailing newlines when comparing the contents around BUILD_NUMBER.
without_build_number() {
  git cat-file blob "$1" | sed '/^BUILD_NUMBER=/d' && printf '.'
}
test "$(git cat-file blob "$approved_blob" | grep '^BUILD_NUMBER=')" = "BUILD_NUMBER=$build_number"
baseline=$(without_build_number "$base_sha:$file")
approved=$(without_build_number "$approved_blob")
test "$baseline" = "$approved"

tree_sha=$(git write-tree)
git commit -m "chore: set BUILD_NUMBER=$build_number for bundle release" >&2

validated_sha=$(git rev-parse --verify "$ref^{commit}")
test "$(git show -s --format='%P %T' "$validated_sha")" = "$base_sha $tree_sha"
printf '%s\n' "$validated_sha"
