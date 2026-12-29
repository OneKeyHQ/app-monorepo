import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { OverlayView } from '@onekeyfe/react-native-native-overlay';
import { useIntl } from 'react-intl';
import {
  BackHandler,
  Keyboard,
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

import { XStack, YStack, getIsTabletWindow } from '@onekeyhq/components';
import type { IElement } from '@onekeyhq/components';
import { mountImperativeOverlay } from '@onekeyhq/components/src/shared/imperativeOverlayMount';
import type { IImperativeOverlayMountHandle } from '@onekeyhq/components/src/shared/imperativeOverlayMount';
import {
  AMOUNT_KEYPAD_BOTTOM_ROOM,
  AMOUNT_KEYPAD_MIN_ROW_HEIGHT,
  AMOUNT_KEYPAD_RAISED_EDGE,
  AMOUNT_KEYPAD_SLOT_ROOM,
  AmountKeypad,
  AmountKeypadPanel,
  AmountKeypadShortcut,
} from '@onekeyhq/kit/src/components/AmountKeypad';
import { useKeypadFitOnceUp } from '@onekeyhq/kit/src/components/AmountKeypad/useKeypadFitOnceUp';
import {
  fitSwapAmountKeypad,
  isSwapActionUnderKeypad,
} from '@onekeyhq/kit/src/views/Swap/utils/swapAmountKeypadFit';
import { getSwapDisplayDecimals } from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SwapTestIDs } from '../../testIDs';

import {
  SWAP_KEYPAD_SPACING,
  SwapKeypadFormContext,
  useSwapAmountKeypadSelector,
  useSwapAmountKeypadStore,
} from './SwapAmountKeypadContext';
import {
  SWAP_TWO_PANE_GAP,
  SwapTwoPaneForm,
  SwapTwoPaneSide,
} from './SwapTwoPane';

import type {
  ISwapAmountKeypadProps,
  ISwapKeypadFormProps,
} from './SwapAmountKeypad';
import type { ISwapFormPane } from '../../utils/swapTradePaneLayout';
import type { ViewInstance } from 'react-native';

const dismissKeyboard = () => Keyboard.dismiss();
const NO_ANIMATION = { enter: { type: 'none' } } as const;
// As the system keyboard: a quick ease-out up, a little quicker down
const RISE_MS = 250;
const FALL_MS = 200;
const EASE = Easing.bezier(0.32, 0.72, 0, 1);
const QUICK_STAGES = [25, 50, 100] as const;
const PHONE_SWAP_QUICK_STAGES = [25, 50, 75, 100] as const;
// The close key beside the page's button: round, as tall as the button
const CLOSE_KEY_SIZE = 50;
// The window's home indicator room: the keypad sits on the window's edge,
// whatever page or sheet it serves. Keyboard events don't change it: the pay
// amount turns iPadOS's shortcut bar off, but with a hardware keyboard iPadOS
// can still report the height of one left over from another field.
const WINDOW_BOTTOM_INSET = initialWindowMetrics?.insets.bottom ?? 0;
// Android mounts the overlay outside the app's root view, where no gesture
// handler root reaches: the keys' tap gestures (react-native-gesture-handler)
// then never fire, so the panel brings its own root there (as the native
// Dialog does). Sized to the panel, so it takes no touches beside it.
const GESTURE_ROOT_FIT_STYLE = { flexGrow: 0, flexShrink: 1 } as const;

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
});

// Reserve one savings line even when the quote is loading or wraps.
const SAVINGS_ROW_ROOM = 28;
const KEYPAD_CLEARANCE = 8;
// Leave the pay amount inside the scroll view's 10pt top padding.
const MAX_FORM_LIFT = 8;

