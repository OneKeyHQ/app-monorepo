import { memo, useCallback, useMemo, useState } from 'react';

import { Modal, StyleSheet, View, useWindowDimensions } from 'react-native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import {
  IconButton,
  Stack,
  XStack,
  YStack,
  useSafeAreaInsets,
} from '@onekeyhq/components';

import { CroppedCardImage } from './CroppedCardImage';

import type { SharedValue } from 'react-native-reanimated';

const cardPerspective = 1200;
const fullscreenCardScale = 0.85;
const faceLayoutStyle = {
  alignItems: 'center',
  justifyContent: 'center',
} as const;
const styles = StyleSheet.create({ flipControls: { height: 44 } });
const flexOneStyle = { flex: 1 } as const;

const CardFace = memo(function CardFace({
  uri,
  back = false,
  angle,
  reduced,
  maxHeight,
  maxWidth,
  onLoad,
}: {
  uri: string;
  back?: boolean;
  angle: SharedValue<number>;
  reduced: boolean;
  maxHeight: number;
  maxWidth: number;
  onLoad?: () => void;
}) {
  const style = useAnimatedStyle(() => {
    const degrees = angle.value - (back ? 180 : 0);
    const visible = Math.cos((degrees * Math.PI) / 180) >= 0;
    return {
      opacity: visible ? 1 : 0,
      transform: [
        { perspective: cardPerspective },
        { rotateY: `${reduced ? 0 : degrees}deg` },
      ],
    };
  });
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, faceLayoutStyle, style]}
      pointerEvents="none"
    >
      <CroppedCardImage
        uri={uri}
        maxHeight={maxHeight}
        maxWidth={maxWidth}
        accessibilityLabel={back ? '卡片背面' : '卡片正面'}
        onLoad={onLoad}
      />
    </Animated.View>
  );
});

export function getInlineArtworkHeight(width: number, height: number) {
  return Math.min(height * 0.5, width * 1.2, 480);
}

export function CardDetailArtwork({
  front,
  back,
}: {
  front: string;
  back?: string | null;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [large, setLarge] = useState(false);
  const [stageWidth, setStageWidth] = useState<number>();
  const [loadedBack, setLoadedBack] = useState<string>();
  const [showingBack, setShowingBack] = useState(false);
  const canFlip = Boolean(back && loadedBack === back);
  const angle = useSharedValue(0);
  const origin = useSharedValue(0);
  const reduced = useReducedMotion();
  const inlineHeight = getInlineArtworkHeight(width, height);
  const stageHeight = large
    ? Math.max(1, height - insets.top - insets.bottom - 48)
    : inlineHeight;
  const availableWidth = large
    ? Math.min(width - insets.left - insets.right - 32, 640)
    : Math.min(stageWidth ?? width, width, 640);
  const imageScale = large ? fullscreenCardScale : 1;
  const photoWidth = availableWidth * imageScale;
  // At a quarter turn the nearest edge can be half a card width closer to the camera.
  const photoHeight = Math.floor(
    (stageHeight - 2) *
      (1 - availableWidth / (2 * cardPerspective)) *
      imageScale,
  );

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-8, 8])
        .failOffsetY([-12, 12])
        .maxPointers(1)
        .onStart(() => {
          cancelAnimation(angle);
          origin.value = angle.value;
        })
        .onUpdate(({ translationX }) => {
          const next = origin.value + (translationX / width) * 300;
          angle.value = canFlip ? next : Math.max(-42, Math.min(42, next));
        })
        .onEnd((_, success) => {
          const base = success ? angle.value : origin.value;
          const turns = canFlip ? Math.round(base / 180) : 0;
          angle.value = withTiming(turns * 180, {
            duration: reduced ? 0 : 220,
          });
          scheduleOnRN(setShowingBack, Math.abs(turns % 2) === 1);
        }),
    [angle, origin, width, canFlip, reduced],
  );

  const handleBackLoad = useCallback(
    () => setLoadedBack(back ?? undefined),
    [back],
  );
  const handleToggleLarge = useCallback(() => setLarge((v) => !v), []);
  const handleCloseLarge = useCallback(() => setLarge(false), []);

  const artwork = (
    <YStack gap="$1">
      <View
        testID="gacha-card-stage"
        style={{ height: stageHeight }}
        onLayout={
          large
            ? undefined
            : ({ nativeEvent }) => setStageWidth(nativeEvent.layout.width)
        }
      >
        <GestureDetector gesture={pan}>
          <Stack
            collapsable={false}
            height={stageHeight}
            width={availableWidth}
            opacity={large || stageWidth ? 1 : 0}
            alignSelf="center"
            accessible
            accessibilityRole="image"
            accessibilityLabel={showingBack ? '卡片背面' : '卡片正面'}
            accessibilityHint="左右拖动可旋转卡片"
          >
            <CardFace
              key={front}
              uri={front}
              angle={angle}
              reduced={reduced}
              maxHeight={photoHeight}
              maxWidth={photoWidth}
            />
            {back ? (
              <CardFace
                key={`back-${back}`}
                back
                uri={back}
                angle={angle}
                reduced={reduced}
                maxHeight={photoHeight}
                maxWidth={photoWidth}
                onLoad={handleBackLoad}
              />
            ) : null}
          </Stack>
        </GestureDetector>
        <IconButton
          testID="gacha-card-resize"
          position="absolute"
          bottom={0}
          right={0}
          variant="tertiary"
          icon={large ? 'ZoomOutOutline' : 'ZoomInOutline'}
          accessibilityLabel={large ? '退出全屏' : '放大卡片'}
          onPress={handleToggleLarge}
        />
      </View>
      {back ? (
        <View testID="gacha-card-flip-controls" style={styles.flipControls}>
          {canFlip ? (
            <XStack
              alignSelf="center"
              ai="center"
              jc="center"
              minWidth={44}
              height={44}
              gap="$1"
              accessible
              accessibilityRole="button"
              accessibilityLabel={showingBack ? '翻回正面' : '翻看卡背'}
              onPress={() => {
                const nextBack = !showingBack;
                const faceAngle = nextBack ? 180 : 0;
                const fullTurns = Math.round((angle.value - faceAngle) / 360);
                angle.value = withTiming(fullTurns * 360 + faceAngle, {
                  duration: reduced ? 0 : 240,
                });
                setShowingBack(nextBack);
              }}
            >
              <Stack
                width={9}
                height={3}
                borderRadius="$full"
                bg={showingBack ? '$borderStrong' : '$text'}
              />
              <Stack
                width={9}
                height={3}
                borderRadius="$full"
                bg={showingBack ? '$text' : '$borderStrong'}
              />
            </XStack>
          ) : null}
        </View>
      ) : null}
    </YStack>
  );

  if (!large) return artwork;

  return (
    <YStack gap="$1">
      <Stack height={inlineHeight} />
      {back ? <View style={styles.flipControls} /> : null}
      <Modal
        testID="gacha-card-fullscreen"
        visible
        presentationStyle="fullScreen"
        animationType={reduced ? 'none' : 'fade'}
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={handleCloseLarge}
      >
        <GestureHandlerRootView style={flexOneStyle}>
          <YStack
            flex={1}
            bg="$bgApp"
            jc="center"
            pt={insets.top}
            pb={insets.bottom}
            pl={insets.left + 16}
            pr={insets.right + 16}
          >
            {artwork}
          </YStack>
        </GestureHandlerRootView>
      </Modal>
    </YStack>
  );
}
