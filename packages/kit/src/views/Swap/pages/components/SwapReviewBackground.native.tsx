// cspell:ignore fract
import { memo, useCallback, useEffect, useState } from 'react';

import { AccessibilityInfo, AppState, StyleSheet, View } from 'react-native';
import {
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
} from 'react-native-reanimated';

import { IS_LOW_END_DEVICE } from '@onekeyhq/shared/src/performance/deviceMemory';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// SkSL adaptation of the iOS prototype's PrivacyVeilShader. Work in points so
// the lattice and the speed of the wave are independent of pixel density.
const veil = `
uniform float2 size;
uniform float time;
uniform float darkMode;

float hash(float2 p) {
  float3 q = fract(p.xyx * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(float2 p) {
  float2 i = floor(p);
  float2 f = fract(p);
  float2 s = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + float2(1, 0)), s.x),
             mix(hash(i + float2(0, 1)), hash(i + float2(1, 1)), s.x), s.y);
}

float field(float2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 4; ++i) {
    value += amplitude * noise(p);
    p = p * 2.03 + float2(17.1, 9.2);
    amplitude *= 0.5;
  }
  return value;
}

half4 main(float2 p) {
  // End the wave above the fee details and match the sheet's safe-area fill.
  float x = p.x / size.x;
  float depth = 228.0 + 46.0 * smoothstep(0.02, 0.93, x);
  float black = 16.0 / 255.0;
  if (p.y >= depth) {
    float base = mix(1.0, black, darkMode);
    return half4(base, base, base, 1.0);
  }

  float2 cell = floor(p / 6.0);
  float2 center = (cell + 0.5) * 6.0;
  float away = distance(center, float2(size.x + 12.0, -42.0));
  float bend = field(center / 190.0 + time * float2(0.020, -0.016)) - 0.5;
  float phase = away / 104.0 + bend * 1.5 + 0.22 * sin(away / 170.0 + 1.3) - time * 0.36;
  float pulse = pow(0.5 + 0.5 * cos(6.2832 * phase), 2.7);
  float along = field(center / 140.0 + float2(4.1 - time * 0.030, time * 0.024));
  float wave = pulse * mix(0.60, 1.0, smoothstep(0.27, 0.64, along));
  float radius = mix(0.68, 1.62, wave);
  float dots = 1.0 - smoothstep(radius - 0.32, radius + 0.32, distance(p, center));
  float upper = (1.0 - smoothstep(9.0, depth, p.y))
    * mix(0.54, 1.0, smoothstep(-0.06, 0.78, x));
  float2 light = float2(size.x * (0.70 + 0.04 * sin(0.46 * time)), 22.0);
  float rim = distance(p, light) / 282.0;
  float shade = upper * (0.103 + 0.069 * exp(-1.4 * rim * rim));
  // Reveal white dots only along the wave, with no residual grey grid.
  float highlight = dots * smoothstep(0.035, 0.78, wave);
  if (darkMode > 0.5) {
    float gleam = black + shade * (0.49 + 1.78 * highlight);
    return half4(gleam, gleam + shade * 0.035, gleam + shade * 0.086, 1.0);
  }
  float amount = shade * (1.0 - highlight);
  return half4(1.0 - amount, 1.0 - amount * 0.83, 1.0 - amount * 0.63, 1.0);
}
`;

function loadVeil() {
  if (platformEnv.isNativeIOSMacCatalyst) return undefined;
  try {
    const { loadResult } =
      require('./loadSwapReviewSkia.native') as typeof import('./loadSwapReviewSkia.native');
    if ('error' in loadResult) return undefined;
    const { Canvas, Fill, Shader, Skia } = loadResult.skia;
    const source = Skia?.RuntimeEffect?.Make?.(veil);
    return source ? { Canvas, Fill, Shader, source } : undefined;
  } catch {
    // A missing GPU backend must never block opening the review.
    return undefined;
  }
}

const stillTime = 14;

function VeilCanvas({
  effect,
  isDark,
}: {
  effect: NonNullable<ReturnType<typeof loadVeil>>;
  isDark: boolean;
}) {
  const { Canvas, Fill, Shader, source } = effect;
  const size = useSharedValue([1, 1]);
  const time = useSharedValue(stillTime);
  const frame = useFrameCallback(
    useCallback(
      ({ timeSincePreviousFrame }) => {
        'worklet';
        time.value += (timeSincePreviousFrame ?? 0) / 1000;
      },
      [time],
    ),
    false,
  );
  useEffect(() => {
    if (IS_LOW_END_DEVICE) return;
    let active = AppState.currentState === 'active';
    let reduced: boolean | undefined;
    let mounted = true;
    const update = (value: boolean) => {
      reduced = value;
      frame.setActive(active && !value);
      if (value) time.value = stillTime;
    };
    const motion = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      update,
    );
    const app = AppState.addEventListener('change', (state) => {
      active = state === 'active';
      frame.setActive(active && reduced === false);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (value) => {
        if (mounted && reduced === undefined) update(value);
      },
      () => undefined,
    );
    return () => {
      mounted = false;
      motion.remove();
      app.remove();
    };
  }, [frame, time]);

  const uniforms = useDerivedValue(() => ({
    size: size.value,
    time: time.value,
    darkMode: isDark ? 1 : 0,
  }));
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ ...StyleSheet.absoluteFill, zIndex: -1 }}
      onLayout={({
        nativeEvent: {
          layout: { width, height },
        },
      }) => {
        if (width && height) size.value = [width, height];
      }}
    >
      <Canvas style={StyleSheet.absoluteFill}>
        <Fill>
          <Shader source={source} uniforms={uniforms} />
        </Fill>
      </Canvas>
    </View>
  );
}

export const SwapReviewVeil = memo(function SwapReviewVeil({
  isDark,
}: {
  isDark: boolean;
}) {
  const [effect] = useState(loadVeil);
  return effect ? <VeilCanvas effect={effect} isDark={isDark} /> : null;
});
