/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { useFocusFrozenValue } from './useFocusFrozenValue';

let mockIsFocused = false;

jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => mockIsFocused,
}));

type IItem = { id: string; title: string };

describe('useFocusFrozenValue', () => {
  it('follows the live value while blurred and freezes it while focused', () => {
    mockIsFocused = false;
    const { result, rerender } = renderHook(
      ({ live }: { live: IItem | undefined }) => useFocusFrozenValue(live),
      { initialProps: { live: undefined as IItem | undefined } },
    );
    expect(result.current).toBeUndefined();

    const preloaded = { id: 'a', title: 'A' };
    rerender({ live: preloaded });
    expect(result.current).toBe(preloaded);

    mockIsFocused = true;
    rerender({ live: preloaded });
    const translated = { id: 'a', title: 'A in another language' };
    rerender({ live: translated });
    expect(result.current).toBe(translated);

    rerender({ live: { id: 'b', title: 'B' } });
    expect(result.current).toBe(translated);

    rerender({ live: undefined });
    expect(result.current).toBe(translated);

    mockIsFocused = false;
    const nextVisit = { id: 'c', title: 'C' };
    rerender({ live: nextVisit });
    expect(result.current).toBe(nextVisit);
  });

  it('shows nothing for the whole visit when the first value arrives after focus', () => {
    mockIsFocused = true;
    const { result, rerender } = renderHook(
      ({ live }: { live: IItem | undefined }) => useFocusFrozenValue(live),
      { initialProps: { live: undefined as IItem | undefined } },
    );
    rerender({ live: { id: 'a', title: 'A' } });
    expect(result.current).toBeUndefined();
  });
});
