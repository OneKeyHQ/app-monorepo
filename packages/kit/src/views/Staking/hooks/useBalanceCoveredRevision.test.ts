/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react-native';

import { useBalanceCoveredRevision } from './useBalanceCoveredRevision';

// OK-70234: a top-up lands while the amount stays as typed
it('goes up only as the balance comes to cover the amount', () => {
  const { result, rerender } = renderHook(useBalanceCoveredRevision, {
    initialProps: false,
  });
  const revisions = [true, true, false, false, true, false].map((isShort) => {
    rerender(isShort);
    return result.current;
  });
  expect(revisions).toEqual([0, 0, 1, 1, 1, 2]);
});
