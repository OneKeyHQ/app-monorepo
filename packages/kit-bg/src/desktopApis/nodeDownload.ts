import fs from 'fs';

import {
  classifyNodeError as sdkClassifyNodeError,
  downloadNodeFile as sdkDownloadNodeFile,
  stripSensitiveHeaders,
} from '@onekeyfe/react-native-bundle-update/node';

import {
  createUpdateError,
  getUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';

import type { IUpdateResponse } from './electronUpdateRequest';
import type {
  INodeDownloadProgress,
  INodeDownloadOptions as ISdkNodeDownloadOptions,
} from '@onekeyfe/react-native-bundle-update/node';

export { stripSensitiveHeaders };
export type { INodeDownloadProgress };

export interface INodeDownloadOptions extends Omit<
  ISdkNodeDownloadOptions,
  'transport'
> {
  transport?: (
    url: string,
    headers: Record<string, string>,
    signal?: AbortSignal,
  ) => Promise<IUpdateResponse>;
}

const SINGLE_RESUME_RANGE_RE = /^bytes=([1-9]\d*)-$/;
let backupCounter = 0;

function removeFileQuietly(filePath: string) {
  try {
    fs.rmSync(filePath, { force: true });
  } catch {
    // ignore cleanup failures
  }
}

export function classifyNodeError(error: unknown) {
  return createUpdateError(
    getUpdateError(sdkClassifyNodeError(error), 'download'),
  );
}

/**
 * Thin adapter over `@onekeyfe/react-native-bundle-update/node`'s
 * `downloadNodeFile` that:
 * 1. Translates SDK `BundleUpdateNodeError` instances to `OneKeyLocalError`.
 * 2. Preserves `.partial` + `.partial.progress.json` across single-stream
 *    HTTP 416 responses until `@onekeyfe/react-native-range-downloader` ships
 *    the upstream 416 retention fix (6.9.0-18 discards them before refreshing
 *    metadata).
 */
export async function downloadNodeFile(
  options: INodeDownloadOptions,
): Promise<{ filePath: string; totalBytes: number }> {
  const partialPath = `${options.targetPath}.partial`;
  const manifestPath = `${partialPath}.progress.json`;
  let preserved416: { partial: string; manifest: string } | null = null;

  const cleanupPreserved416 = () => {
    if (!preserved416) return;
    const { partial, manifest } = preserved416;
    preserved416 = null;
    removeFileQuietly(partial);
    removeFileQuietly(manifest);
  };

  const restorePreserved416 = () => {
    if (!preserved416) return;
    const { partial, manifest } = preserved416;
    preserved416 = null;
    try {
      if (!fs.existsSync(partialPath) && fs.existsSync(partial)) {
        fs.renameSync(partial, partialPath);
      } else {
        removeFileQuietly(partial);
      }
      if (!fs.existsSync(manifestPath) && fs.existsSync(manifest)) {
        fs.renameSync(manifest, manifestPath);
      } else {
        removeFileQuietly(manifest);
      }
    } catch {
      removeFileQuietly(partial);
      removeFileQuietly(manifest);
    }
  };

  const preservePartialFor416 = () => {
    if (!fs.existsSync(partialPath)) return;
    cleanupPreserved416();
    backupCounter += 1;
    const suffix = `.416bak-${process.pid}-${backupCounter}`;
    const backupPartial = `${partialPath}${suffix}`;
    const backupManifest = `${manifestPath}${suffix}`;
    try {
      try {
        fs.linkSync(partialPath, backupPartial);
      } catch {
        fs.copyFileSync(partialPath, backupPartial);
      }
      if (fs.existsSync(manifestPath)) {
        fs.copyFileSync(manifestPath, backupManifest);
      }
      preserved416 = { partial: backupPartial, manifest: backupManifest };
    } catch {
      removeFileQuietly(backupPartial);
      removeFileQuietly(backupManifest);
    }
  };

  const innerTransport = options.transport;
  const wrappedTransport: ISdkNodeDownloadOptions['transport'] = innerTransport
    ? async (url, headers, signal) => {
        restorePreserved416();
        const isSingleResume = SINGLE_RESUME_RANGE_RE.test(headers.Range ?? '');
        try {
          const result = await innerTransport(url, headers, signal);
          if (isSingleResume && result.response.statusCode === 416) {
            preservePartialFor416();
          }
          return result;
        } catch (error) {
          if (
            isSingleResume &&
            sdkClassifyNodeError(error).data.updateError.httpStatus === 416
          ) {
            preservePartialFor416();
          }
          throw error;
        }
      }
    : undefined;

  try {
    return await sdkDownloadNodeFile({
      ...options,
      transport: wrappedTransport,
    });
  } catch (error) {
    restorePreserved416();
    throw classifyNodeError(error);
  } finally {
    cleanupPreserved416();
  }
}
