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
revision=9419e569f4b655632766096b7847036ce7f7e5bc
cli="${TLA_DECISIONS_CLI:-}"
work=
scratch=
cleanup() {
  if [[ -n "$scratch" ]]; then rm -rf "$scratch"; fi
  if [[ -n "$work" ]]; then rm -rf "$work"; fi
}
trap cleanup EXIT
if [[ -z "$cli" ]]; then
  mkdir -p "$root/node_modules/.cache"
  work="$(mktemp -d "$root/node_modules/.cache/policy.XXXXXXXX")"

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
if [[ "$command" = verify ]]; then
  cd "$root"
  # Synthetic handlers exercise the runtime but cannot establish host coverage.
  yarn jest --runInBand --reporters=default --runTestsByPath \
    packages/shared/src/appUpdate/{policy,machineDispatch,stateMachineContract}.test.ts \
    packages/kit/src/components/AppUpdate/{transferMachine,updateRetry,updateMutex}.test.ts
  scratch="$(mktemp -d "$root/.update-bindings.XXXXXXXX")"
  node "$cli" instrument "$here/generated/UpdatePolicyDecisions.json" --out "$scratch/host"
  cat > "$scratch/jest.config.cjs" <<'EOF'
const path = require('node:path');
module.exports = async () => {
  const config = await require('../jest.config.js')();
  return { ...config, rootDir: path.resolve(__dirname, '..'),
    moduleNameMapper: {
      '^(.+/)?formal/generated/UpdatePolicyDecisions$': path.join(__dirname,'host','UpdatePolicyDecisions.ts'),
      ...config.moduleNameMapper,
    },
  };
};
EOF
  yarn jest --config "$scratch/jest.config.cjs" --runInBand --reporters=default --runTestsByPath \
    packages/kit/src/components/AppUpdate/useAppUpdate.test.ts packages/kit/src/components/AppUpdate/useDesktopUpdateMenu.test.tsx \
    packages/shared/src/utils/openUrlUtils.test.ts \
    packages/shared/src/modules3rdParty/auto-update/index.{desktop,native}.test.ts \
    packages/kit/src/views/AppUpdate/pages/DownloadVerify.test.tsx \
    packages/kit-bg/src/services/{ServiceAppUpdate,ServiceAppUpdate.pendingInstallTask,servicePendingInstallTask,ServiceSetting.autoDownloadAppUpdate}.test.ts
  mkdir -p "$report"
  cp "$scratch/host/bindings.jsonl" "$report/bindings.jsonl"
  args+=(--bindings "$report/bindings.jsonl" --binding-baseline "$here/bindings.json")
fi
node "$cli" "$command" "$here/UpdatePolicy.tla" "${args[@]}"
