import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import { OverlayView } from '@onekeyfe/react-native-native-overlay';
import { useIntl } from 'react-intl';
import {
  BackHandler,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { initialWindowMetrics } from 'react-native-safe-area-context';

import { Button, YStack, useKeyboardHeight } from '@onekeyhq/components';
import { ImperativeOverlayMountBody } from '@onekeyhq/components/src/shared/imperativeOverlayMount';
import {
  AmountKeypadKeys,
  AmountKeypadPanel,
  AmountKeypadShortcut,
} from '@onekeyhq/kit/src/components/AmountKeypad';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { ITradingKeypad } from './tradingKeypad';

const NO_ANIMATION = { enter: { type: 'none' } } as const;
const RISE_EASING = Easing.bezier(0.32, 0.72, 0, 1);
// Android mounts the overlay outside the app's root view, where no gesture
// handler root reaches: the keys' tap gestures (react-native-gesture-handler)
// then never fire (OK-69771), so the panel brings its own root there, as the
// Swap keypad does. Sized to the panel, so it takes no touches beside it.
const GESTURE_ROOT_FIT_STYLE = { flexGrow: 0, flexShrink: 1 } as const;
const styles = StyleSheet.create({
  panel: { position: 'absolute', bottom: 0, left: 0, right: 0 },
});

function KeypadGestureRoot({ children }: { children: ReactNode }) {
  if (!platformEnv.isNativeAndroid) return children;
  return (
    <GestureHandlerRootView style={GESTURE_ROOT_FIT_STYLE}>
      {children}
    </GestureHandlerRootView>
  );
}

function PageKeypadOverlay({
  keypad,
  id,
  hasShortcut,
  children,
}: {
  keypad: ITradingKeypad;
  id: string;
  hasShortcut: boolean;
  children: ReactNode;
}) {
  const focused = useRouteIsFocused();
  const { height } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();
  // iPadOS can keep its shortcut bar above the home indicator.
  const bottomInset = Math.max(
    initialWindowMetrics?.insets.bottom ?? 0,
    platformEnv.isNativeIOSPad && keyboardHeight <= 120 ? keyboardHeight : 0,
  );
  const [layout, setLayout] = useState<{
    height: number;
    hasShortcut: boolean;
  }>();
  const panelHeight = layout?.height ?? 0;
  const measured = panelHeight > 0;
  // As on Swap, slide only the measured panel. The full-screen overlay's
  // spring would carry the keys past their resting position.
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    if (measured) {
      progress.value = withTiming(1, {
        duration: reduceMotion ? 0 : 250,
        easing: RISE_EASING,
      });
    }
  }, [measured, progress, reduceMotion]);
  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * (panelHeight || height) }],
  }));

  useEffect(() => {
    if (!focused) keypad.dismiss();
  }, [focused, keypad]);

  useEffect(() => {
    // Switching fields can remove the entire shortcuts row. Wait for its
    // new layout before checking whether the input would be covered.
    if (layout?.hasShortcut === hasShortcut && layout.height > 0) {
      keypad.reveal(id, height - layout.height);
    }
  }, [hasShortcut, height, id, keypad, layout]);

  if (!focused) return null;
  return (
    <ImperativeOverlayMountBody target="global">
      <OverlayView
        visible
        level="modal"
        presentation="fullscreen"
        blocking={false}
        backdrop={false}
        dismissOnBackPress={false}
        animation={NO_ANIMATION}
      >
        <View
          collapsable={false}
          pointerEvents="box-none"
          style={StyleSheet.absoluteFill}
        >
          <Animated.View
            testID="perp-trading-keypad-panel"
            collapsable={false}
            style={[styles.panel, panelStyle]}
            onLayout={(event) =>
              setLayout({
                height: event.nativeEvent.layout.height,
                hasShortcut,
              })
            }
          >
            <KeypadGestureRoot>
              <YStack bg="$bgApp" pb={bottomInset}>
                {children}
              </YStack>
            </KeypadGestureRoot>
          </Animated.View>
        </View>
      </OverlayView>
    </ImperativeOverlayMountBody>
  );
}

function KeypadDoneButton({ onPress }: { onPress: () => void }) {
  const intl = useIntl();
  return (
    <YStack px="$5">
      <Button
        testID="perp-trading-keypad-done"
        size="large"
        variant="primary"
        onPress={onPress}
      >
        {intl.formatMessage({ id: ETranslations.global_done })}
      </Button>
    </YStack>
  );
}

export function TradingFormKeypad({
  keypad,
  inline = false,
  action,
}: {
  keypad: ITradingKeypad;
  inline?: boolean;
  action?: ReactNode;
}) {
  const field = useSyncExternalStore(
    keypad.subscribe,
    keypad.getField,
    keypad.getField,
  );
  const id = field?.id;
  useEffect(() => {
    if (!id || !platformEnv.isNativeAndroid) return undefined;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      keypad.dismiss();
      return true;
    });
    return () => back.remove();
  }, [id, keypad]);

  if (!field) return null;
  const { shortcuts } = field;
  const keys = (
    <AmountKeypadKeys
      key={field.id}
      testID="perp-trading-keypad"
      size="default"
      showDecimal={field.showDecimal}
      hasDecimal={field.hasDecimal}
      isEmpty={field.isEmpty}
      onKeyPress={field.onKeyPress}
      onClear={field.onClear}
    />
  );
  if (inline && action) {
    return (
      <YStack px="$5" pt="$3" gap="$2">
        {action}
        {keys}
      </YStack>
    );
  }

  const panel = shortcuts?.length ? (
    <AmountKeypadPanel
      showAction={!field.isEmpty}
      action={<KeypadDoneButton onPress={keypad.dismiss} />}
      shortcuts={shortcuts.map((shortcut) => (
        <AmountKeypadShortcut
          key={shortcut.testID}
          testID={shortcut.testID}
          disabled={shortcut.disabled}
          onPress={shortcut.onPress}
        >
          {shortcut.label}
        </AmountKeypadShortcut>
      ))}
    >
      {keys}
    </AmountKeypadPanel>
  ) : (
    <YStack px="$5">{keys}</YStack>
  );
  if (inline) {
    return panel;
  }
  return (
    <PageKeypadOverlay
      keypad={keypad}
      id={field.id}
      hasShortcut={Boolean(shortcuts?.length)}
    >
      {panel}
    </PageKeypadOverlay>
  );
}
