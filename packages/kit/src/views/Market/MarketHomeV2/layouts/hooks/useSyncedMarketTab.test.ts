/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { useSyncedMarketTab } from './useSyncedMarketTab';

function setup() {
  const pager = {
    getCurrentIndex: jest.fn(),
    getFocusedTab: jest.fn(() => 'Favorites'),
    jumpToTab: jest.fn(),
    setIndex: jest.fn(),
    syncCurrentPage: jest.fn(),
  };
  const tabsRef = { current: pager };
  const view = renderHook(
    ({ target, focused }) => useSyncedMarketTab(target, tabsRef, focused),
    { initialProps: { target: 'Favorites', focused: false } },
  );
  return { ...view, pager };
}

describe('useSyncedMarketTab', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('applies a desktop navigation target immediately without jumping on mount', () => {
    const { pager, result, rerender } = setup();
    expect(pager.jumpToTab).not.toHaveBeenCalled();
    rerender({ target: 'Stocks', focused: false });
    expect(pager.jumpToTab).toHaveBeenCalledWith('Stocks');
    expect(result.current.activeTabName).toBe('Stocks');
  });

  it('resyncs the current page on focus without switching tabs', () => {
    const { pager, rerender } = setup();
    rerender({ target: 'Favorites', focused: true });
    expect(pager.syncCurrentPage).not.toHaveBeenCalled();
    act(() => jest.runOnlyPendingTimers());
    expect(pager.syncCurrentPage).toHaveBeenCalledTimes(1);
    expect(pager.jumpToTab).not.toHaveBeenCalled();
  });

  it('stops retrying a superseded target and accepts the latest page', () => {
    const { pager, result, rerender } = setup();
    rerender({ target: 'Stocks', focused: true });
    act(() => jest.runOnlyPendingTimers());
    rerender({ target: 'Perps', focused: true });
    act(() => jest.runOnlyPendingTimers());
    pager.getFocusedTab.mockReturnValue('Perps');
    act(() => jest.runAllTimers());
    expect(pager.jumpToTab.mock.calls).toEqual([['Stocks'], ['Perps']]);
    expect(pager.syncCurrentPage).toHaveBeenCalledTimes(1);
    expect(result.current.activeTabName).toBe('Perps');
  });

  it('settles on the actual page after the initial jump and six retries', () => {
    const { pager, result, rerender } = setup();
    rerender({ target: 'Stocks', focused: true });
    pager.getFocusedTab.mockReturnValue('Trending');
    act(() => jest.advanceTimersByTime(1000));
    expect(pager.jumpToTab).toHaveBeenCalledTimes(7);
    expect(result.current.activeTabName).toBe('Trending');
  });
});
