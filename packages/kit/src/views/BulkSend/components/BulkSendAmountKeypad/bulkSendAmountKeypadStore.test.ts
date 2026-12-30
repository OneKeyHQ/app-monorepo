/** @jest-environment jsdom */

import { type ReactNode, createElement } from 'react';

import { act, renderHook } from '@testing-library/react';

import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';

import {
  BulkSendAmountKeypadContext,
  createBulkSendAmountKeypadStore,
  useBulkSendAmountKeypadField,
} from './bulkSendAmountKeypadStore';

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

it('applies a key only in the focus session the keys were drawn for', () => {
  const store = createBulkSendAmountKeypadStore();
  const first = field('0.1');
  const second = field('0.2');
  store.register('recipient-1', first);
  store.register('recipient-2', second);
  store.focus('recipient-1', input());
  const drawnFor = store.getSession();

  // The focus moves on before the keys are drawn again: a key pressed in between changes neither amount
  store.focus('recipient-2', input());
  store.edit(drawnFor, '0.15');
  expect(first.onChange).not.toHaveBeenCalled();
  expect(second.onChange).not.toHaveBeenCalled();

  store.edit(store.getSession(), '0.25');
  expect(second.onChange.mock.calls).toEqual([['0.25']]);

  // Nothing holds them once they're put away
  store.dismiss();
  store.edit(store.getSession(), '0.3');
  expect(second.onChange).toHaveBeenCalledTimes(1);
});

