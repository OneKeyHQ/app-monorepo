import { useCallback, useEffect, useRef, useState } from 'react';

import { StyleSheet } from 'react-native';

import type { IVideoRef } from '@onekeyhq/components';
import { EVideoResizeMode, Video } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { primeFeatureVideoCache } from './primeFeatureVideoCache';
import { PRIME_FEATURE_VIDEO_END_PAUSE_MS } from './primeFeatureVideoTypes';

import type { IPrimeFeatureVideoPlayerProps } from './primeFeatureVideoTypes';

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
 * iOS and Android: download the whole file first. Nothing is mounted until
 * the download completes, so an unfinished, offline or truncated download
 * never reaches the player and the poster stays.
 *
 * iOS plays the local copy. Android plays the remote file once the complete
 * download proves it is reachable: react-native-video 7.0.0-beta.11 on Android
 * often renders a local file black (progress runs, no frames), while the same
 * file streamed renders reliably. The files are small (under 1.5 MB), so the
 * player buffers them in full right away.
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

  const handleError = useCallback(() => {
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
      source={{ uri: platformEnv.isNativeAndroid ? uri : fileUri }}
      style={styles.fill}
      resizeMode={EVideoResizeMode.COVER}
      muted
      repeat={false}
      paused={false}
      onReadyForDisplay={onReady}
      onError={handleError}
      onEnd={handleEnd}
    />
  );
}
