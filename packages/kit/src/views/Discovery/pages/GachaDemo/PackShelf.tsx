import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useIsFocused } from '@react-navigation/native';
import { Animated, Easing, Platform } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { Stack } from '@onekeyhq/components';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

import { PackArtwork } from './PackArtwork';
import { PackShelfBackdrop } from './PackShelfBackdrop';

import type { ScrollViewInstance } from 'react-native';

export function PackShelf({
  packs,
  selectedIndex,
  width,
  height,
  onSelect,
}: {
  packs: IGachaDemoPack[];
  selectedIndex: number;
  width: number;
  height: number;
  onSelect: (slug: string) => void;
}) {
  const artHeight = Math.min(height * 0.62, width * 1.04);
  const stride = Math.round(width / 2 + artHeight * 0.12);
  const shelf = useRef<ScrollViewInstance>(null);
  const position = useRef<{ index: number; stride: number } | null>(null);
  const dragging = useRef(false);
  const reduceMotion = useReducedMotion();
  const [offset] = useState(() => new Animated.Value(selectedIndex * stride));
  const [lift] = useState(() => new Animated.Value(0));
  const isFocused = useIsFocused();
  useEffect(() => {
    if (reduceMotion || !isFocused) return;
    const timing = {
      duration: 2100,
      easing: Easing.inOut((value) => Easing.sin(value)),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    };
    const float = Animated.loop(
      Animated.sequence([
        Animated.timing(lift, { ...timing, toValue: -6 }),
        Animated.timing(lift, { ...timing, toValue: 0 }),
      ]),
    );
    float.start();
    return () => {
      float.stop();
      lift.setValue(0);
    };
  }, [isFocused, lift, reduceMotion]);

  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { x: offset } } }], {
        useNativeDriver: Platform.OS !== 'web',
      }),
    [offset],
  );

  useLayoutEffect(() => {
    const previous = position.current;
    if (previous?.stride === stride && previous.index === selectedIndex) return;
    dragging.current = false;
    position.current = { index: selectedIndex, stride };
    shelf.current?.scrollTo({
      x: selectedIndex * stride,
      animated: previous?.stride === stride && !reduceMotion,
    });
  }, [reduceMotion, selectedIndex, stride]);

  const styles = useMemo(
    () =>
      packs.map((_, index) => {
        const range = {
          inputRange: [
            (index - 1) * stride,
            index * stride,
            (index + 1) * stride,
          ],
          extrapolate: 'clamp' as const,
        };
        return {
          flex: 1,
          opacity: offset.interpolate({
            ...range,
            outputRange: [0.45, 1, 0.45],
          }),
          transform: [
            {
              translateY: Animated.multiply(
                lift,
                offset.interpolate({ ...range, outputRange: [0, 1, 0] }),
              ),
            },
            {
              scale: offset.interpolate({
                ...range,
                outputRange: [0.78, 1, 0.78],
              }),
            },
          ],
        };
      }),
    [lift, offset, packs, stride],
  );

  return (
    <Stack overflow="hidden">
      <PackShelfBackdrop />
      <Animated.ScrollView
        testID="gacha-pack-shelf"
        ref={shelf}
        horizontal
        directionalLockEnabled
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        disableIntervalMomentum
        snapToInterval={stride}
        contentContainerStyle={{ paddingHorizontal: (width - stride) / 2 }}
        scrollEventThrottle={16}
        onScroll={onScroll}
        onScrollBeginDrag={() => {
          dragging.current = true;
        }}
        onMomentumScrollEnd={({ nativeEvent }) => {
          if (!dragging.current) return;
          dragging.current = false;
          const index = Math.max(
            0,
            Math.min(
              packs.length - 1,
              Math.round(nativeEvent.contentOffset.x / stride),
            ),
          );
          position.current = { index, stride };
          if (index !== selectedIndex) onSelect(packs[index].slug);
        }}
      >
        {packs.map((pack, index) => (
          <Stack
            key={pack.slug}
            width={stride}
            height={artHeight}
            px="$2"
            py="$2"
            accessible
            accessibilityRole="button"
            accessibilityLabel={pack.name}
            accessibilityState={{ selected: index === selectedIndex }}
            onPress={() => {
              dragging.current = false;
              if (index !== selectedIndex) onSelect(pack.slug);
              else
                shelf.current?.scrollTo({
                  x: index * stride,
                  animated: !reduceMotion,
                });
            }}
          >
            <Animated.View style={styles[index]}>
              <PackArtwork pack={pack} fill />
            </Animated.View>
          </Stack>
        ))}
      </Animated.ScrollView>
    </Stack>
  );
}
