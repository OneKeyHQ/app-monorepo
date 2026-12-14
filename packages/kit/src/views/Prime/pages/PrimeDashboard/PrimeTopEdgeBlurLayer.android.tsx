import { useMemo } from 'react';

import { StyleSheet } from 'react-native';

import { LinearGradient, useTheme } from '@onekeyhq/components';

import type { IPrimeTopEdgeBlurLayerProps } from './PrimeTopEdgeBlurLayer';

// Android: expo-blur only blurs a registered BlurTargetView, so a blur here
// would draw just its tint. A fade in the page color, like the referral
// page's ScrollEdgeFade, keeps the status bar and close button readable.
export function PrimeTopEdgeBlurLayer({
  fadeStart,
}: IPrimeTopEdgeBlurLayerProps) {
  const theme = useTheme();
  const bgApp = theme.bgApp.val;
  const locations = useMemo(() => [fadeStart, 1] as const, [fadeStart]);
  return (
    <LinearGradient
      style={StyleSheet.absoluteFill}
      colors={[`${bgApp}CC`, `${bgApp}00`]}
      locations={locations}
    />
  );
}
