#!/usr/bin/env node
/* cspell:words prebundle */

/**
 * Unified change detector for the 4 post-merge dev-artifact workflows:
 *   - web-embed-prebundle.yml
 *   - metro-dev-prebundle.yml
 *   - mobile-dev-shell-android.yml
 *   - mobile-dev-shell-ios-simulator.yml
 *
 * Design intent (CI performance):
 * Each artifact's exact OCI tag requires inspecting the resolved dependency
 * graph or installed native module ABI, which previously forced 4 separate
 * workflows to boot 4 VMs and run 4 full `yarn install` passes on every push
 * to `x` (60-80% no-op). This script runs a fast, zero-install path pre-filter
 * so `dev-artifacts-dispatch.yml` exits in ~8s when nothing relevant changed,
 * or mounts ONE shared SquashFS snapshot to resolve only the matched targets.
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');

const TARGET_PATHS = {
  webEmbed: [
    '.env.version',
    '.github/scripts/detect-dev-artifacts.js',
    '.github/workflows/dev-artifacts-dispatch.yml',
    '.github/workflows/web-embed-prebundle.yml',
    'apps/ext/src/assets/preload-html-head.js',
    'apps/web-embed/**',
    'development/**',
    'package.json',
    'packages/components/**',
    'packages/core/**',
    'packages/kit/**',
    'packages/kit-bg/**',
    'packages/shared/**',
    'patches/**',
    'yarn.lock',
  ],
  metroPrebundle: [
    '.env.expo',
    '.env.version',
    '.github/scripts/detect-dev-artifacts.js',
    '.github/workflows/dev-artifacts-dispatch.yml',
    '.github/workflows/metro-dev-prebundle.yml',
    'apps/mobile/babel-plugin-jest-compat.js',
    'apps/mobile/babel.config.js',
    'apps/mobile/android/app-update-noop/src/main/**',
    'apps/mobile/android/app/src/debug/**',
    'apps/mobile/android/app/src/main/**',
    'apps/mobile/android/app/src/prod/**',
    'apps/mobile/android/gradle.properties',
    'apps/mobile/bundle-registry/module-id-registry.json',
    'apps/mobile/bundle-registry/metro-dev-prebundle-trusted-root.jsonl',
    'apps/mobile/dev-vendor.config.js',
    'apps/mobile/ios/AppDelegate.swift',
    'apps/mobile/ios/OneKeyWallet/**',
    'apps/mobile/ios/Podfile.lock',
    'apps/mobile/ios/Podfile.properties.json',
    'apps/mobile/ios/ServiceExtension/**',
    'apps/mobile/metro.config.js',
    'apps/mobile/package.json',
    'apps/mobile/plugins/devVendor.js',
    'apps/mobile/plugins/index.js',
    'apps/mobile/plugins/asyncRequireEager.js',
    'apps/mobile/plugins/map.js',
    'apps/mobile/plugins/mobileLockdown.js',
    'apps/mobile/plugins/sesRuntimeCheckMiddleware.js',
    'apps/mobile/plugins/moduleIdRegistry.js',
    'apps/mobile/plugins/startupProfilePrologue.js',
    'apps/mobile/scripts/build-dev-vendor.js',
    'apps/mobile/scripts/metro-dev-prebundle.js',
    'apps/mobile/scripts/native-dev-shell.js',
    'apps/mobile/src/security/finishMobileLockdown.ts',
    'apps/mobile/src/security/mobileLockdownReleaseCheck.ts',
    'apps/mobile/src/security/mobileLockdownReleaseMarker.ts',
    'apps/mobile/src/security/mobileLockdownReleaseProbe.ts',
    'apps/mobile/src/security/mobileLockdownWebEmbedReleaseCheck.ts',
    'apps/mobile/src/security/repair.js',
    'apps/mobile/svgx-transformer.js',
    'development/babelTools.js',
    'development/developmentConsts.js',
    'development/env.js',
    'development/envExposedToClient.js',
    'development/onekey-icons/**',
    'development/platformEnvDefine.js',
    'development/scripts/font-file-utils.js',
    'development/scripts/fonts-sync.js',
    'package.json',
    'packages/components/colors/**',
    'packages/components/package.json',
    'packages/components/src/hocs/Provider/fonts/fallback/**',
    'packages/components/src/hocs/Provider/fonts/brand/manifest.ts',
    'packages/components/src/hocs/Provider/fonts/brandFont.ts',
    'packages/components/src/utils/scale.ts',
    'packages/components/src/utils/webFontFamily.ts',
    'packages/components/svg/**',
    'packages/components/tamagui.animations.ts',
    'packages/components/tamagui.config.ts',
    'packages/core/package.json',
    'packages/kit/package.json',
    'packages/kit-bg/package.json',
    'packages/shared/package.json',
    'packages/shared/src/buildTimeEnv.js',
    'patches/**',
    'yarn.lock',
  ],
  androidDevShell: [
    '.env.version',
    '.github/actions/publish-mobile-dev-shell/**',
    '.github/scripts/detect-dev-artifacts.js',
    '.github/scripts/resolve-mobile-dev-shell.js',
    '.github/workflows/dev-artifacts-dispatch.yml',
    '.github/workflows/mobile-dev-shell-android.yml',
    'apps/mobile/android/**',
    'apps/mobile/dev-vendor.config.js',
    'apps/mobile/native/mmkv/**',
    'apps/mobile/package.json',
    'apps/mobile/plugins/devVendor.js',
    'apps/mobile/plugins/nativeShellYarnLock.js',
    'apps/mobile/plugins/moduleIdRegistry.js',
    'apps/mobile/react-native.config.js',
    'apps/mobile/scripts/build-mobile-dev-shell.js',
    'apps/mobile/scripts/dev-cache-paths.js',
    'apps/mobile/scripts/local-dev-shell-cache.js',
    'apps/mobile/scripts/metro-dev-prebundle.js',
    'apps/mobile/scripts/mobile-dev-shell-build-utils.js',
    'apps/mobile/scripts/mobile-dev-shell-resource.js',
    'apps/mobile/scripts/native-dev-shell.js',
    'apps/mobile/scripts/oci-concurrent-download.js',
    'development/onekey-icons/**',
    'development/scripts/copy-injected.js',
    'development/scripts/font-file-utils.js',
    'development/scripts/fonts-sync.js',
    'development/scripts/postinstall.js',
    'development/scripts/prepare-mmkv-source.js',
    'package.json',
    'packages/components/src/hocs/Provider/fonts/fallback/**',
    'packages/components/svg/**',
    'patches/**',
    'yarn.lock',
  ],
  iosDevShell: [
    '.env.version',
    '.github/actions/publish-mobile-dev-shell/**',
    '.github/scripts/detect-dev-artifacts.js',
    '.github/scripts/resolve-mobile-dev-shell.js',
    '.github/workflows/dev-artifacts-dispatch.yml',
    '.github/workflows/mobile-dev-shell-ios-simulator.yml',
    'apps/mobile/dev-vendor.config.js',
    'apps/mobile/native/mmkv/**',
    'apps/mobile/ios/**',
    'apps/mobile/package.json',
    'apps/mobile/plugins/devVendor.js',
    'apps/mobile/plugins/nativeShellYarnLock.js',
    'apps/mobile/plugins/moduleIdRegistry.js',
    'apps/mobile/react-native.config.js',
    'apps/mobile/scripts/build-ios-dev-shell.js',
    'apps/mobile/scripts/build-mobile-dev-shell.js',
    'apps/mobile/scripts/dev-cache-paths.js',
    'apps/mobile/scripts/inject-sentry-native-config.sh',
    'apps/mobile/scripts/inject-tiktok-config.rb',
    'apps/mobile/scripts/install-ios-dev-shell-pods.js',
    'apps/mobile/scripts/ios-simulator-signing.js',
    'apps/mobile/scripts/local-dev-shell-cache.js',
    'apps/mobile/scripts/metro-dev-prebundle.js',
    'apps/mobile/scripts/mobile-dev-shell-build-utils.js',
    'apps/mobile/scripts/mobile-dev-shell-resource.js',
    'apps/mobile/scripts/native-dev-shell.js',
    'apps/mobile/scripts/oci-concurrent-download.js',
    'apps/mobile/scripts/repair-ios-trunk-spec.py',
    'development/onekey-icons/**',
    'development/scripts/copy-injected.js',
    'development/scripts/font-file-utils.js',
    'development/scripts/fonts-sync.js',
    'development/scripts/postinstall.js',
    'development/scripts/prepare-mmkv-source.js',
    'package.json',
    'packages/components/src/hocs/Provider/fonts/GeistMono-*.ttf',
    'packages/components/src/hocs/Provider/fonts/fallback/**',
    'packages/components/svg/**',
    'patches/**',
    'yarn.lock',
  ],
};

function globToRegExp(pattern) {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/gu, '\\$&')
    .replace(/\*\*/gu, '<<GLOBSTAR>>')
    .replace(/\*/gu, '[^/]*')
    .replace(/<<GLOBSTAR>>/gu, '.*');
  return new RegExp(`^${escaped}$`, 'u');
}

