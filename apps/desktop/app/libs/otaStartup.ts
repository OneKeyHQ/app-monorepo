import fs from 'fs';
import path from 'path';
import { format as formatUrl } from 'url';

import { app, dialog } from 'electron';
import logger from 'electron-log/main';
import { parse } from 'parse5';

import type { IDesktopStoreUpdateBundleData } from '@onekeyhq/shared/types/desktop';

import {
  BundleVerificationError,
  getMetadata,
  getOwnMetadataHash,
  readBundleFilesystem,
  readVerifiedBundleFile,
  verifyBundleDirectoryStructure,
} from '../bundle';

import { DESKTOP_BOOT_FAIL_THRESHOLD } from './bootFailRecovery';
import { getBundleCacheRoot, resolveBundleExtractDir } from './bundlePaths';
import { PROTOCOL } from './protocol';
import * as store from './store';

import type { DefaultTreeAdapterMap } from 'parse5';

export interface IVerifiedDesktopOta {
  bundle: IDesktopStoreUpdateBundleData;
  indexHtmlPath: string;
  bundleDirPath: string;
  metadata: Record<string, string>;
}

export const builtInDesktopShellUrl = formatUrl({
  pathname: 'index.html',
  protocol: PROTOCOL,
  slashes: true,
});

function findOtaExtractDir(bundle: IDesktopStoreUpdateBundleData) {
  const extractDir = resolveBundleExtractDir(bundle);
  return readBundleFilesystem(() => {
    for (const dir of [getBundleCacheRoot(), extractDir]) {
      const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
      if (!stat) return undefined;
      if (!stat.isDirectory()) {
        throw new BundleVerificationError(
          'Bundle directory is invalid or a symlink',
          'structure',
        );
      }
    }
    return extractDir;
  });
}

function requireOtaExtractDir(bundle: IDesktopStoreUpdateBundleData) {
  const extractDir = findOtaExtractDir(bundle);
  if (!extractDir) {
    throw new BundleVerificationError(
      'Bundle directory missing: ENOENT',
      'structure',
    );
  }
  return extractDir;
}

function readOtaMetadata(bundle: IDesktopStoreUpdateBundleData) {
  const bundleDir = path.join(requireOtaExtractDir(bundle), 'build');
  return getMetadata({ bundleDir, ...bundle, requireSignature: true });
}

