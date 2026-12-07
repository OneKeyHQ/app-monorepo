import { memo, useMemo } from 'react';

import { Animated, StyleSheet } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';

export const PackFoilLight = memo(function PackFoilLight({
  phase,
  travel,
}: {
  phase: Animated.Value;
  travel: number;
}) {
  const motion = useMemo(
    () => ({
      opacity: phase.interpolate({
        inputRange: [0, 0.55, 1],
        outputRange: [0, 1, 0.1],
      }),
      transform: [
        {
          translateX: phase.interpolate({
            inputRange: [0, 1],
            outputRange: [-travel, travel],
          }),
        },
      ],
    }),
    [phase, travel],
  );
  return (
    <Animated.View
      pointerEvents="none"
      aria-hidden
      style={[StyleSheet.absoluteFill, motion]}
    >
      <Svg width="100%" height="100%" viewBox="0 0 280 482">
        <Defs>
          <RadialGradient id="shelfFoilLight">
            <Stop offset="0" stopColor="white" stopOpacity={0.24} />
            <Stop offset="0.45" stopColor="white" stopOpacity={0.1} />
            <Stop offset="1" stopColor="white" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse
          cx={84}
          cy={235}
          rx={38}
          ry={192}
          transform="rotate(3 84 235)"
          fill="url(#shelfFoilLight)"
        />
      </Svg>
    </Animated.View>
  );
});
