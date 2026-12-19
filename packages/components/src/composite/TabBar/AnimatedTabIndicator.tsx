import { useMemo } from 'react';

import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { useTheme } from '../../shared/tamagui';

export function AnimatedTabIndicator({
  indexDecimal,
  itemsLayout,
  height = 2,
  color = 'text',
}: {
  indexDecimal: { readonly value: number };
  itemsLayout: { x: number; width: number }[];
  height?: number;
  color?: 'text' | 'borderActive';
}) {
  const theme = useTheme();
  const backgroundColor = theme[color].val;
  const animatedStyle = useAnimatedStyle(() => {
    // Use the measured edges, including tabs whose labels change with counts.
    const last = itemsLayout.length - 1;
    if (last < 0) return { width: 0 };
    const position = Math.max(0, Math.min(indexDecimal.value, last));
    const lower = Math.floor(position);
    const from = itemsLayout[lower];
    const to = itemsLayout[Math.min(lower + 1, last)];
    const fraction = position - lower;
    return {
      transform: [{ translateX: from.x + (to.x - from.x) * fraction }],
      width: from.width + (to.width - from.width) * fraction,
    };
  });
  const style = useMemo(
    () => [
      {
        position: 'absolute' as const,
        bottom: 0,
        left: 0,
        height,
        borderRadius: 1,
        backgroundColor,
      },
      animatedStyle,
    ],
    [height, backgroundColor, animatedStyle],
  );

  return itemsLayout.length ? (
    <Animated.View pointerEvents="none" style={style} />
  ) : null;
}
