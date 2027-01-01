import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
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
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { initialWindowMetrics } from 'react-native-safe-area-context';

import { Button, Icon, YStack, useKeyboardHeight } from '@onekeyhq/components';
import { ImperativeOverlayMountBody } from '@onekeyhq/components/src/shared/imperativeOverlayMount';
import {
  AMOUNT_KEYPAD_RAISED_EDGE,
  AmountKeypadKeys,
  AmountKeypadPanel,
  AmountKeypadShortcut,
} from '@onekeyhq/kit/src/components/AmountKeypad';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { ITradingKeypad } from './tradingKeypad';

type IField = NonNullable<ReturnType<ITradingKeypad['getField']>>;

const NO_ANIMATION = { enter: { type: 'none' } } as const;
// As the system keyboard: a quick ease-out up, a little quicker down
const RISE_MS = 250;
const FALL_MS = 200;
const EASE = Easing.bezier(0.32, 0.72, 0, 1);
// From one field to another, the first loses its focus just before the next
// takes it: the keypad waits for that, or it would dip in between
const HANDOVER_MS = 50;
// Inline keys have no exit animation to cover iOS's two-frame focus gap.
const INLINE_HANDOVER_MS = 100;
// Going down, the keys leave Done's place at once, and Buy or Sell can be right
// under it: that place goes on taking the taps until the slide is over, and for
// a double tap's length from closing at least
const GUARD_MS = 300;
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
  raised,
  onLowered,
  children,
}: {
  keypad: ITradingKeypad;
  id: string;
  raised: boolean;
  onLowered: () => void;
  children: ReactNode;
}) {
  const focused = useRouteIsFocused();
  const visible = raised && focused;
  const { height } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();
  // iPadOS can keep its shortcut bar above the home indicator.
  const bottomInset = Math.max(
    initialWindowMetrics?.insets.bottom ?? 0,
    platformEnv.isNativeIOSPad && keyboardHeight <= 120 ? keyboardHeight : 0,
  );
  const [panelHeight, setPanelHeight] = useState(0);
  const measured = panelHeight > 0;
  // As on Swap, slide only the measured panel. The full-screen overlay's
  // spring would carry the keys past their resting position.
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    if (!measured) return;
    let duration = visible ? RISE_MS : FALL_MS;
    if (reduceMotion) duration = 0;
    if (visible) {
      progress.value = withTiming(1, { duration, easing: EASE });
      return;
    }
    // Either thread can be late, so each step waits for the one before it: the
    // handover, the slide, what is left of the guard
    let closing = true;
    let timer: ReturnType<typeof setTimeout>;
    const handleDown = () => {
      if (!closing) return;
      timer = setTimeout(onLowered, GUARD_MS - HANDOVER_MS - duration);
    };
    // A timer here, not a delay on the animation: however busy this thread is,
    // the next field's focus is already in line ahead of it
    timer = setTimeout(() => {
      progress.value = withTiming(0, { duration, easing: EASE }, (finished) => {
        if (finished) runOnJS(handleDown)();
      });
    }, HANDOVER_MS);
    return () => {
      closing = false;
      clearTimeout(timer);
    };
  }, [measured, onLowered, progress, reduceMotion, visible]);
  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * (panelHeight || height) }],
  }));

  useEffect(() => {
    if (!focused) keypad.dismiss();
  }, [focused, keypad]);

  useEffect(() => {
    if (visible && measured) keypad.reveal(id, height - panelHeight);
  }, [height, id, keypad, measured, panelHeight, visible]);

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
          {/* This one stays put and takes the taps; the keys slide inside it,
              out of reach of touches and screen readers on their way down */}
          <View
            testID="perp-trading-keypad-panel"
            collapsable={false}
            style={styles.panel}
            onLayout={(event) =>
              setPanelHeight(event.nativeEvent.layout.height)
            }
          >
            <Animated.View
              pointerEvents={visible ? 'auto' : 'none'}
              accessibilityElementsHidden={!visible}
              importantForAccessibility={
                visible ? 'auto' : 'no-hide-descendants'
              }
              collapsable={false}
              style={panelStyle}
            >
              <KeypadGestureRoot>
                <YStack
                  bg="$bgApp"
                  {...AMOUNT_KEYPAD_RAISED_EDGE}
                  pb={bottomInset}
                >
                  {children}
                </YStack>
              </KeypadGestureRoot>
            </Animated.View>
          </View>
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

