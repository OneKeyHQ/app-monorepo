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
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { initialWindowMetrics } from 'react-native-safe-area-context';

import { YStack } from '@onekeyhq/components';
import { mountImperativeOverlay } from '@onekeyhq/components/src/shared/imperativeOverlayMount';
import type { IImperativeOverlayMountHandle } from '@onekeyhq/components/src/shared/imperativeOverlayMount';
import {
  AMOUNT_KEYPAD_MIN_ROW_HEIGHT,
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

import type { ISwapAmountKeypadProps } from './SwapAmountKeypad';
import type { KeyboardEvent } from 'react-native';

const NO_ANIMATION = { enter: { type: 'none' } } as const;
// As the system keyboard: a quick ease-out up, a little quicker down
const RISE_MS = 250;
const FALL_MS = 200;
const EASE = Easing.bezier(0.32, 0.72, 0, 1);
const QUICK_STAGES = [25, 50, 75, 100] as const;
// The window's home indicator room: the keypad sits on the window's edge,
// whatever page or sheet it serves
const WINDOW_BOTTOM_INSET = initialWindowMetrics?.insets.bottom ?? 0;
const NO_WINDOW_OFFSET = { x: 0, y: 0 };

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
});

// iPadOS keeps its shortcut bar up for a focused field even with the system
// keyboard swapped out (79pt on an 11-inch iPad), over the keys' last row.
// The pay amount turns the bar off; should one show anyway, the keys sit
// above it instead. Only a bar-sized height counts, and the
// reported position doesn't: on rotation iPadOS briefly reports a full
// keyboard (which must not lift the keys) and can leave the bar's last
// position off screen while it still shows.
const SHORTCUT_BAR_MAX = 120;
function useIpadShortcutBarCover() {
  const [cover, setCover] = useState(0);
  useEffect(() => {
    if (!platformEnv.isNativeIOSPad) return undefined;
    const read = (height: number | undefined) => {
      if (height && height > 0 && height <= SHORTCUT_BAR_MAX) setCover(height);
    };
    if (Keyboard.isVisible()) read(Keyboard.metrics()?.height);
    const onFrame = (event: KeyboardEvent) =>
      read(event.endCoordinates?.height);
    const subscriptions = [
      Keyboard.addListener('keyboardDidShow', onFrame),
      Keyboard.addListener('keyboardDidChangeFrame', onFrame),
      Keyboard.addListener('keyboardDidHide', () => setCover(0)),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, []);
  return cover;
}

type ISwapAmountKeypadPanelProps = Omit<ISwapAmountKeypadProps, 'token'> & {
  maxDecimals?: number;
  tokenSymbol?: string;
  rowHeight: number;
  slotAction: ReactNode;
  bottomInset: number;
  pane?: { x: number; width: number };
  // Where the moved button sits in the slot: over the form's column beside
  // a second pane, else across the page with its padding
  slotColumn?: { x: number; width: number };
};

function SwapAmountKeypadPanel({
  visible,
  value,
  onChange,
  maxDecimals,
  onReject,
  disabled,
  stagesDisabled,
  onSelectStage,
  tokenSymbol,
  rowHeight,
  slotAction,
  bottomInset,
  pane,
  slotColumn,
}: ISwapAmountKeypadPanelProps) {
  const reduceMotion = useReducedMotion();
  const panelHeight = useSharedValue(0);
  const progress = useSharedValue(0);
  useEffect(() => {
    let duration = visible ? RISE_MS : FALL_MS;
    if (reduceMotion) duration = 0;
    progress.value = withTiming(visible ? 1 : 0, { duration, easing: EASE });
  }, [progress, reduceMotion, visible]);
  // Slides on transform, so nothing under it moves; off screen until measured
  const panelStyle = useAnimatedStyle(() => ({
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
          <YStack bg="$bgApp" pb={bottomInset}>
            {/* The quick amounts stay while the page's button is in view
                above the keys, and give way to a copy of it where the keys
                would cover it */}
            <AmountKeypadPanel
              compact
              showAction={Boolean(slotAction)}
              action={
                slotColumn ? (
                  <YStack ml={slotColumn.x} width={slotColumn.width}>
                    {slotAction}
                  </YStack>
                ) : (
                  <YStack px="$5">{slotAction}</YStack>
                )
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
              <AmountKeypad
                testID={SwapTestIDs.amountKeypad}
                size={rowHeight}
                value={value}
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
        </Animated.View>
      </View>
    </OverlayView>
  );
}

// Swap's pay amount keypad, in place of the system keyboard: mounted from
// the app's root overlay host, so it covers the tab bar as the system
// keyboard does, and slid up while the amount holds the focus. Its rows are
// 64pt while the page's button stays clear of them, shortened (down to 48pt)
// as they would cover it; where even that isn't enough (short phones), the
// quick amounts give way to a copy of the button, as on the send page.
// Rendered in the page itself is only a hidden overlay, whose native host
// reports how far a native sheet around the page sits from the window's
// origin: the page's measures leave that out, the keypad draws on the window.
export function SwapAmountKeypad({
  visible,
  token,
  value,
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
  const { height } = useWindowDimensions();
  const fit = useSwapAmountKeypadSelector(store, (state) => state);
  const shortcutBarCover = useIpadShortcutBarCover();
  const bottomInset = Math.max(WINDOW_BOTTOM_INSET, shortcutBarCover);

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
    bottomInset,
    // An iPad's keys span its wide window, so its rows may get shorter
    // before the page's button has to move over them
    minRowHeight: platformEnv.isNativeIOSPad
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

  // Touches on the page put the keypad away only while it's up
  useEffect(() => {
    store?.setRaised(visible);
    return () => store?.setRaised(false);
  }, [store, visible]);

  // Android back puts the keys away before it leaves the page, as it does
  // the system keyboard (which isn't up to take it)
  useEffect(() => {
    if (!visible || !platformEnv.isNativeAndroid) return undefined;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        Keyboard.dismiss();
        return true;
      },
    );
    return () => subscription.remove();
  }, [visible]);

  const maxDecimals = getSwapDisplayDecimals(
    token?.decimals,
    token?.balanceMultiplier,
  );
  const tokenSymbol = token?.symbol;
  const slotAction = giveWay ? fit.slotAction : null;
  const { paneX, paneWidth, slotX, slotWidth } = fit;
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
        onChange={onChange}
        maxDecimals={maxDecimals}
        onReject={onReject}
        disabled={disabled}
        stagesDisabled={stagesDisabled}
        onSelectStage={onSelectStage}
        tokenSymbol={tokenSymbol}
        rowHeight={rowHeight}
        slotAction={slotAction}
        bottomInset={bottomInset}
        pane={paneWidth ? { x: paneWindowX, width: paneWidth } : undefined}
        slotColumn={slotWidth ? { x: slotX ?? 0, width: slotWidth } : undefined}
      />,
    );
  }, [
    bottomInset,
    disabled,
    maxDecimals,
    onChange,
    onReject,
    onSelectStage,
    paneWidth,
    paneWindowX,
    rowHeight,
    slotAction,
    slotWidth,
    slotX,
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