// Native and JS measure the sheet origin in separate frames. Keep this
// outside the moving form so collapsing the order type cannot skew the offset.
function SwapKeypadWindowProbe({ visible }: { visible: boolean }) {
  const store = useSwapAmountKeypadStore();
  const paneX = useSwapAmountKeypadSelector(store, (state) => state.paneX);
  const paneWidth = useSwapAmountKeypadSelector(
    store,
    (state) => state.paneWidth,
  );
  const [windowOffsetRequest, setWindowOffsetRequest] = useState(0);
  useEffect(() => {
    if (visible) setWindowOffsetRequest((request) => request + 1);
  }, [paneWidth, paneX, visible]);
  const handleWindowOffset = useCallback(
    ({ x, y }: { x: number; y: number }) =>
      store?.setState({ windowOffsetX: x, windowOffsetY: y }),
    [store],
  );
  return (
    <OverlayView
      visible={false}
      keepContentMounted
      presentation="fullscreen"
      windowOffsetRequest={windowOffsetRequest}
      onWindowOffset={handleWindowOffset}
    />
  );
}

export function SwapKeypadForm({
  enabled = true,
  orderType,
  children,
}: ISwapKeypadFormProps) {
  const keypadStore = useSwapAmountKeypadStore();
  const store = enabled ? keypadStore : undefined;
  const motion = useSwapAmountKeypadSelector(store, (state) => state.motion);
  const panelHeight = useSwapAmountKeypadSelector(
    store,
    (state) => state.panelHeight,
  );
  const windowOffsetY = useSwapAmountKeypadSelector(
    store,
    (state) => state.windowOffsetY ?? 0,
  );
  const { height } = useWindowDimensions();
  const anchor = useRef<IElement | null>(null);
  const body = useRef<ViewInstance>(null);
  const [formTop, setFormTop] = useState<number>();
  const [naturalHeight, setNaturalHeight] = useState(0);
  const selectorHeight = useSharedValue(0);
  const overflow =
    motion?.visible && formTop !== undefined && panelHeight
      ? formTop +
        naturalHeight +
        KEYPAD_CLEARANCE +
        windowOffsetY +
        panelHeight -
        height
      : 0;
  let layout: keyof typeof SWAP_KEYPAD_SPACING = 'normal';
  if (overflow > 0) {
    layout =
      overflow <= SWAP_KEYPAD_SPACING.compact.saved ? 'compact' : 'short';
  }
  const { formGap, saved } = SWAP_KEYPAD_SPACING[layout];
  const lift = Math.min(MAX_FORM_LIFT, Math.max(0, overflow - saved));
  const measure = useCallback(() => {
    if (!store) return;
    anchor.current?.measureInWindow((_x, y) => setFormTop(y));
    if (!body.current) return;
    // Exclude the animated fee text and restore the compressed form height.
    store.formButtonRef.current?.measureLayout(
      body.current,
      (_x, y, _width, buttonHeight) => {
        setNaturalHeight(y + buttonHeight + saved + SAVINGS_ROW_ROOM);
      },
    );
  }, [saved, store]);
  useEffect(() => store?.registerActionMeasurer(measure), [measure, store]);
  // A fold can change the measurement owner without resizing the form.
  // Spacing changes must wait for the corresponding native layout instead.
  useEffect(() => store?.measureAction(), [store]);
  useEffect(() => {
    if (store && formTop !== undefined && naturalHeight) {
      store.setState({ actionBottom: Math.ceil(formTop + naturalHeight) });
    }
  }, [formTop, naturalHeight, store]);
  const progress = motion?.progress;
  const selectorStyle = useAnimatedStyle(() => ({
    marginTop: -selectorHeight.value * (progress?.value ?? 0),
  }));
  const bodyStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -lift * (progress?.value ?? 0) }],
  }));
  return (
    <YStack>
      {enabled ? <SwapKeypadWindowProbe visible={!!motion?.visible} /> : null}
      <YStack ref={anchor} collapsable={false} onLayout={measure} />
      {orderType ? (
        <YStack
          overflow="hidden"
          pointerEvents={motion?.visible ? 'none' : 'auto'}
          accessibilityElementsHidden={motion?.visible}
          importantForAccessibility={
            motion?.visible ? 'no-hide-descendants' : 'auto'
          }
        >
          <Animated.View style={selectorStyle}>
            <YStack
              flexShrink={0}
              pb="$5"
              onLayout={(event) => {
                selectorHeight.value = event.nativeEvent.layout.height;
              }}
            >
              {orderType}
            </YStack>
          </Animated.View>
        </YStack>
      ) : null}
      <Animated.View style={bodyStyle}>
        <YStack ref={body} collapsable={false} gap={formGap} onLayout={measure}>
          <SwapKeypadFormContext.Provider value={enabled ? layout : undefined}>
            {children}
          </SwapKeypadFormContext.Provider>
        </YStack>
      </Animated.View>
    </YStack>
  );
}

