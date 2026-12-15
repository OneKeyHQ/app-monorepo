import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';

import { OverlayView } from '@onekeyfe/react-native-native-overlay';
import { BackHandler, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  makeMutable,
  useAnimatedStyle,
  useReducedMotion,
  withTiming,
} from 'react-native-reanimated';
import { initialWindowMetrics } from 'react-native-safe-area-context';

import { YStack } from '@onekeyhq/components';
import { mountImperativeOverlay } from '@onekeyhq/components/src/shared/imperativeOverlayMount';
import type { IImperativeOverlayMountHandle } from '@onekeyhq/components/src/shared/imperativeOverlayMount';
import { AmountKeypad } from '@onekeyhq/kit/src/components/AmountKeypad';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { BulkSendTestIDs } from '../../testIDs';

import {
  BULK_SEND_KEYPAD_FALL_MS,
  BULK_SEND_KEYPAD_RISE_MS,
  BulkSendAmountKeypadContext,
  createBulkSendAmountKeypadStore,
  useBulkSendAmountKeypadStore,
} from './bulkSendAmountKeypadStore';

import type {
  IBulkSendAmountKeypadField,
  IBulkSendAmountKeypadScopeProps,
  IBulkSendAmountKeypadStore,
} from './bulkSendAmountKeypadStore';

const NO_ANIMATION = { enter: { type: 'none' } } as const;
const EASE = Easing.bezier(0.32, 0.72, 0, 1);
// The window's home indicator room: the keys sit on the window's edge, and the page's footer keeps this room under
// itself while no keyboard is up
const WINDOW_BOTTOM_INSET = initialWindowMetrics?.insets.bottom ?? 0;
const FILL = { flex: 1 } as const;

// The keys' slide and the footer's lift, on one curve
function createKeypadMotion() {
  return {
    // 0 down, 1 up
    progress: makeMutable(0),
    keysHeight: makeMutable(0),
  };
}
type IKeypadMotion = ReturnType<typeof createKeypadMotion>;
const KeypadMotionContext = createContext<IKeypadMotion | undefined>(undefined);

const styles = StyleSheet.create({
  panel: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});

type IKeypadTokenProps = Omit<IBulkSendAmountKeypadScopeProps, 'children'>;

function BulkSendAmountKeypadPanel({
  motion,
  field,
  visible,
  maxDecimals,
  tokenSymbol,
}: IKeypadTokenProps & {
  motion: IKeypadMotion;
  field: IBulkSendAmountKeypadField | undefined;
  visible: boolean;
}) {
  // Slides on transform, so nothing under it moves; off screen until measured
  const panelStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY:
          (1 - motion.progress.value) * (motion.keysHeight.value || 1000),
      },
    ],
  }));
  const value = field?.value ?? '';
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
      {/* A real full-window view, kept from being flattened: the overlay lifts content that doesn't fill the window */}
      <View
        pointerEvents="box-none"
        collapsable={false}
        style={StyleSheet.absoluteFill}
      >
        <Animated.View
          pointerEvents={visible ? 'auto' : 'none'}
          // Lowered, it's off screen: screen readers skip it too, or its keys would stay in the swipe order and still type
          accessibilityElementsHidden={!visible}
          importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
          // Android reports its layout only unflattened
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          onLayout={(event) => {
            motion.keysHeight.value = event.nativeEvent.layout.height;
          }}
          style={[styles.panel, panelStyle]}
        >
          <YStack bg="$bgApp" px="$5" pt="$2" pb={WINDOW_BOTTOM_INSET}>
            <AmountKeypad
              testID={BulkSendTestIDs.amountKeypad}
              value={value}
              onChange={field?.onChange}
              maxDecimals={field?.maxDecimals ?? maxDecimals}
              accessibilityAnnouncement={
                tokenSymbol ? `${value || '0'} ${tokenSymbol}` : value || '0'
              }
            />
          </YStack>
        </Animated.View>
      </View>
    </OverlayView>
  );
}

