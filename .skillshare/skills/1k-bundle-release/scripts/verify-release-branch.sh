#!/usr/bin/env bash
set -euo pipefail

pr_repo=${1:?Pass the verified PR base repository}
base_branch=${2:?Pass the verified PR base branch}
head_repo=${3:?Pass the verified PR head repository}
head_branch=${4:?Pass the verified PR head branch}
push_remote=${5:?Pass the verified push remote}
validated_sha=${6:?Pass the validated full commit SHA}
push_url=${7:?Pass its single verified effective push URL}
allowed_pr=${8:-}
[[ "$validated_sha" =~ ^[0-9a-f]{40}$ ]] || exit 1

ref="refs/heads/$head_branch"
git check-ref-format "$ref"

# GitHub repository identifiers are case-insensitive, while Git refs are exact.
head_repo_key=$(printf '%s' "$head_repo" | LC_ALL=C tr '[:upper:]' '[:lower:]')
open_prs=$(gh api --method GET --paginate "repos/$pr_repo/pulls" \
  --hostname github.com -f state=open -f "head=${head_repo_key%/*}:$head_branch" \
  --jq '.[] | [.head.repo.full_name, .head.ref, .base.ref, .html_url] | @tsv')
while IFS=$'\t' read -r repo branch base url; do
  [ "$branch" = "$head_branch" ] || continue
  [ "$base" = "$base_branch" ] || continue
  repo_key=$(printf '%s' "$repo" | LC_ALL=C tr '[:upper:]' '[:lower:]')
  if [ "$repo_key" = "$head_repo_key" ]; then
    if [ "$url" = "$allowed_pr" ]; then
      continue
    fi
    printf 'Existing PR requires separate update authorization: %s\n' "$url" >&2
    exit 1
  fi
done <<< "$open_prs"

test "$(git rev-parse --verify HEAD)" = "$validated_sha"
effective_urls=$(git remote get-url --push --all -- "$push_remote" && printf '.')
test "$effective_urls" = "$push_url"$'\n.'

remote_head=$(git ls-remote --exit-code --heads -- "$push_url" "$ref")
test "$remote_head" = "$validated_sha"$'\t'"$ref"
