// The page's keypad store: a touch on the page puts the keypad away only
// while it is up and only when the touch didn't start on the pay card, and a
// drag of the page does the same; the button is measured by whichever
// measurer registered last.
import {
  createSwapAmountKeypadStore,
  toSwapAmountKeypadPane,
} from './SwapAmountKeypadContext';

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

describe('toSwapAmountKeypadPane', () => {
  // iPad landscape: the form column starts 20pt in (the page padding) and
  // the pane beside it starts 20pt after the form (the gap). The keys run from
  // the window's edge to where the pane starts, so they never cover the pane
  // and the button over them lines up with the form.
  it('keeps the keys to the form column, padded like the page', () => {
    expect(
      toSwapAmountKeypadPane({ x: 20, width: 646 }, { pagePaddingX: 20 }),
    ).toEqual({ paneX: 0, paneWidth: 686 });
  });

  it('spans the measured page when there is no pane beside the form', () => {
    expect(
      toSwapAmountKeypadPane({ x: 0, width: 1372.4 }, { pagePaddingX: 0 }),
    ).toEqual({ paneX: 0, paneWidth: 1372 });
  });
});
