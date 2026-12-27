import { useMemo } from 'react';

import { Stack } from '@onekeyhq/components/src/primitives/Stack';
import type { IStackProps } from '@onekeyhq/components/src/primitives/Stack';
import { useTheme } from '@onekeyhq/components/src/shared/tamagui';

import { LinearGradient } from '../../content/LinearGradient';

type IGradientMaskPosition = 'left' | 'right' | 'top' | 'bottom';

interface IGradientMaskProps {
  position: IGradientMaskPosition;
  opacity?: number;
  /** How far the mask reaches in from its edge */
  width?: number;
  bgColor?: string;
}

const animateOnlyProps = ['opacity', 'width', 'height'];
// Where the mask stands, and the line it fades along from its edge
const POSITIONS: Record<
  IGradientMaskPosition,
  { edges: IStackProps; start: [number, number]; end: [number, number] }
> = {
  left: { edges: { left: 0, top: 0, bottom: 0 }, start: [0, 0], end: [1, 0] },
  right: { edges: { right: 0, top: 0, bottom: 0 }, start: [1, 0], end: [0, 0] },
  top: { edges: { top: 0, left: 0, right: 0 }, start: [0, 0], end: [0, 1] },
  bottom: {
    edges: { bottom: 0, left: 0, right: 0 },
    start: [0, 1],
    end: [0, 0],
  },
};

export function GradientMask({
  position,
  opacity = 1,
  width = 20,
  bgColor,
}: IGradientMaskProps) {
  const theme = useTheme();
  const { edges, start, end } = POSITIONS[position];
  const isVertical = position === 'top' || position === 'bottom';
  const reach = opacity ? width : 0;

  const baseColor = bgColor || theme.bgApp.val;
  const colors = useMemo(() => [baseColor, `${baseColor}00`], [baseColor]);

  return (
    <Stack
      overflow="hidden"
      position="absolute"
      {...edges}
      {...(isVertical ? { height: reach } : { width: reach })}
      zIndex={9}
      pointerEvents="none"
      opacity={opacity}
      transition="fast"
      animateOnly={animateOnlyProps}
    >
      <LinearGradient
        width="100%"
        height="100%"
        colors={colors}
        start={start}
        end={end}
      />
    </Stack>
  );
}
