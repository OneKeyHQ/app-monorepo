import { renderHook } from '@testing-library/react-native';

import { useVisitedTabs } from './useVisitedTabs';

describe('useVisitedTabs', () => {
  it('keeps every tab shown so far and starts with the initial one', () => {
    const { result, rerender } = renderHook(
      ({ tab }: { tab: string }) => useVisitedTabs(tab),
      { initialProps: { tab: 'positions' } },
    );
    expect([...result.current]).toEqual(['positions']);

    rerender({ tab: 'openOrders' });
    rerender({ tab: 'positions' });
    expect([...result.current]).toEqual(['positions', 'openOrders']);
  });

  it('returns the same set while the visited tabs do not change', () => {
    const { result, rerender } = renderHook(
      ({ tab }: { tab: string }) => useVisitedTabs(tab),
      { initialProps: { tab: 'positions' } },
    );
    const first = result.current;
    rerender({ tab: 'positions' });
    expect(result.current).toBe(first);
  });
});
