import { useMemo } from 'react';

import { StyleSheet } from 'react-native';

import { LinearGradient, Stack, useTheme } from '@onekeyhq/components';

export interface IPrimeTopEdgeBlurLayerProps {
  // Gradient stops: full blur until the first, clear at the second, as
  // fractions of the height.
  fadeStops: readonly [number, number];
}

const EDGE_BLUR = 'blur(4px)';

// Web/desktop: backdrop-filter and the CSS mask sit on the same element. A
// mask on an ancestor would make that ancestor the backdrop root, and the
// blur would see nothing behind it.
export function PrimeTopEdgeBlurLayer({
  fadeStops,
}: IPrimeTopEdgeBlurLayerProps) {
  const theme = useTheme();
  const bgApp = theme.bgApp.val;
  const blurStyle = useMemo(() => {
    const [fadeStart, fadeEnd] = fadeStops;
    const mask = `linear-gradient(to bottom, #000 ${fadeStart * 100}%, transparent ${
      fadeEnd * 100
    }%)`;
    return [
      StyleSheet.absoluteFill,
      {
        backdropFilter: EDGE_BLUR,
        WebkitBackdropFilter: EDGE_BLUR,
        maskImage: mask,
        WebkitMaskImage: mask,
      },
    ];
  }, [fadeStops]);
  return (
    <>
      <Stack style={blurStyle} />
      <LinearGradient
        style={StyleSheet.absoluteFill}
        colors={[`${bgApp}59`, `${bgApp}00`]}
        locations={fadeStops}
      />
    </>
  );
}
