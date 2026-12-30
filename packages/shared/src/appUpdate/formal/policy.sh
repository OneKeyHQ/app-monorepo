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

cli="$root/node_modules/.bin/tla-decisions"
report="${UPDATE_POLICY_REPORT:-$root/node_modules/.cache/update-policy}"

# Keep intermediate tables and standalone compilers outside the App tree.
work="$(mktemp -d)"
scratch=
cleanup() {
  rm -rf "$work"
  if [[ -n "$scratch" ]]; then rm -rf "$scratch"; fi
}
trap cleanup EXIT

git_base="${UPDATE_POLICY_GIT_BASE:-}"
if [[ -z "$git_base" ]]; then
  if git -C "$root" rev-parse --verify origin/x >/dev/null 2>&1; then
    git_base="$(git -C "$root" merge-base HEAD origin/x 2>/dev/null || true)"
  elif git -C "$root" rev-parse --verify HEAD~1 >/dev/null 2>&1; then
    git_base="HEAD~1"
  fi
fi

if [[ -z "${UPDATE_POLICY_BASELINE:-}" && -n "$git_base" ]]; then
  policy_rel="packages/shared/src/appUpdate/formal/UpdatePolicy.tla"
  if git -C "$root" cat-file -e "${git_base}:${policy_rel}" 2>/dev/null; then
    mkdir -p "$work/baseline"
    git -C "$root" show "${git_base}:${policy_rel}" > "$work/baseline/UpdatePolicy.tla"
    export UPDATE_POLICY_BASELINE="$work/baseline/UpdatePolicy.tla"
  fi
fi

if [[ -z "${STARTUP_POLICY_BASELINE:-}" && -n "$git_base" ]]; then
  startup_rel="packages/shared/src/appUpdate/formal/StartupPolicy.tla"
  if git -C "$root" cat-file -e "${git_base}:${startup_rel}" 2>/dev/null; then
    mkdir -p "$work/baseline"
    git -C "$root" show "${git_base}:${startup_rel}" > "$work/baseline/StartupPolicy.tla"
    export STARTUP_POLICY_BASELINE="$work/baseline/StartupPolicy.tla"
  fi
fi

if [[ "$command" = inspect ]]; then
  node "$here/extract-host-map.mjs" --policy StartupPolicy --out "$work/startup-host-map.json"
  node "$here/extract-host-map.mjs" --policy UpdatePolicy --bindings "$report/bindings.jsonl" --out "$work/update-host-map.json"
  startup_args=(--out "$report" --host-map "$work/startup-host-map.json")
  if [[ -n "${STARTUP_POLICY_BASELINE:-}" ]]; then
    startup_args+=(--baseline "$STARTUP_POLICY_BASELINE")
  fi
  args=(--out "$report" --host-map "$work/update-host-map.json")
  if [[ -n "${UPDATE_POLICY_BASELINE:-}" ]]; then
    args+=(--baseline "$UPDATE_POLICY_BASELINE")
  fi
  node "$cli" inspect "$here/StartupPolicy.tla" "${startup_args[@]}"
  node "$cli" inspect "$here/UpdatePolicy.tla" "${args[@]}"
  exit 0
fi

startup=("$here/StartupPolicy.tla" --targets ts --sync --out "$work")
node "$cli" generate "${startup[@]}"
node "$cli" generate "$here/UpdatePolicy.tla" --targets ts --owner --out "$work"
if [[ "$command" = generate ]]; then
  mkdir -p "$here/generated"
  cp "$work"/*.ts "$here/generated/"
  exit 0
fi
for source in "$work"/*.ts; do
  cmp "$source" "$here/generated/${source##*/}"
done
if [[ "$command" = verify ]]; then
  node "$here/extract-host-map.mjs" --policy StartupPolicy --out "$work/startup-host-map.json"
  startup_verify=("${startup[@]}" --strict-commands --report "$report" --replay-native --host-map "$work/startup-host-map.json")
  if [[ -n "${STARTUP_POLICY_BASELINE:-}" ]]; then
    startup_verify+=(--baseline "$STARTUP_POLICY_BASELINE")
  fi
  node "$cli" verify "${startup_verify[@]}"
  cd "$root"
  # Synthetic handlers exercise the runtime but cannot establish host coverage.
  yarn jest --runInBand --reporters=default --runTestsByPath \
    packages/kit/src/provider/Bootstrap.intercom.test.tsx \
    packages/kit/src/{provider/SplashProvider,routes/config/coldStartOnboardingState}.test.ts \
    packages/kit-bg/src/services/__tests__/ServiceAppUpdate.otaTelemetry.test.ts \
    packages/kit-bg/src/desktopApis/DesktopApiAppUpdate.test.ts \
    apps/desktop/app/libs/{appQuitHandlers,rendererRecoveryHandlers}.test.ts \
    packages/kit/src/components/AppUpdate/updateDialogs.test.tsx \
    packages/shared/src/modules3rdParty/auto-update/error.test.ts \
    packages/shared/src/appUpdate/{policy,machineDispatch,stateMachineContract,hostMap}.test.ts \
    packages/kit/src/components/AppUpdate/{transferMachine,updateMutex}.test.ts
  scratch="$(mktemp -d "$root/.update-bindings.XXXXXXXX")"
  node "$cli" instrument --owner "$work/UpdatePolicyDecisions.json" --out "$scratch/host"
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
    packages/kit/src/components/AppUpdate/updateRetry.test.ts packages/kit/src/components/AppUpdate/useAppUpdate.test.ts packages/kit/src/components/AppUpdate/useDesktopUpdateMenu.test.tsx \
    packages/shared/src/utils/openUrlUtils.test.ts \
    packages/shared/src/modules3rdParty/auto-update/index.{desktop,native}.test.ts \
    packages/kit/src/views/AppUpdate/pages/DownloadVerify.test.tsx \
    packages/kit-bg/src/services/{ServiceAppUpdate,ServiceAppUpdate.pendingInstallTask,servicePendingInstallTask,ServiceSetting.autoDownloadAppUpdate}.test.ts
  mkdir -p "$report"
  cp "$scratch/host/bindings.jsonl" "$report/bindings.jsonl"
  # Give post-action replay headroom above the CLI's 512 MiB default.
  _JAVA_OPTIONS="-Xmx1024m${_JAVA_OPTIONS:+ $_JAVA_OPTIONS}" \
    node "$here/verify-replay.mjs" "$work" "$report"
fi
