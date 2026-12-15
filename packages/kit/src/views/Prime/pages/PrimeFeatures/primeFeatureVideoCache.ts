import {
  FileSystemSessionType,
  cacheDirectory,
  createDownloadResumable,
  deleteAsync,
  getInfoAsync,
  makeDirectoryAsync,
  moveAsync,
  readDirectoryAsync,
} from 'expo-file-system/legacy';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';

import { PRIME_FEATURE_INTROS } from './primeFeatureIntroUtils';

import type { FileSystemDownloadResult } from 'expo-file-system/legacy';

// Native players (AVPlayer, ExoPlayer) stream a remote mp4 and start on a
// partial buffer; offline they then stall or fail mid-way. iOS and Android
// mount the player only after this cache holds the complete file (see
// PrimeFeatureVideoPlayer.native.tsx). Web and desktop gate playback on a fully
// buffered <video> (PrimeFeatureVideoPlayer.tsx) and do not use this cache.
const CACHE_DIR_NAME = 'prime-feature-videos/';
// A download that receives nothing for this long is cancelled, so a dropped
// connection that never closes (seen on Android) cannot block retries.
export const PRIME_FEATURE_VIDEO_DOWNLOAD_STALL_MS = 10_000;

const downloadedUris = new Map<string, string>();
// Deletions started by `forget`, so a quick retry never reuses the bad file.
const pendingDeletes = new Map<string, Promise<void>>();
const pendingDownloads = new Map<string, Promise<string>>();
let pruneOnce: Promise<void> | undefined;

function getCacheDirectory() {
  if (!cacheDirectory) {
    throw new OneKeyLocalError('Prime feature video cache is unavailable');
  }
  return `${cacheDirectory}${CACHE_DIR_NAME}`;
}

function getCacheFileName(remoteUri: string) {
  const name = remoteUri.split('?')[0].split('/').pop() ?? '';
  return name.replace(/[^\w.-]/g, '_');
}

function getCurrentCacheFileNames() {
  const names = new Set<string>();
  for (const feature of PRIME_FEATURE_INTROS) {
    if (feature.media.type === 'video') {
      const source = feature.media.getSource();
      if (typeof source === 'object' && typeof source.uri === 'string') {
        names.add(getCacheFileName(source.uri));
      }
    }
  }
  return names;
}

// Drop unfinished downloads and videos replaced by newer versions.
async function pruneCacheDirectory(directory: string) {
  const currentNames = getCurrentCacheFileNames();
  for (const name of await readDirectoryAsync(directory)) {
    if (!currentNames.has(name)) {
      await deleteAsync(`${directory}${name}`, { idempotent: true });
    }
  }
}

function getContentLength(headers: Record<string, string> | undefined) {
  const key = Object.keys(headers ?? {}).find(
    (item) => item.toLowerCase() === 'content-length',
  );
  const value = key ? Number(headers?.[key]) : NaN;
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function downloadWithStallTimeout(remoteUri: string, temporaryUri: string) {
  return new Promise<FileSystemDownloadResult>((resolve, reject) => {
    let isSettled = false;
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    const settle = (callback: () => void) => {
      if (isSettled) {
        return;
      }
      isSettled = true;
      clearTimeout(stallTimer);
      callback();
    };
    // iOS: the default background session keeps retrying while offline
    // instead of failing; a foreground session fails fast so the next
    // activation retries. Android ignores the session type.
    const task = createDownloadResumable(
      remoteUri,
      temporaryUri,
      { sessionType: FileSystemSessionType.FOREGROUND },
      () => restartStallTimer(),
    );
    function restartStallTimer() {
      if (isSettled) {
        return;
      }
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        settle(() =>
          reject(new OneKeyLocalError('Prime feature video download stalled')),
        );
        void task.cancelAsync().catch(() => undefined);
      }, PRIME_FEATURE_VIDEO_DOWNLOAD_STALL_MS);
    }
    restartStallTimer();
    task.downloadAsync().then(
      (result) =>
        settle(() =>
          result
            ? resolve(result)
            : reject(
                new OneKeyLocalError('Prime feature video download cancelled'),
              ),
        ),
      (error: unknown) => settle(() => reject(error)),
    );
  });
}

async function downloadToCache(remoteUri: string) {
  const directory = getCacheDirectory();
  await makeDirectoryAsync(directory, { intermediates: true });
  pruneOnce ??= pruneCacheDirectory(directory).catch(() => undefined);
  await pruneOnce;

  const fileUri = `${directory}${getCacheFileName(remoteUri)}`;
  await pendingDeletes.get(fileUri);
  const info = await getInfoAsync(fileUri);
  if (info.exists && !info.isDirectory && info.size > 0) {
    return fileUri;
  }

  const temporaryUri = `${fileUri}.${generateUUID()}.part`;
  try {
    const result = await downloadWithStallTimeout(remoteUri, temporaryUri);
    const downloaded = await getInfoAsync(temporaryUri);
    // Without a Content-Length a cut-short response cannot be told from a
    // complete one, so it is not published (the CDN always sends it).
    const expectedSize = getContentLength(result.headers);
    if (
      result.status !== 200 ||
      !downloaded.exists ||
      downloaded.isDirectory ||
      expectedSize === undefined ||
      downloaded.size !== expectedSize
    ) {
      throw new OneKeyLocalError('Prime feature video download is incomplete');
    }
    // Publish only complete files.
    await moveAsync({ from: temporaryUri, to: fileUri });
    return fileUri;
  } catch (error) {
    await deleteAsync(temporaryUri, { idempotent: true }).catch(
      () => undefined,
    );
    throw error;
  }
}

export const primeFeatureVideoCache: {
  getDownloadedUri: (remoteUri: string) => string | undefined;
  download: (remoteUri: string) => Promise<string>;
  forget: (remoteUri: string) => void;
} = {
  getDownloadedUri: (remoteUri) => downloadedUris.get(remoteUri),
  download: (remoteUri) => {
    const downloadedUri = downloadedUris.get(remoteUri);
    if (downloadedUri) {
      return Promise.resolve(downloadedUri);
    }
    const pending = pendingDownloads.get(remoteUri);
    if (pending) {
      return pending;
    }
    const download = downloadToCache(remoteUri)
      .then((fileUri) => {
        downloadedUris.set(remoteUri, fileUri);
        return fileUri;
      })
      .finally(() => {
        pendingDownloads.delete(remoteUri);
      });
    pendingDownloads.set(remoteUri, download);
    return download;
  },
  forget: (remoteUri) => {
    const fileUri = downloadedUris.get(remoteUri);
    downloadedUris.delete(remoteUri);
    if (fileUri) {
      const deletion = deleteAsync(fileUri, { idempotent: true })
        .catch(() => undefined)
        .finally(() => {
          if (pendingDeletes.get(fileUri) === deletion) {
            pendingDeletes.delete(fileUri);
          }
        });
      pendingDeletes.set(fileUri, deletion);
    }
  },
};
