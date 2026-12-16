/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { ESpotlightTour } from '@onekeyhq/shared/src/spotlight';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorageKeys';

import { forgetIntroExpandedForTest, useIntroRuns } from './introParts.web';

const mockSpotlight = {
  isFirstVisit: true,
  tourVisited: jest.fn(),
};

// The spotlight module loads the background API and, through it, wagmi's ESM
// build, which jest does not transform.
jest.mock('@onekeyhq/kit/src/components/Spotlight', () => ({
  useSpotlight: () => mockSpotlight,
}));

const mockSyncStore = new Map<string, boolean>();
const mockGetBoolean = jest.fn((key: string) => mockSyncStore.get(key));

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    syncStorage: {
      getBoolean: (key: string) => mockGetBoolean(key),
      set: (key: string, value: boolean) => {
        mockSyncStore.set(key, value);
      },
    },
  },
}));

const TOUR = ESpotlightTour.swapTwapIntroDemo;
const EXPANDED_KEY = EAppSyncStorageKeys.onekey_swap_pre_quote_intro_expanded;

describe('useIntroRuns', () => {
  beforeEach(() => {
    mockSpotlight.isFirstVisit = true;
    mockSpotlight.tourVisited = jest.fn();
    mockSyncStore.clear();
    mockGetBoolean.mockClear();
    forgetIntroExpandedForTest();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('plays the first run by itself the first time, and marks the demo seen', () => {
    const { result } = renderHook(() => useIntroRuns(TOUR));

    expect(result.current.autoPlay).toBe(true);
    expect(result.current.playing).toBe(true);
    expect(mockSpotlight.tourVisited).toHaveBeenCalledTimes(1);
  });

  it('opens on the last moment once the demo has played, as after a reload', () => {
    mockSpotlight.isFirstVisit = false;
    const { result } = renderHook(() => useIntroRuns(TOUR));

    expect(result.current.autoPlay).toBe(false);
    expect(result.current.playing).toBe(false);
    expect(mockSpotlight.tourVisited).not.toHaveBeenCalled();
  });

  it('keeps the first run going once the demo is marked seen', () => {
    const { result, rerender } = renderHook(() => useIntroRuns(TOUR));
    mockSpotlight.isFirstVisit = false;
    rerender();

    expect(result.current.autoPlay).toBe(true);
    expect(result.current.playing).toBe(true);
  });

  it('still plays on replay after opening on the last moment', () => {
    mockSpotlight.isFirstVisit = false;
    const { result } = renderHook(() => useIntroRuns(TOUR));

    act(() => result.current.playAgain());
    expect(result.current.playing).toBe(true);

    act(() => result.current.onRunEnd(result.current.replay));
    expect(result.current.playing).toBe(false);
  });

  it('starts collapsed when the card was never expanded', () => {
    const { result } = renderHook(() => useIntroRuns(TOUR));

    expect(result.current.collapsed).toBe(true);
  });

  it('opens expanded when the card was left expanded, as after a reload', () => {
    mockSyncStore.set(EXPANDED_KEY, true);
    const { result } = renderHook(() => useIntroRuns(TOUR));

    expect(result.current.collapsed).toBe(false);
  });

  it('remembers a toggle on both cards and across a page switch', () => {
    const swap = renderHook(() =>
      useIntroRuns(ESpotlightTour.swapProviderIntroDemo),
    );
    const twap = renderHook(() => useIntroRuns(TOUR));

    act(() => swap.result.current.toggleCollapsed());
    expect(swap.result.current.collapsed).toBe(false);
    expect(twap.result.current.collapsed).toBe(false);
    expect(mockSyncStore.get(EXPANDED_KEY)).toBe(true);

    // The page switch: the card goes away, and another one comes.
    swap.unmount();
    twap.unmount();
    const next = renderHook(() => useIntroRuns(TOUR));
    expect(next.result.current.collapsed).toBe(false);

    act(() => next.result.current.toggleCollapsed());
    expect(next.result.current.collapsed).toBe(true);
    expect(mockSyncStore.get(EXPANDED_KEY)).toBe(false);
  });

  it('lets go of the step when the card collapses, without a replay', () => {
    jest.useFakeTimers();
    mockSyncStore.set(EXPANDED_KEY, true);
    const { result } = renderHook(() => useIntroRuns(TOUR));

    // The pointer rests on a step while the first run plays.
    act(() => result.current.setHoveredStep(1));
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(result.current.settledStep).toBe(1);

    // Collapsed from the keyboard with the pointer still on the step. The
    // cells stop answering the pointer, so moving away sends no leave.
    act(() => result.current.toggleCollapsed());
    act(() => {
      jest.advanceTimersByTime(100);
    });

    // Expanded again with the pointer elsewhere: no step holds the demo.
    act(() => result.current.toggleCollapsed());
    expect(result.current.collapsed).toBe(false);
    expect(result.current.hoveredStep).toBeUndefined();
    expect(result.current.settledStep).toBeUndefined();
    // Collapsed, the demo went on from where it was rather than replaying.
    expect(result.current.replay).toBe(0);
    expect(result.current.playing).toBe(true);
  });

  it('always shows the whole card when it is not collapsible', () => {
    jest.useFakeTimers();
    mockSyncStore.set(EXPANDED_KEY, false);
    const { result } = renderHook(() =>
      useIntroRuns(ESpotlightTour.swapProviderIntroDemo, {
        collapsible: false,
      }),
    );
    expect(result.current.collapsed).toBe(false);

    // Its cells answer the pointer, whatever the TWAP card was left as.
    act(() => result.current.setHoveredStep(1));
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(result.current.settledStep).toBe(1);
  });

  it('reads the storage once, since desktop reads it over blocking IPC', () => {
    renderHook(() => useIntroRuns(TOUR)).unmount();
    renderHook(() => useIntroRuns(TOUR));

    expect(mockGetBoolean).toHaveBeenCalledTimes(1);
  });
});
