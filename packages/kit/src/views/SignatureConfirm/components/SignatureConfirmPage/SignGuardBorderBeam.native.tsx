import { memo, useEffect, useRef, useState } from 'react';

import { StyleSheet, View } from 'react-native';
import {
  Easing,
  cancelAnimation,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  SIGN_GUARD_BEAM_FADE_IN_MS,
  SIGN_GUARD_BEAM_FADE_OUT_MS,
  SIGN_GUARD_BEAM_TURN_MS,
  SignGuardBeamLook,
  joinSignGuardBeam,
  leaveSignGuardBeam,
  signGuardBeamFadeAt,
} from './signGuardBeam';

type ISkiaModule = typeof import('@shopify/react-native-skia');

// Mac Catalyst ships without Skia, as for the onboarding orb.
const skiaModule: ISkiaModule | undefined = platformEnv.isNativeIOSMacCatalyst
  ? undefined
  : (require('@shopify/react-native-skia') as ISkiaModule);
const { Canvas, Group, Mask, Path, Rect, SweepGradient, BlurMask, Skia, vec } =
  skiaModule ?? ({} as ISkiaModule);

const EASE = Easing.bezier(0.25, 0.1, 0.25, 1);
const BREATH = { duration: 800, easing: Easing.bezier(0.645, 0.045, 0.355, 1) };

function capsulePath(width: number, height: number, inset: number) {
  'worklet';

  const radius = height / 2 - inset;
  if (radius <= 0 || width < height) {
    return Skia.Path.Make();
  }
  const left = inset + radius;
  const right = width - inset - radius;
  return (
    Skia.Path.MakeFromSVGString(
      `M ${left} ${inset} H ${right} A ${radius} ${radius} 0 0 1 ${right} ${
        height - inset
      } H ${left} A ${radius} ${radius} 0 0 1 ${left} ${inset} Z`,
    ) ?? Skia.Path.Make()
  );
}

// Reads a sweep with the capsule squeezed round about its centre, so the colors and the window go round its edge at an
// even pace rather than bunching where the long sides meet the middle; `turn` turns it by that much of a full turn.
function roundAbout(width: number, height: number, turn: number) {
  'worklet';

  return [
    { translateX: width / 2 },
    { translateY: height / 2 },
    { scaleX: height > 0 ? width / height : 1 },
    { rotate: turn * Math.PI * 2 },
    { translateX: -width / 2 },
    { translateY: -height / 2 },
  ];
}

