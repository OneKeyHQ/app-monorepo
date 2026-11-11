import { useEffect, useMemo } from 'react';

import {
  Easing,
  cancelAnimation,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { YStack } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SIGN_GUARD_LIGHT_SHOW_AFTER_MS } from './signGuardTiming';

import type { SkPath } from '@shopify/react-native-skia';
import type { SharedValue } from 'react-native-reanimated';

type ISkiaModule = typeof import('@shopify/react-native-skia');

// Mac Catalyst ships without Skia, as for the onboarding orb.
const skiaModule: ISkiaModule | undefined = platformEnv.isNativeIOSMacCatalyst
  ? undefined
  : (require('@shopify/react-native-skia') as ISkiaModule);
const { Canvas, Group, Path, LinearGradient, DashPathEffect, Skia, vec } =
  skiaModule ?? ({} as ISkiaModule);

// SignGuard's own gradient, as on its mark.
const SG_BLUE = '#25A2D8';
const SG_VIOLET = '#7E1BD3';
// The shield is the 20 pt ShieldOutline icon, drawn on a 24 grid; the light runs the middle of its 2-unit outline, from
// the top, clockwise.
const SIZE = 20;
const GRID = 24;
const SHIELD_EDGE =
  'M12 3.15L19.3 5.57Q19.977 5.8 19.977 6.51V11.94C19.977 14.42 18.98 16.19 17.484 17.603C16.043 18.968 14.14 20.004 12 21.04C9.86 20.004 7.957 18.968 6.516 17.603C5.02 16.19 4.023 14.42 4.023 11.94V6.51Q4.023 5.8 4.7 5.57Z';
const LAP_MS = 900;
const FADE_MS = 150;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
// A bright head and its tail fading: each streak ends at the head, its length a share of the outline.
const COMET = [
  { share: 0.08, strength: 1 },
  { share: 0.2, strength: 0.55 },
  { share: 0.36, strength: 0.22 },
];

function Streak({
  path,
  length,
  share,
  head,
  fade,
  strength,
}: {
  path: SkPath;
  length: number;
  share: number;
  head: SharedValue<number>;
  fade: SharedValue<number>;
  strength: number;
}) {
  const intervals = useMemo(
    () => [share * length, Math.max((1 - share) * length, 0.01)],
    [length, share],
  );
  // The pattern repeats once a lap, so a streak across the start wraps on its own.
  const phase = useDerivedValue(
    () => ((((share - head.value) % 1) + 1) % 1) * length,
  );
  const opacity = useDerivedValue(() => fade.value * strength);
  return (
    <Path
      path={path}
      // oxlint-disable-next-line react/style-prop-object -- Skia paint style, not a view style
      style="stroke"
      strokeWidth={2}
      strokeCap="round"
      opacity={opacity}
    >
      <LinearGradient
        start={vec(4, 0)}
        end={vec(20, 0)}
        colors={[SG_BLUE, SG_VIOLET]}
      />
      <DashPathEffect intervals={intervals} phase={phase} />
    </Path>
  );
}

// While SignGuard checks, a comet of its light runs the shield's outline, a lap in 0.9 s: work going on, not time left.
// When the check ends, the light fades where it is.
function SkiaShieldTrace({ isTracing }: { isTracing: boolean }) {
  const head = useSharedValue(0);
  const fade = useSharedValue(0);
  const path = useMemo(() => Skia.Path.MakeFromSVGString(SHIELD_EDGE), []);
  const length = useMemo(
    () =>
      path
        ? (Skia.ContourMeasureIter(path, false, 1).next()?.length() ?? 0)
        : 0,
    [path],
  );

  useEffect(() => {
    if (isTracing) {
      head.value = 0;
      head.value = withRepeat(
        withTiming(1, { duration: LAP_MS, easing: Easing.linear }),
        -1,
        false,
      );
      fade.value = withDelay(
        SIGN_GUARD_LIGHT_SHOW_AFTER_MS,
        withTiming(1, { duration: FADE_MS, easing: EASE_OUT }),
      );
      return undefined;
    }
    fade.value = withTiming(0, { duration: FADE_MS, easing: EASE_OUT });
    const stop = setTimeout(() => cancelAnimation(head), FADE_MS);
    return () => clearTimeout(stop);
  }, [fade, head, isTracing]);

  useEffect(() => () => cancelAnimation(head), [head]);

  if (!path || !length) {
    return null;
  }
  return (
    <YStack position="absolute" left={0} top={0} pointerEvents="none">
      <Canvas style={{ width: SIZE, height: SIZE }}>
        <Group transform={[{ scale: SIZE / GRID }]}>
          {COMET.map(({ share, strength }) => (
            <Streak
              key={share}
              path={path}
              length={length}
              share={share}
              head={head}
              fade={fade}
              strength={strength}
            />
          ))}
        </Group>
      </Canvas>
    </YStack>
  );
}

export function SignGuardShieldTrace(props: { isTracing: boolean }) {
  if (!skiaModule) {
    return null;
  }
  return <SkiaShieldTrace {...props} />;
}
