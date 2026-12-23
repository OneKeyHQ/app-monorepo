#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
root="$(git rev-parse --show-toplevel)"
mode="${1:---check}"
case "$mode" in --check|--write) ;; *) exit 2 ;; esac
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
version="$(sed 's/.*:v//' lean-toolchain)"
lean --version | grep -F "version $version,"
if grep -nE '(^|[^[:alnum:]_])(sorry|admit|axiom)([^[:alnum:]_]|$)' Policy.lean Generate.lean; then
  echo 'Unproven declarations are not permitted' >&2
  exit 1
fi
export LEAN_PATH="$tmp"
lean -DwarningAsError=true -o "$tmp/Policy.olean" Policy.lean
lean -DwarningAsError=true --run Generate.lean "$tmp"
"$root/node_modules/.bin/oxfmt" --stdin-filepath ../stateMachine.generated.ts < "$tmp/stateMachine.generated.ts" > "$tmp/formatted.ts"
mv "$tmp/formatted.ts" "$tmp/stateMachine.generated.ts"
for file in ../stateMachine.generated.ts UpdatePolicy.tla; do
  if [[ "$mode" == --write ]]; then
    cp "$tmp/${file##*/}" "$file"
  else
    diff -u "$file" "$tmp/${file##*/}"
  fi
done
if [[ "$mode" == --check ]]; then
  node --experimental-transform-types check-parity.mjs "$tmp"
  jar="${2:-$root/node_modules/.cache/tla/tla2tools-v1.7.4.jar}"
  (cd "$tmp" && java -cp "$jar" tlc2.TLC -workers 1 PolicyParity.tla)
fi
