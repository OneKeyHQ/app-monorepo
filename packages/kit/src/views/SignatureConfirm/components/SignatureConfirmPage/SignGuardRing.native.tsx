import { useEffect, useMemo, useRef } from 'react';

import {
  Easing,
  cancelAnimation,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { YStack } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { SkPath } from '@shopify/react-native-skia';
import type { SharedValue } from 'react-native-reanimated';

type ISkiaModule = typeof import('@shopify/react-native-skia');

// Mac Catalyst ships without Skia, as for the onboarding orb.
const skiaModule: ISkiaModule | undefined = platformEnv.isNativeIOSMacCatalyst
  ? undefined
  : (require('@shopify/react-native-skia') as ISkiaModule);
const { Canvas, Path, LinearGradient, DashPathEffect, BlurMask, Skia, vec } =
  skiaModule ?? ({} as ISkiaModule);

export type ISignGuardRingState = 'running' | 'sealed' | 'released';

export type ISignGuardRingProps = {
  width: number;
  height: number;
  state: ISignGuardRingState;
};

// SignGuard's own gradient, as on its mark.
const SG_BLUE = '#25A2D8';
const SG_VIOLET = '#7E1BD3';
// Room around the button for the halo.
const PAD = 10;
const LAP_MS = 800;
const SEAL_MS = 180;
const FADE_MS = 150;
// A check that ends sooner never shows its light.
const SHOW_AFTER_MS = 300;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
// A bright head and its tail fading: each streak ends at the head, its length a share of the edge.
const COMET = [
  { share: 0.03, strength: 1 },
  { share: 0.09, strength: 0.6 },
  { share: 0.17, strength: 0.32 },
  { share: 0.28, strength: 0.14 },
];
const SEAL_START = 0.03;

function Streak({
  path,
  length,
  width,
  share,
  lead,
  head,
  fade,
  strength,
  strokeWidth = 2,
  blur,
}: {
  path: SkPath;
  length: number;
  width: number;
  share: number | SharedValue<number>;
  // How far the streak starts behind the head.
  lead: number;
  head: SharedValue<number>;
  fade: SharedValue<number>;
  strength: number;
  strokeWidth?: number;
  blur?: number;
}) {
  const intervals = useDerivedValue(() => {
    const on = typeof share === 'number' ? share : share.value;
    return [on * length, Math.max((1 - on) * length, 0.01)];
  });
  // The pattern repeats once a lap, so a streak across the start wraps on its own.
  const phase = useDerivedValue(
    () => ((((lead - head.value) % 1) + 1) % 1) * length,
  );
  const opacity = useDerivedValue(() => fade.value * strength);
  return (
    <Path
      path={path}
      // oxlint-disable-next-line react/style-prop-object -- Skia paint style, not a view style
      style="stroke"
      strokeWidth={strokeWidth}
      strokeCap="round"
      opacity={opacity}
    >
      <LinearGradient
        start={vec(PAD, 0)}
        end={vec(PAD + width, 0)}
        colors={[SG_BLUE, SG_VIOLET]}
      />
      <DashPathEffect intervals={intervals} phase={phase} />
      {blur ? <BlurMask blur={blur} /> : null}
    </Path>
  );
}

// While SignGuard checks, a comet of its light runs the button's edge from the top centre, clockwise, a lap in 0.8 s: work
// going on, not time left. Nothing found: the head races round to meet its tail and the ring fades. A finding: the light
// fades where it is.
function SkiaSignGuardRing({ width, height, state }: ISignGuardRingProps) {
  const head = useSharedValue(0);
  const cometFade = useSharedValue(0);
  const sealShare = useSharedValue(SEAL_START);
  const sealFade = useSharedValue(0);
  const previousState = useRef<ISignGuardRingState>('released');
  const runningSince = useRef(0);

  const path = useMemo(() => {
    const r = (height - 2) / 2;
    const top = PAD + 1;
    const bottom = PAD + height - 1;
    const left = PAD + 1 + r;
    const right = PAD + width - 1 - r;
    return Skia.Path.MakeFromSVGString(
      `M${PAD + width / 2} ${top}H${right}A${r} ${r} 0 0 1 ${right} ${bottom}H${left}A${r} ${r} 0 0 1 ${left} ${top}Z`,
    );
  }, [width, height]);
  const length = useMemo(
    () =>
      path
        ? (Skia.ContourMeasureIter(path, false, 1).next()?.length() ?? 0)
        : 0,
    [path],
  );

  useEffect(() => {
    const wasRunning = previousState.current === 'running';
    previousState.current = state;
    if (state === 'running') {
      runningSince.current = Date.now();
      sealFade.value = 0;
      head.value = 0;
      head.value = withRepeat(
        withTiming(1, { duration: LAP_MS, easing: Easing.linear }),
        -1,
        false,
      );
      cometFade.value = withDelay(
        SHOW_AFTER_MS,
        withTiming(1, { duration: FADE_MS, easing: EASE_OUT }),
      );
      return undefined;
    }
    if (!wasRunning) {
      return undefined;
    }
    cometFade.value = withTiming(0, { duration: FADE_MS, easing: EASE_OUT });
    const wasShown = Date.now() - runningSince.current >= SHOW_AFTER_MS;
    if (state === 'sealed' && wasShown) {
      // The head stops where it is and the seal grows on from there.
      cancelAnimation(head);
      sealShare.value = SEAL_START;
      sealShare.value = withTiming(1, { duration: SEAL_MS, easing: EASE_OUT });
      sealFade.value = withSequence(
        withTiming(1, { duration: 0 }),
        withDelay(
          SEAL_MS,
          withTiming(0, { duration: FADE_MS, easing: EASE_OUT }),
        ),
      );
      return undefined;
    }
    const stop = setTimeout(() => cancelAnimation(head), FADE_MS);
    return () => clearTimeout(stop);
  }, [state, head, cometFade, sealShare, sealFade]);

  useEffect(() => () => cancelAnimation(head), [head]);

  if (!path || !length) {
    return null;
  }
  const streak = { path, length, width, head };
  return (
    <YStack position="absolute" left={-PAD} top={-PAD} pointerEvents="none">
      <Canvas style={{ width: width + 2 * PAD, height: height + 2 * PAD }}>
        <Streak
          {...streak}
          share={0.1}
          lead={0.1}
          fade={cometFade}
          strength={0.4}
          strokeWidth={6}
          blur={3}
        />
        {COMET.map(({ share, strength }) => (
          <Streak
            key={share}
            {...streak}
            share={share}
            lead={share}
            fade={cometFade}
            strength={strength}
          />
        ))}
        <Streak
          {...streak}
          share={sealShare}
          lead={SEAL_START}
          fade={sealFade}
          strength={1}
        />
      </Canvas>
    </YStack>
  );
}

export function SignGuardRing(props: ISignGuardRingProps) {
  const reducedMotion = useReducedMotion();
  if (!skiaModule || reducedMotion || props.width <= 0 || props.height <= 0) {
    return null;
  }
  return <SkiaSignGuardRing {...props} />;
}
