import { Canvas, Fill, ImageShader, Shader } from '@shopify/react-native-skia';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useDerivedValue } from 'react-native-reanimated';

import { useCardTilt } from './useCardTilt';

import type { useOpeningArtwork } from './useOpeningArtwork';
import type { SharedValue } from 'react-native-reanimated';

export function PackOpeningScene({
  artwork: { effect, foil, prize, back },
  time,
  inspect,
  cardName,
}: {
  artwork: ReturnType<typeof useOpeningArtwork>;
  time: SharedValue<number>;
  inspect: boolean;
  cardName?: string;
}) {
  const { width, height } = useWindowDimensions();
  const fw = foil?.width() ?? 1;
  const fh = foil?.height() ?? 1;
  const cw = prize?.width() ?? 1;
  const ch = prize?.height() ?? 1;
  const bw = back?.width() ?? 0;
  const bh = back?.height() ?? 0;
  const fit = Math.min((width * 0.78) / cw, (height * 0.44) / ch);
  const cardWidth = cw * fit;
  const cardHeight = ch * fit;
  const { tilt, pan } = useCardTilt(cardWidth, cardHeight);
  const uniforms = useDerivedValue(() => ({
    viewport: [width, height],
    foilSize: [fw, fh],
    cardSize: [cw, ch],
    backSize: [bw, bh],
    time: time.value,
    tilt: [tilt.value.x, tilt.value.y],
  }));
  if (!effect || !foil || (inspect && !prize)) return null;
  return (
    <>
      <Canvas style={StyleSheet.absoluteFill}>
        <Fill>
          <Shader source={effect} uniforms={uniforms}>
            <ImageShader image={foil} tx="decal" ty="decal" />
            <ImageShader image={prize ?? foil} tx="decal" ty="decal" />
            <ImageShader image={back ?? foil} tx="decal" ty="decal" />
          </Shader>
        </Fill>
      </Canvas>
      {inspect && prize ? (
        <GestureDetector gesture={pan}>
          <View
            collapsable={false}
            accessible
            accessibilityRole="image"
            accessibilityLabel={cardName}
            accessibilityHint="拖动可倾斜卡片"
            style={{
              position: 'absolute',
              width: cardWidth,
              height: cardHeight,
              left: (width - cardWidth) / 2,
              top: height * 0.395 - cardHeight / 2,
            }}
          />
        </GestureDetector>
      ) : null}
    </>
  );
}
