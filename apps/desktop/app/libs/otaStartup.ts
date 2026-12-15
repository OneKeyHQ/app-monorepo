import path from 'path';
import { format as formatUrl } from 'url';

import { app, dialog } from 'electron';
import logger from 'electron-log/main';
import { parse } from 'parse5';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IDesktopStoreUpdateBundleData } from '@onekeyhq/shared/types/desktop';

import {
  BundleVerificationError,
  getBundleExtractDir,
  getMetadata,
  getOwnMetadataHash,
  readVerifiedBundleFile,
  verifyBundleDirectoryStructure,
} from '../bundle';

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

function readOtaMetadata(
  bundle: IDesktopStoreUpdateBundleData,
  expectedBuildNumber?: string,
) {
  const bundleDir = path.join(getBundleExtractDir(bundle), 'build');
  return getMetadata({ bundleDir, ...bundle, expectedBuildNumber });
}

async function verifyOtaBundle(
  bundle: IDesktopStoreUpdateBundleData,
  expectedBuildNumber?: string,
): Promise<IVerifiedDesktopOta> {
  const extractDir = getBundleExtractDir(bundle);
  const bundleDirPath = path.join(extractDir, 'build');
  const indexHtmlPath = path.join(bundleDirPath, 'index.html');
  const metadata = await readOtaMetadata(bundle, expectedBuildNumber);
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
        const scriptFile = decodeURIComponent(
          scriptUrl.split(/[?#]/, 1)[0],
        ).replace(/^(?:\.\/|\/)+/, '');
        if (!getOwnMetadataHash(metadata, scriptFile)) {
          throw new OneKeyLocalError(
            `Bootstrap script is unsigned: ${scriptFile}`,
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

export function createOtaRecoveryState() {
  return { temporarilySkipped: new Set<string>(), tamperNoticeShown: false };
}

export type IOtaRecoveryState = ReturnType<typeof createOtaRecoveryState>;

export function handleOtaVerificationFailure(
  bundle: IDesktopStoreUpdateBundleData,
  error: unknown,
  recovery: IOtaRecoveryState,
  {
    legacyBuild,
    verifyOtherSignature = false,
  }: { legacyBuild?: string; verifyOtherSignature?: boolean } = {},
) {
  if (error instanceof BundleVerificationError) {
    if (error.kind === 'io') {
      recovery.temporarilySkipped.add(bundle.bundleVersion);
      store.deferPendingSwitchForUnavailableBundle(bundle);
      return;
    }
    if (!recovery.tamperNoticeShown) {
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
  }
  if (verifyOtherSignature) {
    // Reject the pending switch while separately verifying the installed entry.
    store.revokePendingSwitchForFailedBundle(
      bundle.appVersion,
      bundle.bundleVersion,
    );
  } else if (!legacyBuild) {
    // An unproven legacy entry may belong to another native build.
    rejectOtaBundle(bundle);
  }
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
      } catch (error) {
        logger.warn('[OTA startup] could not invalidate stale state:', error);
      }
      return undefined;
    }
    if (forceBuiltin) return undefined;

    let pendingOta: IVerifiedDesktopOta | undefined;
    if (!skipPending && !state.legacyBuild) {
      await store.processPreLaunchPendingTask(
        async (bundle) => {
          if (recovery.temporarilySkipped.has(bundle.bundleVersion)) {
            throw new BundleVerificationError(
              'Pending OTA verification deferred',
              'io',
            );
          }
          pendingOta = await verifyOtaBundle(bundle);
        },
        {
          repairOnly: repairPendingOnly,
          onVerificationFailure: (bundle, error) => {
            const current = store.readOtaStartupState();
            const verifyOtherSignature =
              Boolean(current.compatible) &&
              [current.active, ...current.history].some(
                (entry) =>
                  entry?.appVersion === bundle.appVersion &&
                  entry.bundleVersion === bundle.bundleVersion &&
                  entry.signature !== bundle.signature,
              );
            handleOtaVerificationFailure(bundle, error, recovery, {
              verifyOtherSignature,
            });
          },
        },
      );
      state = store.readOtaStartupState();
    }

    // A missing pointer is also how the user explicitly selects built-in.
    if (!state.hasActive || (!state.compatible && !state.legacyBuild)) {
      return undefined;
    }
    const { active, history, legacyBuild } = state;
    const candidates = history.slice(-store.MAX_OTA_HISTORY).toReversed();
    if (active) candidates.unshift(active);
    const attempted = new Set<string>();
    for (const candidate of candidates) {
      if (
        candidate.appVersion === app.getVersion() &&
        !attempted.has(candidate.bundleVersion) &&
        !recovery.temporarilySkipped.has(candidate.bundleVersion) &&
        !store.isFailedOtaBundle(candidate)
      ) {
        attempted.add(candidate.bundleVersion);
        let verified: IVerifiedDesktopOta | undefined;
        try {
          if (
            pendingOta?.bundle.bundleVersion === candidate.bundleVersion &&
            pendingOta.bundle.signature === candidate.signature
          ) {
            verified = pendingOta;
          } else {
            verified = await verifyOtaBundle(candidate, legacyBuild);
          }
        } catch (error) {
          logger.warn('[OTA startup] rejected candidate', {
            bundleVersion: candidate.bundleVersion,
            error,
          });
          handleOtaVerificationFailure(candidate, error, recovery, {
            legacyBuild,
          });
        }
        if (verified) {
          if (candidate !== active || legacyBuild) {
            try {
              let verifiedLegacyHistory: IDesktopStoreUpdateBundleData[] = [];
              if (legacyBuild) {
                const remaining = history
                  .slice(-store.MAX_OTA_HISTORY)
                  .filter(
                    (entry) =>
                      entry.appVersion === app.getVersion() &&
                      !attempted.has(entry.bundleVersion) &&
                      !store.isFailedOtaBundle(entry),
                  );
                // Backfilling the native build must only carry forward entries
                // whose signed metadata independently proves that build.
                const proof = await Promise.allSettled(
                  remaining.map((entry) => readOtaMetadata(entry, legacyBuild)),
                );
                verifiedLegacyHistory = remaining.filter(
                  (_entry, index) => proof[index].status === 'fulfilled',
                );
              }
              store.activateOtaBundle(candidate, verifiedLegacyHistory);
            } catch (error) {
              logger.warn(
                '[OTA startup] could not persist verified fallback:',
                error,
              );
            }
          }
          logger.info('[OTA startup] selected verified bundle', {
            bundleVersion: candidate.bundleVersion,
            fromHistory: candidate !== active,
          });
          return verified;
        }
      }
    }
    try {
      if (legacyBuild) store.clearIncompatibleOtaState();
      else store.clearUpdateBundleData();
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
