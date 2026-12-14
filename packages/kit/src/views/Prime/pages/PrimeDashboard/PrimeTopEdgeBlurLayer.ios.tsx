import { useMemo } from 'react';

import MaskedView from '@react-native-masked-view/masked-view';
import { StyleSheet } from 'react-native';

import {
  BlurView,
  LinearGradient,
  useTheme,
  useThemeName,
} from '@onekeyhq/components';

import type { IPrimeTopEdgeBlurLayerProps } from './PrimeTopEdgeBlurLayer';

const EDGE_BLUR_INTENSITY = 16;

// The mobile browser bar's edge blur (BarEdgeBlur), flipped to the top: the
// thinnest material masked by a gradient, plus a light veil in the page color
// so the status bar stays readable over busy text.
export function PrimeTopEdgeBlurLayer({
  fadeStart,
}: IPrimeTopEdgeBlurLayerProps) {
  const theme = useTheme();
  const isDark = useThemeName() === 'dark';
  const bgApp = theme.bgApp.val;
  const locations = useMemo(() => [fadeStart, 1] as const, [fadeStart]);
  return (
    <>
      <MaskedView
        style={StyleSheet.absoluteFill}
        maskElement={
          <LinearGradient
            flex={1}
            colors={['rgba(0,0,0,1)', 'rgba(0,0,0,0)']}
            locations={locations}
          />
        }
      >
        <BlurView
          flex={1}
          intensity={EDGE_BLUR_INTENSITY}
          tint={
            isDark
              ? 'systemUltraThinMaterialDark'
              : 'systemUltraThinMaterialLight'
          }
        />
      </MaskedView>
      <LinearGradient
        style={StyleSheet.absoluteFill}
        colors={[`${bgApp}59`, `${bgApp}00`]}
        locations={locations}
      />
    </>
  );
}
