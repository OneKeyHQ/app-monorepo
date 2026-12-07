import { useCallback, useEffect, useMemo, useState } from 'react';

import { Canvas, Fill, ImageShader, Shader } from '@shopify/react-native-skia';
import { AppState, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { OPENING_END } from './openingShader';
import { useCardTilt } from './useCardTilt';

import type { useOpeningArtwork } from './useOpeningArtwork';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

export function PackOpeningScene({
  artwork: { effect, foil, prize, back },
  time,
  flipAngle,
  inspect,
  cardName,
  cardCenter,
  maxCardWidth,
  maxCardHeight,
  lightTheme,
  onToggleFlip,
}: {
  artwork: ReturnType<typeof useOpeningArtwork>;
  time: SharedValue<number>;
  flipAngle: SharedValue<number>;
  inspect: boolean;
  cardName?: string;
  cardCenter: number;
  maxCardWidth: number;
  maxCardHeight: number;
  lightTheme: boolean;
  onToggleFlip?: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const [appActive, setAppActive] = useState(
    () => (AppState.currentState ?? 'active') === 'active',
  );
  useEffect(() => {
    const subscription = AppState.addEventListener?.('change', (state) => {
      setAppActive(state === 'active');
    });
    return () => subscription?.remove();
  }, []);
  const [particleSeed] = useState(() => Math.random());
  const fw = foil?.width() ?? 1;
  const fh = foil?.height() ?? 1;
  const cw = prize?.width() ?? 1;
  const ch = prize?.height() ?? 1;
  const bw = back?.width() ?? 0;
  const bh = back?.height() ?? 0;
  const fit = Math.min(maxCardWidth / cw, maxCardHeight / ch);
  const cardWidth = cw * fit;
  const cardHeight = ch * fit;
  const { tilt, pan } = useCardTilt(
    cardWidth,
    cardHeight,
    undefined,
    inspect && appActive && Boolean(prize),
  );

  const inspectionSeconds = useSharedValue(0);
  const ambientClock = useFrameCallback(
    useCallback(
      ({ timeSinceFirstFrame }: FrameInfo) => {
        'worklet';
        inspectionSeconds.value = timeSinceFirstFrame / 1000;
      },
      [inspectionSeconds],
    ),
    false,
  );
  useEffect(() => {
    ambientClock.setActive(inspect && appActive);
    return () => ambientClock.setActive(false);
  }, [ambientClock, appActive, inspect]);

  const cardGesture = useMemo(() => {
    if (!onToggleFlip) return pan;
    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .maxDuration(260)
      .onEnd((_event, success) => {
        if (success) scheduleOnRN(onToggleFlip);
      });
    return Gesture.Race(pan, doubleTap);
  }, [onToggleFlip, pan]);

  const uniforms = useDerivedValue(() => ({
    viewport: [width, height],
    resultFrame: [cardCenter, cardWidth, cardHeight],
    lightTheme: lightTheme ? 1 : 0,
    foilSize: [fw, fh],
    cardSize: [cw, ch],
    backSize: [bw, bh],
    time: time.value,
    tilt: [tilt.value.x, tilt.value.y],
    flipAngle: flipAngle.value,
    particleSeed,
    inspecting: inspect ? 1 : 0,
    ambientTime: inspect ? OPENING_END + inspectionSeconds.value : time.value,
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
        <GestureDetector gesture={cardGesture}>
          <View
            collapsable={false}
            accessible
            accessibilityRole="image"
            accessibilityLabel={cardName}
            accessibilityHint="拖动可倾斜卡片，双击可翻看卡背"
            style={{
              position: 'absolute',
              width: cardWidth,
              height: cardHeight,
              left: (width - cardWidth) / 2,
              top: cardCenter - cardHeight / 2,
            }}
          />
        </GestureDetector>
      ) : null}
    </>
  );
}