function KeypadGestureRoot({ children }: { children: ReactNode }) {
  if (!platformEnv.isNativeAndroid) return children;
  return (
    <GestureHandlerRootView style={GESTURE_ROOT_FIT_STYLE}>
      {children}
    </GestureHandlerRootView>
  );
}

// Puts the keypad away: the last of the quick amounts, or beside the page's
// button once that takes their place
function KeypadCloseKey({
  compact,
  px,
  onPress,
}: {
  compact?: boolean;
  px?: '$2';
  onPress: () => void;
}) {
  const intl = useIntl();
  return (
    <AmountKeypadShortcut
      compact={compact}
      px={px}
      icon="KeyboardDownOutline"
      // No label after it to keep away from
      iconProps={{ mr: '$0' }}
      testID={SwapTestIDs.amountKeypadClose}
      aria-label={intl.formatMessage({ id: ETranslations.global_collapse })}
      onPress={onPress}
      {...(!compact && { flex: 0, w: CLOSE_KEY_SIZE, pl: 0, pr: 0 })}
    />
  );
}

type ISwapAmountKeypadPanelProps = Omit<ISwapAmountKeypadProps, 'token'> & {
  store: ReturnType<typeof useSwapAmountKeypadStore>;
  maxDecimals?: number;
  tokenSymbol?: string;
  rowHeight: number;
  // The slot over the keys is as tall as the page's button block
  hasFullSlot: boolean;
  keepShortcuts: boolean;
  slotAction: ReactNode;
  onClose: () => void;
  pane?: { x: number; width: number };
  slotPane?: ISwapFormPane;
};

