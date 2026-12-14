import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';

import { Keyboard } from 'react-native';

import type { IElement } from '@onekeyhq/components';
import { useSwapTypeSwitchAtom } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import type { GestureResponderEvent } from 'react-native';

// What the page's parts tell the pay amount's in-app keypad
// (SwapAmountKeypad): where the page's main button ends on screen, a copy of
// that button for the keypad's slot, and the page's column on screen.
export type ISwapAmountKeypadState = {
  actionBottom?: number;
  // The page's column on screen, which the keypad spans
  paneX?: number;
  paneWidth?: number;
  // Beside a second pane (an iPad in landscape), where in the keypad's slot
  // the button sits when it has to move there: over the form's column
  slotX?: number;
  slotWidth?: number;
  slotAction: ReactNode;
  // The button has something to say: an amount is typed, or it acts
  // (Deposit to Trade) rather than asking for one
  slotWanted: boolean;
  // The slot holds the copy right now, so the page hides its own button
  slotActive: boolean;
};

// One per page, so a page left open behind another (the Trade tab under a
// Swap modal) never feeds the keypad in front.
export function createSwapAmountKeypadStore() {
  let state: ISwapAmountKeypadState = {
    slotAction: null,
    slotWanted: false,
    slotActive: false,
  };
  const listeners = new Set<() => void>();
  let raised = false;
  let payCardTouchStamp: number | undefined;
  let actionMeasurer: (() => void) | undefined;
  return {
    getState: () => state,
    setState: (patch: Partial<ISwapAmountKeypadState>) => {
      const changed = (
        Object.keys(patch) as (keyof ISwapAmountKeypadState)[]
      ).some((key) => state[key] !== patch[key]);
      if (!changed) return;
      state = { ...state, ...patch };
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setRaised: (value: boolean) => {
      raised = value;
    },
    // While the keypad is up, a touch anywhere on the page but the pay card
    // puts it away. A touch bubbles from where it lands up to the page, so
    // the pay card stamps its own touches before the page sees them; the
    // keypad lives in its own overlay window, so its keys never reach the
    // page.
    markPayCardTouch: (event: GestureResponderEvent) => {
      payCardTouchStamp = event.nativeEvent.timestamp;
    },
    handlePageTouchStart: (event: GestureResponderEvent) => {
      const inPayCard = event.nativeEvent.timestamp === payCardTouchStamp;
      payCardTouchStamp = undefined;
      if (raised && !inPayCard) Keyboard.dismiss();
    },
    // The keypad isn't the system keyboard, which the scroll view's on-drag
    // dismissal puts away
    handleScrollBeginDrag: () => {
      if (raised) Keyboard.dismiss();
    },
    // For the slot's copy of the button as it acts: its touch never reaches
    // the page, and on Android nothing else puts the keys away, so what the
    // button opens (the review sheet) would open under them
    lower: () => {
      if (raised) Keyboard.dismiss();
    },
    // The button is measured again each time the keypad rises: a page laid
    // out while it wasn't in front can have reported a stale position
    registerActionMeasurer: (measure: () => void) => {
      actionMeasurer = measure;
      return () => {
        if (actionMeasurer === measure) actionMeasurer = undefined;
      };
    },
    measureAction: () => actionMeasurer?.(),
  };
}

export type ISwapAmountKeypadStore = ReturnType<
  typeof createSwapAmountKeypadStore
>;

// Provided by the page on phones and tablets only
export const SwapAmountKeypadContext = createContext<
  ISwapAmountKeypadStore | undefined
>(undefined);

export function useSwapAmountKeypadStore() {
  return useContext(SwapAmountKeypadContext);
}

// Where the form's column sits within the page the keypad spans.
export function toSwapAmountKeypadSlotColumn({
  form,
  page,
}: {
  form: { x: number; width: number };
  page: { x: number };
}): Pick<ISwapAmountKeypadState, 'slotX' | 'slotWidth'> {
  return {
    slotX: Math.round(form.x - page.x),
    slotWidth: Math.round(form.width),
  };
}

// Tells the keypad the page's column, which its keys span. Beside a second
// pane (an iPad in landscape) it also tells the form's column, so a button
// that has to move over the keys stays over the form instead of the pane.
export function useSwapAmountKeypadPane(besideSecondPane: boolean) {
  const store = useSwapAmountKeypadStore();
  const pageRef = useRef<IElement | null>(null);
  const formRef = useRef<IElement | null>(null);
  const measurePane = useCallback(() => {
    pageRef.current?.measureInWindow((pageX, _pageY, pageWidth) => {
      const pane = {
        paneX: Math.round(pageX),
        paneWidth: Math.round(pageWidth),
      };
      const form = besideSecondPane ? formRef.current : null;
      if (!form) {
        store?.setState({ ...pane, slotX: undefined, slotWidth: undefined });
        return;
      }
      form.measureInWindow((formX, _formY, formWidth) => {
        store?.setState({
          ...pane,
          ...toSwapAmountKeypadSlotColumn({
            form: { x: formX, width: formWidth },
            page: { x: pageX },
          }),
        });
      });
    });
  }, [besideSecondPane, store]);
  // The form's column changes without a layout of the page when a pane comes
  // or goes beside an unchanged form
  useEffect(() => {
    measurePane();
  }, [measurePane]);
  return { hasKeypad: Boolean(store), pageRef, formRef, measurePane };
}

// Swap & Bridge types the pay amount on the in-app keypad; Limit keeps the
// system keyboard until its several fields get one
export function useSwapUsesAmountKeypad() {
  const store = useSwapAmountKeypadStore();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  return Boolean(store) && swapTypeSwitch !== ESwapTabSwitchType.LIMIT;
}

const subscribeNothing = () => () => {};
const EMPTY_STATE: ISwapAmountKeypadState = {
  slotAction: null,
  slotWanted: false,
  slotActive: false,
};

// `select` returns a part of the state as it is stored (not a new object),
// so an unrelated change doesn't render the caller
export function useSwapAmountKeypadSelector<T>(
  store: ISwapAmountKeypadStore | undefined,
  select: (state: ISwapAmountKeypadState) => T,
) {
  const getSnapshot = () => select(store ? store.getState() : EMPTY_STATE);
  return useSyncExternalStore(
    store ? store.subscribe : subscribeNothing,
    getSnapshot,
    getSnapshot,
  );
}
