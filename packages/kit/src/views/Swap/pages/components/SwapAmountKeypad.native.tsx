import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { OverlayView } from '@onekeyfe/react-native-native-overlay';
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
import { fitSwapAmountKeypad } from '@onekeyhq/kit/src/views/Swap/utils/swapAmountKeypadFit';
import { getSwapDisplayDecimals } from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SwapTestIDs } from '../../testIDs';

import {
  useSwapAmountKeypadSelector,
  useSwapAmountKeypadStore,
} from './SwapAmountKeypadContext';
import {
  SWAP_TWO_PANE_GAP,
  SwapTwoPaneForm,
  SwapTwoPaneSide,
} from './SwapTwoPane';

import type { ISwapAmountKeypadProps } from './SwapAmountKeypad';
import type { ISwapFormPane } from '../../utils/swapTradePaneLayout';

const dismissKeyboard = () => Keyboard.dismiss();
const NO_ANIMATION = { enter: { type: 'none' } } as const;
// As the system keyboard: a quick ease-out up, a little quicker down
const RISE_MS = 250;
const FALL_MS = 200;
const EASE = Easing.bezier(0.32, 0.72, 0, 1);
const QUICK_STAGES = [25, 50, 75, 100] as const;
// The window's home indicator room: the keypad sits on the window's edge,
// whatever page or sheet it serves. Keyboard events don't change it: the pay
// amount turns iPadOS's shortcut bar off, but with a hardware keyboard iPadOS
// can still report the height of one left over from another field.
const WINDOW_BOTTOM_INSET = initialWindowMetrics?.insets.bottom ?? 0;
const NO_WINDOW_OFFSET = { x: 0, y: 0 };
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

