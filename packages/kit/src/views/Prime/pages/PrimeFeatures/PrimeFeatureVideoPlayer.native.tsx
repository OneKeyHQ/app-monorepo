import { useCallback, useEffect, useRef, useState } from 'react';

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
  PRIME_FEATURE_VIDEO_FILL_STYLE,
  isPlaybackFullyBuffered,
} from './primeFeatureVideoTypes';

import type { IPrimeFeatureVideoPlayerProps } from './primeFeatureVideoTypes';

// Default: 10 s ahead, played data dropped. Clips are 6-23 s.
const ANDROID_BUFFER_CONFIG = {
  minBufferMs: 60_000,
  maxBufferMs: 60_000,
  backBufferDurationMs: 60_000,
};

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
  const endTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    let isCancelled = false;
    if (!fileUri) {
      primeFeatureVideoCache.download(uri).then(
        (downloadedUri) => !isCancelled && setFileUri(downloadedUri),
        () => undefined, // Keep the poster; the next activation retries.
      );
    }
    return () => {
      isCancelled = true;
    };
  }, [fileUri, uri]);

  useEffect(() => () => clearTimeout(endTimerRef.current), []);

  const handleEnd = useCallback(() => {
    clearTimeout(endTimerRef.current);
    endTimerRef.current = setTimeout(() => {
      videoRef.current?.seek(0);
      videoRef.current?.resume();
    }, PRIME_FEATURE_VIDEO_END_PAUSE_MS);
  }, []);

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

  const handleError = useCallback(() => {
    revealRef.current.isSettled = true;
    clearTimeout(endTimerRef.current);
    // Android streams the remote file, so its error says nothing about the
    // verified local copy; iOS drops the copy it failed to play.
    if (!platformEnv.isNativeAndroid) {
      primeFeatureVideoCache.forget(uri);
    }
    setHasFailed(true);
    onFailed();
  }, [onFailed, uri]);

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
      style={PRIME_FEATURE_VIDEO_FILL_STYLE}
      resizeMode={EVideoResizeMode.COVER}
      muted
      repeat={false}
      paused={platformEnv.isNativeAndroid}
      onReadyForDisplay={() => revealWhen({ isDisplayReady: true })}
      onProgress={
        platformEnv.isNativeAndroid
          ? (data: IVideoProgressData) =>
              isPlaybackFullyBuffered(data) && revealWhen({ isBuffered: true })
          : undefined
      }
      onError={handleError}
      onEnd={handleEnd}
    />
  );
}
