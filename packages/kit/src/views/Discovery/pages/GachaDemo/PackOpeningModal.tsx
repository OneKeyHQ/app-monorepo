import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { useIsFocused } from '@react-navigation/native';
import { Modal, Platform, StatusBar, useWindowDimensions } from 'react-native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import {
  Button,
  Spinner,
  Stack,
  useBackHandler,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

import { CroppedCardImage } from './CroppedCardImage';
import {
  OPENING_END,
  PARTICLES_END,
  REVEAL_PEAK,
  TEAR_START,
} from './openingShader';
import { PackOpeningScene } from './PackOpeningScene';
import { PackResultOverlay } from './PackResultOverlay';
import { useOpeningArtwork } from './useOpeningArtwork';

import type { IDemoDraw } from './catalog';
import type { LayoutChangeEvent } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

const flexOneStyle = { flex: 1 } as const;

export function PackOpeningModal({
  pack,
  onReveal,
  canPresent = true,
  result,
  resultPager,
  onStepCard,
  showResult = Boolean(result),
  saleAmount,
  reduced = false,
  resultIndex = 0,
  pageOffset,
  onPageReady,
  onClose,
  card,
  cards,
  onTear,
  onBurst,
}: {
  pack: IGachaDemoPack;
  onReveal: () => void;
  canPresent?: boolean;
  result?: ReactNode;
  resultPager?: ReactNode;
  onStepCard?: (direction: -1 | 1) => void;
  showResult?: boolean;
  saleAmount?: string;
  reduced?: boolean;
  resultIndex?: number;
  pageOffset?: SharedValue<number>;
  onPageReady?: () => void;
  onClose?: () => void;
  card?: IDemoDraw['card'];
  cards?: readonly IDemoDraw['card'][];
  onTear?: () => void;
  onBurst: () => void;
}) {
  const window = useWindowDimensions();
  const [sceneSize, setSceneSize] = useState<{
    width: number;
    height: number;
  }>();
  const { width, height } = sceneSize ?? window;
  const [failedIndex, setFailedIndex] = useState<number>();
  const { bottom } = useSafeAreaInsets();
  const light = useThemeVariant() === 'light';
  const hasResult = Boolean(result) && showResult;
  const focused = useIsFocused();
  useBackHandler(
    useCallback(() => {
      onClose?.();
      return true;
    }, [onClose]),
    hasResult && canPresent && focused,
  );
  const swipe = useMemo(
    () =>
      Gesture.Pan()
        .enabled(hasResult && Boolean(onStepCard))
        .maxPointers(1)
        .activeOffsetX([-12, 12])
        .failOffsetY([-20, 20])
        .onEnd(({ translationX, translationY }, success) => {
          if (
            success &&
            onStepCard &&
            Math.abs(translationX) >= 48 &&
            Math.abs(translationX) > 1.5 * Math.abs(translationY)
          ) {
            scheduleOnRN(onStepCard, translationX < 0 ? 1 : -1);
          }
        }),
    [hasResult, onStepCard],
  );

  const [cardSlot, setCardSlot] = useState({
    y: height * 0.28,
    height: height * 0.42,
  });
  const handleCardSlotLayout = useCallback(
    (next: { y: number; height: number }) =>
      setCardSlot((prev) =>
        prev.y === next.y && prev.height === next.height ? prev : next,
      ),
    [],
  );

  const time = useSharedValue(hasResult ? PARTICLES_END : 0);
  const flipAngle = useSharedValue(0);
  const [presented, setPresented] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const finished = useRef(hasResult);
  const torn = useRef(hasResult);
  const playAfterglow = useRef(false);

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    cancelAnimation(time);
    time.value = playAfterglow.current ? OPENING_END : PARTICLES_END;
    onReveal();
  }, [onReveal, time]);

  const fail = useCallback(() => setFailedIndex(resultIndex), [resultIndex]);

  const artwork = useOpeningArtwork(
    pack.slug,
    card?.frontImageUrl,
    card?.tokenId,
    !reduced,
    fail,
    hasResult ? cards : undefined,
    resultIndex,
  );

  const ready = Boolean(artwork.foil && artwork.effect && artwork.prize);
  const playbackReady = ready && artwork.backReady;
  const failed = failedIndex === resultIndex || !artwork.effect;

  const tear = useCallback(() => {
    if (finished.current || torn.current) return;
    torn.current = true;
    onTear?.();
  }, [onTear]);

  const burst = useCallback(() => {
    if (finished.current) return;
    onBurst();
  }, [onBurst]);

  const toggleFlip = useCallback(() => {
    setFlipped((prev) => {
      const next = !prev;
      flipAngle.value = withSpring(next ? Math.PI : 0, {
        mass: 0.7,
        damping: 18,
        stiffness: 170,
      });
      return next;
    });
  }, [flipAngle]);

  const displayedIndex = useRef(resultIndex);
  const waitingForPage = useRef(false);
  useLayoutEffect(() => {
    if (displayedIndex.current !== resultIndex) {
      if (pageOffset) {
        pageOffset.value = reduced
          ? 0
          : Math.sign(resultIndex - displayedIndex.current);
      }
      displayedIndex.current = resultIndex;
      waitingForPage.current = !reduced;
      setFlipped(false);
      flipAngle.value = 0;
    }
    if (waitingForPage.current && (ready || failed)) {
      waitingForPage.current = false;
      onPageReady?.();
    }
  }, [failed, flipAngle, onPageReady, pageOffset, ready, reduced, resultIndex]);
  const fallbackSlide = useAnimatedStyle(() => ({
    transform: [{ translateX: (pageOffset?.value ?? 0) * width }],
  }));

  const finishWithParticles = useCallback(() => {
    if (finished.current) return;
    playAfterglow.current = true;
    finish();
  }, [finish]);

  // Result actions are available while the last flecks settle. Skips and restores start at rest.
  useLayoutEffect(() => {
    if (!hasResult) return;
    finished.current = true;
    if (playAfterglow.current && !reduced) {
      time.value = withTiming(PARTICLES_END, {
        duration: (PARTICLES_END - OPENING_END) * 1000,
        easing: Easing.linear,
      });
    } else {
      time.value = PARTICLES_END;
    }
    return () => cancelAnimation(time);
  }, [hasResult, reduced, time]);

  // Start a single uninterrupted timeline once the saved draw and both sides are ready.
  useLayoutEffect(() => {
    if (
      !presented ||
      !canPresent ||
      hasResult ||
      reduced ||
      finished.current ||
      !playbackReady ||
      failed
    )
      return;
    time.value = 0;
    time.value = withSequence(
      withTiming(
        TEAR_START,
        { duration: TEAR_START * 1000, easing: Easing.linear },
        (done) => {
          if (done) scheduleOnRN(tear);
        },
      ),
      withTiming(
        REVEAL_PEAK,
        { duration: (REVEAL_PEAK - TEAR_START) * 1000, easing: Easing.linear },
        (done) => {
          if (done) scheduleOnRN(burst);
        },
      ),
      withTiming(
        OPENING_END,
        { duration: (OPENING_END - REVEAL_PEAK) * 1000, easing: Easing.linear },
        (done) => {
          if (done) scheduleOnRN(finishWithParticles);
        },
      ),
    );
    return () => cancelAnimation(time);
  }, [
    presented,
    canPresent,
    reduced,
    playbackReady,
    failed,
    hasResult,
    tear,
    burst,
    finishWithParticles,
    time,
  ]);

  useEffect(() => {
    if (!canPresent || reduced || !card) return;
    if (failed) {
      finish();
      return;
    }
    if (ready) return;
    const timeout = setTimeout(fail, 30_000);
    return () => clearTimeout(timeout);
  }, [canPresent, reduced, card, ready, failed, fail, finish]);

  const handleSceneLayout = useCallback(
    ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
      const { width: w, height: h } = layout;
      if (w > 0 && h > 0)
        setSceneSize((previous) =>
          previous?.width === w && previous.height === h
            ? previous
            : { width: w, height: h },
        );
    },
    [],
  );
  const handleModalShow = useCallback(() => setPresented(true), []);

  if (!canPresent || (!hasResult && (!playbackReady || failed || reduced)))
    return null;

  const cardCenter = cardSlot.y + cardSlot.height / 2;
  const maxCardWidth = width * 0.63;
  const maxCardHeight = Math.min(height * 0.378, cardSlot.height * 0.756);

  const content = (
    <>
      <StatusBar
        hidden={!hasResult && Platform.OS === 'ios'}
        barStyle={light ? 'dark-content' : 'light-content'}
      />
      <GestureHandlerRootView style={flexOneStyle}>
        <Stack
          flex={1}
          onLayout={handleSceneLayout}
          bg={light ? '$bgApp' : '#10141C'}
        >
          {!reduced && !failed ? (
            <PackOpeningScene
              width={width}
              height={height}
              inspect={hasResult}
              focused={focused}
              swipe={onStepCard ? swipe : undefined}
              cardName={card?.name}
              artwork={artwork}
              time={time}
              flipAngle={flipAngle}
              pageOffset={pageOffset}
              cardCenter={cardCenter}
              maxCardWidth={maxCardWidth}
              maxCardHeight={maxCardHeight}
              lightTheme={light}
              onToggleFlip={hasResult && playbackReady ? toggleFlip : undefined}
            />
          ) : null}
          {hasResult && card && (reduced || failed) ? (
            <GestureDetector gesture={swipe}>
              <Stack
                collapsable={false}
                position="absolute"
                alignSelf="center"
                width={maxCardWidth}
                height={maxCardHeight}
                top={cardCenter - maxCardHeight / 2}
                ai="center"
                jc="center"
              >
                <Animated.View style={fallbackSlide}>
                  <CroppedCardImage
                    key={card.frontImageUrl}
                    uri={card.frontImageUrl}
                    maxWidth={maxCardWidth}
                    maxHeight={maxCardHeight}
                    accessibilityLabel={card.name}
                  />
                </Animated.View>
              </Stack>
            </GestureDetector>
          ) : null}
          {hasResult && !reduced && !failed && !ready ? (
            <Stack position="absolute" alignSelf="center" top={cardCenter}>
              <Spinner />
            </Stack>
          ) : null}
          {card ? (
            <PackResultOverlay
              card={card}
              saleAmount={saleAmount}
              hasResult={hasResult}
              reduced={reduced}
              canFlip={!reduced && !failed && playbackReady}
              flipped={flipped}
              windowHeight={height}
              result={result}
              resultPager={resultPager}
              onClose={onClose}
              onToggleFlip={toggleFlip}
              onCardSlotLayout={handleCardSlotLayout}
            />
          ) : null}
          {!hasResult ? (
            <Stack
              position="absolute"
              alignSelf="center"
              bottom={Math.max(bottom + 16, height * 0.095)}
            >
              <Button
                testID="gacha-skip-reveal"
                accessibilityLabel="跳过动画，查看卡片"
                size="small"
                variant="secondary"
                onPress={finish}
              >
                跳过
              </Button>
            </Stack>
          ) : null}
        </Stack>
      </GestureHandlerRootView>
    </>
  );

  // Keep the result in the navigation tree so wallet confirmation can cover it.
  if (hasResult) return content;
  return (
    <Modal
      visible
      presentationStyle="fullScreen"
      animationType="none"
      onShow={handleModalShow}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={finish}
    >
      {content}
    </Modal>
  );
}
