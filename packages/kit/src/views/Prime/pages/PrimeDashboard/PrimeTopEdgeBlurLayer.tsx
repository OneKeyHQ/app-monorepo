import { useMemo } from 'react';

import { StyleSheet } from 'react-native';

import { LinearGradient, Stack, useTheme } from '@onekeyhq/components';

export interface IPrimeTopEdgeBlurLayerProps {
  // Where the full blur starts fading out, as a fraction of the height.
  fadeStart: number;
}

const EDGE_BLUR = 'blur(4px)';

// Web/desktop: backdrop-filter and the CSS mask sit on the same element. A
// mask on an ancestor would make that ancestor the backdrop root, and the
// blur would see nothing behind it.
export function PrimeTopEdgeBlurLayer({
  fadeStart,
}: IPrimeTopEdgeBlurLayerProps) {
  const theme = useTheme();
  const bgApp = theme.bgApp.val;
  const blurStyle = useMemo(() => {
    const mask = `linear-gradient(to bottom, #000 ${
      fadeStart * 100
    }%, transparent)`;
    return [
      StyleSheet.absoluteFill,
      {
        backdropFilter: EDGE_BLUR,
        WebkitBackdropFilter: EDGE_BLUR,
        maskImage: mask,
        WebkitMaskImage: mask,
      },
    ];
  }, [fadeStart]);
  const locations = useMemo(() => [fadeStart, 1] as const, [fadeStart]);
  return (
    <>
      <Stack style={blurStyle} />
      <LinearGradient
        style={StyleSheet.absoluteFill}
        colors={[`${bgApp}59`, `${bgApp}00`]}
        locations={locations}
      />
    </>
  );
}
