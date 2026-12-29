import { useCallback, useEffect, useRef, useState } from 'react';

import { Animated } from 'react-native';

import type { IVideoSource } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { PrimeFeatureVideoPlayer } from './PrimeFeatureVideoPlayer';
import { PRIME_FEATURE_VIDEO_FILL_STYLE } from './primeFeatureVideoTypes';

import type { ImageSourcePropType } from 'react-native';

const POSTER_FADE_DURATION_MS = 220;

/**
 * Poster first. Only the active page mounts a player, which loads the
 * complete file under the poster; the poster goes when the player reports
 * ready and comes back on any error, so offline or truncated files keep it.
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
  const uri = typeof source === 'object' ? source.uri : source;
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
    if (!isVideoVisible || platformEnv.isNativeAndroid) {
      posterOpacity.setValue(isVideoVisible ? 0 : 1);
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
      {isActive && typeof uri === 'string' ? (
        <PrimeFeatureVideoPlayer
          key={uri}
          uri={uri}
          onReady={handleReady}
          onFailed={handleFailed}
        />
      ) : null}
      <Animated.Image
        // Back to full opacity in the same frame the player unmounts.
        style={[
          PRIME_FEATURE_VIDEO_FILL_STYLE,
          { opacity: isVideoVisible ? posterOpacity : 1 },
        ]}
        resizeMode="cover"
        source={posterSource}
      />
    </>
  );
}
