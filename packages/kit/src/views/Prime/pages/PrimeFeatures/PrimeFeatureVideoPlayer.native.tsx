import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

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

// Android stream: buffer the whole clip (all are well under a minute) and keep
// what was played, so the reveal gate below can be met and the restart from the
// first frame is served from memory. react-native-video's default buffers only
// 10 s ahead and drops everything already played. `Video` hands `source`
// to `useVideoPlayer` as is, which reads `bufferConfig` from it.
const ANDROID_FULL_CLIP_BUFFER = {
  minBufferMs: 60_000,
  maxBufferMs: 60_000,
  bufferForPlaybackMs: 1000,
  bufferForPlaybackAfterRebufferMs: 2000,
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
 * iOS and Android: download the whole file first. Nothing is mounted until
 * the download completes, so an unfinished, offline or truncated download
 * never reaches the player and the poster stays.
 *
 * iOS plays the local copy. Android plays the remote file once the complete
 * download proves it is reachable: react-native-video 7.0.0-beta.11 on Android
 * often renders a local file black (progress runs, no frames), while the same
 * file streamed renders reliably. That stream is a second request, so on
 * Android the poster stays until the player itself has buffered the whole
 * file; it then starts over from the first frame.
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
  const androidSource = useMemo(
    () =>
      ({
        uri,
        bufferConfig: ANDROID_FULL_CLIP_BUFFER,
      }) as unknown as IVideoSource,
    [uri],
  );
  const videoRef = useRef<IVideoRef>(null);
  const endTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Android reveal gate: frames on screen and the whole stream buffered.
  const revealRef = useRef({
    isDisplayReady: false,
    isFullyBuffered: false,
    isRevealed: false,
  });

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

  const revealWhenComplete = useCallback(() => {
    const state = revealRef.current;
    if (state.isRevealed || !state.isDisplayReady || !state.isFullyBuffered) {
      return;
    }
    state.isRevealed = true;
    // It played hidden while buffering; show it from the start (kept in the
    // back buffer, no new request).
    videoRef.current?.seek(0);
    onReady();
  }, [onReady]);

  const handleReadyForDisplay = useCallback(() => {
    if (!platformEnv.isNativeAndroid) {
      // iOS plays the verified local file.
      onReady();
      return;
    }
    revealRef.current.isDisplayReady = true;
    revealWhenComplete();
  }, [onReady, revealWhenComplete]);

  const handleProgress = useCallback(
    (data: IVideoProgressData) => {
      if (revealRef.current.isFullyBuffered || !isPlaybackFullyBuffered(data)) {
        return;
      }
      revealRef.current.isFullyBuffered = true;
      revealWhenComplete();
    },
    [revealWhenComplete],
  );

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
      source={platformEnv.isNativeAndroid ? androidSource : { uri: fileUri }}
      style={styles.fill}
      resizeMode={EVideoResizeMode.COVER}
      muted
      repeat={false}
      paused={false}
      onReadyForDisplay={handleReadyForDisplay}
      onProgress={platformEnv.isNativeAndroid ? handleProgress : undefined}
      onError={handleError}
      onEnd={handleEnd}
    />
  );
}