const COMPILED_TARGETS = Object.fromEntries(
  Object.entries(TARGET_PATHS).map(([name, patterns]) => [
    name,
    patterns.map(globToRegExp),
  ]),
);

function matchesAnyPattern(filePath, regexes) {
  return regexes.some((re) => re.test(filePath));
}

function classifyChangedFiles(changedFiles) {
  const result = {
    webEmbed: false,
    metroPrebundle: false,
    androidDevShell: false,
    iosDevShell: false,
  };
  for (const file of changedFiles) {
    if (!file) {
      // Skip empty NUL-terminated trailing entries.
    } else {
      for (const [name, regexes] of Object.entries(COMPILED_TARGETS)) {
        if (!result[name] && matchesAnyPattern(file, regexes)) {
          result[name] = true;
        }
      }
    }
  }
  return {
    ...result,
    anyMatch: Object.values(result).some(Boolean),
  };
}

function isZeroSha(sha) {
  return !sha || /^0+$/u.test(sha);
}

function runGit(args, cwd) {
  return spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
}

function getPushChangedFiles({ before, after, cwd = process.cwd() }) {
  if (isZeroSha(after)) {
    return null;
  }
  let baseRef = before;
  if (isZeroSha(baseRef)) {
    const parentCheck = runGit(['rev-parse', '--verify', `${after}^1`], cwd);
    if (parentCheck.status !== 0) {
      return null;
    }
    baseRef = parentCheck.stdout.trim();
  } else {
    const hasBefore = runGit(['cat-file', '-e', `${baseRef}^{commit}`], cwd);
    if (hasBefore.status !== 0) {
      runGit(['fetch', '--no-tags', '--depth=1', 'origin', baseRef], cwd);
    }
  }

  const diff = runGit(
    [
      '-c',
      'core.quotePath=false',
      'diff',
      '-z',
      '--no-renames',
      '--name-only',
      baseRef,
      after,
    ],
    cwd,
  );
  if (diff.status !== 0) {
    return null;
  }
  return diff.stdout.split('\0').filter(Boolean);
}