function SwapAmountKeypadPanel({
  store,
  visible,
  value,
  editor,
  onChange,
  maxDecimals,
  onReject,
  disabled,
  stagesDisabled,
  onSelectStage,
  tokenSymbol,
  rowHeight,
  hasFullSlot,
  keepShortcuts,
  slotAction,
  onClose,
  pane,
  slotPane,
}: ISwapAmountKeypadPanelProps) {
  const reduceMotion = useReducedMotion();
  const panelHeight = useSharedValue(0);
  const progress = useSharedValue(0);
  useEffect(() => {
    let duration = visible ? RISE_MS : FALL_MS;
    if (reduceMotion) duration = 0;
    progress.value = withTiming(visible ? 1 : 0, { duration, easing: EASE });
  }, [progress, reduceMotion, visible]);
  useEffect(() => {
    store?.setState({ motion: { progress, visible } });
  }, [progress, store, visible]);
  useEffect(
    () => () => store?.setState({ motion: undefined, panelHeight: undefined }),
    [store],
  );
  // Keep the panel off screen until measured.
  // Lowered, it isn't drawn either: it sits right past the window's edge, and
  // an iPad turning moves that edge a frame before the panel
  const panelStyle = useAnimatedStyle(() => ({
    opacity: progress.value > 0 ? 1 : 0,
    transform: [
      {
        translateY: (1 - progress.value) * (panelHeight.value || 1000),
      },
    ],
  }));
  const quickStages = keepShortcuts ? PHONE_SWAP_QUICK_STAGES : QUICK_STAGES;
  const shortcutPx = keepShortcuts ? '$2' : undefined;

  return (
    <OverlayView
      visible
      level="modal"
      presentation="fullscreen"
      blocking={false}
      backdrop={false}
      dismissOnBackPress={false}
      animation={NO_ANIMATION}
    >
      {/* A real full-window view, kept from being flattened: the overlay
          lifts content that doesn't fill the window above a reported system
          keyboard, and iPadOS reports one on rotation while the pay amount
          holds the focus, which floated the keys mid-screen */}
      <View
        pointerEvents="box-none"
        collapsable={false}
        style={StyleSheet.absoluteFill}
      >
        <Animated.View
          pointerEvents={visible ? 'auto' : 'none'}
          // Lowered, it's off screen: screen readers skip it too, or its keys
          // would stay in the swipe order and still type
          accessibilityElementsHidden={!visible}
          importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
          // Android reports its layout only unflattened
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          onLayout={(event) => {
            panelHeight.value = event.nativeEvent.layout.height;
            store?.setState({ panelHeight: event.nativeEvent.layout.height });
          }}
          style={[
            pane
              ? {
                  position: 'absolute',
                  bottom: 0,
                  left: pane.x,
                  width: pane.width,
                }
              : styles.panel,
            panelStyle,
          ]}
        >
          <KeypadGestureRoot>
            <YStack
              bg="$bgApp"
              {...AMOUNT_KEYPAD_RAISED_EDGE}
              pb={WINDOW_BOTTOM_INSET}
            >
              {/* On very short screens the button and shortcuts need separate rows. */}
              {keepShortcuts && slotAction ? (
                <YStack px="$5" pt="$2">
                  {slotAction}
                </YStack>
              ) : null}
              <AmountKeypadPanel
                compact={keepShortcuts || !hasFullSlot}
                showAction={!keepShortcuts && Boolean(slotAction)}
                action={
                  // Laid out like the page's own row, to end where the form does
                  <XStack px="$5" columnGap={SWAP_TWO_PANE_GAP}>
                    <SwapTwoPaneForm>
                      <XStack gap="$2">
                        <YStack flex={1}>{slotAction}</YStack>
                        <KeypadCloseKey onPress={onClose} />
                      </XStack>
                    </SwapTwoPaneForm>
                    {slotPane ? <SwapTwoPaneSide pane={slotPane} /> : null}
                  </XStack>
                }
                shortcuts={
                  <>
                    {quickStages.map((stage) => (
                      <AmountKeypadShortcut
                        key={stage}
                        compact
                        px={shortcutPx}
                        testID={SwapTestIDs.amountShortcut(stage)}
                        disabled={stagesDisabled}
                        onPress={() => onSelectStage?.(stage)}
                      >
                        {`${stage}%`}
                      </AmountKeypadShortcut>
                    ))}
                    <KeypadCloseKey compact px={shortcutPx} onPress={onClose} />
                  </>
                }
              >
                <AmountKeypad
                  testID={SwapTestIDs.amountKeypad}
                  size={rowHeight}
                  value={value}
                  editor={editor}
                  onChange={onChange}
                  maxDecimals={maxDecimals}
                  onReject={onReject}
                  disabled={disabled}
                  accessibilityAnnouncement={`${value || '0'} ${
                    tokenSymbol ?? ''
                  }`}
                />
              </AmountKeypadPanel>
            </YStack>
          </KeypadGestureRoot>
        </Animated.View>
      </View>
    </OverlayView>
  );
}

