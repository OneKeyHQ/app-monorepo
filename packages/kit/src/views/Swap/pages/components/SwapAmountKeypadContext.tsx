import {
  createContext,
  createRef,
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

import type { ISwapFormPane } from '../../utils/swapTradePaneLayout';
import type { GestureResponderEvent } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

// What the page's parts tell the pay amount's in-app keypad
// (SwapAmountKeypad): where the page's main button ends on screen, a copy of
// that button for the keypad's slot, and the page's column on screen.
export type ISwapAmountKeypadState = {
  actionBottom?: number;
  // Measured in the overlay window, shared with the single-column form.
  motion?: {
    progress: SharedValue<number>;
    visible: boolean;
  };
  panelHeight?: number;
  windowOffsetX?: number;
  windowOffsetY?: number;
  // The page's column on screen, which the keypad spans
  paneX?: number;
  paneWidth?: number;
  // The pane beside the form (a tablet in landscape): a button that has to move
  // over the keys stays over the form's column
  slotPane?: ISwapFormPane;
  slotAction: ReactNode;
  // The button has something to say: an amount is typed, or it acts
  // (Deposit to Trade) rather than asking for one
  slotWanted: boolean;
  // The slot holds the copy right now, so the page hides its own button
  slotActive: boolean;
};

const EMPTY_STATE: ISwapAmountKeypadState = {
  slotAction: null,
  slotWanted: false,
  slotActive: false,
};

// One per page, so a page left open behind another (the Trade tab under a
// Swap modal) never feeds the keypad in front.
export function createSwapAmountKeypadStore() {
  let state = EMPTY_STATE;
  const listeners = new Set<() => void>();
  let raised = false;
  const dismissKeyboard = () => Keyboard.dismiss();
  let dismiss = dismissKeyboard;
  let payCardTouchStamp: number | undefined;
  let actionMeasurer: (() => void) | undefined;
  let formRevealer: (() => void) | undefined;
  return {
    formButtonRef: createRef<IElement>(),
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
    setRaised: (value: boolean, blur = dismissKeyboard) => {
      dismiss = blur;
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
      if (raised && !inPayCard) dismiss();
    },
    // The keypad isn't the system keyboard, which the scroll view's on-drag
    // dismissal puts away
    handleScrollBeginDrag: () => {
      if (raised) dismiss();
    },
    // For the slot's copy of the button as it acts: its touch never reaches
    // the page, and on Android nothing else puts the keys away, so what the
    // button opens (the review sheet) would open under them
    lower: () => {
      if (raised) dismiss();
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
    // Restores a scrolled phone Swap form to its top when the keypad opens so
    // collapsing the order selector never pulls the pay amount off screen.
    registerFormRevealer: (reveal: () => void) => {
      formRevealer = reveal;
      return () => {
        if (formRevealer === reveal) formRevealer = undefined;
      };
    },
    revealForm: () => formRevealer?.(),
  };
}

export type ISwapAmountKeypadStore = ReturnType<
  typeof createSwapAmountKeypadStore
>;

// The single-column Swap form keeps its button above the shortcuts.
// Outside it (e.g. Stocks) the keypad can host the page button.
export const SWAP_KEYPAD_SPACING = {
  normal: { formGap: '$5', actionGap: '$4', saved: 0 },
  compact: { formGap: '$3', actionGap: '$2', saved: 16 },
  // In addition to the two gaps, the cards give back 8 + 4 + 6pt.
  short: { formGap: '$1', actionGap: '$1', saved: 28 + 18 },
} as const;

export type ISwapKeypadSpacing = keyof typeof SWAP_KEYPAD_SPACING;

export const SwapKeypadFormContext = createContext<
  ISwapKeypadSpacing | undefined
>(undefined);

// Provided by the page on phones and tablets only
export const SwapAmountKeypadContext = createContext<
  ISwapAmountKeypadStore | undefined
>(undefined);

export function useSwapAmountKeypadStore() {
  return useContext(SwapAmountKeypadContext);
}

// Tells the keypad the page's column, which its keys span, and the pane beside
// the form.
export function useSwapAmountKeypadPane(pane: ISwapFormPane | undefined) {
  const store = useSwapAmountKeypadStore();
  const pageRef = useRef<IElement | null>(null);
  const measurePane = useCallback(() => {
    pageRef.current?.measureInWindow((x, _y, width) => {
      store?.setState({
        paneX: Math.round(x),
        paneWidth: Math.round(width),
      });
    });
  }, [store]);
  const slotPane = pane?.topInset ? pane : undefined;
  useEffect(() => {
    store?.setState({ slotPane });
  }, [slotPane, store]);
  return { keypadStore: store, pageRef, measurePane };
}

// Swap & Bridge types the pay amount on the in-app keypad; Limit keeps the
// system keyboard until its several fields get one
export function useSwapUsesAmountKeypad() {
  const store = useSwapAmountKeypadStore();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  return Boolean(store) && swapTypeSwitch !== ESwapTabSwitchType.LIMIT;
}

const subscribeNothing = () => () => {};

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
