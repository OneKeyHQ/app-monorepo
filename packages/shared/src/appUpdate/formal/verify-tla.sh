#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../../../.." && pwd)"

TLA_VERSION="v1.8.0"
TLA_SHA256="28db9aefb82351b746c3d87cfab58a9c82ae704ebcc9ee7544b79e68462d6f1b"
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

TMP_META="$(mktemp -d)"
trap 'rm -rf "$TMP_META"' EXIT

echo "=== [1/4] SANY syntax & semantic check ==="
java -cp "$JAR_PATH" tla2sany.SANY "${SCRIPT_DIR}/UpdateModule.tla"

echo "=== [2/4] TLC Safety verification (Versions={1,2}, Workers={1,2}) ==="
java -XX:+UseParallelGC -cp "$JAR_PATH" tlc2.TLC \
  -workers auto \
  -cleanup \
  -metadir "$TMP_META/safety" \
  -config "${SCRIPT_DIR}/UpdateModule.safety.cfg" \
  "${SCRIPT_DIR}/UpdateModule.tla"

echo "=== [3/4] TLC Safety + Liveness verification (Versions={1}, Workers={1}) ==="
java -XX:+UseParallelGC -cp "$JAR_PATH" tlc2.TLC \
  -workers auto \
  -cleanup \
  -metadir "$TMP_META/liveness" \
  -config "${SCRIPT_DIR}/UpdateModule.liveness.cfg" \
  "${SCRIPT_DIR}/UpdateModule.tla"

echo "=== [4/4] AppUpdate architecture & V1-V9 contract check ==="
node "${SCRIPT_DIR}/check-app-update-contract.cjs"

echo "All TLA+ formal and architecture contract checks passed."
