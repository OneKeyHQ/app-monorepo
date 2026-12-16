import { useCallback, useMemo, useRef, useState } from 'react';

import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
} from 'react-native-reanimated';

import { useTheme } from '@onekeyhq/components';

import type { LayoutChangeEvent } from 'react-native';

export type IPagerIndexDecimal = { readonly value: number };
export type IPerpPagerTabLayout = { x: number; width: number };

// Tab item frames, measured relative to the row that also holds the indicator.
export function usePerpPagerTabLayouts(count: number) {
  const [layouts, setLayouts] = useState<(IPerpPagerTabLayout | undefined)[]>(
    [],
  );
  const handlersRef = useRef<((event: LayoutChangeEvent) => void)[]>([]);
  const getOnLayout = useCallback((index: number) => {
    handlersRef.current[index] ??= (event: LayoutChangeEvent) => {
      const { x, width } = event.nativeEvent.layout;
      setLayouts((prev) => {
        const current = prev[index];
        if (current?.x === x && current?.width === width) return prev;
        const next = [...prev];
        next[index] = { x, width };
        return next;
      });
    };
    return handlersRef.current[index];
  }, []);
  const measured = useMemo(() => {
    // Array.from visits holes (every() skips them), so a tab measured late
    // keeps the indicator hidden instead of animating to a missing frame.
    const items = Array.from({ length: count }, (_, index) => layouts[index]);
    return items.every((item) => item !== undefined)
      ? (items as IPerpPagerTabLayout[])
      : undefined;
  }, [count, layouts]);
  return { layouts: measured, getOnLayout };
}

// The selected-tab underline, sliding with the pager's swipe position instead
// of jumping when the page settles.
export function PerpPagerTabIndicator({
  indexDecimal,
  layouts,
  height,
}: {
  indexDecimal: IPagerIndexDecimal;
  layouts: IPerpPagerTabLayout[];
  height: number;
}) {
  const theme = useTheme();
  const xs = useMemo(() => layouts.map((item) => item.x), [layouts]);
  const widths = useMemo(() => layouts.map((item) => item.width), [layouts]);
  const animatedStyle = useAnimatedStyle(() => {
    if (xs.length < 2) {
      return { transform: [{ translateX: xs[0] ?? 0 }], width: widths[0] ?? 0 };
    }
    const inputRange = xs.map((_, index) => index);
    return {
      transform: [
        {
          translateX: interpolate(
            indexDecimal.value,
            inputRange,
            xs,
            Extrapolation.CLAMP,
          ),
        },
      ],
      width: interpolate(
        indexDecimal.value,
        inputRange,
        widths,
        Extrapolation.CLAMP,
      ),
    };
  });
  const style = useMemo(
    () => [
      {
        position: 'absolute' as const,
        left: 0,
        bottom: 0,
        height,
        backgroundColor: theme.borderActive.val,
      },
      animatedStyle,
    ],
    [animatedStyle, height, theme.borderActive.val],
  );
  return <Animated.View pointerEvents="none" style={style} />;
}
