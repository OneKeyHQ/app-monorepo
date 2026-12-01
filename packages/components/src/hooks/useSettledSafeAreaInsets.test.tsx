/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { acquireTransientWindowRotation } from '@onekeyhq/shared/src/utils/transientWindowRotation';

import { useSettledSafeAreaInsets } from './useSettledSafeAreaInsets';

// Three-button navigation: the bar is at the bottom in portrait and on a side
// in landscape.
const PORTRAIT_INSETS = { top: 24, right: 0, bottom: 48, left: 0 };
const LANDSCAPE_INSETS = { top: 24, right: 48, bottom: 0, left: 0 };
let mockInsets = PORTRAIT_INSETS;

jest.mock('./useLayout', () => ({
  useSafeAreaInsets: () => mockInsets,
}));

describe('useSettledSafeAreaInsets', () => {
  beforeEach(() => {
    mockInsets = PORTRAIT_INSETS;
  });

  it('follows the insets while no rotation is held', () => {
    const { result, rerender } = renderHook(() => useSettledSafeAreaInsets());
    expect(result.current).toBe(PORTRAIT_INSETS);

    mockInsets = LANDSCAPE_INSETS;
    rerender();
    expect(result.current).toBe(LANDSCAPE_INSETS);
  });

  it('keeps the insets from before a rotation until it is over', () => {
    const { result, rerender } = renderHook(() => useSettledSafeAreaInsets());
    let release = () => {};
    act(() => {
      release = acquireTransientWindowRotation();
    });

    // The window is landscape, and still reports those insets for some frames
    // after it is portrait again.
    mockInsets = LANDSCAPE_INSETS;
    rerender();
    expect(result.current).toBe(PORTRAIT_INSETS);

    const returnedInsets = { ...PORTRAIT_INSETS };
    mockInsets = returnedInsets;
    rerender();
    expect(result.current).toBe(PORTRAIT_INSETS);

    act(() => release());
    expect(result.current).toBe(returnedInsets);
  });

  it('takes the insets the window ended up with', () => {
    const { result, rerender } = renderHook(() => useSettledSafeAreaInsets());
    let release = () => {};
    act(() => {
      release = acquireTransientWindowRotation();
    });
    // E.g. the navigation mode changed while the page was covered.
    const gestureInsets = { top: 24, right: 0, bottom: 24, left: 0 };
    mockInsets = gestureInsets;
    rerender();
    expect(result.current).toBe(PORTRAIT_INSETS);

    act(() => release());
    expect(result.current).toBe(gestureInsets);
  });

  it('starts from the current insets when mounted during a rotation', () => {
    let release = () => {};
    act(() => {
      release = acquireTransientWindowRotation();
    });
    mockInsets = LANDSCAPE_INSETS;
    const { result } = renderHook(() => useSettledSafeAreaInsets());
    expect(result.current).toBe(LANDSCAPE_INSETS);
    act(() => release());
  });
});