function detectFromEnv(env = process.env, cwd = process.cwd()) {
  const eventName = env.GITHUB_EVENT_NAME || '';
  if (eventName !== 'push') {
    return {
      webEmbed: true,
      metroPrebundle: true,
      androidDevShell: true,
      iosDevShell: true,
      anyMatch: true,
      reason: `non-push event (${eventName || 'manual'})`,
    };
  }

  const changedFiles = getPushChangedFiles({
    before: env.PUSH_BEFORE || '',
    after: env.PUSH_AFTER || env.GITHUB_SHA || '',
    cwd,
  });
  if (!changedFiles) {
    return {
      webEmbed: true,
      metroPrebundle: true,
      androidDevShell: true,
      iosDevShell: true,
      anyMatch: true,
      reason: 'diff unavailable; failing open to all targets',
    };
  }

  return {
    ...classifyChangedFiles(changedFiles),
    reason: `scanned ${changedFiles.length} changed file(s)`,
  };
}

if (require.main === module) {
  const result = detectFromEnv(process.env, process.cwd());
  const lines = [
    `check_web_embed=${result.webEmbed}`,
    `check_metro=${result.metroPrebundle}`,
    `check_android=${result.androidDevShell}`,
    `check_ios=${result.iosDevShell}`,
    `any_match=${result.anyMatch}`,
  ];
  console.log(`[detect-dev-artifacts] ${result.reason}: ${lines.join(', ')}`);
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
  }
}

module.exports = {
  TARGET_PATHS,
  classifyChangedFiles,
  detectFromEnv,
  getPushChangedFiles,
  globToRegExp,
};
