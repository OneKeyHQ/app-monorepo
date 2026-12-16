/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { ESpotlightTour } from '@onekeyhq/shared/src/spotlight';

import { useIntroRuns } from './introParts.web';

const mockSpotlight = {
  isFirstVisit: true,
  tourVisited: jest.fn(),
};

// The spotlight module loads the background API and, through it, wagmi's ESM
// build, which jest does not transform.
jest.mock('@onekeyhq/kit/src/components/Spotlight', () => ({
  useSpotlight: () => mockSpotlight,
}));

const TOUR = ESpotlightTour.swapTwapIntroDemo;

describe('useIntroRuns', () => {
  beforeEach(() => {
    mockSpotlight.isFirstVisit = true;
    mockSpotlight.tourVisited = jest.fn();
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

  it('starts collapsed', () => {
    const { result } = renderHook(() => useIntroRuns(TOUR));

    expect(result.current.collapsed).toBe(true);
    act(() => result.current.toggleCollapsed());
    expect(result.current.collapsed).toBe(false);
  });
});
