import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import {
  Modal,
  Platform,
  StatusBar,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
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
  Badge,
  Button,
  GlassButtonCapsule,
  HeaderIconButton,
  Image,
  NavCloseButton,
  ScrollView,
  SizableText,
  Spinner,
  Stack,
  XStack,
  useSafeAreaInsets,
  useShare,
} from '@onekeyhq/components';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

import { formatUsdCents } from './catalog';
import {
  OPENING_END,
  PARTICLES_END,
  REVEAL_PEAK,
  TEAR_START,
} from './openingShader';
import { PackOpeningScene } from './PackOpeningScene';
import { resultLabels } from './useDrawDecision';
import { useOpeningArtwork } from './useOpeningArtwork';

import type { IDemoDraw } from './catalog';

export function PackOpeningModal({
  pack,
  onReveal,
  canPresent = true,
  result,
  showResult = Boolean(result),
  status = 'revealed',
  reduced = false,
  resultIndex = 0,
  onClose,
  card,
  preloadCardUrls,
  onTear,
  onBurst,
}: {
  pack: IGachaDemoPack;
  onReveal: () => void;
  canPresent?: boolean;
  result?: ReactNode;
  showResult?: boolean;
  status?: IDemoDraw['status'];
  reduced?: boolean;
  resultIndex?: number;
  onClose?: () => void;
  card?: IDemoDraw['card'];
  preloadCardUrls?: (string | undefined)[];
  onTear?: () => void;
  onBurst: () => void;
}) {
  const { height, width } = useWindowDimensions();
  const [failedIndex, setFailedIndex] = useState<number>();
  const { top, bottom } = useSafeAreaInsets();
  const light = useThemeVariant() === 'light';
  const { shareText } = useShare();
  const hasResult = Boolean(result) && showResult;
  const controlsStyle = useAnimatedStyle(() => ({
    opacity: withTiming(hasResult ? 1 : 0, { duration: reduced ? 0 : 220 }),
  }));
  const [cardSlot, setCardSlot] = useState({
    y: height * 0.28,
    height: height * 0.42,
  });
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
    preloadCardUrls,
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

  // Reset card flip smoothly when stepping between cards in multi-pack results.
  useEffect(() => {
    setFlipped(false);
    flipAngle.value = withTiming(0, { duration: 180 });
  }, [resultIndex, flipAngle]);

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

  if (!canPresent || (!hasResult && (!playbackReady || failed || reduced)))
    return null;

  const cardCenter = cardSlot.y + cardSlot.height / 2;
  const maxCardWidth = width * 0.63;
  const maxCardHeight = Math.min(height * 0.378, cardSlot.height * 0.756);

  return (
    <Modal
      visible
      presentationStyle="fullScreen"
      animationType="none"
      onShow={() => setPresented(true)}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={hasResult ? onClose : finish}
    >
      <StatusBar
        hidden={!hasResult && Platform.OS === 'ios'}
        barStyle={light ? 'dark-content' : 'light-content'}
      />
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Stack flex={1} bg={light ? '$bgApp' : '#10141C'}>
          {!reduced && !failed ? (
            <PackOpeningScene
              inspect={hasResult}
              cardName={card?.name}
              artwork={artwork}
              time={time}
              flipAngle={flipAngle}
              cardCenter={cardCenter}
              maxCardWidth={maxCardWidth}
              maxCardHeight={maxCardHeight}
              lightTheme={light}
              onToggleFlip={hasResult && playbackReady ? toggleFlip : undefined}
            />
          ) : null}
          {hasResult && card && (reduced || failed) ? (
            <Image
              position="absolute"
              alignSelf="center"
              width={maxCardWidth}
              height={maxCardHeight}
              top={cardCenter - maxCardHeight / 2}
              source={{ uri: card.frontImageUrl }}
              contentFit="contain"
              accessibilityLabel={card.name}
            />
          ) : null}
          {hasResult && !reduced && !failed && !ready ? (
            <Stack position="absolute" alignSelf="center" top={cardCenter}>
              <Spinner />
            </Stack>
          ) : null}
          {card ? (
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                { paddingTop: top + 4, paddingBottom: bottom + 8 },
                controlsStyle,
              ]}
              collapsable={platformEnv.isNativeAndroid ? false : undefined}
              pointerEvents={hasResult ? 'box-none' : 'none'}
              accessibilityElementsHidden={!hasResult}
              importantForAccessibility={
                hasResult ? 'auto' : 'no-hide-descendants'
              }
            >
              <XStack px="$5" ai="center" jc="space-between">
                <GlassButtonCapsule circular>
                  <NavCloseButton
                    accessibilityLabel="关闭开包结果"
                    onPress={onClose}
                  />
                </GlassButtonCapsule>
                <GlassButtonCapsule circular>
                  <HeaderIconButton
                    testID="gacha-result-share"
                    icon="ShareOutline"
                    accessibilityLabel="分享卡片"
                    onPress={() => shareText(`${pack.name} · ${card.name}`)}
                  />
                </GlassButtonCapsule>
              </XStack>
              <Stack
                ai="center"
                px="$6"
                pt={height < 700 ? '$1' : '$4'}
                gap="$2"
              >
                <Badge badgeType="warning">
                  <Badge.Text>{card.tier} 档</Badge.Text>
                </Badge>
                <SizableText
                  size="$headingXl"
                  textAlign="center"
                  maxWidth={460}
                  numberOfLines={2}
                  accessibilityLabel={card.name}
                >
                  {card.name}
                </SizableText>
              </Stack>
              <Stack
                flex={1}
                minHeight={0}
                pointerEvents="box-none"
                onLayout={({
                  nativeEvent: {
                    layout: { y, height: slotHeight },
                  },
                }) =>
                  setCardSlot((prev) =>
                    prev.y === y && prev.height === slotHeight
                      ? prev
                      : { y, height: slotHeight },
                  )
                }
              >
                {!reduced && !failed && playbackReady ? (
                  <Stack position="absolute" bottom="$1" right="$5">
                    <HeaderIconButton
                      testID="gacha-flip-card"
                      icon="RotateAxisOutline"
                      accessibilityLabel={flipped ? '翻回正面' : '翻看卡背'}
                      onPress={toggleFlip}
                    />
                  </Stack>
                ) : null}
              </Stack>
              <Stack
                ai="center"
                gap="$0.5"
                px="$5"
                pb={height < 700 ? '$3' : '$6'}
              >
                {status !== 'revealed' ? (
                  <SizableText size="$bodySmMedium" color="$textSubdued">
                    {resultLabels[status]}
                  </SizableText>
                ) : null}
                <SizableText size="$bodySmMedium" color="$textSubdued">
                  价值
                </SizableText>
                <SizableText
                  size="$heading4xl"
                  color="$text"
                  textAlign="center"
                >
                  {formatUsdCents(card.buybackBaseValueInUsd, true)}
                </SizableText>
              </Stack>
              <Stack px="$5" pt="$3" maxHeight={height * 0.32}>
                <ScrollView bounces={false}>{result}</ScrollView>
              </Stack>
            </Animated.View>
          ) : null}
          {!hasResult ? (
            <Stack position="absolute" top={top + 8} right="$4">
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
    </Modal>
  );
}