// Clip the selector from the top as the From card rises. Measure its natural
// height including the form gap so larger text does not leave part of it visible.
export function SwapKeypadOrderRow({ children }: { children: ReactNode }) {
  const store = useSwapAmountKeypadStore();
  const motion = useSwapAmountKeypadSelector(store, (state) => state.motion);
  const progress = motion?.progress;
  const rowHeight = useSharedValue(0);
  useEffect(() => () => store?.setOrderRowHeight(0), [store]);
  const style = useAnimatedStyle(() => ({
    // Changing the wrapper's height also constrains the measured child
    // under Yoga, so it would never regain its natural height on blur.
    marginTop: -rowHeight.value * (progress?.value ?? 0),
  }));
  return (
    <YStack
      overflow="hidden"
      mb="$-5"
      onLayout={(event) =>
        store?.setOrderRowHeight(event.nativeEvent.layout.height)
      }
      collapsable={platformEnv.isNativeAndroid ? false : undefined}
      pointerEvents={motion?.visible ? 'none' : 'auto'}
      accessibilityElementsHidden={motion?.visible}
      importantForAccessibility={
        motion?.visible ? 'no-hide-descendants' : 'auto'
      }
    >
      <Animated.View style={style}>
        <YStack
          flexShrink={0}
          pb="$5"
          onLayout={(event) => {
            rowHeight.value = event.nativeEvent.layout.height;
          }}
        >
          {children}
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

type ISwapAmountKeypadPanelProps = Omit<ISwapAmountKeypadProps, 'token'> & {
  maxDecimals?: number;
  tokenSymbol?: string;
  rowHeight: number;
  coversAction: boolean;
  slotAction: ReactNode;
  slotSavings?: ReactNode;
  store: ReturnType<typeof useSwapAmountKeypadStore>;
  pane?: { x: number; width: number };
  slotPane?: ISwapFormPane;
};

function SwapAmountKeypadPanel({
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
  coversAction,
  slotAction,
  slotSavings,
  store,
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
    return () => store?.setState({ motion: undefined });
  }, [progress, store, visible]);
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
              {/* The quick amounts stay while the page's button is in view
                  above the keys, and give way to a copy of it where the keys
                  would cover it. There the slot is as tall as that button from
                  the start, or the keypad's edge would jump as it comes in */}
              <AmountKeypadPanel
                compact={!coversAction}
                showAction={Boolean(slotAction)}
                action={
                  // Laid out like the page's own row, to end where the form does
                  <XStack px="$5" columnGap={SWAP_TWO_PANE_GAP}>
                    <SwapTwoPaneForm>{slotAction}</SwapTwoPaneForm>
                    {slotPane ? <SwapTwoPaneSide pane={slotPane} /> : null}
                  </XStack>
                }
                shortcuts={QUICK_STAGES.map((stage) => (
                  <AmountKeypadShortcut
                    key={stage}
                    compact
                    testID={SwapTestIDs.amountShortcut(stage)}
                    disabled={stagesDisabled}
                    onPress={() => onSelectStage?.(stage)}
                  >
                    {`${stage}%`}
                  </AmountKeypadShortcut>
                ))}
              >
                {slotAction && slotSavings ? (
                  // The reveal offsets its parent's 8pt gap when collapsed.
                  <YStack pt="$2">{slotSavings}</YStack>
                ) : null}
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
// or 40pt on a tablet) as they would cover it; where even that isn't enough (short phones), the
// quick amounts give way to a copy of the button, as on the send page.
// Rendered in the page itself is only a hidden overlay, whose native host
// reports how far a native sheet around the page sits from the window's
// origin: the page's measures leave that out, the keypad draws on the window.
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

  useEffect(() => {
    const handle = mountImperativeOverlay({ target: 'global', node: null });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = undefined;
    };
  }, []);

  const [windowOffset, setWindowOffset] = useState(NO_WINDOW_OFFSET);
  const [windowOffsetRequest, setWindowOffsetRequest] = useState(0);
  const handleWindowOffset = useCallback(
    (offset: { x: number; y: number }) =>
      setWindowOffset((previous) =>
        previous.x === offset.x && previous.y === offset.y ? previous : offset,
      ),
    [],
  );

  const { rowHeight, coversAction } = fitSwapAmountKeypad({
    windowHeight: height,
    actionBottom: fit.actionBottom,
    windowOffsetY: windowOffset.y,
    slotRoom: AMOUNT_KEYPAD_SLOT_ROOM.compact,
    bottomInset: WINDOW_BOTTOM_INSET + AMOUNT_KEYPAD_BOTTOM_ROOM,
    // A tablet's keys span its wide window, so its rows may get shorter
    // before the page's button has to move over them
    minRowHeight: getIsTabletWindow(width)
      ? AMOUNT_KEYPAD_MIN_ROW_HEIGHT
      : undefined,
  });
  const giveWay = coversAction && fit.slotWanted && Boolean(fit.slotAction);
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
  const { paneX, paneWidth, slotPane, slotSavings } = fit;
  // Asked again as the keypad rises and as the page's column moves (an iPad
  // turning), so the offset matches the sheet as it is now
  useEffect(() => {
    if (visible) setWindowOffsetRequest((request) => request + 1);
  }, [paneWidth, paneX, visible]);
  const paneWindowX = (paneX ?? 0) + windowOffset.x;
  useEffect(() => {
    handleRef.current?.update(
      <SwapAmountKeypadPanel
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
        coversAction={coversAction}
        slotAction={slotAction}
        slotSavings={slotSavings}
        store={store}
        pane={paneWidth ? { x: paneWindowX, width: paneWidth } : undefined}
        slotPane={slotPane}
      />,
    );
  }, [
    coversAction,
    disabled,
    editor,
    maxDecimals,
    onChange,
    onReject,
    onSelectStage,
    paneWidth,
    paneWindowX,
    rowHeight,
    slotAction,
    slotPane,
    slotSavings,
    store,
    stagesDisabled,
    tokenSymbol,
    value,
    visible,
  ]);

  // Never shown; kept mounted so its probe answers while hidden, as
  // Spotlight measures before it shows its guide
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
