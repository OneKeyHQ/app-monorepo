import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useIsFocused } from '@react-navigation/native';
import { Animated, Easing, Platform } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { Stack } from '@onekeyhq/components';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

import { PackArtwork } from './PackArtwork';
import { PackFoilLight } from './PackFoilLight';
import { PackShelfBackdrop } from './PackShelfBackdrop';

import type { ScrollViewInstance } from 'react-native';

export function PackShelf({
  packs,
  selectedIndex,
  width,
  height,
  paused = false,
  onSelect,
}: {
  packs: IGachaDemoPack[];
  selectedIndex: number;
  width: number;
  height: number;
  paused?: boolean;
  onSelect: (slug: string) => void;
}) {
  const artHeight = Math.min(height * 0.62, width * 0.9);
  const stride = Math.round(width * 0.51);
  const shelf = useRef<ScrollViewInstance>(null);
  const position = useRef<{ index: number; stride: number } | null>(null);
  const dragging = useRef(false);
  const reduceMotion = useReducedMotion();
  const [offset] = useState(() => new Animated.Value(selectedIndex * stride));
  const [floatPhase] = useState(() => new Animated.Value(0));
  const isFocused = useIsFocused();
  const active = isFocused && !paused && !reduceMotion;
  useEffect(() => {
    if (!active) return;
    const timing = {
      duration: 2400,
      easing: Easing.inOut((value) => Easing.sin(value)),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    };
    const float = Animated.loop(
      Animated.sequence([
        Animated.timing(floatPhase, { ...timing, toValue: 1 }),
        Animated.timing(floatPhase, { ...timing, toValue: 0 }),
      ]),
    );
    float.start();
    return () => {
      float.stop();
      floatPhase.setValue(0);
    };
  }, [active, floatPhase]);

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

  const styles = useMemo(() => {
    const floatLift = Animated.multiply(floatPhase, -14);
    return packs.map((_, index) => {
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
          outputRange: [0.55, 1, 0.55],
        }),
        transform: [
          {
            translateY: Animated.add(
              offset.interpolate({
                ...range,
                outputRange: [artHeight * 0.04, 0, artHeight * 0.04],
              }),
              Animated.multiply(
                floatLift,
                offset.interpolate({ ...range, outputRange: [0, 1, 0] }),
              ),
            ),
          },
          {
            scale: offset.interpolate({
              ...range,
              outputRange: [0.72, 1, 0.72],
            }),
          },
          {
            rotate: offset.interpolate({
              ...range,
              outputRange: ['6deg', '0deg', '-6deg'],
            }),
          },
        ],
      };
    });
  }, [artHeight, floatPhase, offset, packs, stride]);
  const contentContainerStyle = useMemo(
    () => ({
      paddingHorizontal: (width - stride) / 2,
      paddingTop: 8,
    }),
    [width, stride],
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
        contentContainerStyle={contentContainerStyle}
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
              {index === selectedIndex && active ? (
                <PackFoilLight
                  phase={floatPhase}
                  travel={Math.min(stride, artHeight * 0.58) * 0.08}
                />
              ) : null}
            </Animated.View>
          </Stack>
        ))}
      </Animated.ScrollView>
    </Stack>
  );
}