// Memoized: the button re-renders often while the page loads, and every render of the canvas's children has Skia record
// the scene again on the JS thread.
const Beam = memo(function Beam({ isActive }: { isActive: boolean }) {
  const reduceMotion = useReducedMotion();
  // The canvas measures itself on the UI thread, so the light starts with the button instead of after a round trip
  // through a JS thread that is busy opening the page.
  const size = useSharedValue({ width: 0, height: 0 });
  const turn = useSharedValue(0);
  const fade = useSharedValue(0);
  // Declared before the light's effect, so that on unmount this cleanup runs first and the light's own can tell that
  // the button is going away (handing the light over) rather than the light going off.
  const isUnmounting = useRef(false);
  useEffect(() => {
    isUnmounting.current = false;
    return () => {
      isUnmounting.current = true;
    };
  }, []);
  useEffect(() => {
    if (!isActive) {
      fade.value = withTiming(0, {
        duration: SIGN_GUARD_BEAM_FADE_OUT_MS,
        easing: EASE,
      });
      const stop = setTimeout(
        () => cancelAnimation(turn),
        SIGN_GUARD_BEAM_FADE_OUT_MS,
      );
      return () => clearTimeout(stop);
    }
    const { elapsed, isTakingOver } = joinSignGuardBeam(Date.now());
    if (isTakingOver) {
      fade.value = signGuardBeamFadeAt(elapsed);
    }
    if (reduceMotion) {
      // With Reduce Motion the beam doesn't go round: the whole edge breathes while the check runs.
      fade.value = withRepeat(
        withSequence(
          withTiming(SignGuardBeamLook.breathLow, BREATH),
          withTiming(1, BREATH),
        ),
        -1,
        false,
      );
    } else {
      const phase =
        (elapsed % SIGN_GUARD_BEAM_TURN_MS) / SIGN_GUARD_BEAM_TURN_MS;
      turn.value = phase;
      turn.value = withRepeat(
        withTiming(phase + 1, {
          duration: SIGN_GUARD_BEAM_TURN_MS,
          easing: Easing.linear,
        }),
        -1,
        false,
      );
      fade.value = withTiming(1, {
        duration: isTakingOver
          ? Math.max(SIGN_GUARD_BEAM_FADE_IN_MS - elapsed, 0)
          : SIGN_GUARD_BEAM_FADE_IN_MS,
        easing: EASE,
      });
    }
    return () => {
      if (reduceMotion) {
        cancelAnimation(fade);
      }
      leaveSignGuardBeam(Date.now(), isUnmounting.current);
    };
  }, [fade, isActive, reduceMotion, turn]);
  useEffect(() => () => cancelAnimation(turn), [turn]);
  const outline = useDerivedValue(() =>
    capsulePath(
      size.value.width,
      size.value.height,
      SignGuardBeamLook.lineWidth / 2,
    ),
  );
  const shape = useDerivedValue(() =>
    capsulePath(size.value.width, size.value.height, 0),
  );
  const center = useDerivedValue(() =>
    vec(size.value.width / 2, size.value.height / 2),
  );
  const around = useDerivedValue(() =>
    roundAbout(size.value.width, size.value.height, 0),
  );
  const windowTurn = useDerivedValue(() =>
    roundAbout(size.value.width, size.value.height, turn.value),
  );
  const maskWidth = useDerivedValue(() => size.value.width);
  const maskHeight = useDerivedValue(() => size.value.height);
  const glowOpacity = useDerivedValue(
    () => fade.value * SignGuardBeamLook.glowOpacity,
  );
  const lineOpacity = useDerivedValue(
    () => fade.value * SignGuardBeamLook.lineOpacity,
  );
  const beam = (
    <Group clip={shape}>
      <Path
        path={outline}
        // oxlint-disable-next-line react/style-prop-object -- Skia paint style, not a view style
        style="stroke"
        strokeWidth={SignGuardBeamLook.glowReach * 2}
        opacity={glowOpacity}
      >
        <SweepGradient
          c={center}
          colors={SignGuardBeamLook.spots}
          positions={SignGuardBeamLook.spotsAt}
          transform={around}
        />
        <BlurMask
          blur={SignGuardBeamLook.glowBlur}
          // oxlint-disable-next-line react/style-prop-object -- Skia blur style, not a view style
          style="normal"
        />
      </Path>
      <Path
        path={outline}
        // oxlint-disable-next-line react/style-prop-object -- Skia paint style, not a view style
        style="stroke"
        strokeWidth={SignGuardBeamLook.lineWidth}
        opacity={lineOpacity}
      >
        <SweepGradient
          c={center}
          colors={SignGuardBeamLook.rainbow}
          positions={SignGuardBeamLook.rainbowAt}
          transform={around}
        />
      </Path>
    </Group>
  );
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Canvas style={StyleSheet.absoluteFill} onSize={size}>
        {reduceMotion ? (
          beam
        ) : (
          <Mask
            mode="alpha"
            mask={
              <Rect x={0} y={0} width={maskWidth} height={maskHeight}>
                <SweepGradient
                  c={center}
                  colors={SignGuardBeamLook.window}
                  positions={SignGuardBeamLook.windowAt}
                  transform={windowTurn}
                />
              </Rect>
            }
          >
            {beam}
          </Mask>
        )}
      </Canvas>
    </View>
  );
});

// While SignGuard checks, its light rides the button's edge (the border beam of libraries.dev/beam, turning): colors that
// sit still around the button, shown through a window that goes round once in 1.96 s, as a crisp line on the edge and a
// faint glow just inside it. The canvas fills the button, and is there only while the light is on or fading out: it
// measures itself every frame.
export function SignGuardBorderBeam({ isActive }: { isActive: boolean }) {
  const [isLit, setIsLit] = useState(isActive);
  useEffect(() => {
    if (isActive) {
      setIsLit(true);
      return undefined;
    }
    const done = setTimeout(() => setIsLit(false), SIGN_GUARD_BEAM_FADE_OUT_MS);
    return () => clearTimeout(done);
  }, [isActive]);
  if (!skiaModule || !(isActive || isLit)) {
    return null;
  }
  return <Beam isActive={isActive} />;
}
