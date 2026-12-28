/** @jest-environment jsdom */

// The page's keypad store: a touch on the page puts the keypad away only
// while it is up and only when the touch didn't start on the pay card, and a
// drag of the page does the same; the button is measured by whichever
// measurer registered last.
import { createElement } from 'react';
import type { ReactNode } from 'react';

import { act, renderHook } from '@testing-library/react';

import {
  SwapAmountKeypadContext,
  createSwapAmountKeypadStore,
  useSwapAmountKeypadPane,
} from './SwapAmountKeypadContext';

import type { ISwapFormPane } from '../../utils/swapTradePaneLayout';
import type { GestureResponderEvent } from 'react-native';

const mockDismiss = jest.fn();
jest.mock('react-native', () => ({
  Keyboard: {
    dismiss: () => {
      mockDismiss();
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapTypeSwitchAtom: () => ['swap'],
}));

function touch(timestamp: number) {
  return { nativeEvent: { timestamp } } as unknown as GestureResponderEvent;
}

const dismiss = mockDismiss;
beforeEach(() => {
  mockDismiss.mockClear();
});

it('a touch on the page leaves the keypad alone while it is down', () => {
  const store = createSwapAmountKeypadStore();

  store.handlePageTouchStart(touch(1));
  store.handleScrollBeginDrag();

  expect(dismiss).not.toHaveBeenCalled();
});

it('a touch on the page off the pay card puts the raised keypad away', () => {
  const store = createSwapAmountKeypadStore();
  store.setRaised(true);

  store.handlePageTouchStart(touch(1));

  expect(dismiss).toHaveBeenCalledTimes(1);
});

it('a touch that starts on the pay card keeps the keypad up, and the next one off it does not', () => {
  const store = createSwapAmountKeypadStore();
  store.setRaised(true);

  store.markPayCardTouch(touch(1));
  store.handlePageTouchStart(touch(1));
  expect(dismiss).not.toHaveBeenCalled();

  store.handlePageTouchStart(touch(2));
  expect(dismiss).toHaveBeenCalledTimes(1);
});

it('dragging the page puts the raised keypad away', () => {
  const store = createSwapAmountKeypadStore();
  store.setRaised(true);

  store.handleScrollBeginDrag();

  expect(dismiss).toHaveBeenCalledTimes(1);
});

it('listeners hear changes only', () => {
  const store = createSwapAmountKeypadStore();
  const listener = jest.fn();
  store.subscribe(listener);

  store.setState({ actionBottom: 500 });
  store.setState({ actionBottom: 500 });

  expect(listener).toHaveBeenCalledTimes(1);
  expect(store.getState().actionBottom).toBe(500);
});

it('a stale measurer leaving does not unregister the current one', () => {
  const store = createSwapAmountKeypadStore();
  const first = jest.fn();
  const second = jest.fn();
  const unregisterFirst = store.registerActionMeasurer(first);
  store.registerActionMeasurer(second);

  unregisterFirst();
  store.measureAction();

  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});

it('the slot button puts the raised keypad away as it acts, and leaves a lowered one alone', () => {
  const store = createSwapAmountKeypadStore();

  store.lower();
  expect(dismiss).not.toHaveBeenCalled();

  store.setRaised(true);
  store.lower();
  expect(dismiss).toHaveBeenCalledTimes(1);
});

describe('useSwapAmountKeypadPane', () => {
  function renderPane(pane: ISwapFormPane | undefined) {
    const store = createSwapAmountKeypadStore();
    const { result, rerender } = renderHook(
      (props: { pane?: ISwapFormPane }) => useSwapAmountKeypadPane(props.pane),
      {
        initialProps: { pane },
        wrapper: ({ children }: { children: ReactNode }) =>
          createElement(
            SwapAmountKeypadContext.Provider,
            { value: store },
            children,
          ),
      },
    );
    return { store, result, rerender };
  }
  const landscapePane = { isHidden: false, isEven: true, topInset: 64 };

  // iPad landscape: the keys span the page, and a button that can't stay in
  // the form moves over them in the form's own column, not across the pane
  // beside it. The slot lays out the page's own row, so it needs no position.
  it('puts the moved button over the form column beside a pane only', () => {
    const { store, rerender } = renderPane(landscapePane);
    expect(store.getState().slotPane).toBe(landscapePane);

    rerender({ pane: { isHidden: true, isEven: true, topInset: 0 } });
    expect(store.getState().slotPane).toBeUndefined();

    // A foldable iPhone's button spans the keys.
    rerender({ pane: { isHidden: false, isEven: false, topInset: 0 } });
    expect(store.getState().slotPane).toBeUndefined();
  });

  it('spans the page, which a windowed app can move off the edge', () => {
    const { store, result } = renderPane(undefined);
    result.current.pageRef.current = {
      measureInWindow: (
        report: (x: number, y: number, width: number, height: number) => void,
      ) => report(100.2, 0, 899.6, 700),
    } as unknown as typeof result.current.pageRef.current;

    act(() => result.current.measurePane());

    expect(store.getState()).toMatchObject({ paneX: 100, paneWidth: 900 });
  });
});

it('blurs the registered native field on outside touch, scroll and action', () => {
  const store = createSwapAmountKeypadStore();
  const blur = jest.fn();
  store.setRaised(true, blur);
  store.handlePageTouchStart(touch(1));
  store.handleScrollBeginDrag();
  store.lower();
  store.setRaised(false);
  store.lower();
  expect(blur).toHaveBeenCalledTimes(3);
  expect(dismiss).not.toHaveBeenCalled();
});

it('fits against the raised form before the first keypad frame and through a reversal', () => {
  const store = createSwapAmountKeypadStore();
  // On an 812pt iPhone the 531pt block would move into the keypad slot
  // until the 44pt order selector folds away, flashing a second layout.
  for (const remaining of [44, 22, 0, 18, 12, 44]) {
    store.setOrderRowHeight(remaining);
    expect(store.raisedActionBottom(487 + remaining)).toBe(487);
  }
  store.setOrderRowHeight(0);
  expect(store.raisedActionBottom(513)).toBe(513);
});
