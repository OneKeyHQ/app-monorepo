/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { useDeferredAssetSelect } from './useDeferredAssetSelect';

let mockFocused = true;
let mockBlur: (() => void) | undefined;
const mockNavigation = {
  isFocused: () => mockFocused,
  addListener: (_event: string, callback: () => void) => {
    mockBlur = callback;
    return () => {
      mockBlur = undefined;
    };
  },
};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
}));
beforeEach(() => {
  mockFocused = true;
});
type ISide = 'supply' | 'borrow' | 'earn';

it.each(['supply', 'borrow', 'earn'] as const)(
  'opens %s with the latest completed catalog after one cold click',
  (side) => {
    const open = jest.fn<void, unknown[]>();
    const view = renderHook(
      ({ ready, rows }) =>
        useDeferredAssetSelect<ISide>({
          scope: 'wallet-a',
          ready: () => ready,
          open: (selection) => open(selection, rows),
        }),
      { initialProps: { ready: false, rows: [] as string[] } },
    );
    act(() => view.result.current.request(side));
    expect(view.result.current.pending).toBe(side);
    expect(open).not.toHaveBeenCalled();
    view.rerender({ ready: true, rows: ['USDC'] });
    expect(open.mock.calls).toEqual([[side, ['USDC']]]);
    expect(view.result.current.pending).toBeUndefined();
  },
);

it('opens a genuinely empty successful catalog and drops a pending request on an account change or blur', () => {
  const open = jest.fn<void, unknown[]>();
  const view = renderHook(
    ({ scope, ready }) =>
      useDeferredAssetSelect<ISide>({ scope, ready: () => ready, open }),
    { initialProps: { scope: 'a', ready: false } },
  );
  act(() => view.result.current.request('borrow'));
  view.rerender({ scope: 'b', ready: true });
  expect(open).not.toHaveBeenCalled();
  view.rerender({ scope: 'b', ready: false });
  act(() => view.result.current.request('supply'));
  act(() => mockBlur?.());
  view.rerender({ scope: 'b', ready: true });
  expect(open).not.toHaveBeenCalled();
  act(() => view.result.current.request('earn'));
  expect(open.mock.calls).toEqual([['earn']]);
});
