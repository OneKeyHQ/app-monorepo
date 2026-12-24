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
scratch=
replay=
cleanup() {
  if [[ -n "$replay" ]]; then rm -rf "$replay"; fi
  if [[ -n "$scratch" ]]; then rm -rf "$scratch"; fi
}
trap cleanup EXIT

report="${UPDATE_POLICY_REPORT:-$root/node_modules/.cache/update-policy}"
startup=(--targets ts --sync --out "$here/generated")
if [[ "$command" = verify ]]; then
  startup+=(--strict-commands --report "$report" --replay-native)
elif [[ "$command" = inspect ]]; then
  startup=(--out "$report")
fi
node "$cli" "$command" "$here/StartupPolicy.tla" "${startup[@]}"
if [[ "$command" = inspect ]]; then
  args=(--out "$report")
  if [[ -n "${UPDATE_POLICY_BASELINE:-}" ]]; then
    args+=(--baseline "$UPDATE_POLICY_BASELINE")
  fi
  node "$cli" inspect "$here/UpdatePolicy.tla" "${args[@]}"
  exit 0
fi
args=("$here/UpdatePolicy.tla" --targets ts --owner --out "$here/generated")
if [[ "$command" = verify ]]; then
  node "$cli" check "${args[@]}"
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
    packages/shared/src/appUpdate/{policy,machineDispatch,stateMachineContract}.test.ts \
    packages/kit/src/components/AppUpdate/{transferMachine,updateMutex}.test.ts
  scratch="$(mktemp -d "$root/.update-bindings.XXXXXXXX")"
  node "$cli" instrument --owner "$here/generated/UpdatePolicyDecisions.json" --out "$scratch/host"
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
  # Compile standalone probes outside the App tsconfig hierarchy.
  replay="$(mktemp -d)"
  # Give post-action replay headroom above the CLI's 512 MiB default.
  _JAVA_OPTIONS="-Xmx1024m${_JAVA_OPTIONS:+ $_JAVA_OPTIONS}" \
    node "$here/verify-replay.mjs" "$replay" "$report"
else
  node "$cli" "$command" "${args[@]}"
fi
