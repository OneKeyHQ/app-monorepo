#!/usr/bin/env bash
set -euo pipefail

base_remote=${1:?Pass the verified base remote}
release=${2:-}
if [[ -z "$release" ]]; then
  current_branch=$(git branch --show-current)
  if [[ "$current_branch" == release/v* ]]; then
    release=$current_branch
  fi
fi

if [[ -n "$release" ]]; then
  [[ "$release" == release/v* ]]
  git check-ref-format "refs/heads/$release"
  refs=$(git ls-remote --exit-code --heads -- "$base_remote" "refs/heads/$release")
  awk -v ref="refs/heads/$release" '$2 == ref { found=1 } END { exit !found }' <<< "$refs"
else
  # Git sorts version refs before stripping the full refs/heads/ prefix.
  release=$(git ls-remote --exit-code --heads --sort=-version:refname -- "$base_remote" 'refs/heads/release/v*' |
    awk '$2 !~ /mock/ && !found { sub(/^refs\/heads\//, "", $2); print $2; found=1 }')
fi

test -n "$release"
printf '%s\n' "$release"
