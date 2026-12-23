#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../../../.." && pwd)"

# Pin the immutable v1.7.4 release rather than v1.8.0, which tracks tlaplus's
# mutable rolling build and changes its tla2tools.jar digest on upstream rebuilds.
TLA_VERSION="v1.7.4"
TLA_SHA256="936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
TLA_URL="https://github.com/tlaplus/tlaplus/releases/download/${TLA_VERSION}/tla2tools.jar"

CACHE_DIR="${REPO_ROOT}/node_modules/.cache/tla"
JAR_PATH="${CACHE_DIR}/tla2tools-${TLA_VERSION}.jar"

verify_sha256() {
  local file="$1"
  local expected="$2"
  local actual
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$file" | awk '{print $1}')"
  elif command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$file" | awk '{print $1}')"
  else
    echo "Error: neither sha256sum nor shasum is available" >&2
    exit 1
  fi
  if [ "$actual" != "$expected" ]; then
    echo "Error: SHA-256 mismatch for ${file}: expected ${expected}, got ${actual}" >&2
    rm -f "$file"
    exit 1
  fi
}

mkdir -p "$CACHE_DIR"
if [ ! -f "$JAR_PATH" ]; then
  echo "Downloading tla2tools.jar (${TLA_VERSION})..."
  curl -fsSL -o "${JAR_PATH}.tmp" "$TLA_URL"
  verify_sha256 "${JAR_PATH}.tmp" "$TLA_SHA256"
  mv "${JAR_PATH}.tmp" "$JAR_PATH"
else
  verify_sha256 "$JAR_PATH" "$TLA_SHA256"
fi

if ! command -v java >/dev/null 2>&1; then
  echo "Error: java is required to run TLC model checker" >&2
  exit 1
fi

bash "$SCRIPT_DIR/generate.sh" --check "$JAR_PATH"

TMP_META="$(mktemp -d)"
trap 'rm -rf "$TMP_META"' EXIT

cd "$SCRIPT_DIR"

echo "=== [1/3] SANY syntax & semantic check ==="
java -cp "$JAR_PATH" tla2sany.SANY "${SCRIPT_DIR}/UpdateModule.tla"

echo "=== [2/3] TLC Safety verification (Versions={1,2}, Workers={1,2}) ==="
java -XX:+UseParallelGC -cp "$JAR_PATH" tlc2.TLC \
  -workers auto \
  -cleanup \
  -metadir "$TMP_META/safety" \
  -config "${SCRIPT_DIR}/UpdateModule.safety.cfg" \
  "${SCRIPT_DIR}/UpdateModule.tla"

echo "=== [3/3] TLC Safety + Liveness verification (Versions={1}, Workers={1,2}) ==="
java -XX:+UseParallelGC -cp "$JAR_PATH" tlc2.TLC \
  -workers auto \
  -cleanup \
  -metadir "$TMP_META/liveness" \
  -config "${SCRIPT_DIR}/UpdateModule.liveness.cfg" \
  "${SCRIPT_DIR}/UpdateModule.tla"

echo "All TLA+ formal checks passed."
