import { memo } from 'react';

import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';

import { Stack } from '@onekeyhq/components';

export const PackShelfBackdrop = memo(function PackShelfBackdrop() {
  return (
    <Stack position="absolute" inset={0} pointerEvents="none" aria-hidden>
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 400 400"
        preserveAspectRatio="none"
      >
        <Defs>
          <RadialGradient id="packStudioLight">
            <Stop offset="0" stopColor="#89C9B7" stopOpacity={0.55} />
            <Stop offset="0.66" stopColor="#89C9B7" stopOpacity={0.23} />
            <Stop offset="1" stopColor="#89C9B7" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="packWarmLight">
            <Stop offset="0" stopColor="#E2BB83" stopOpacity={0.33} />
            <Stop offset="1" stopColor="#E2BB83" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="packFloorShadow">
            <Stop offset="0" stopColor="#152C2A" stopOpacity={0.33} />
            <Stop offset="1" stopColor="#152C2A" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse
          cx={145}
          cy={192}
          rx={270}
          ry={192}
          fill="url(#packStudioLight)"
        />
        <Ellipse
          cx={319}
          cy={218}
          rx={175}
          ry={166}
          fill="url(#packWarmLight)"
        />
        <Ellipse
          cx={200}
          cy={387}
          rx={85}
          ry={7}
          fill="url(#packFloorShadow)"
        />
      </Svg>
    </Stack>
  );
});
