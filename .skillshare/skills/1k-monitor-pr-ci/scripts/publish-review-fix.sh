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
  gh pr view "$pr_number" --repo "$pr_repo" --json headRepositoryOwner,headRepository,headRefName,headRefOid --jq \
    '[.headRepositoryOwner.login + "/" + .headRepository.name, .headRefName, .headRefOid] | join(":")'
}

before=$(read_pr_head)
test "$before" = "$head_repo:$head_branch:$previous_sha"
# Address the verified remote explicitly so Git uses its configured transport.
git push --no-follow-tags -- "$push_remote" "$validated_sha:$ref"
after=$(read_pr_head)
test "$after" = "$head_repo:$head_branch:$validated_sha"
