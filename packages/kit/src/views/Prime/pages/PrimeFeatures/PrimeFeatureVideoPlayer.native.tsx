import { useCallback, useEffect, useRef, useState } from 'react';

import { StyleSheet } from 'react-native';

import type {
  IVideoProgressData,
  IVideoRef,
  IVideoSource,
} from '@onekeyhq/components';
import { EVideoResizeMode, Video } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { primeFeatureVideoCache } from './primeFeatureVideoCache';
import {
  PRIME_FEATURE_VIDEO_END_PAUSE_MS,
  isPlaybackFullyBuffered,
} from './primeFeatureVideoTypes';

import type { IPrimeFeatureVideoPlayerProps } from './primeFeatureVideoTypes';

// Default: 10 s ahead, played data dropped. Clips are 6-23 s.
const ANDROID_BUFFER_CONFIG = {
  minBufferMs: 60_000,
  maxBufferMs: 60_000,
  backBufferDurationMs: 60_000,
};

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
    transform: [{ scale: 1.01 }],
  },
});

/**
 * Mounted only after the whole file is downloaded, so an unfinished, offline
 * or truncated download keeps the poster. iOS plays the local copy. Android
 * streams the remote file (react-native-video 7.0.0-beta.11 often renders a
 * local file black there) and, as that is a second request, waits paused until
 * it is buffered to the end and ready to show.
 */
export function PrimeFeatureVideoPlayer({
  uri,
  onReady,
  onFailed,
}: IPrimeFeatureVideoPlayerProps) {
  const [fileUri, setFileUri] = useState(() =>
    primeFeatureVideoCache.getDownloadedUri(uri),
  );
  const [hasFailed, setHasFailed] = useState(false);
  // Written synchronously: an event queued behind an error must not reveal.
  const revealRef = useRef({
    isBuffered: !platformEnv.isNativeAndroid,
    isDisplayReady: false,
    isSettled: false,
  });
  const videoRef = useRef<IVideoRef>(null);
  const endTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (fileUri) {
      return undefined;
    }
    let isCancelled = false;
    primeFeatureVideoCache.download(uri).then(
      (downloadedUri) => {
        if (!isCancelled) {
          setFileUri(downloadedUri);
        }
      },
      () => {
        // Keep the poster. The page retries the next time it becomes active.
      },
    );
    return () => {
      isCancelled = true;
    };
  }, [fileUri, uri]);

  const clearEndTimer = useCallback(() => {
    if (endTimerRef.current) {
      clearTimeout(endTimerRef.current);
      endTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearEndTimer, [clearEndTimer]);

  const handleEnd = useCallback(() => {
    clearEndTimer();
    endTimerRef.current = setTimeout(() => {
      endTimerRef.current = null;
      videoRef.current?.seek(0);
      videoRef.current?.resume();
    }, PRIME_FEATURE_VIDEO_END_PAUSE_MS);
  }, [clearEndTimer]);

  const revealWhen = useCallback(
    (update: { isBuffered?: boolean; isDisplayReady?: boolean }) => {
      const state = Object.assign(revealRef.current, update);
      if (!state.isSettled && state.isBuffered && state.isDisplayReady) {
        state.isSettled = true;
        videoRef.current?.resume();
        onReady();
      }
    },
    [onReady],
  );
  const handleDisplayReady = useCallback(
    () => revealWhen({ isDisplayReady: true }),
    [revealWhen],
  );
  const handleProgress = useCallback(
    (data: IVideoProgressData) => {
      if (isPlaybackFullyBuffered(data)) {
        revealWhen({ isBuffered: true });
      }
    },
    [revealWhen],
  );

  const handleError = useCallback(() => {
    revealRef.current.isSettled = true;
    // A file that fails to play is dropped and downloaded again on the next
    // activation; until then the poster stays.
    primeFeatureVideoCache.forget(uri);
    clearEndTimer();
    setHasFailed(true);
    onFailed();
  }, [clearEndTimer, onFailed, uri]);

  if (!fileUri || hasFailed) {
    return null;
  }

  return (
    <Video
      ref={videoRef}
      source={
        platformEnv.isNativeAndroid
          ? ({ uri, bufferConfig: ANDROID_BUFFER_CONFIG } as IVideoSource)
          : { uri: fileUri }
      }
      style={styles.fill}
      resizeMode={EVideoResizeMode.COVER}
      muted
      repeat={false}
      paused={platformEnv.isNativeAndroid}
      onReadyForDisplay={handleDisplayReady}
      onProgress={platformEnv.isNativeAndroid ? handleProgress : undefined}
      onError={handleError}
      onEnd={handleEnd}
    />
  );
}
