#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PLATFORM="${1:?Expected ios or android}"
case "$PLATFORM" in ios|android) ;; *) echo 'Expected ios or android' >&2; exit 1 ;; esac
cd "$ROOT/apps/mobile"
EAS_CLI="$ROOT/.github/tools/eas-cli/node_modules/eas-cli/bin/run"
[[ -f "$EAS_CLI" ]] || { echo 'Install the locked CI EAS CLI first' >&2; exit 1; }
: "${EXPO_TOKEN:?EXPO_TOKEN is required}"
umask 077

cleanup() {
  if [[ "$PLATFORM" == ios ]]; then
    rm -f AscApiKey.p8 credentials.json ios/certs/dist.p12 \
      ios/certs/profile.mobileprovision ios/certs/serviceextension-profile.mobileprovision \
      ios/certs/appclip-profile.mobileprovision ios/certs/market-widget-profile.mobileprovision \
      ios/certs/liveactivity-profile.mobileprovision
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

decode_secret() {
  local name="$1" destination="$2"
  [[ -n "${!name:-}" ]] || { echo "Missing $name" >&2; exit 1; }
  printf '%s' "${!name}" | base64 -d > "$destination"
}

INTERNAL_PROFILE=production
STORE_PROFILE=production-store
if [[ "${ONEKEY_ALLOW_SKIP_GPG_VERIFICATION:-false}" == true ]]; then
  INTERNAL_PROFILE=qa-internal
  STORE_PROFILE=qa-internal-store
fi
PROFILE="$INTERNAL_PROFILE"
if [[ "${IS_WORKFLOW_RUN:-false}" == true ]]; then
  if [[ -n "${WORKFLOW_BUILD_NUMBER:-}" && "$WORKFLOW_BUILD_NUMBER" == 1000* ]]; then
    PROFILE="$INTERNAL_PROFILE"
  else
    PROFILE="$STORE_PROFILE"
  fi
elif [[ "${ENABLE_STARTUP_PROFILE:-false}" == true ]]; then
  PROFILE=qa-internal-startup-profile
fi

if [[ "$PLATFORM" == ios ]]; then
  mkdir -p ios/certs
  decode_secret ASC_API_KEY AscApiKey.p8
  decode_secret CREDENTIALS_JSON credentials.json
  decode_secret DIST_CERT_P12 ios/certs/dist.p12
  if [[ "$PROFILE" == "$STORE_PROFILE" ]]; then
    decode_secret APPSTORE_PROFILE ios/certs/profile.mobileprovision
    decode_secret APPSTORE_SERVICE_EXTENSION_PROFILE ios/certs/serviceextension-profile.mobileprovision
    decode_secret APPSTORE_APP_CLIP_PROFILE ios/certs/appclip-profile.mobileprovision
    decode_secret APPSTORE_MARKET_WIDGET_PROFILE ios/certs/market-widget-profile.mobileprovision
    decode_secret APPSTORE_LIVE_ACTIVITY_PROFILE ios/certs/liveactivity-profile.mobileprovision
  else
    decode_secret ADHOC_PROFILE ios/certs/profile.mobileprovision
    decode_secret ADHOC_SERVICE_EXTENSION_PROFILE ios/certs/serviceextension-profile.mobileprovision
    decode_secret ADHOC_APP_CLIP_PROFILE ios/certs/appclip-profile.mobileprovision
    decode_secret ADHOC_MARKET_WIDGET_PROFILE ios/certs/market-widget-profile.mobileprovision
    decode_secret ADHOC_LIVE_ACTIVITY_PROFILE ios/certs/liveactivity-profile.mobileprovision
  fi
  python3 <<'PY'
import json

path = 'credentials.json'
with open(path, encoding='utf-8') as file:
    credentials = json.load(file)
ios = credentials.get('ios')
wallet = ios.get('OneKeyWallet') if isinstance(ios, dict) else None
certificate = wallet.get('distributionCertificate') if isinstance(wallet, dict) else None
if not isinstance(certificate, dict):
    raise RuntimeError('Missing OneKeyWallet distribution certificate')
ios['OneKeyAppClip'] = {
    'distributionCertificate': certificate,
    'provisioningProfilePath': 'ios/certs/appclip-profile.mobileprovision',
}
ios['OneKeyMarketWidget'] = {
    'distributionCertificate': certificate,
    'provisioningProfilePath': 'ios/certs/market-widget-profile.mobileprovision',
}
ios['LiveActivity'] = {
    'distributionCertificate': certificate,
    'provisioningProfilePath': 'ios/certs/liveactivity-profile.mobileprovision',
}
with open(path, 'w', encoding='utf-8') as file:
    json.dump(credentials, file)
PY
fi

# Do not pass the base64 signing inputs to EAS or its subprocesses.
unset ASC_API_KEY CREDENTIALS_JSON DIST_CERT_P12 ADHOC_PROFILE \
  ADHOC_SERVICE_EXTENSION_PROFILE ADHOC_APP_CLIP_PROFILE APPSTORE_PROFILE \
  APPSTORE_SERVICE_EXTENSION_PROFILE APPSTORE_APP_CLIP_PROFILE \
  ADHOC_MARKET_WIDGET_PROFILE APPSTORE_MARKET_WIDGET_PROFILE \
  ADHOC_LIVE_ACTIVITY_PROFILE APPSTORE_LIVE_ACTIVITY_PROFILE

record_eas_build() {
  local build_profile="$1"
  local auto_submit="$2"
  local output_file="$3"
  [[ -n "${EAS_BUILD_RECORD_PATH:-}" ]] || return 0
  node - "$EAS_BUILD_RECORD_PATH" "$output_file" "$PLATFORM" "$build_profile" "$auto_submit" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');

const { easProjectIdentifiers } = require('../../development/scripts/eas-project');
const [recordPath, outputPath, platform, profile, autoSubmitFlag] = process.argv.slice(2);
const raw = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8').trim() : '';
if (!raw) {
  process.exit(0);
}
let parsed;
try {
  parsed = JSON.parse(raw);
} catch {
  // Some EAS CLI versions emit log lines before JSON; extract the final JSON value if present.
  const firstBrace = raw.search(/[\[{]/u);
  if (firstBrace < 0) process.exit(0);
  parsed = JSON.parse(raw.slice(firstBrace));
}
const items = Array.isArray(parsed) ? parsed : [parsed];
const existing = fs.existsSync(recordPath)
  ? JSON.parse(fs.readFileSync(recordPath, 'utf8'))
  : [];
const sourceCommit = process.env.WORKFLOW_GITHUB_SHA || process.env.GITHUB_SHA || '';
const appVersion = process.env.BUILD_APP_VERSION || '';
const buildNumber = process.env.BUILD_NUMBER || process.env.WORKFLOW_BUILD_NUMBER || '';
const skipGpg = process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION === 'true';

for (const item of items) {
  if (!item || typeof item !== 'object') continue;
  const { fullName, id } = easProjectIdentifiers(item);
  existing.push({
    project: fullName || id || '',
    buildId: item.id || '',
    platform,
    profile,
    sourceCommit,
    appVersion,
    buildNumber,
    autoSubmit: autoSubmitFlag === 'true',
    eligibleForOfficialOtaBase: profile === 'production-store' && !skipGpg,
  });
}
fs.mkdirSync(path.dirname(path.resolve(recordPath)), { recursive: true });
fs.writeFileSync(recordPath, JSON.stringify(existing, null, 2) + '\n');
NODE
}

run_eas_build() {
  local build_profile="$1"
  local auto_submit="$2"
  local cmd_args=("${ARGS[@]}" "--profile=${build_profile}")
  if [[ "$auto_submit" == true ]]; then
    cmd_args+=(--auto-submit)
  fi
  local output_file
  output_file="$(mktemp)"
  local status=0
  if node "$EAS_CLI" "${cmd_args[@]}" > "$output_file"; then
    cat "$output_file"
    if ! record_eas_build "$build_profile" "$auto_submit" "$output_file"; then
      echo "::warning::Failed to record EAS build metadata for profile=${build_profile}" >&2
    fi
  else
    status=$?
    cat "$output_file"
  fi
  rm -f "$output_file"
  return "$status"
}

ARGS=(build --platform "$PLATFORM" --non-interactive --no-wait --json)
if [[ "$PLATFORM" == android ]]; then
  ARGS+=(--resource-class large)
  if [[ "$PROFILE" == "$STORE_PROFILE" ]]; then
    run_eas_build "$INTERNAL_PROFILE" false
  fi
fi
if [[ "$PROFILE" == "$STORE_PROFILE" ]]; then
  run_eas_build "$PROFILE" true
else
  run_eas_build "$PROFILE" false
fi
