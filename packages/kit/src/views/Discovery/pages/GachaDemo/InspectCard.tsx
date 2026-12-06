import { useCallback, useMemo, useState } from 'react';

import {
  Canvas,
  Fill,
  ImageShader,
  Shader,
  Skia,
} from '@shopify/react-native-skia';
import { StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useDerivedValue } from 'react-native-reanimated';

import { Icon, Image, Spinner, Stack } from '@onekeyhq/components';

import { cardTiltShader } from './cardSurface';
import { useCardTilt } from './useCardTilt';
import { usePackTexture } from './usePackTexture';

import type { IDemoDraw } from './catalog';
import type { SkRuntimeEffect } from '@shopify/react-native-skia';
import type { NativeGesture } from 'react-native-gesture-handler';

let cachedCardTiltSource: string | undefined;
let cachedCardTiltEffect: SkRuntimeEffect | null = null;

function getCardTiltEffect() {
  if (!cachedCardTiltEffect || cachedCardTiltSource !== cardTiltShader) {
    cachedCardTiltSource = cardTiltShader;
    cachedCardTiltEffect = Skia.RuntimeEffect.Make(cardTiltShader);
  }
  return cachedCardTiltEffect;
}

export function InspectCard({
  card,
  scrollGesture,
}: {
  card: IDemoDraw['card'];
  scrollGesture: NativeGesture;
}) {
  const [size, setSize] = useState(0);
  const [failed, setFailed] = useState(false);
  const fail = useCallback(() => setFailed(true), []);
  const photo = usePackTexture(card.frontImageUrl, fail);
  const effect = useMemo(() => getCardTiltEffect(), []);
  const iw = photo?.width() ?? 1;
  const ih = photo?.height() ?? 1;
  // Leave a small gutter for the closest corner under perspective.
  const fit = (size * 0.93) / Math.max(iw, ih);
  const width = iw * fit;
  const height = ih * fit;
  const { tilt, pan } = useCardTilt(width, height, scrollGesture);
  const uniforms = useDerivedValue(() => ({
    imageSize: [iw, ih],
    viewport: [size, size],
    cardBounds: [width, height],
    tilt: [tilt.value.x, tilt.value.y],
  }));
  if (failed || !effect) {
    return (
      <Image
        width="100%"
        height="100%"
        source={{ uri: card.frontImageUrl }}
        accessibilityLabel={card.name}
        contentFit="contain"
        fallback={
          <Icon
            name="ImageSquareWavesOutline"
            size="$10"
            color="$iconSubdued"
          />
        }
      />
    );
  }
  return (
    <Stack
      flex={1}
      ai="center"
      jc="center"
      onLayout={(event) => setSize(event.nativeEvent.layout.width)}
    >
      {photo && size > 0 ? (
        <>
          <Canvas style={StyleSheet.absoluteFill} accessible={false}>
            <Fill>
              <Shader source={effect} uniforms={uniforms}>
                <ImageShader image={photo} tx="decal" ty="decal" />
              </Shader>
            </Fill>
          </Canvas>
          <GestureDetector gesture={pan}>
            <View
              collapsable={false}
              accessible
              accessibilityRole="image"
              accessibilityLabel={card.name}
              accessibilityHint="拖动可倾斜卡片"
              style={{ width, height }}
            />
          </GestureDetector>
        </>
      ) : (
        <Spinner />
      )}
    </Stack>
  );
}