// The keys, in place of the system keyboard: mounted from the app's root overlay host, so they cover what the system
// keyboard would, and slid up while one of the page's amounts holds the focus
function BulkSendAmountKeypadHost({
  store,
  motion,
  maxDecimals,
  tokenSymbol,
}: IKeypadTokenProps & {
  store: IBulkSendAmountKeypadStore;
  motion: IKeypadMotion;
}) {
  const isRouteFocused = useRouteIsFocused();
  useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);
  const field = store.getActiveField();
  const visible = Boolean(field) && isRouteFocused;
  const reduceMotion = useReducedMotion();
  const handleRef = useRef<IImperativeOverlayMountHandle | undefined>(
    undefined,
  );

  useEffect(() => {
    const handle = mountImperativeOverlay({ target: 'global', node: null });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = undefined;
    };
  }, []);

  // Keys and footer move on one curve, up while an amount holds the focus. Nothing is measured first, so the keys
  // always come up.
  useEffect(() => {
    const { progress } = motion;
    if (!visible) {
      progress.value = withTiming(0, {
        duration: reduceMotion ? 0 : BULK_SEND_KEYPAD_FALL_MS,
        easing: EASE,
      });
      return;
    }
    progress.value = withTiming(1, {
      duration: reduceMotion ? 0 : BULK_SEND_KEYPAD_RISE_MS,
      easing: EASE,
    });
  }, [motion, reduceMotion, visible]);

  // Android back puts the keys away before it leaves the page, as it does the system keyboard
  useEffect(() => {
    if (!visible || !platformEnv.isNativeAndroid) return undefined;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        store.dismiss();
        return true;
      },
    );
    return () => subscription.remove();
  }, [store, visible]);

  useEffect(() => {
    handleRef.current?.update(
      <BulkSendAmountKeypadPanel
        motion={motion}
        field={field}
        visible={visible}
        maxDecimals={maxDecimals}
        tokenSymbol={tokenSymbol}
      />,
    );
  }, [field, maxDecimals, motion, tokenSymbol, visible]);

  return null;
}

// The amounts page on the in-app keys: the store its amounts register with, the keys, and the touch anywhere on the
// page that puts them away
function BulkSendAmountKeypadPhoneScope({
  children,
  maxDecimals,
  tokenSymbol,
}: IBulkSendAmountKeypadScopeProps) {
  const [store] = useState(createBulkSendAmountKeypadStore);
  const [motion] = useState(createKeypadMotion);
  return (
    <BulkSendAmountKeypadContext.Provider value={store}>
      <KeypadMotionContext.Provider value={motion}>
        <View style={FILL} onTouchStart={store.handlePageTouchStart}>
          {children}
        </View>
        <BulkSendAmountKeypadHost
          store={store}
          motion={motion}
          maxDecimals={maxDecimals}
          tokenSymbol={tokenSymbol}
        />
      </KeypadMotionContext.Provider>
    </BulkSendAmountKeypadContext.Provider>
  );
}

// Phones only: an iPad keeps the system keyboard, as the keys would need what Swap's do there (sitting under the
// page's sheet rather than across the window, and above the shortcut bar iPadOS keeps up for the focused field)
export function BulkSendAmountKeypadScope(
  props: IBulkSendAmountKeypadScopeProps,
) {
  if (platformEnv.isNativeIOSPad) return props.children;
  return <BulkSendAmountKeypadPhoneScope {...props} />;
}

// The page's footer (the total, the balance and Max, the button) rides on the keys, as it rides on the system keyboard;
// a touch on it keeps them up
export function BulkSendAmountKeypadFooterLift({
  children,
}: {
  children: ReactNode;
}) {
  const store = useBulkSendAmountKeypadStore();
  const motion = useContext(KeypadMotionContext);
  // It rises by the keys' height less the home indicator room it keeps under itself, the rule Page.Footer follows for
  // the system keyboard. The height is read as it is now: an amount focused on arrival can raise the keys before
  // they're first laid out.
  const style = useAnimatedStyle(() => ({
    paddingBottom: motion
      ? Math.max(0, motion.keysHeight.value - WINDOW_BOTTOM_INSET) *
        motion.progress.value
      : 0,
  }));
  if (!store || !motion) return children;
  return (
    <Animated.View
      collapsable={false}
      onTouchStart={store.keepTouch}
      style={style}
    >
      {children}
    </Animated.View>
  );
}
