#!/usr/bin/env bash
set -euo pipefail

pr_repo=${1:?Pass the verified PR base repository}
pr_number=${2:?Pass the PR number}
head_repo=${3:?Pass the verified PR head repository}
head_branch=${4:?Pass the verified PR head branch}
previous_sha=${5:?Pass the pre-edit PR head SHA}
validated_sha=${6:?Pass the validated local commit SHA}
push_remote=${7:?Pass the verified push remote}
push_url=${8:?Pass its single verified effective push URL}
authorization_tool=${9:?Pass the absolute pinned path to check-branch-push.cjs}
[[ "$authorization_tool" = /* ]]

ref="refs/heads/$head_branch"
git check-ref-format "$ref"
local_sha=$(git rev-parse --verify HEAD)
test "$local_sha" = "$validated_sha"
# Keep trailing newlines so empty or additional URL entries cannot be hidden.
effective_urls=$(git remote get-url --push --all -- "$push_remote" && printf '.')
IFS= read -r effective_url <<< "$effective_urls"
test -n "$effective_url"
test "$effective_urls" = "$effective_url"$'\n.'
test "$effective_url" = "$push_url"

read_pr_head() {
  gh pr view "$pr_number" --repo "github.com/$pr_repo" --json state,headRepositoryOwner,headRepository,headRefName,headRefOid --jq \
    '[.state, .headRepositoryOwner.login + "/" + .headRepository.name, .headRefName, .headRefOid] | join(":")'
}

before=$(read_pr_head)
if [ "$before" != "OPEN:$head_repo:$head_branch:$previous_sha" ]; then
  printf '%s\n' 'The PR must be open and still point to the verified pre-edit head.' >&2
  exit 1
fi
node "$authorization_tool" "$head_repo" "$ref" "$push_url" "$pr_repo" \
  "https://github.com/$pr_repo/pull/$pr_number"
# Recheck the push URL after the paginated lookup.
effective_urls=$(git remote get-url --push --all -- "$push_remote" && printf '.')
test "$effective_urls" = "$push_url"$'\n.'
# Address the verified remote explicitly so Git uses its configured transport.
git push --no-follow-tags -- "$push_remote" "$validated_sha:$ref"
if ! after=$(read_pr_head) || [ "$after" != "OPEN:$head_repo:$head_branch:$validated_sha" ]; then
  printf 'Pushed %s, but could not verify it as the open PR head. Stop before replying or resolving threads.\n' "$validated_sha" >&2
  exit 1
fi
