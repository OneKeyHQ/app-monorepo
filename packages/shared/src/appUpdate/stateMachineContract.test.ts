import fs from 'fs';
import path from 'path';

import {
  APP_UPDATE_ALLOWED_TRANSITIONS,
  APP_UPDATE_IN_FLIGHT_STATUSES,
  EAppUpdateStatus,
  isLegalAppUpdateTransition,
} from '.';

const REPO_ROOT = path.resolve(__dirname, '../../../..');

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
}

function collectSourceFiles(dirPath: string): string[] {
  const results: string[] = [];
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

describe('AppUpdate formal specification & architecture contract', () => {
  it('keeps UpdateModule.tla UpdateStatuses 1:1 aligned with EAppUpdateStatus', () => {
    const tlaSource = readRepoFile(
      'packages/shared/src/appUpdate/formal/UpdateModule.tla',
    );
    const match = tlaSource.match(/UpdateStatuses\s*==\s*\{([^}]+)\}/);
    expect(match).not.toBeNull();
    const tlaStatuses = Array.from(match![1].matchAll(/"([^"]+)"/g))
      .map((m) => m[1])
      .toSorted();
    const tsStatuses = Object.values(EAppUpdateStatus).toSorted();
    expect(tlaStatuses).toEqual(tsStatuses);
  });

  it('defines allowed transitions for every EAppUpdateStatus and enforces NoCorruptInstall graph invariant', () => {
    const allStatuses = Object.values(EAppUpdateStatus);
    expect(Object.keys(APP_UPDATE_ALLOWED_TRANSITIONS).toSorted()).toEqual(
      allStatuses.toSorted(),
    );

    // Only verifyPackage (and idempotent ready) may transition to ready.
    for (const from of allStatuses) {
      const canReachReady = isLegalAppUpdateTransition(
        from,
        EAppUpdateStatus.ready,
      );
      if (
        from === EAppUpdateStatus.verifyPackage ||
        from === EAppUpdateStatus.ready
      ) {
        expect(canReachReady).toBe(true);
      } else {
        expect(canReachReady).toBe(false);
      }
    }

    // Every in-flight state must be able to unwind to notify and done.
    for (const inFlight of APP_UPDATE_IN_FLIGHT_STATUSES) {
      expect(
        isLegalAppUpdateTransition(inFlight, EAppUpdateStatus.notify),
      ).toBe(true);
      expect(isLegalAppUpdateTransition(inFlight, EAppUpdateStatus.done)).toBe(
        true,
      );
    }
  });

  it('forbids mutating appUpdatePersistAtom outside ServiceAppUpdate and servicePendingInstallTask', () => {
    const allowedWriters = new Set([
      'packages/kit-bg/src/services/ServiceAppUpdate.ts',
      'packages/kit-bg/src/services/servicePendingInstallTask.ts',
    ]);
    const files = collectSourceFiles(path.join(REPO_ROOT, 'packages'));
    const unauthorized: string[] = [];
    for (const file of files) {
      const rel = path.relative(REPO_ROOT, file).replace(/\\/g, '/');
      if (!allowedWriters.has(rel)) {
        const content = fs.readFileSync(file, 'utf8');
        if (content.includes('appUpdatePersistAtom.set(')) {
          unauthorized.push(rel);
        }
      }
    }
    expect(unauthorized).toEqual([]);
  });

  it('prevents silent empty-URL verification bypass in index.native.ts (V1)', () => {
    const nativeAdapter = readRepoFile(
      'packages/shared/src/modules3rdParty/auto-update/index.native.ts',
    );
    for (const fnName of ['downloadASC', 'verifyASC', 'verifyPackage']) {
      const block = nativeAdapter.match(
        new RegExp(`const ${fnName}[\\s\\S]*?^\\};`, 'm'),
      );
      expect(block).not.toBeNull();
      expect(block![0]).toContain('EUpdateErrorCode.invalidArgument');
      expect(block![0]).not.toMatch(
        /if\s*\(\s*!nativeDownloadUrl\s*\)\s*\{\s*return;\s*\}/,
      );
    }
    expect(nativeAdapter).toContain(
      'downloadedEvent?.downloadUrl ?? downloadUrl',
    );
  });

  it('enforces mutex serialization for public download/verify steps and seamless bundle install (V2/V7)', () => {
    const useDownloadPkg = readRepoFile(
      'packages/kit/src/components/AppUpdate/useDownloadPackage.tsx',
    );
    expect(useDownloadPkg).toMatch(
      /const verifyPackage = useCallback\(\s*\(\) => withDownloadMutex\(/,
    );
    expect(useDownloadPkg).toMatch(
      /const verifyASC = useCallback\(\s*\(\) => withDownloadMutex\(/,
    );
    expect(useDownloadPkg).toMatch(
      /const downloadASC = useCallback\(\s*\(\) => withDownloadMutex\(/,
    );
    expect(useDownloadPkg).toContain('cancelInFlightUpdate?.(');
    expect(useDownloadPkg).toContain('BUNDLE_RESTART_LOCK_TIMEOUT_MS');

    const foreground = readRepoFile(
      'packages/kit/src/components/AppUpdate/AppUpdateForeground.tsx',
    );
    expect(foreground).toContain('runWithInstallPackageLock(');
  });

  it('preserves Desktop atomic bundle extraction, atomic AppImage handoff, non-destructive ASC fetch, and quit timeout (V2/V4/V6/V8/V9)', () => {
    const desktopAppUpdate = readRepoFile(
      'packages/kit-bg/src/desktopApis/DesktopApiAppUpdate.ts',
    );
    const downloadAscBlock = desktopAppUpdate.match(
      /private async downloadASCInternal[\s\S]*?store\.setASCFile\(text\);/,
    );
    expect(downloadAscBlock).not.toBeNull();
    expect(downloadAscBlock![0]).not.toContain('store.clearASCFile()');

    // AppImage handoff marker must be atomically renamed before destination swap.
    const markerRenameIdx = desktopAppUpdate.indexOf(
      'fs.renameSync(markerTmp, marker);',
    );
    const destRenameIdx = desktopAppUpdate.indexOf(
      'await fs.promises.rename(staging, destination);',
    );
    expect(markerRenameIdx).toBeGreaterThan(-1);
    expect(destRenameIdx).toBeGreaterThan(markerRenameIdx);

    const desktopBundleUpdate = readRepoFile(
      'packages/kit-bg/src/desktopApis/DesktopApiBundleUpdate.ts',
    );
    expect(desktopBundleUpdate).toContain(
      'fs.renameSync(stagingDir, extractDir);',
    );

    const desktopAdapter = readRepoFile(
      'packages/shared/src/modules3rdParty/auto-update/index.desktop.ts',
    );
    expect(desktopAdapter).toMatch(
      /clearBundle:\s*async\s*\(\)\s*=>\s*\{\s*bundleInstallPromise\s*=\s*undefined;\s*bundleInstallTarget\s*=\s*undefined;/,
    );

    const quitHandlers = readRepoFile(
      'apps/desktop/app/libs/appQuitHandlers.ts',
    );
    expect(quitHandlers).toContain('finishQuitInstall');
    expect(quitHandlers).toMatch(/setTimeout\(finishQuitInstall,\s*10_000\)/);
  });
});
