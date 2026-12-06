import { useCallback, useEffect, useMemo, useState } from 'react';

import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import {
  Haptics,
  Icon,
  ImpactFeedbackStyle,
  SizableText,
  Spinner,
  Stack,
  XStack,
} from '@onekeyhq/components';

const HANDLE_SIZE = 44;
const INSET = 4;

export function OpenPackButton({
  totalPrice,
  quantity,
  onOpen,
  busy,
}: {
  totalPrice: string;
  quantity: number;
  onOpen: () => void;
  busy: boolean;
}) {
  const label = quantity === 1 ? '立即开包' : `开 ${quantity} 包`;
  const [travel, setTravel] = useState(0);
  const offset = useSharedValue(0);
  const triggered = useSharedValue(false);
  const triggerOpen = useCallback(() => {
    if (busy) return;
    Haptics.impact(ImpactFeedbackStyle.Light);
    onOpen();
  }, [busy, onOpen]);
  useEffect(() => {
    if (!busy) offset.value = withTiming(0, { duration: 160 });
  }, [busy, offset]);
  const handleStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: busy ? travel : offset.value }],
  }));
  const gesture = useMemo(() => {
    const tap = Gesture.Tap()
      .enabled(!busy)
      .maxDistance(8)
      .onEnd((_event, success) => {
        if (success) scheduleOnRN(triggerOpen);
      });
    const pan = Gesture.Pan()
      .enabled(travel > 0 && !busy)
      .hitSlop({ left: 0, width: HANDLE_SIZE + INSET * 2 })
      .activeOffsetX(8)
      .failOffsetY([-14, 14])
      .onStart(() => {
        triggered.value = false;
      })
      .onUpdate((event) => {
        if (triggered.value) return;
        offset.value = Math.max(0, Math.min(travel, event.translationX));
        if (offset.value >= travel) {
          triggered.value = true;
          scheduleOnRN(triggerOpen);
        }
      })
      .onFinalize(() => {
        if (!triggered.value) offset.value = withTiming(0, { duration: 160 });
      });
    return Gesture.Race(pan, tap);
  }, [busy, travel, offset, triggerOpen, triggered]);

  return (
    <GestureDetector gesture={gesture}>
      <XStack
        testID="gacha-open-pack"
        collapsable={false}
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${label}，合计 ${totalPrice} USDT，免费试玩`}
        accessibilityState={{ busy }}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === 'activate') triggerOpen();
        }}
        onLayout={({ nativeEvent: { layout } }) =>
          setTravel(Math.max(0, layout.width - HANDLE_SIZE - INSET * 2))
        }
        minHeight={HANDLE_SIZE + INSET * 2}
        py="$2"
        px={HANDLE_SIZE + INSET * 2}
        ai="center"
        jc="center"
        bg="$bgAccent"
        opacity={busy ? 0.72 : 1}
        borderRadius="$full"
      >
        <SizableText size="$headingMd" color="$textInverse">
          {label} · {totalPrice} USDT
        </SizableText>
        <Animated.View
          pointerEvents="none"
          style={[{ position: 'absolute', left: INSET }, handleStyle]}
        >
          <Stack
            width={HANDLE_SIZE}
            height={HANDLE_SIZE}
            ai="center"
            jc="center"
            bg="$bgApp"
            borderRadius="$full"
          >
            {busy ? (
              <Spinner size="small" />
            ) : (
              <Icon name="ArrowRightOutline" size="$6" color="$icon" />
            )}
          </Stack>
        </Animated.View>
      </XStack>
    </GestureDetector>
  );
}
