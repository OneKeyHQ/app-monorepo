import { act, renderHook } from '@testing-library/react-native';

import { useFundingCountdown } from './useFundingCountdown';

describe('useFundingCountdown', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-11T10:59:50Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('stops ticking while disabled and catches up when enabled again', () => {
    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useFundingCountdown(undefined, { enabled }),
      { initialProps: { enabled: true } },
    );
    expect(result.current).toBe('00:10');

    rerender({ enabled: false });
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(result.current).toBe('00:10');

    rerender({ enabled: true });
    expect(result.current).toBe('00:07');
  });
});