it('turns away a key from an earlier session even when the focus came back to the same amount', () => {
  const store = createBulkSendAmountKeypadStore();
  const first = field('0.1');
  store.register('recipient-1', first);
  store.register('recipient-2', field('0.1'));
  store.focus('recipient-1', input());
  const drawnFor = store.getSession();
  store.focus('recipient-2', input());
  store.focus('recipient-1', input());

  store.edit(drawnFor, '0.15');
  expect(first.onChange).not.toHaveBeenCalled();
  // A focus on the amount already holding the keys keeps the session: typing goes on
  const session = store.getSession();
  store.focus('recipient-1', input());
  expect(store.getSession()).toBe(session);
  store.edit(session, '0.12');
  expect(first.onChange.mock.calls).toEqual([['0.12']]);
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

it('uses the active range field selection even when the two amounts are equal', () => {
  const store = createBulkSendAmountKeypadStore();
  const { result } = renderHook(
    () => ({
      min: useBulkSendAmountKeypadField({
        id: 'range-min',
        value: '12.34',
        onChange: jest.fn(),
      }),
      max: useBulkSendAmountKeypadField({
        id: 'range-max',
        value: '12.34',
        onChange: jest.fn(),
      }),
    }),
    {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(
          BulkSendAmountKeypadContext.Provider,
          { value: store },
          children,
        ),
    },
  );
  act(() => store.focus('range-min'));
  act(() =>
    result.current.min?.editor.onSelection({
      value: '12.34',
      start: 1,
      end: 4,
    }),
  );
  expect(store.getActiveField()?.editor?.decimalSelected).toBe(true);
  const stale = store.getActiveField()?.editor;
  act(() => store.focus('range-max'));
  act(() => {
    expect(stale?.applyKey('12.34', '8').status).toBe('rejected');
    expect(store.getActiveField()?.editor?.applyKey('12.34', '5')).toEqual({
      status: 'accepted',
      value: '12.345',
    });
  });
  act(() => store.focus('range-min'));
  act(() => {
    expect(store.getActiveField()?.editor?.applyKey('12.34', '.')).toEqual({
      status: 'accepted',
      value: '1.4',
    });
  });
});

function renderSpecifiedAmount(focus = true) {
  const store = createBulkSendAmountKeypadStore();
  const onChange = jest.fn();
  const { result, rerender } = renderHook(
    (value: string) =>
      useBulkSendAmountKeypadField({ id: 'specified', value, onChange }),
    {
      initialProps: '1234',
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(
          BulkSendAmountKeypadContext.Provider,
          { value: store },
          children,
        ),
    },
  );
  if (focus) act(() => store.focus('specified'));
  return { store, onChange, result, rerender };
}

it('ignores native edits after blur or a transfer of focus to another amount', () => {
  const { store, onChange, result } = renderSpecifiedAmount();
  const lateChange = result.current?.onExternalInput;
  act(() => store.blur('specified'));
  act(() => lateChange?.({ type: 'paste', text: '99' }));
  act(() => store.focus('range-max'));
  act(() => lateChange?.({ type: 'paste', text: '8,765' }));
  expect(onChange).not.toHaveBeenCalled();
  act(() => store.focus('specified'));
  act(() => {
    expect(store.getActiveField()?.editor?.applyKey('1234', '5')).toEqual({
      status: 'accepted',
      value: '12345',
    });
  });
});

it('accepts a paste dispatched with focus only in that first session', () => {
  const { result, onChange, store } = renderSpecifiedAmount(false);
  const first = result.current;
  act(() => {
    first?.onKeypadFocus(null);
    first?.onExternalInput({ type: 'paste', text: '5' });
  });
  expect(onChange).toHaveBeenCalledWith('12345');
  act(() => store.dismiss());
  act(() => result.current?.onKeypadFocus(null));
  act(() => first?.onExternalInput({ type: 'paste', text: '6' }));
  expect(onChange).toHaveBeenCalledTimes(1);
  act(() => store.dismiss());
});

it('expires native edits when the same amount regains focus', () => {
  const { store, onChange, result } = renderSpecifiedAmount();
  const old = result.current?.onExternalInput;
  act(() => {
    store.focus('range-max');
    store.focus('specified');
    old?.({ type: 'paste', text: '9' });
    old?.({ type: 'key', key: '8' });
  });
  expect(onChange).not.toHaveBeenCalled();
  const current = result.current?.onExternalInput;
  act(() => store.focus('specified'));
  act(() => current?.({ type: 'key', key: '5' }));
  expect(onChange).toHaveBeenCalledWith('12345');
  act(() => store.dismiss());
  act(() => store.focus('specified'));
  act(() => current?.({ type: 'paste', text: '7' }));
  expect(onChange).toHaveBeenCalledTimes(1);
  act(() => result.current?.onExternalInput({ type: 'paste', text: '6' }));
  expect(onChange).toHaveBeenLastCalledWith('123456');
});

it('continues a native paste at its selection before the form echoes the value', () => {
  const { store, onChange, result, rerender } = renderSpecifiedAmount();
  const paste = (text: string) =>
    act(() => result.current?.onExternalInput({ type: 'paste', text }));
  act(() =>
    result.current?.editor.onSelection({ value: '1234', start: 1, end: 3 }),
  );
  paste('5 USDC ≈ $5');
  expect(onChange).not.toHaveBeenCalled();
  paste('4,52');
  expect(onChange).toHaveBeenCalledWith('14524');
  act(() => {
    expect(
      store
        .getActiveField()
        ?.editor?.applyKey('1234', '8', { accept: () => false }),
    ).toEqual({ status: 'rejected' });
    expect(store.getActiveField()?.editor?.applyKey('1234', '9')).toEqual({
      status: 'accepted',
      value: '145294',
    });
  });
  rerender('145294');
  expect(result.current?.editor.caret).toBe(5);
  rerender('0.2');
  expect(result.current?.editor.caret).toBe(3);
});

it.each<[string, string | undefined]>([
  ['5,125', '5125'],
  ['5.125。', undefined],
  ['1.234,56', '1.23456'],
  ['1,234.56', '1234.56'],
  ['1.234.567', undefined],
  ['', undefined],
  [',', ''],
  ['.5', '0.5'],
  ['5.', '5.'],
  ['5,00', '500'],
  ['1x23', undefined],
  ['-5', undefined],
  ['5 USDC ≈ $5', undefined],
  ['1.2.3', undefined],
])(
  'validates the full Bulk Send amount %s before filtering',
  (text, expected) => {
    const { result, onChange } = renderSpecifiedAmount();
    act(() =>
      result.current?.editor.onSelection({ value: '1234', start: 0, end: 4 }),
    );
    act(() => result.current?.onExternalInput({ type: 'paste', text }));
    if (expected === undefined) expect(onChange).not.toHaveBeenCalled();
    else expect(onChange).toHaveBeenCalledWith(expected);
  },
);

it.each([
  ['1,234.56', 4, 3],
  ['1,.23', 2, 1],
  ['1.234,56', 6, 5],
  ['1,234.56', 2, 1],
  [',50', 2, 1],
  ['.50', 2, 3],
  ['5,125', 2, 1],
] as const)(
  'keeps the native caret after pasting %s and moving it from the prefix %s',
  (text, offset, caret) => {
    const store = createBulkSendAmountKeypadStore();
    const onChange = jest.fn();
    const { result, rerender } = renderHook(
      (value: string) =>
        useBulkSendAmountKeypadField({ id: 'specified', value, onChange }),
      {
        initialProps: '',
        wrapper: ({ children }: { children: ReactNode }) =>
          createElement(
            BulkSendAmountKeypadContext.Provider,
            { value: store },
            children,
          ),
      },
    );
    act(() => store.focus('specified'));
    act(() => result.current?.onExternalInput({ type: 'paste', text }));
    expect(onChange).toHaveBeenCalledTimes(1);
    const expected = String(onChange.mock.calls[0][0]);
    // Native selection events now contain the rendered amount. A grouping
    // character in the clipboard does not count towards that offset.
    expect(expected).toBe(text.replaceAll(',', '').replace(/^\./, '0.'));
    expect(caret).toBe(
      text.slice(0, offset).replaceAll(',', '').replace(/^\./, '0.').length,
    );
    rerender(expected);
    act(() =>
      result.current?.editor.onSelection({
        value: expected,
        start: caret,
        end: caret,
      }),
    );
    act(() => {
      expect(
        store.getActiveField()?.editor?.applyKey(expected, '9'),
      ).toMatchObject({
        status: 'accepted',
        value: `${expected.slice(0, caret)}9${expected.slice(caret)}`,
      });
    });
  },
);

it('ignores queued Bulk Send text from the previous locale', () => {
  const original = appLocale.intl.locale;
  try {
    appLocale.intl.locale = 'en-US';
    const { result, onChange, rerender } = renderSpecifiedAmount();
    const queued = result.current?.onExternalInput;
    appLocale.intl.locale = 'de';
    rerender('1.25');

    act(() => queued?.({ type: 'paste', text: '1.25' }));
    expect(onChange).not.toHaveBeenCalled();
    act(() =>
      result.current?.editor.onSelection({ value: '1.25', start: 0, end: 4 }),
    );
    act(() => result.current?.onExternalInput({ type: 'paste', text: '1,26' }));
    expect(onChange).toHaveBeenCalledWith('1.26');
  } finally {
    appLocale.intl.locale = original;
  }
});