// Beside the quick amounts, where Done has no room. As tall as they are, and
// round, so it doesn't read as one of them.
function KeypadCollapseButton({ onPress }: { onPress: () => void }) {
  const intl = useIntl();
  return (
    <Button
      testID="perp-trading-keypad-collapse"
      aria-label={intl.formatMessage({ id: ETranslations.global_collapse })}
      size="large"
      variant="secondary"
      w={50}
      pl={0}
      pr={0}
      childrenAsText={false}
      onPress={onPress}
    >
      <Icon name="KeyboardDownOutline" size="$6" color="$icon" />
    </Button>
  );
}

function KeypadKeys({ field }: { field: IField }) {
  return (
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
}

function KeypadPanel({
  keypad,
  field,
  inline = false,
}: {
  keypad: ITradingKeypad;
  field: IField;
  inline?: boolean;
}) {
  const { shortcuts } = field;
  const hasShortcuts = Boolean(shortcuts?.length);
  const keys = <KeypadKeys field={field} />;
  if (inline && !hasShortcuts) return <YStack px="$5">{keys}</YStack>;
  // Over the page, the row above the keys always holds a way to put them
  // down; a dialog has its own buttons
  return (
    <AmountKeypadPanel
      showAction={!hasShortcuts || !field.isEmpty}
      action={<KeypadDoneButton onPress={keypad.dismiss} />}
      shortcuts={
        <>
          {shortcuts?.map((shortcut) => (
            <AmountKeypadShortcut
              key={shortcut.testID}
              testID={shortcut.testID}
              disabled={shortcut.disabled}
              onPress={shortcut.onPress}
              // Four in the row: the large button's 20pt sides would break
              // "100%" in two on narrow phones
              {...(!inline && { pl: 0, pr: 0 })}
            >
              {shortcut.label}
            </AmountKeypadShortcut>
          ))}
          {inline ? null : <KeypadCollapseButton onPress={keypad.dismiss} />}
        </>
      }
    >
      {keys}
    </AmountKeypadPanel>
  );
}

function PageKeypad({
  keypad,
  field,
}: {
  keypad: ITradingKeypad;
  field: IField | undefined;
}) {
  // The last field's keys stay on the panel until it has slid away
  const [shown, setShown] = useState(field);
  if (field && field !== shown) setShown(field);
  const handleLowered = useCallback(() => setShown(undefined), []);
  if (!shown) return null;
  return (
    <PageKeypadOverlay
      keypad={keypad}
      id={shown.id}
      raised={Boolean(field)}
      onLowered={handleLowered}
    >
      <KeypadPanel keypad={keypad} field={shown} />
    </PageKeypadOverlay>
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
  const panel = useSyncExternalStore(
    keypad.subscribe,
    keypad.getPanel,
    keypad.getPanel,
  );
  const field = panel?.field;
  const handover = panel?.holding ? panel : undefined;
  useEffect(() => {
    if (!handover) return;
    const timer = setTimeout(() => {
      if (keypad.getPanel() === handover) keypad.dismiss();
    }, INLINE_HANDOVER_MS);
    return () => clearTimeout(timer);
  }, [keypad, handover]);
  const id = field?.id;
  useEffect(() => {
    if (!id || !platformEnv.isNativeAndroid) return undefined;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      keypad.dismiss();
      return true;
    });
    return () => back.remove();
  }, [id, keypad]);

  if (!inline) return <PageKeypad keypad={keypad} field={field} />;
  if (!field) return null;
  if (keypad.holdOnBlur) {
    return (
      <View
        collapsable={false}
        pointerEvents={handover ? 'none' : 'auto'}
        accessibilityElementsHidden={Boolean(handover)}
        importantForAccessibility={handover ? 'no-hide-descendants' : 'auto'}
      >
        <KeypadPanel key={panel.session} keypad={keypad} field={field} inline />
      </View>
    );
  }
  if (action) {
    return (
      <YStack px="$5" pt="$3" gap="$2">
        {action}
        <KeypadKeys field={field} />
      </YStack>
    );
  }
  return <KeypadPanel keypad={keypad} field={field} inline />;
}
