import {
  FileSystemSessionType,
  cacheDirectory,
  deleteAsync,
  downloadAsync,
  getInfoAsync,
  makeDirectoryAsync,
  moveAsync,
  readDirectoryAsync,
} from 'expo-file-system/legacy';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';

import { PRIME_FEATURE_INTROS } from './primeFeatureIntroUtils';

// AVPlayer streams a remote mp4 and starts on a partial buffer; offline it
// then fails mid-way. Play only complete local copies instead.
const CACHE_DIR_NAME = 'prime-feature-videos/';

const downloadedUris = new Map<string, string>();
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

async function downloadToCache(remoteUri: string) {
  const directory = getCacheDirectory();
  await makeDirectoryAsync(directory, { intermediates: true });
  pruneOnce ??= pruneCacheDirectory(directory).catch(() => undefined);
  await pruneOnce;

  const fileUri = `${directory}${getCacheFileName(remoteUri)}`;
  const info = await getInfoAsync(fileUri);
  if (info.exists && !info.isDirectory && info.size > 0) {
    return fileUri;
  }

  const temporaryUri = `${fileUri}.${generateUUID()}.part`;
  try {
    // The default background session keeps retrying while offline instead of
    // failing; a foreground session fails fast so the next activation retries.
    const result = await downloadAsync(remoteUri, temporaryUri, {
      sessionType: FileSystemSessionType.FOREGROUND,
    });
    const downloaded = await getInfoAsync(temporaryUri);
    const expectedSize = getContentLength(result.headers);
    if (
      result.status !== 200 ||
      !downloaded.exists ||
      downloaded.isDirectory ||
      downloaded.size <= 0 ||
      (expectedSize !== undefined && downloaded.size !== expectedSize)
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
  requiresDownload: boolean;
  getDownloadedUri: (remoteUri: string) => string | undefined;
  download: (remoteUri: string) => Promise<string>;
  forget: (remoteUri: string) => void;
} = {
  requiresDownload: true,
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
      void deleteAsync(fileUri, { idempotent: true }).catch(() => undefined);
    }
  },
};
