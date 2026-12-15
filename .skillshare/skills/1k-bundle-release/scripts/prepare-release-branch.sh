#!/usr/bin/env bash
set -euo pipefail

mode=${1:?Pass check or an authorized publish}
release_branch=${2:?Pass the verified release branch}
base_sha=${3:?Pass the full fetched release commit SHA}
ref="refs/heads/$release_branch"
file=.env.version

[[ "$release_branch" == release/v* ]]
[[ "$base_sha" =~ ^[0-9a-f]{40}$ ]]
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

test "$mode" = publish
build_number=${4:?Pass the confirmed build number}
approved_blob=${5:?Pass the confirmed .env.version blob SHA}
push_remote=${6:?Pass the verified release push remote}
push_url=${7:?Pass its single verified effective push URL}
release_repo=${8:?Pass the verified release repository}
[[ "$build_number" =~ ^[0-9]{10}$ ]]
[[ "$approved_blob" =~ ^[0-9a-f]{40}$ ]]
test "$status" = " M $file"
test "$(git hash-object --path="$file" -- "$file")" = "$approved_blob"

check_remote() {
  local effective_urls remote_head
  effective_urls=$(git remote get-url --push --all -- "$push_remote" && printf '.') || return
  test "$effective_urls" = "$push_url"$'\n.' || return
  remote_head=$(git ls-remote --exit-code --heads -- "$push_url" "$ref") || return
  test "$remote_head" = "$1"$'\t'"$ref"
}

check_remote "$base_sha"
check_push_authorization() {
  node "$(dirname -- "${BASH_SOURCE[0]}")/check-branch-push.cjs" \
    "$release_repo" "$ref" "$push_url" "$release_repo"
}
check_push_authorization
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
git commit -m "chore: set BUILD_NUMBER=$build_number for bundle release"

validated_sha=$(git rev-parse --verify "$ref^{commit}")
test "$(git show -s --format='%P %T' "$validated_sha")" = "$base_sha $tree_sha"
check_push_authorization
check_remote "$base_sha"
git push --no-follow-tags -- "$push_remote" "$validated_sha:$ref"
if ! check_remote "$validated_sha"; then
  printf 'Pushed %s, but could not verify the remote release tip.\n' "$validated_sha" >&2
  exit 1
fi
printf '%s\n' "$validated_sha"
