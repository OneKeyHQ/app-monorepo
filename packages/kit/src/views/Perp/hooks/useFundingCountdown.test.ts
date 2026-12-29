/** @jest-environment jsdom */
import { createElement } from 'react';

import { act, renderHook } from '@testing-library/react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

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

  it('uses the supplied settlement until it passes, then the next UTC hour', () => {
    const settlement = Date.now() + 3000;
    const { result } = renderHook(() => useFundingCountdown(settlement));
    expect(result.current).toBe('00:03');
    act(() => jest.advanceTimersByTime(3000));
    expect(result.current).toBe('00:07');
    act(() => jest.advanceTimersByTime(7000));
    expect(result.current).toBe('60:00');
  });

  it('catches up before the resumed countdown is painted', () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    const Countdown = ({ enabled }: { enabled: boolean }) =>
      useFundingCountdown(undefined, { enabled });
    act(() => root.render(createElement(Countdown, { enabled: true })));
    act(() => root.render(createElement(Countdown, { enabled: false })));
    jest.advanceTimersByTime(3000);

    // Outside act, only what React commits before the paint has run.
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = env.IS_REACT_ACT_ENVIRONMENT;
    try {
      env.IS_REACT_ACT_ENVIRONMENT = false;
      flushSync(() => root.render(createElement(Countdown, { enabled: true })));
      expect(container.textContent).toBe('00:07');
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = previous;
      act(() => root.unmount());
    }
  });
});
