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
  float2 cell = floor(p / 6.0);
  float2 center = (cell + 0.5) * 6.0;
  float away = distance(center, float2(size.x - 36.0, 36.0));
  float bend = field(center / 190.0 + time * float2(0.020, -0.016)) - 0.5;
  float phase = away / 104.0 + bend * 1.5 + 0.22 * sin(away / 170.0 + 1.3) - time * 0.36;
  float crest = pow(0.5 + 0.5 * cos(6.2832 * phase), 5.0);
  float along = field(center / 140.0 + float2(4.1 - time * 0.030, time * 0.024));
  float wave = crest * mix(0.22, 1.0, smoothstep(0.30, 0.62, along))
    * exp(-away / 760.0) * smoothstep(24.0, 120.0, away);

  float2 light = float2(size.x * (0.78 + 0.13 * sin(time * 0.23)), 60.0 + 48.0 * cos(time * 0.17));
  float d = distance(center, light) / size.x;
  float glow = exp(-d * d * 2.6);
  // Attenuate the moving field under the amounts and small fee text.
  float calm = 0.6 * smoothstep(48.0, 100.0, center.y) + 0.4 * smoothstep(218.0, 280.0, center.y);
  float energy = (wave * 0.90 + glow * 0.14 + smoothstep(0.40, 0.78, along) * 0.18)
    * mix(1.0, 0.22, calm);
  float seed = hash(cell);
  float twinkle = 0.91 + 0.09 * sin(time * (0.5 + seed * 1.7) + seed * 6.2832);
  float level = mix(0.055, 0.50, energy) * twinkle * mix(1.0, 0.5, calm);
  float radius = mix(0.64, 1.65, energy);
  float dotMask = 1.0 - smoothstep(radius - 0.34, radius + 0.34, distance(p, center));
  float ink = mix(0.068, 0.041, p.y / size.y);
  float brightness = ink + glow * 0.078 + wave * 0.041 * mix(1.0, 0.3, calm) + level * dotMask;
  return half4(brightness, brightness, brightness, 1.0);
}
`;

function loadVeil() {
  if (platformEnv.isNativeIOSMacCatalyst) return undefined;
  try {
    const { Canvas, Fill, Shader, Skia } =
      require('@shopify/react-native-skia') as typeof import('@shopify/react-native-skia');
    const source = Skia.RuntimeEffect.Make(veil);
    return source ? { Canvas, Fill, Shader, source } : undefined;
  } catch {
    // A missing GPU backend must never block opening the review.
    return undefined;
  }
}

const stillTime = 14;

function VeilCanvas({
  effect,
}: {
  effect: NonNullable<ReturnType<typeof loadVeil>>;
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

export const SwapReviewVeil = memo(function SwapReviewVeil() {
  const [effect] = useState(loadVeil);
  return effect ? <VeilCanvas effect={effect} /> : null;
});
