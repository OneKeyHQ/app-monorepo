import {
  FileSystemSessionType,
  cacheDirectory,
  createDownloadResumable,
  deleteAsync,
  getInfoAsync,
  makeDirectoryAsync,
  moveAsync,
} from 'expo-file-system/legacy';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import type { FileSystemDownloadResult } from 'expo-file-system/legacy';

// iOS and Android mount a player only once this cache holds the complete file
// (a native player started on a partial stream stalls offline). Web and
// desktop gate on a fully buffered <video> instead.
const CACHE_DIRECTORY = `${cacheDirectory ?? ''}prime-feature-videos/`;
// A download that receives nothing for this long is cancelled, so a dropped
// connection that never closes (seen on Android) cannot block retries.
export const PRIME_FEATURE_VIDEO_DOWNLOAD_STALL_MS = 10_000;

const downloadedUris = new Map<string, string>();
const pendingDownloads = new Map<string, Promise<string>>();

function downloadWithStallTimeout(remoteUri: string, partUri: string) {
  return new Promise<FileSystemDownloadResult | undefined>(
    (resolve, reject) => {
      let stallTimer: ReturnType<typeof setTimeout> | undefined;
      // iOS: a background session retries offline forever; a foreground one
      // fails fast so the next activation retries.
      const task = createDownloadResumable(
        remoteUri,
        partUri,
        { sessionType: FileSystemSessionType.FOREGROUND },
        () => restartStallTimer(),
      );
      function restartStallTimer() {
        clearTimeout(stallTimer);
        stallTimer = setTimeout(() => {
          reject(new OneKeyLocalError('Prime feature video download stalled'));
          void task.cancelAsync().catch(() => undefined);
        }, PRIME_FEATURE_VIDEO_DOWNLOAD_STALL_MS);
      }
      restartStallTimer();
      task
        .downloadAsync()
        .then(resolve, reject)
        .finally(() => clearTimeout(stallTimer));
    },
  );
}

async function downloadToCache(remoteUri: string) {
  const name = remoteUri.split('?')[0].split('/').pop() ?? '';
  const fileUri = `${CACHE_DIRECTORY}${name.replace(/[^\w.-]/g, '_')}`;
  // Only complete files are ever moved here, also by an earlier session.
  if ((await getInfoAsync(fileUri)).exists) {
    return fileUri;
  }
  await makeDirectoryAsync(CACHE_DIRECTORY, { intermediates: true });
  const partUri = `${fileUri}.part`;
  try {
    const result = await downloadWithStallTimeout(remoteUri, partUri);
    const part = await getInfoAsync(partUri);
    // Without a Content-Length a cut-short response cannot be told from a
    // complete one (the CDN always sends it).
    const headers = Object.entries(result?.headers ?? {});
    const expectedSize = Number(
      headers.find(([key]) => key.toLowerCase() === 'content-length')?.[1],
    );
    if (
      result?.status !== 200 ||
      !part.exists ||
      !(expectedSize > 0) ||
      part.size !== expectedSize
    ) {
      throw new OneKeyLocalError('Prime feature video download is incomplete');
    }
    await moveAsync({ from: partUri, to: fileUri });
    return fileUri;
  } catch (error) {
    await deleteAsync(partUri, { idempotent: true }).catch(() => undefined);
    throw error;
  }
}

export const primeFeatureVideoCache = {
  getDownloadedUri: (remoteUri: string) => downloadedUris.get(remoteUri),
  download: (remoteUri: string): Promise<string> => {
    const downloadedUri = downloadedUris.get(remoteUri);
    if (downloadedUri) {
      return Promise.resolve(downloadedUri);
    }
    let pending = pendingDownloads.get(remoteUri);
    if (!pending) {
      pending = downloadToCache(remoteUri)
        .then((fileUri) => {
          downloadedUris.set(remoteUri, fileUri);
          return fileUri;
        })
        .finally(() => pendingDownloads.delete(remoteUri));
      pendingDownloads.set(remoteUri, pending);
    }
    return pending;
  },
  // A file that failed to play is deleted and downloaded again next time.
  forget: (remoteUri: string) => {
    const fileUri = downloadedUris.get(remoteUri);
    downloadedUris.delete(remoteUri);
    if (fileUri) {
      void deleteAsync(fileUri, { idempotent: true }).catch(() => undefined);
    }
  },
};
