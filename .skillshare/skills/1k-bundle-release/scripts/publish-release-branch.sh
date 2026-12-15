#!/usr/bin/env bash
set -euo pipefail

pr_repo=${1:?Pass the verified PR base repository}
base_branch=${2:?Pass the verified PR base branch}
head_repo=${3:?Pass the verified PR head repository}
head_branch=${4:?Pass the verified PR head branch}
push_remote=${5:?Pass the verified push remote}
mode=${6:?Pass check or an authorized push}
validated_sha=${7:?Pass the validated full commit SHA}
push_url=${8:?Pass the verified effective push URL}
allowed_pr=${9:-}
[ "$mode" = check ] || [ "$mode" = push ]
[[ "$validated_sha" =~ ^[0-9a-f]{40}$ ]]

ref="refs/heads/$head_branch"
git check-ref-format "$ref"

if [ "$mode" = push ]; then
  node "$(dirname -- "${BASH_SOURCE[0]}")/check-branch-push.cjs" \
    "$head_repo" "$ref" "$push_url" "$pr_repo" "$allowed_pr" "$base_branch"
else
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
fi

# Recheck mutable local inputs after the PR lookup. Push the validated object
# even if the branch moves again between this check and Git reading the refspec.
test "$(git rev-parse --verify HEAD)" = "$validated_sha"
effective_urls=$(git remote get-url --push --all -- "$push_remote" && printf '.')
test "$effective_urls" = "$push_url"$'\n.'

if [ "$mode" = push ]; then
  git push --no-follow-tags -- "$push_remote" "$validated_sha:$ref"
fi
remote_head=$(git ls-remote --exit-code --heads -- "$push_url" "$ref")
test "$remote_head" = "$validated_sha"$'\t'"$ref"
