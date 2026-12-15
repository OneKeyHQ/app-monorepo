import { useCallback, useEffect, useRef, useState } from 'react';

import { Animated, StyleSheet } from 'react-native';

import type { IVideoSource } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { PrimeFeatureVideoPlayer } from './PrimeFeatureVideoPlayer';

import type { ImageSourcePropType } from 'react-native';

const POSTER_FADE_DURATION_MS = 220;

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

function getRemoteUri(source: IVideoSource): string | undefined {
  if (typeof source === 'string') {
    return source;
  }
  if (typeof source === 'object' && typeof source.uri === 'string') {
    return source.uri;
  }
  return undefined;
}

/**
 * Poster first, video only when it can really play.
 *
 * - Inactive: poster only. No player is mounted, so leaving a page releases
 *   its player.
 * - Active: the platform player loads the complete file under the poster
 *   (download on iOS/Android, full buffer on web/desktop).
 * - The poster goes only after the player reports `onReady` (first frame of a
 *   complete file), and comes back on any playback error. Offline or truncated
 *   files therefore keep the poster; the next activation retries.
 */
export function PrimeFeatureVideo({
  source,
  posterSource,
  isActive,
}: {
  source: IVideoSource;
  posterSource: ImageSourcePropType;
  isActive: boolean;
}) {
  const uri = getRemoteUri(source);
  const [isReady, setIsReady] = useState(false);
  const posterOpacity = useRef(new Animated.Value(1)).current;
  const isVideoVisible = isActive && isReady;

  useEffect(() => {
    if (!isActive) {
      setIsReady(false);
    }
  }, [isActive]);

  useEffect(() => {
    posterOpacity.stopAnimation();
    if (!isVideoVisible) {
      posterOpacity.setValue(1);
      return;
    }
    if (platformEnv.isNativeAndroid) {
      posterOpacity.setValue(0);
      return;
    }
    Animated.timing(posterOpacity, {
      toValue: 0,
      duration: POSTER_FADE_DURATION_MS,
      useNativeDriver: !!platformEnv.isNative,
    }).start();
  }, [isVideoVisible, posterOpacity]);

  const handleReady = useCallback(() => setIsReady(true), []);
  const handleFailed = useCallback(() => setIsReady(false), []);

  return (
    <>
      {isActive && uri ? (
        <PrimeFeatureVideoPlayer
          key={uri}
          uri={uri}
          onReady={handleReady}
          onFailed={handleFailed}
        />
      ) : null}
      <Animated.Image
        // Back to full opacity in the same frame the player unmounts.
        style={[styles.fill, { opacity: isVideoVisible ? posterOpacity : 1 }]}
        resizeMode="cover"
        source={posterSource}
      />
    </>
  );
}
