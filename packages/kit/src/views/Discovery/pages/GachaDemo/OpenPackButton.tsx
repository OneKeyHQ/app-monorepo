import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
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
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { ETranslations } from '@onekeyhq/shared/src/locale';

const HANDLE_SIZE = 44;
const INSET = 4;
const HAPTIC_INTERVAL_MS = 50;

function emitDragHaptic() {
  Haptics.impact(ImpactFeedbackStyle.Medium);
}

export const OpenPackButton = memo(function OpenPackButton({
  totalPrice,
  quantity,
  onOpen,
  authorizing,
  busy,
}: {
  totalPrice: string;
  quantity: number;
  onOpen: () => void;
  authorizing?: boolean;
  busy: boolean;
}) {
  const intl = useIntl();
  const dark = useThemeVariant() === 'dark';
  const handleIconColor = dark ? '$iconOnColor' : '$icon';
  const busyLabel = authorizing
    ? intl.formatMessage({ id: ETranslations.swap_btn_approving })
    : '正在开包…';
  const buttonLabel = busy
    ? busyLabel
    : `支付 ${totalPrice} USDT 开 ${quantity} 包`;
  const [travel, setTravel] = useState(0);
  const offset = useSharedValue(0);
  const triggered = useSharedValue(false);
  const lastHapticTime = useSharedValue(0);
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const triggerOpen = useCallback(() => {
    if (busy) return;
    Haptics.impact(ImpactFeedbackStyle.Light);
    onOpenRef.current();
  }, [busy]);
  useEffect(() => {
    if (!busy) offset.value = withTiming(0, { duration: 160 });
  }, [busy, offset]);
  const handleStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: busy ? travel : offset.value }],
  }));
  const gesture = useMemo(() => {
    return Gesture.Pan()
      .enabled(travel > 0 && !busy)
      .hitSlop({ left: 0, width: HANDLE_SIZE + INSET * 2 })
      .activeOffsetX(8)
      .failOffsetY([-14, 14])
      .onStart(() => {
        triggered.value = false;
        lastHapticTime.value = 0;
      })
      .onUpdate((event) => {
        if (triggered.value) return;
        const previous = offset.value;
        offset.value = Math.max(0, Math.min(travel, event.translationX));
        if (offset.value >= travel) {
          triggered.value = true;
          scheduleOnRN(triggerOpen);
        } else if (
          Math.round((100 * offset.value) / travel) !==
          Math.round((100 * previous) / travel)
        ) {
          const now = Date.now();
          if (now - lastHapticTime.value >= HAPTIC_INTERVAL_MS) {
            lastHapticTime.value = now;
            scheduleOnRN(emitDragHaptic);
          }
        }
      })
      .onFinalize(() => {
        if (!triggered.value) offset.value = withTiming(0, { duration: 160 });
      });
  }, [busy, travel, offset, triggerOpen, triggered, lastHapticTime]);

  return (
    <GestureDetector gesture={gesture}>
      <XStack
        testID="gacha-open-pack"
        collapsable={false}
        accessible
        accessibilityRole="button"
        accessibilityLabel={
          busy ? buttonLabel : `${buttonLabel}，继续到钱包确认`
        }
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
          {buttonLabel}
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
            bg={dark ? '#1B4A16' : '$bgApp'}
            borderRadius="$full"
          >
            {busy ? (
              <Spinner size="small" color={handleIconColor} />
            ) : (
              <Icon
                name="ArrowRightOutline"
                size="$6"
                color={handleIconColor}
              />
            )}
          </Stack>
        </Animated.View>
      </XStack>
    </GestureDetector>
  );
});