// Swap's pay amount keypad, in place of the system keyboard: mounted from
// the app's root overlay host, so it covers the tab bar as the system
// keyboard does, and slid up while the amount holds the focus. Its rows are
// 64pt while the page's button stays clear of them, shortened (down to 48pt,
// or 40pt on a tablet) as they would cover it. The height is settled as the
// keypad comes up and kept until it's put away. The single-column Swap form
// makes room for all four percentage shortcuts and only adds a separate button
// row above them on very short screens; other pages move their button into the
// slot if the keys cover it from the start or after the page grows.
export function SwapAmountKeypad({
  visible,
  token,
  value,
  editor,
  onChange,
  onReject,
  disabled,
  stagesDisabled,
  onSelectStage,
}: ISwapAmountKeypadProps) {
  const store = useSwapAmountKeypadStore();
  const handleRef = useRef<IImperativeOverlayMountHandle | undefined>(
    undefined,
  );
  const { width, height } = useWindowDimensions();
  const fit = useSwapAmountKeypadSelector(store, (state) => state);
  const keepShortcuts = useContext(SwapKeypadFormContext) !== undefined;

  useEffect(() => {
    const handle = mountImperativeOverlay({ target: 'global', node: null });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = undefined;
    };
  }, []);

  const actionPlace = {
    windowHeight: height,
    actionBottom: fit.actionBottom,
    // Let the fee line clip before moving the button above the shortcuts.
    compressibleRoom: keepShortcuts
      ? SWAP_KEYPAD_SPACING.short.saved + SAVINGS_ROW_ROOM + MAX_FORM_LIFT
      : 0,
    windowOffsetY: fit.windowOffsetY ?? 0,
    bottomInset: WINDOW_BOTTOM_INSET + AMOUNT_KEYPAD_BOTTOM_ROOM,
  };
  const { rowHeight, coversAction: hasFullSlot } = useKeypadFitOnceUp({
    fit: fitSwapAmountKeypad({
      ...actionPlace,
      slotRoom: AMOUNT_KEYPAD_SLOT_ROOM.compact,
      // A tablet's keys span its wide window, so its rows may get shorter
      // before the page's button has to move over them
      minRowHeight: getIsTabletWindow(width)
        ? AMOUNT_KEYPAD_MIN_ROW_HEIGHT
        : undefined,
    }),
    isUp: visible,
    settleMs: RISE_MS,
  });
  const coversAction = isSwapActionUnderKeypad({
    ...actionPlace,
    rowHeight,
    slotRoom:
      !keepShortcuts && hasFullSlot
        ? AMOUNT_KEYPAD_SLOT_ROOM.default
        : AMOUNT_KEYPAD_SLOT_ROOM.compact,
  });
  const giveWay =
    coversAction &&
    (keepShortcuts || fit.slotWanted) &&
    Boolean(fit.slotAction);
  const slotActive = visible && giveWay;
  useEffect(() => {
    store?.setState({ slotActive });
    return () => store?.setState({ slotActive: false });
  }, [slotActive, store]);

  useEffect(() => {
    if (visible) store?.measureAction();
  }, [store, visible]);

  const dismiss = editor?.blur ?? dismissKeyboard;
  // Touches on the page put the keypad away only while it's up
  useEffect(() => {
    store?.setRaised(visible, dismiss);
    return () => store?.setRaised(false);
  }, [dismiss, store, visible]);

  // Android back puts the keys away before it leaves the page, as it does
  // the system keyboard (which isn't up to take it)
  useEffect(() => {
    if (!visible || !platformEnv.isNativeAndroid) return undefined;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        dismiss();
        return true;
      },
    );
    return () => subscription.remove();
  }, [dismiss, visible]);

  const maxDecimals =
    getSwapDisplayDecimals(token?.decimals, token?.balanceMultiplier) ?? 6;
  const tokenSymbol = token?.symbol;
  const slotAction = giveWay ? fit.slotAction : null;
  const { paneX, paneWidth, slotPane } = fit;
  const paneWindowX = (paneX ?? 0) + (fit.windowOffsetX ?? 0);
  useEffect(() => {
    handleRef.current?.update(
      <SwapAmountKeypadPanel
        store={store}
        visible={visible}
        value={value}
        editor={editor}
        onChange={onChange}
        maxDecimals={maxDecimals}
        onReject={onReject}
        disabled={disabled}
        stagesDisabled={stagesDisabled}
        onSelectStage={onSelectStage}
        tokenSymbol={tokenSymbol}
        rowHeight={rowHeight}
        hasFullSlot={hasFullSlot}
        keepShortcuts={keepShortcuts}
        slotAction={slotAction}
        onClose={dismiss}
        pane={paneWidth ? { x: paneWindowX, width: paneWidth } : undefined}
        slotPane={slotPane}
      />,
    );
  }, [
    disabled,
    dismiss,
    editor,
    hasFullSlot,
    keepShortcuts,
    maxDecimals,
    onChange,
    onReject,
    onSelectStage,
    paneWidth,
    paneWindowX,
    rowHeight,
    slotAction,
    slotPane,
    store,
    stagesDisabled,
    tokenSymbol,
    value,
    visible,
  ]);

  return keepShortcuts ? null : <SwapKeypadWindowProbe visible={visible} />;
}
