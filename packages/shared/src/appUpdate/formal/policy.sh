#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../../../.." && pwd)"
export PATH="$root/node_modules/.bin:$PATH"
export TLA2TOOLS_JAR="${TLA2TOOLS_JAR:-$root/node_modules/.cache/tla/tla2tools-v1.7.4.jar}"
command="${1:-verify}"
case "$command" in
  generate|check|verify|inspect) ;;
  *) echo "Usage: policy.sh [generate|check|verify|inspect]" >&2; exit 2 ;;
esac

# Build the pinned CLI in isolation until a released dev dependency supports
# single-target verification. Do not install or execute a workspace lifecycle.
revision=38da712c2576e994547be4c80ce0accd31d70aff
cli="${TLA_DECISIONS_CLI:-}"
if [[ -z "$cli" ]]; then
  mkdir -p "$root/node_modules/.cache"
  work="$(mktemp -d "$root/node_modules/.cache/policy.XXXXXXXX")"
  trap 'rm -rf "$work"' EXIT
  git init -q "$work"
  git -C "$work" remote add origin https://github.com/OneKeyHQ/app-modules.git
  git -C "$work" fetch --quiet --depth 1 --no-tags origin "$revision"
  test "$(git -C "$work" rev-parse FETCH_HEAD)" = "$revision"
  git -C "$work" checkout -q "$revision" -- native-modules/tla-decision-codegen
  tool="$work/native-modules/tla-decision-codegen"
  tsc -p "$tool/tsconfig.json"
  cli="$tool/lib/cli.js"
fi

report="${UPDATE_POLICY_REPORT:-$root/node_modules/.cache/update-policy}"
args=()
if [[ "$command" = inspect ]]; then
  args+=(--out "$report")
else
  args+=(--targets ts --out "$here/generated")
  if [[ "$command" = verify ]]; then
    args+=(--strict-commands --report "$report")
  fi
fi
if [[ -n "${UPDATE_POLICY_BASELINE:-}" && ( "$command" = verify || "$command" = inspect ) ]]; then
  args+=(--baseline "$UPDATE_POLICY_BASELINE")
fi
node "$cli" "$command" "$here/UpdatePolicy.tla" "${args[@]}"
