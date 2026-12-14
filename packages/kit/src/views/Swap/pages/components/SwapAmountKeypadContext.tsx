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
  // An iPad split view's left column, or a foldable's centered one: the
  // keypad keeps to it rather than spanning the window
  paneX?: number;
  paneWidth?: number;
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

// The trade pages' horizontal padding ($5), in points.
const SWAP_PAGE_PADDING_X = 20;

// The column the keypad keeps to, from a measured view: the page itself, or
// the form beside a second pane widened by the page's padding on both sides,
// which runs from the window's edge to where the pane starts.
export function toSwapAmountKeypadPane(
  rect: { x: number; width: number },
  { pagePaddingX }: { pagePaddingX: number },
): Pick<ISwapAmountKeypadState, 'paneX' | 'paneWidth'> {
  return {
    paneX: Math.round(rect.x - pagePaddingX),
    paneWidth: Math.round(rect.width + pagePaddingX * 2),
  };
}

// Tells the keypad which column it keeps to. Beside a second pane (an iPad
// in landscape) that's the form's column, so the keys and the button over
// them never cover the pane; otherwise the page's.
export function useSwapAmountKeypadPane(keepToForm: boolean) {
  const store = useSwapAmountKeypadStore();
  const pageRef = useRef<IElement | null>(null);
  const formRef = useRef<IElement | null>(null);
  const measurePane = useCallback(() => {
    const target = keepToForm ? formRef.current : pageRef.current;
    target?.measureInWindow((x, _y, width) => {
      store?.setState(
        toSwapAmountKeypadPane(
          { x, width },
          { pagePaddingX: keepToForm ? SWAP_PAGE_PADDING_X : 0 },
        ),
      );
    });
  }, [keepToForm, store]);
  // The column changes without a layout of the measured view when a pane
  // comes or goes beside an unchanged form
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