async function verifyOtaBundle(
  bundle: IDesktopStoreUpdateBundleData,
  {
    allowMissingDirectory = false,
    requireSignature = false,
  }: { requireSignature?: boolean; allowMissingDirectory?: boolean } = {},
): Promise<IVerifiedDesktopOta | undefined> {
  const extractDir = allowMissingDirectory
    ? findOtaExtractDir(bundle)
    : requireOtaExtractDir(bundle);
  if (!extractDir) return undefined;
  const bundleDirPath = path.join(extractDir, 'build');
  const indexHtmlPath = path.join(bundleDirPath, 'index.html');
  const metadata = await getMetadata({
    bundleDir: bundleDirPath,
    ...bundle,
    requireSignature,
  });
  verifyBundleDirectoryStructure(extractDir, metadata);
  const { buffer } = readVerifiedBundleFile({
    bundleDirPath,
    metadata,
    driveLetter: '',
    url: 'index.html',
    allowIndexFallback: false,
  });
  // The generated entry document references its required bootstrap scripts
  // directly. Verify them before handing the document to Chromium.
  const document = parse(buffer.toString('utf8'));
  const nodes: DefaultTreeAdapterMap['node'][] = [document];
  while (nodes.length) {
    const node = nodes.pop();
    if (!node) break;
    if ('childNodes' in node) {
      for (let i = node.childNodes.length - 1; i >= 0; i -= 1) {
        nodes.push(node.childNodes[i]);
      }
    }
    if (
      'tagName' in node &&
      node.tagName === 'script' &&
      node.namespaceURI === 'http://www.w3.org/1999/xhtml'
    ) {
      const scriptUrl = node.attrs
        .find(({ name }) => name === 'src')
        ?.value.trim()
        .replace(/[\t\n\r]/g, '');
      if (scriptUrl && !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(scriptUrl)) {
        let scriptFile: string;
        try {
          scriptFile = decodeURIComponent(
            scriptUrl.split(/[?#]/, 1)[0],
          ).replace(/^(?:\.\/|\/)+/, '');
        } catch {
          throw new BundleVerificationError(
            'Invalid bootstrap script URL',
            'structure',
          );
        }
        if (!getOwnMetadataHash(metadata, scriptFile)) {
          throw new BundleVerificationError(
            `Bootstrap script is unsigned: ${scriptFile}`,
            'structure',
          );
        }
        readVerifiedBundleFile({
          bundleDirPath,
          metadata,
          driveLetter: '',
          url: scriptFile,
          allowIndexFallback: false,
        });
      }
    }
  }
  return { bundle, indexHtmlPath, bundleDirPath, metadata };
}

export function rejectOtaBundle(bundle: IDesktopStoreUpdateBundleData) {
  store.recordFailedOtaBundle(bundle.appVersion, bundle.bundleVersion);
  store.revokePendingSwitchForFailedBundle(
    bundle.appVersion,
    bundle.bundleVersion,
  );
}

function signedRecordKey(bundle: IDesktopStoreUpdateBundleData) {
  return JSON.stringify([
    bundle.appVersion,
    bundle.bundleVersion,
    bundle.signature,
  ]);
}

export function createOtaRecoveryState() {
  return {
    temporarilySkipped: new Set<string>(),
    temporarilySkippedRecords: new Set<string>(),
    tamperNoticeShown: false,
  };
}

function isTransientBundleError(error: unknown): boolean {
  return error instanceof BundleVerificationError && error.kind === 'io';
}

export type IOtaRecoveryState = ReturnType<typeof createOtaRecoveryState>;

export function shouldRecoverOtaAssetFailure(
  error: unknown,
  documentBootSucceeded: boolean,
): boolean {
  return !documentBootSucceeded || !isTransientBundleError(error);
}

function noteOtaVerificationFailure(
  bundle: IDesktopStoreUpdateBundleData,
  error: unknown,
  recovery: IOtaRecoveryState,
) {
  if (!(error instanceof BundleVerificationError)) return;
  if (error.kind === 'io') {
    recovery.temporarilySkippedRecords.add(signedRecordKey(bundle));
    store.deferPendingSwitchForUnavailableBundle(bundle);
    return;
  }
  if (recovery.tamperNoticeShown) return;
  recovery.tamperNoticeShown = true;
  setImmediate(() => {
    void Promise.resolve()
      .then(() =>
        dialog.showMessageBox({
          type: 'error',
          message:
            'File tampering detected, please contact customer service to update the client',
        }),
      )
      .catch((dialogError) => {
        logger.warn(
          '[OTA startup] could not show integrity warning:',
          dialogError,
        );
      });
  });
}

export function handleOtaVerificationFailure(
  bundle: IDesktopStoreUpdateBundleData,
  error: unknown,
  recovery: IOtaRecoveryState,
) {
  noteOtaVerificationFailure(bundle, error, recovery);
  if (isTransientBundleError(error)) {
    // A runtime read failure applies to the shared extracted directory.
    recovery.temporarilySkipped.add(bundle.bundleVersion);
  } else {
    rejectOtaBundle(bundle);
  }
}

async function proveLegacyHistory(
  history: IDesktopStoreUpdateBundleData[],
  selected: IDesktopStoreUpdateBundleData,
  attempted: Set<string>,
): Promise<IDesktopStoreUpdateBundleData[] | undefined> {
  const unproven = history.slice(-store.MAX_OTA_HISTORY).filter((entry) => {
    const entryKey = signedRecordKey(entry);
    if (
      attempted.has(entryKey) ||
      entry.appVersion !== selected.appVersion ||
      entry.bundleVersion === selected.bundleVersion ||
      store.isFailedOtaBundle(entry)
    ) {
      return false;
    }
    attempted.add(entryKey);
    return true;
  });
  // Backfilling the native build must only carry forward entries
  // whose signed metadata independently proves that build.
  const proofs = await Promise.allSettled(
    unproven.map(async (entry) => readOtaMetadata(entry)),
  );
  if (
    proofs.some(
      (proof) =>
        proof.status === 'rejected' && isTransientBundleError(proof.reason),
    )
  ) {
    return undefined;
  }
  return unproven.filter(
    (_entry, index) => proofs[index].status === 'fulfilled',
  );
}

export async function selectDesktopOta({
  skipPending = false,
  repairPendingOnly = false,
  forceBuiltin = false,
  recovery = createOtaRecoveryState(),
}: {
  skipPending?: boolean;
  repairPendingOnly?: boolean;
  forceBuiltin?: boolean;
  recovery?: IOtaRecoveryState;
} = {}): Promise<IVerifiedDesktopOta | undefined> {
  try {
    let state = store.readOtaStartupState();
    if (
      !state.compatible &&
      !state.legacyBuild &&
      (state.hasActive || state.history.length)
    ) {
      logger.info('[OTA startup] invalidating state from another native shell');
      try {
        store.clearIncompatibleOtaState();
        store.cleanEvictedOtaDirectories();
      } catch (error) {
        logger.warn('[OTA startup] could not invalidate stale state:', error);
      }
      return undefined;
    }
    if (forceBuiltin) {
      store.cleanEvictedOtaDirectories();
      return undefined;
    }

    let pendingOta: IVerifiedDesktopOta | undefined;
    let rejectedPendingRecord: string | undefined;
    if (!skipPending && !state.legacyBuild) {
      await store.processPreLaunchPendingTask(
        async (bundle, allowMissingDirectory) => {
          if (
            recovery.temporarilySkipped.has(bundle.bundleVersion) ||
            recovery.temporarilySkippedRecords.has(signedRecordKey(bundle))
          ) {
            throw new BundleVerificationError(
              'Pending OTA verification deferred',
              'io',
            );
          }
          pendingOta = await verifyOtaBundle(bundle, { allowMissingDirectory });
          if (!pendingOta) return false;
        },
        {
          repairOnly: repairPendingOnly,
          onVerificationFailure: (bundle, error) => {
            noteOtaVerificationFailure(bundle, error, recovery);
            if (isTransientBundleError(error)) return;
            rejectedPendingRecord = signedRecordKey(bundle);
            const current = store.readOtaStartupState();
            const hasOtherSignature =
              current.compatible &&
              [
                current.active,
                ...current.history.slice(-store.MAX_OTA_HISTORY),
              ].some(
                (entry) =>
                  entry?.appVersion === bundle.appVersion &&
                  entry.bundleVersion === bundle.bundleVersion &&
                  entry.signature !== bundle.signature,
              );
            if (hasOtherSignature) {
              store.revokePendingSwitchForFailedBundle(
                bundle.appVersion,
                bundle.bundleVersion,
                bundle.signature,
              );
            } else {
              rejectOtaBundle(bundle);
            }
          },
        },
      );
      state = store.readOtaStartupState();
    }

    // A missing pointer is also how the user explicitly selects built-in.
    if (!state.hasActive || (!state.compatible && !state.legacyBuild)) {
      store.cleanEvictedOtaDirectories();
      return undefined;
    }
    const { active, history, legacyBuild } = state;
    const candidates = history.slice(-store.MAX_OTA_HISTORY).toReversed();
    if (active) candidates.unshift(active);
    const records = new Map<string, IDesktopStoreUpdateBundleData>();
    const remainingByVersion = new Map<string, number>();
    for (const candidate of candidates) {
      const key = signedRecordKey(candidate);
      if (
        candidate.appVersion === app.getVersion() &&
        !records.has(key) &&
        !store.isFailedOtaBundle(candidate)
      ) {
        records.set(key, candidate);
        const version = candidate.bundleVersion;
        remainingByVersion.set(
          version,
          (remainingByVersion.get(version) ?? 0) + 1,
        );
      }
    }

    const attempted = new Set<string>();
    const unavailableVersions = new Set<string>();
    let preserveSelection = false;
    for (const [key, candidate] of records) {
      const version = candidate.bundleVersion;
      const remaining = (remainingByVersion.get(version) ?? 1) - 1;
      remainingByVersion.set(version, remaining);
      let verified: IVerifiedDesktopOta | undefined;
      if (
        recovery.temporarilySkipped.has(version) ||
        recovery.temporarilySkippedRecords.has(key)
      ) {
        unavailableVersions.add(version);
      } else if (key !== rejectedPendingRecord) {
        attempted.add(key);
        try {
          // A pending install and its historical records share one directory.
          // Check the current task even when prelaunch processing was skipped.
          const pending =
            !legacyBuild &&
            active?.appVersion === candidate.appVersion &&
            active.bundleVersion !== version
              ? store.getUnexpiredPendingOtaSwitch(active.bundleVersion)
              : undefined;
          verified =
            pendingOta && signedRecordKey(pendingOta.bundle) === key
              ? pendingOta
              : await verifyOtaBundle(candidate, {
                  requireSignature: Boolean(legacyBuild),
                  allowMissingDirectory:
                    pending?.appVersion === candidate.appVersion &&
                    pending.bundleVersion === version,
                });
          if (!verified) unavailableVersions.add(version);
        } catch (error) {
          logger.warn('[OTA startup] rejected candidate', {
            bundleVersion: version,
            error,
          });
          noteOtaVerificationFailure(candidate, error, recovery);
          if (isTransientBundleError(error)) unavailableVersions.add(version);
        }
      }

      if (verified) {
        if (candidate === active && !legacyBuild) {
          store.cleanEvictedOtaDirectories();
        } else if (!preserveSelection) {
          try {
            const verifiedLegacyHistory = legacyBuild
              ? await proveLegacyHistory(history, candidate, attempted)
              : [];
            if (verifiedLegacyHistory) {
              store.activateOtaBundle(candidate, verifiedLegacyHistory);
            }
          } catch (error) {
            logger.warn(
              '[OTA startup] could not persist verified fallback:',
              error,
            );
          }
        }
        if (!store.isFailedOtaBundle(candidate)) {
          logger.info('[OTA startup] selected verified bundle', {
            bundleVersion: version,
            fromHistory: candidate !== active,
          });
          return verified;
        }
      } else if (unavailableVersions.has(version)) {
        preserveSelection = true;
      } else if (!remaining && !legacyBuild) {
        const pending = active
          ? store.getUnexpiredPendingOtaSwitch(active.bundleVersion)
          : undefined;
        if (
          pending?.appVersion === candidate.appVersion &&
          pending.bundleVersion === version &&
          !attempted.has(signedRecordKey(pending)) &&
          signedRecordKey(pending) !== rejectedPendingRecord
        ) {
          // A deferred or skipped pending signature still represents a candidate.
          preserveSelection = true;
        } else {
          rejectOtaBundle(candidate);
        }
      }
    }
    if (preserveSelection) return undefined;
    try {
      if (legacyBuild) store.clearIncompatibleOtaState();
      else store.clearUpdateBundleData();
      store.cleanEvictedOtaDirectories();
    } catch (error) {
      logger.warn(
        '[OTA startup] could not clear rejected bundle pointer:',
        error,
      );
    }
  } catch (error) {
    logger.warn('[OTA startup] could not select a verified bundle:', error);
  }
  return undefined;
}

export async function prepareDesktopWindowBoot(
  options: Parameters<typeof selectDesktopBoot>[0],
) {
  const attempts = store.beginWindowInitialization();
  if (attempts >= DESKTOP_BOOT_FAIL_THRESHOLD) {
    return {
      ota: undefined,
      bootFailCount: attempts,
      initializationFailed: true,
    };
  }
  return { ...(await selectDesktopBoot(options)), initializationFailed: false };
}

export async function selectDesktopBoot({
  useOta,
  skipPending,
  sameLaunch = false,
  recovery = createOtaRecoveryState(),
  forceBuiltin,
}: {
  useOta: boolean;
  skipPending?: boolean;
  sameLaunch?: boolean;
  recovery?: IOtaRecoveryState;
  forceBuiltin?: boolean;
}) {
  const previous = store.getBootAttempt();
  const options = {
    skipPending,
    recovery,
    forceBuiltin,
    repairPendingOnly: store.shouldRepairPendingOtaOnly(previous),
  };
  let ota = useOta ? await selectDesktopOta(options) : undefined;
  const sameSource =
    previous?.bundleVersion === (ota?.bundle.bundleVersion ?? null);
  // Keep the existing cutoff before another launch of the same bundle.
  let bootFailCount =
    previous && sameSource
      ? Math.min(
          Math.max(1, previous.count + (sameLaunch ? 0 : 1)),
          DESKTOP_BOOT_FAIL_THRESHOLD,
        )
      : 1;
  if (ota && bootFailCount >= DESKTOP_BOOT_FAIL_THRESHOLD) {
    logger.warn('[OTA startup] consecutive boot failures on selected bundle', {
      bundleVersion: ota.bundle.bundleVersion,
    });
    rejectOtaBundle(ota.bundle);
    ota = await selectDesktopOta({ ...options, skipPending: true });
    bootFailCount = 1;
  }
  return { ota, bootFailCount };
}
