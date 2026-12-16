/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { usePerpPagerTabLayouts } from './PerpPagerTabIndicator';

import type { LayoutChangeEvent } from 'react-native';

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'Animated.View' },
  Extrapolation: { CLAMP: 'clamp' },
  interpolate: jest.fn(),
  useAnimatedStyle: jest.fn(() => ({})),
}));
jest.mock('@onekeyhq/components', () => ({
  useTheme: () => ({ borderActive: { val: '#000' } }),
}));

const layoutEvent = (x: number, width: number) =>
  ({
    nativeEvent: { layout: { x, y: 0, width, height: 20 } },
  }) as LayoutChangeEvent;

describe('usePerpPagerTabLayouts', () => {
  it('reports layouts only once every tab has been measured', () => {
    const { result } = renderHook(() => usePerpPagerTabLayouts(3));
    expect(result.current.layouts).toBeUndefined();

    act(() => {
      result.current.getOnLayout(0)(layoutEvent(16, 60));
      result.current.getOnLayout(2)(layoutEvent(200, 70));
    });
    expect(result.current.layouts).toBeUndefined();

    act(() => {
      result.current.getOnLayout(1)(layoutEvent(96, 80));
    });
    expect(result.current.layouts).toEqual([
      { x: 16, width: 60 },
      { x: 96, width: 80 },
      { x: 200, width: 70 },
    ]);
  });

  it('follows a tab whose label width changes and keeps stable handlers', () => {
    const { result } = renderHook(() => usePerpPagerTabLayouts(2));
    const firstHandler = result.current.getOnLayout(0);
    act(() => {
      firstHandler(layoutEvent(16, 60));
      result.current.getOnLayout(1)(layoutEvent(96, 80));
    });
    const measured = result.current.layouts;

    // Same frame again: no new array, so the indicator style is not rebuilt.
    act(() => {
      firstHandler(layoutEvent(16, 60));
    });
    expect(result.current.layouts).toBe(measured);

    // A count such as "Positions (3)" widens the label.
    act(() => {
      firstHandler(layoutEvent(16, 92));
    });
    expect(result.current.layouts?.[0]).toEqual({ x: 16, width: 92 });
    expect(result.current.getOnLayout(0)).toBe(firstHandler);
  });
});
