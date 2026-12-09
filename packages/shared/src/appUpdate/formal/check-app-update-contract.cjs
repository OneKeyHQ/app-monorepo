#!/usr/bin/env node
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '../../../../..');

function readRepoFile(relativePath) {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
}

function collectSourceFiles(dirPath) {
  const results = [];
  if (!fs.existsSync(dirPath)) return results;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const isIgnoredDir =
      entry.name === 'node_modules' ||
      entry.name === 'dist' ||
      entry.name === 'build' ||
      entry.name === '__tests__' ||
      entry.name === '__e2e__';
    if (!isIgnoredDir) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        results.push(...collectSourceFiles(fullPath));
      } else if (
        /\.(ts|tsx)$/.test(entry.name) &&
        !entry.name.includes('.test.') &&
        !entry.name.includes('.spec.')
      ) {
        results.push(fullPath);
      }
    }
  }
  return results;
}

function checkTlaEnumAlignment() {
  const tlaSource = readRepoFile(
    'packages/shared/src/appUpdate/formal/UpdateModule.tla',
  );
  const tlaMatch = tlaSource.match(/UpdateStatuses\s*==\s*\{([^}]+)\}/);
  assert.ok(tlaMatch, 'UpdateModule.tla must define UpdateStatuses');
  const tlaStatuses = Array.from(tlaMatch[1].matchAll(/"([^"]+)"/g))
    .map((m) => m[1])
    .toSorted();

  const tsSource = readRepoFile('packages/shared/src/appUpdate/type.ts');
  const enumMatch = tsSource.match(
    /export enum EAppUpdateStatus\s*\{([^}]+)\}/,
  );
  assert.ok(enumMatch, 'appUpdate/type.ts must export EAppUpdateStatus');
  const tsStatuses = Array.from(enumMatch[1].matchAll(/=\s*'([^']+)'/g))
    .map((m) => m[1])
    .toSorted();

  assert.deepStrictEqual(
    tlaStatuses,
    tsStatuses,
    'UpdateModule.tla UpdateStatuses must match EAppUpdateStatus 1:1',
  );
}

function checkPersistAtomWriteBoundary() {
  const allowedWriters = new Set([
    'packages/kit-bg/src/services/ServiceAppUpdate.ts',
    'packages/kit-bg/src/services/servicePendingInstallTask.ts',
  ]);
  const files = collectSourceFiles(path.join(REPO_ROOT, 'packages'));
  const unauthorized = [];
  for (const file of files) {
    const rel = path.relative(REPO_ROOT, file).replace(/\\/g, '/');
    if (!allowedWriters.has(rel)) {
      const content = fs.readFileSync(file, 'utf8');
      if (content.includes('appUpdatePersistAtom.set(')) {
        unauthorized.push(rel);
      }
    }
  }
  assert.deepStrictEqual(
    unauthorized,
    [],
    `Unauthorized appUpdatePersistAtom.set() writers: ${unauthorized.join(', ')}`,
  );
}

function checkNativeVerificationGuard() {
  const nativeAdapter = readRepoFile(
    'packages/shared/src/modules3rdParty/auto-update/index.native.ts',
  );
  for (const fnName of ['downloadASC', 'verifyASC', 'verifyPackage']) {
    const block = nativeAdapter.match(
      new RegExp(`const ${fnName}[\\s\\S]*?^\\};`, 'm'),
    );
    assert.ok(block, `index.native.ts must define ${fnName}`);
    assert.ok(
      block[0].includes('EUpdateErrorCode.invalidArgument'),
      `${fnName} must throw EUpdateErrorCode.invalidArgument when URL is missing`,
    );
    assert.ok(
      !/if\s*\(\s*!nativeDownloadUrl\s*\)\s*\{\s*return;\s*\}/.test(block[0]),
      `${fnName} must not silently return on empty nativeDownloadUrl (V1)`,
    );
  }
  assert.ok(
    nativeAdapter.includes('downloadedEvent?.downloadUrl ?? downloadUrl'),
    'index.native.ts must fall back to downloadUrl when downloadedEvent.downloadUrl is absent',
  );
}

