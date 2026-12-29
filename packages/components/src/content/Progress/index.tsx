import { useCallback, useEffect, useMemo, useState } from 'react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { View } from '../../primitives/View';

import { Progress as TMProgress } from './Progress';

import type { IProgressProps as TMProgressProps } from './Progress';
import type { LayoutChangeEvent } from 'react-native';

export type IProgressProps = {
  progressColor?: IProgressProps['backgroundColor'];
  indicatorColor?: IProgressProps['backgroundColor'];
  size?: 'small' | 'medium';
  /**
   * Whether to animate the progress bar
   * @default true
   * @platform web
   */
  animated?: boolean;
} & Omit<TMProgressProps, 'size'>;

const DEFAULT_MAX = 100;

const INDICATOR_DELAY = 300;
const useLazyShowIndicator: (
  value: number,
  animated?: boolean,
) => [boolean, number] = platformEnv.isNative
  ? (value: number) => [true, value]
  : (value, animated) => {
      const [showIndicator, setIsShowIndicator] = useState(false);
      const [rawValue, setRawValue] = useState(0);
      useEffect(() => {
        if (animated === false) return;
        setTimeout(() => {
          setIsShowIndicator(true);
          setTimeout(() => {
            setRawValue(value);
          }, INDICATOR_DELAY);
        }, INDICATOR_DELAY);
      }, [animated, value]);
      return animated === false ? [true, value] : [showIndicator, rawValue];
    };

export function Progress({
  size,
  value,
  animated,
  progressColor = '$neutral5',
  indicatorColor = '$bgPrimary',
  gap = 0,
  onLayout: onLayoutProp,
  ...props
}: Omit<IProgressProps, 'max' | 'gap'> & {
  gap?: number;
}) {
  const h = useMemo(() => (size === 'medium' ? '$1' : '$0.5'), [size]);
  const val = useMemo(
    () => (Number(value) > DEFAULT_MAX ? DEFAULT_MAX : value || 0),
    [value],
  );
  const [showIndicator, progressValue] = useLazyShowIndicator(val, animated);
  const [width, setWidth] = useState(0);
  const handleNativeGapLayout = useCallback(
    (event: LayoutChangeEvent) => {
      setWidth(event.nativeEvent.layout.width);
      onLayoutProp?.(event);
    },
    [onLayoutProp],
  );
  const clampedGapPct = Number(
    ((Math.max(0, Math.min(DEFAULT_MAX, val)) / DEFAULT_MAX) * 100).toFixed(4),
  );
  return (
    <TMProgress
      backgroundColor={progressColor}
      h={h}
      value={
        // @platform android
        // passing floating point values can cause crashes as the underlying implementation expects long type
        platformEnv.isNativeAndroid ? Math.round(progressValue) : progressValue
      }
      onLayout={
        platformEnv.isNative && gap ? handleNativeGapLayout : onLayoutProp
      }
      max={DEFAULT_MAX}
      {...(props as any)}
    >
      {showIndicator ? (
        <TMProgress.Indicator
          // https://github.com/tamagui/tamagui/issues/2753
          // https://github.com/tamagui/tamagui/issues/2847
          // Enabling animation on Native platforms causes the progress bar to fail initial rendering
          transition={!platformEnv.isNative && animated ? 'quick' : null}
          backgroundColor={indicatorColor}
          borderRadius="$full"
        />
      ) : null}
      {gap ? (
        <View
          h={h}
          width={gap as any}
          position="absolute"
          bg="$bgApp"
          {...(platformEnv.isNative
            ? { left: (val / DEFAULT_MAX) * width - gap / 2 }
            : { left: `${clampedGapPct}%`, ml: -gap / 2 })}
        />
      ) : null}
    </TMProgress>
  );
}
