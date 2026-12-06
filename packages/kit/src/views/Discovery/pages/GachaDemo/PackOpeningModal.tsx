import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { Modal, StatusBar, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeInDown,
  cancelAnimation,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import {
  Button,
  IconButton,
  Image,
  ScrollView,
  Spinner,
  Stack,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

import { PackOpeningScene } from './PackOpeningScene';
import { useOpeningArtwork } from './useOpeningArtwork';

import type { IDemoDraw } from './catalog';

// Seconds on the shader timeline.
const WHITEOUT = 2.52;
const END = 5.4;

export function PackOpeningModal({
  pack,
  onReveal,
  canPresent = true,
  result,
  reduced = false,
  resultIndex = 0,
  onClose,
  card,
  onBurst,
}: {
  pack: IGachaDemoPack;
  onReveal: () => void;
  canPresent?: boolean;
  result?: ReactNode;
  reduced?: boolean;
  resultIndex?: number;
  onClose?: () => void;
  card?: IDemoDraw['card'];
  onBurst: () => void;
}) {
  const { height, width } = useWindowDimensions();
  const [failedIndex, setFailedIndex] = useState<number>();
  const { top, bottom } = useSafeAreaInsets();
  const time = useSharedValue(0);
  const [backLocked, setBackLocked] = useState(false);
  const finished = useRef(false);
  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    cancelAnimation(time);
    time.value = END;
    onReveal();
  }, [onReveal, time]);
  const fail = useCallback(() => setFailedIndex(resultIndex), [resultIndex]);
  const artwork = useOpeningArtwork(
    pack.slug,
    card?.frontImageUrl,
    card?.tokenId,
    backLocked,
    !reduced,
    fail,
  );
  const ready = Boolean(artwork.foil && artwork.prize && artwork.effect);
  const failed = failedIndex === resultIndex || !artwork.effect;
  const burst = useCallback(() => {
    if (finished.current) return;
    setBackLocked(true);
    onBurst();
  }, [onBurst]);

  useLayoutEffect(() => {
    if (!canPresent || reduced || finished.current || !ready || failed) return;
    time.value = 0;
    time.value = withSequence(
      withTiming(
        WHITEOUT,
        { duration: WHITEOUT * 1000, easing: Easing.linear },
        (done) => {
          if (done) scheduleOnRN(burst);
        },
      ),
      withTiming(
        END,
        { duration: (END - WHITEOUT) * 1000, easing: Easing.linear },
        (done) => {
          if (done) scheduleOnRN(finish);
        },
      ),
    );
    return () => cancelAnimation(time);
  }, [canPresent, reduced, ready, failed, burst, finish, time]);

  useEffect(() => {
    if (!canPresent || reduced || !card) return;
    if (failed) {
      finish();
      return;
    }
    if (ready) return;
    const timeout = setTimeout(fail, 4500);
    return () => clearTimeout(timeout);
  }, [canPresent, reduced, card, ready, failed, fail, finish]);

  if (!canPresent || (!ready && !result)) return null;
  return (
    <Modal
      visible
      presentationStyle="fullScreen"
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={result ? onClose : finish}
    >
      <StatusBar hidden />
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Stack flex={1} bg="#EEEDE9" ai="center" jc="center">
          {result && !reduced && !failed && !ready ? (
            <Spinner color="#565650" />
          ) : null}
          {!reduced && !failed ? (
            <>
              <PackOpeningScene
                key={resultIndex}
                inspect={Boolean(result)}
                cardName={card?.name}
                artwork={artwork}
                time={time}
              />
              {!result ? (
                <Stack position="absolute" top={top + 8} right="$4">
                  <Button
                    testID="gacha-skip-reveal"
                    accessibilityLabel="跳过动画，查看卡片"
                    size="small"
                    variant="tertiary"
                    color="white"
                    bg="rgba(12,16,25,0.55)"
                    borderRadius="$full"
                    onPress={finish}
                  >
                    跳过
                  </Button>
                </Stack>
              ) : null}
            </>
          ) : null}
          {result && card && (reduced || failed) ? (
            <Image
              position="absolute"
              width={width * 0.78}
              height={height * 0.44}
              top={height * 0.175}
              source={{ uri: card.frontImageUrl }}
              contentFit="contain"
              accessibilityLabel={card.name}
            />
          ) : null}
          {result ? (
            <>
              <Stack position="absolute" top={top + 8} right="$4">
                <IconButton
                  testID="gacha-result-close"
                  icon="CrossedLargeOutline"
                  size="small"
                  accessibilityLabel="关闭开包结果"
                  onPress={onClose}
                />
              </Stack>
              <Stack
                position="absolute"
                left={0}
                right={0}
                bottom={bottom + 12}
                maxHeight={height * 0.35}
                px="$5"
              >
                <ScrollView bounces={false}>
                  <Animated.View
                    entering={reduced ? undefined : FadeInDown.duration(340)}
                  >
                    {result}
                  </Animated.View>
                </ScrollView>
              </Stack>
            </>
          ) : null}
        </Stack>
      </GestureHandlerRootView>
    </Modal>
  );
}