function checkDownloadMutexAndForegroundGuards() {
  const useDownloadPkg = readRepoFile(
    'packages/kit/src/components/AppUpdate/useDownloadPackage.tsx',
  );
  assert.match(
    useDownloadPkg,
    /const verifyPackage = useCallback\(\s*\(\) => withDownloadMutex\(/,
  );
  assert.match(
    useDownloadPkg,
    /const verifyASC = useCallback\(\s*\(\) => withDownloadMutex\(/,
  );
  assert.match(
    useDownloadPkg,
    /const downloadASC = useCallback\(\s*\(\) => withDownloadMutex\(/,
  );
  assert.ok(useDownloadPkg.includes('cancelInFlightUpdate?.('));
  assert.ok(useDownloadPkg.includes('BUNDLE_RESTART_LOCK_TIMEOUT_MS'));
  assert.ok(useDownloadPkg.includes('withForegroundStageTimeout'));

  const foreground = readRepoFile(
    'packages/kit/src/components/AppUpdate/AppUpdateForeground.tsx',
  );
  assert.ok(foreground.includes('runWithInstallPackageLock('));
}

function checkDesktopAtomicAndQuitGuards() {
  const desktopAppUpdate = readRepoFile(
    'packages/kit-bg/src/desktopApis/DesktopApiAppUpdate.ts',
  );
  const downloadAscBlock = desktopAppUpdate.match(
    /private async downloadASCInternal[\s\S]*?store\.setASCFile\(text\);/,
  );
  assert.ok(
    downloadAscBlock,
    'DesktopApiAppUpdate must define downloadASCInternal',
  );
  assert.ok(
    !downloadAscBlock[0].includes('store.clearASCFile()'),
    'downloadASCInternal must not clear existing ASC file before new fetch succeeds (V8)',
  );

  // AppImage handoff marker must be atomically renamed before destination swap.
  const markerRenameIdx = desktopAppUpdate.indexOf(
    'fs.renameSync(markerTmp, marker);',
  );
  const destRenameIdx = desktopAppUpdate.indexOf(
    'await fs.promises.rename(staging, destination);',
  );
  assert.ok(
    markerRenameIdx > -1 && destRenameIdx > markerRenameIdx,
    'AppImage handoff marker rename must precede destination rename (V4)',
  );

  const desktopBundleUpdate = readRepoFile(
    'packages/kit-bg/src/desktopApis/DesktopApiBundleUpdate.ts',
  );
  assert.ok(
    desktopBundleUpdate.includes('fs.renameSync(stagingDir, extractDir);'),
    'DesktopApiBundleUpdate must atomically rename stagingDir to extractDir (V6)',
  );

  const desktopAdapter = readRepoFile(
    'packages/shared/src/modules3rdParty/auto-update/index.desktop.ts',
  );
  assert.match(
    desktopAdapter,
    /clearBundle:\s*async\s*\(\)\s*=>\s*\{\s*bundleInstallPromise\s*=\s*undefined;\s*bundleInstallTarget\s*=\s*undefined;/,
  );

  const quitHandlers = readRepoFile('apps/desktop/app/libs/appQuitHandlers.ts');
  assert.ok(quitHandlers.includes('finishQuitInstall'));
  assert.match(quitHandlers, /setTimeout\(finishQuitInstall,\s*10_000\)/);
}

const checks = [
  ['TLA+ UpdateStatuses <-> EAppUpdateStatus alignment', checkTlaEnumAlignment],
  [
    'appUpdatePersistAtom write-boundary isolation',
    checkPersistAtomWriteBoundary,
  ],
  ['Native empty-URL verification guard (V1)', checkNativeVerificationGuard],
  [
    'Download mutex & foreground install guards (V2/V7)',
    checkDownloadMutexAndForegroundGuards,
  ],
  [
    'Desktop atomic install, ASC fetch & quit timeout (V2/V4/V6/V8/V9)',
    checkDesktopAtomicAndQuitGuards,
  ],
];

for (const [label, fn] of checks) {
  fn();
  console.log(`  [PASS] ${label}`);
}
