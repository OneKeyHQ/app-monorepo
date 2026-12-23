import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { BackHandler } from 'react-native';

import { useIsKeyboardShown } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { GestureResponderEvent } from 'react-native';

// The page hands its form the touches that land anywhere on its body, the
// empty room under the form included, so a form whose in-app keypad is up puts
// it away on a touch off the amount (OK-69465). A drag of the page comes with
// no touch: it puts the keypad away wherever it started, the amount included
export type IEarnFormPageTouchTarget = {
  current: ((touch?: GestureResponderEvent) => void) | undefined;
};
export const EarnFormPageTouchContext = createContext<
  IEarnFormPageTouchTarget | undefined
>(undefined);

/**
 * The page's side: the target to provide through EarnFormPageTouchContext and
 * the props for the page's scroll view
 */
export function useEarnFormPageTouch() {
  const [pageTouchTarget] = useState<IEarnFormPageTouchTarget>(() => ({
    current: undefined,
  }));
  const pageTouchProps = useMemo(
    () => ({
      onTouchStart: (event: GestureResponderEvent) =>
        pageTouchTarget.current?.(event),
      onScrollBeginDrag: () => pageTouchTarget.current?.(),
      // A press on one of the form's own controls is theirs, not only the end
      // of the typing
      keyboardShouldPersistTaps: 'handled' as const,
    }),
    [pageTouchTarget],
  );
  return { pageTouchTarget, pageTouchProps };
}

// How many forms have their keypad up: what gives way to it can sit outside
// the form, as the offer's strip and the guide's card do
let raisedKeypads = 0;
const raisedKeypadsListeners = new Set<() => void>();

function changeRaisedKeypads(change: 1 | -1) {
  raisedKeypads += change;
  raisedKeypadsListeners.forEach((listener) => listener());
}

function subscribeRaisedKeypads(listener: () => void) {
  raisedKeypadsListeners.add(listener);
  return () => {
    raisedKeypadsListeners.delete(listener);
  };
}

function getIsKeypadRaised() {
  return raisedKeypads > 0;
}

/**
 * Whether the system keyboard or a form's in-app keypad is up, for what gives
 * way to either. useIsKeyboardShown alone misses the in-app keypad: Android
 * reports no keyboard for it, iOS only once something is typed
 */
export function useIsKeyboardOrKeypadShown() {
  const isKeyboardShown = useIsKeyboardShown();
  const isKeypadRaised = useSyncExternalStore(
    subscribeRaisedKeypads,
    getIsKeypadRaised,
    getIsKeypadRaised,
  );
  return isKeyboardShown || isKeypadRaised;
}

/**
 * The form's side. Its in-app keypad comes up only while the amount is being
 * typed, as Swap's does, so what it covers stays in view until the amount is
 * tapped: the rows under the amount, the steps and the button (OK-69465,
 * OK-70031)
 */
export function useAmountKeypadRaise({
  blurAmount,
  isLocked,
}: {
  blurAmount: () => void;
  // The keys are dead (the form submits, its asset loads), so they don't
  // stay over the button
  isLocked: boolean;
}) {
  const [isAmountFocused, setIsAmountFocused] = useState(false);
  const keypadRaised = isAmountFocused && !isLocked;
  useEffect(() => {
    if (!keypadRaised) return undefined;
    changeRaisedKeypads(1);
    return () => changeRaisedKeypads(-1);
  }, [keypadRaised]);

  // A touch bubbles from where it lands up to the page, so the amount stamps
  // its own touches before the page sees them; the keys sit in the page's
  // footer, so theirs never reach it
  const amountTouchStampRef = useRef<number | undefined>(undefined);
  const markAmountTouch = useCallback((event: GestureResponderEvent) => {
    amountTouchStampRef.current = event.nativeEvent.timestamp;
  }, []);
  const handleTouchStart = useCallback(
    (event?: GestureResponderEvent) => {
      const onAmount =
        event !== undefined &&
        event.nativeEvent.timestamp === amountTouchStampRef.current;
      amountTouchStampRef.current = undefined;
      if (keypadRaised && !onAmount) blurAmount();
    },
    [blurAmount, keypadRaised],
  );
  // Only the form whose keys are up takes the page's touches: a page can hold
  // more than one form (Supply and Withdraw side by side)
  const pageTouchTarget = useContext(EarnFormPageTouchContext);
  useEffect(() => {
    if (!pageTouchTarget || !keypadRaised) return undefined;
    pageTouchTarget.current = handleTouchStart;
    return () => {
      if (pageTouchTarget.current === handleTouchStart) {
        pageTouchTarget.current = undefined;
      }
    };
  }, [handleTouchStart, keypadRaised, pageTouchTarget]);

  // Android back puts the keys away before it leaves the page, as it does the
  // system keyboard
  useEffect(() => {
    if (!keypadRaised || !platformEnv.isNativeAndroid) return undefined;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        blurAmount();
        return true;
      },
    );
    return () => subscription.remove();
  }, [blurAmount, keypadRaised]);

  return {
    keypadRaised,
    onKeypadFocusChange: setIsAmountFocused,
    markAmountTouch,
    // For the form itself, where no page hands it the touches
    onFormTouchStart: pageTouchTarget ? undefined : handleTouchStart,
  };
}
