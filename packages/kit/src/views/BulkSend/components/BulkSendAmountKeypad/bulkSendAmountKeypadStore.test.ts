import { createBulkSendAmountKeypadStore } from './bulkSendAmountKeypadStore';

import type { GestureResponderEvent } from 'react-native';

const mockKeyboardDismiss = jest.fn();
jest.mock('react-native', () => ({
  Keyboard: {
    dismiss: () => {
      mockKeyboardDismiss();
    },
  },
}));
jest.mock('@onekeyhq/components', () => ({ useScrollView: () => ({}) }));

const touch = (timestamp: number) =>
  ({ nativeEvent: { timestamp } }) as unknown as GestureResponderEvent;
const field = (value: string) => ({ value, onChange: jest.fn() });
const input = () => ({ blur: jest.fn() });

beforeEach(() => {
  mockKeyboardDismiss.mockClear();
});

it('puts the keys away at a touch outside the amounts, blurring the amount that held them', () => {
  const store = createBulkSendAmountKeypadStore();
  const amount = input();
  store.register('specified', field('1.5'));
  store.focus('specified', amount);
  expect(store.getActiveField()?.value).toBe('1.5');

  store.handlePageTouchStart(touch(10));
  expect(store.getActiveField()).toBeUndefined();
  expect(amount.blur).toHaveBeenCalledTimes(1);
  expect(mockKeyboardDismiss).toHaveBeenCalledTimes(1);
});

it('keeps them up for a touch an amount or the footer marked first', () => {
  const store = createBulkSendAmountKeypadStore();
  store.register('range-min', field('1'));
  store.focus('range-min', input());

  // The touch bubbles from the amount (or the footer) up to the page: the same touch, marked on its way
  store.keepTouch(touch(20));
  store.handlePageTouchStart(touch(20));
  expect(store.isActive('range-min')).toBe(true);
  // The mark is spent: the next touch elsewhere puts them away
  store.handlePageTouchStart(touch(21));
  expect(store.getActiveField()).toBeUndefined();
});

it('stays with the amount that took the focus when the previous one’s blur comes late', () => {
  const store = createBulkSendAmountKeypadStore();
  const second = input();
  store.register('recipient-1', field('0.1'));
  store.register('recipient-2', field('0.2'));
  store.focus('recipient-1', input());
  store.focus('recipient-2', second);
  store.blur('recipient-1');
  expect(store.getActiveField()?.value).toBe('0.2');

  store.handleScrollBeginDrag();
  expect(second.blur).toHaveBeenCalledTimes(1);
  expect(store.getActiveField()).toBeUndefined();
});

it('lets go of an amount that leaves the page, and reads one as it is now', () => {
  const store = createBulkSendAmountKeypadStore();
  const listener = jest.fn();
  store.subscribe(listener);
  store.register('specified', field('1'));
  store.focus('specified', input());
  store.register('specified', field('12'));
  expect(store.getActiveField()?.value).toBe('12');
  expect(listener).toHaveBeenCalledTimes(2);

  store.unregister('specified');
  expect(store.getActiveField()).toBeUndefined();
  expect(listener).toHaveBeenCalledTimes(3);
});

it('leaves everything alone at a touch or a drag while the keys are down', () => {
  const store = createBulkSendAmountKeypadStore();
  const listener = jest.fn();
  store.subscribe(listener);
  store.handlePageTouchStart(touch(30));
  store.handleScrollBeginDrag();
  expect(mockKeyboardDismiss).not.toHaveBeenCalled();
  expect(listener).not.toHaveBeenCalled();
});
