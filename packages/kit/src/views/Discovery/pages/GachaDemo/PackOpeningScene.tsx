import { memo, useCallback, useEffect, useMemo, useState } from 'react';

import { Canvas, Fill, ImageShader, Shader } from '@shopify/react-native-skia';
import { AppState, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { getCardImageFrame } from './cardImageFrame';
import { OPENING_END } from './openingShader';
import { useCardTilt } from './useCardTilt';

import type { useOpeningArtwork } from './useOpeningArtwork';
import type { PanGesture } from 'react-native-gesture-handler';
import type { FrameInfo, SharedValue } from 'react-native-reanimated';

export const PackOpeningScene = memo(function PackOpeningScene({
  artwork: { effect, foil, prize, back, cardUrl, backUrl },
  time,
  flipAngle,
  pageOffset,
  width,
  height,
  inspect,
  focused,
  cardName,
  cardCenter,
  maxCardWidth,
  maxCardHeight,
  lightTheme,
  onToggleFlip,
  swipe,
}: {
  artwork: ReturnType<typeof useOpeningArtwork>;
  time: SharedValue<number>;
  flipAngle: SharedValue<number>;
  pageOffset?: SharedValue<number>;
  width: number;
  height: number;
  inspect: boolean;
  focused: boolean;
  cardName?: string;
  cardCenter: number;
  maxCardWidth: number;
  maxCardHeight: number;
  lightTheme: boolean;
  onToggleFlip?: () => void;
  swipe?: PanGesture;
}) {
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
  const prizeWidth = prize?.width() ?? 1;
  const prizeHeight = prize?.height() ?? 1;
  const backWidth = back?.width() ?? 1;
  const backHeight = back?.height() ?? 1;
  const frontFrame = useMemo(
    () => getCardImageFrame(cardUrl, prizeWidth, prizeHeight),
    [cardUrl, prizeWidth, prizeHeight],
  );
  const backFrame = useMemo(
    () => getCardImageFrame(backUrl, backWidth, backHeight),
    [backUrl, backWidth, backHeight],
  );
  const { width: cw, height: ch } = frontFrame;
  const fit = Math.min(maxCardWidth / cw, maxCardHeight / ch);
  const cardWidth = cw * fit;
  const cardHeight = ch * fit;
  const animateResult = inspect && focused && appActive;
  const { tilt, pan } = useCardTilt(
    cardWidth,
    cardHeight,
    undefined,
    animateResult && Boolean(prize),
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
    ambientClock.setActive(animateResult);
    return () => ambientClock.setActive(false);
  }, [ambientClock, animateResult]);

  const cardGesture = useMemo(() => {
    const drag = swipe ? Gesture.Simultaneous(pan, swipe) : pan;
    if (!onToggleFlip) return drag;
    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .maxDuration(260)
      .onEnd((_event, success) => {
        if (success) scheduleOnRN(onToggleFlip);
      });
    return Gesture.Race(drag, doubleTap);
  }, [onToggleFlip, pan, swipe]);

  const hasBack = Boolean(back);
  const waitingForFront = inspect && !prize;
  const uniforms = useDerivedValue(() => ({
    viewport: [width, height],
    resultFrame: [cardCenter, cardWidth, cardHeight],
    lightTheme: lightTheme ? 1 : 0,
    foilSize: [fw, fh],
    cardSize: [cw, ch],
    cardOrigin: [frontFrame.x, frontFrame.y],
    cornerRatio: frontFrame.radius / cw,
    backSize: hasBack ? [backFrame.width, backFrame.height] : [0, 0],
    backOrigin: [backFrame.x, backFrame.y],
    time: time.value,
    tilt: [tilt.value.x, tilt.value.y],
    flipAngle: flipAngle.value,
    pageOffset: waitingForFront ? 2 : (pageOffset?.value ?? 0),
    particleSeed,
    inspecting: inspect ? 1 : 0,
    ambientTime: inspect ? OPENING_END + inspectionSeconds.value : time.value,
  }));
  const cardTouchStyle = useMemo(
    () => ({
      position: 'absolute' as const,
      width: cardWidth,
      height: cardHeight,
      left: (width - cardWidth) / 2,
      top: cardCenter - cardHeight / 2,
    }),
    [cardWidth, cardHeight, width, cardCenter],
  );
  if (!effect || !foil) return null;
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
            accessibilityHint={
              swipe
                ? '左右滑动可切换卡片，双击可翻看卡背'
                : '拖动可倾斜卡片，双击可翻看卡背'
            }
            style={cardTouchStyle}
          />
        </GestureDetector>
      ) : null}
    </>
  );
});
