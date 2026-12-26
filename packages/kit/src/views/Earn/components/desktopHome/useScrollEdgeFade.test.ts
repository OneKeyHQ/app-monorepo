/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useScrollEdgeFade } from './useScrollEdgeFade';

const originalIsNative = platformEnv.isNative;
afterEach(() => {
  platformEnv.isNative = originalIsNative;
});

const setUp = (axis: 'horizontal' | 'vertical') => {
  const { result } = renderHook(() => useScrollEdgeFade(axis));
  const isHorizontal = axis === 'horizontal';
  const measure = (size: number, contentSize: number) =>
    act(() => {
      const { onLayout, onContentSizeChange } = result.current.scrollProps;
      onLayout?.({
        nativeEvent: {
          layout: isHorizontal
            ? { width: size, height: 1 }
            : { width: 1, height: size },
        },
      } as never);
      onContentSizeChange?.(
        isHorizontal ? contentSize : 1,
        isHorizontal ? 1 : contentSize,
      );
    });
  const scrollTo = (offset: number) =>
    act(() => {
      result.current.scrollProps.onScroll?.({
        nativeEvent: {
          contentOffset: isHorizontal
            ? { x: offset, y: 0 }
            : { x: 0, y: offset },
        },
      } as never);
    });
  // Which ends of the mask let the page through
  const faded = () => {
    const mask = result.current.fadeStyle?.maskImage ?? '';
    return {
      start: /to \w+, transparent/.test(mask),
      end: mask.endsWith(', transparent)'),
    };
  };
  return { result, measure, scrollTo, faded };
};

it.each(['vertical', 'horizontal'] as const)(
  'fades only an edge with content past it (%s)',
  (axis) => {
    const { measure, scrollTo, faded } = setUp(axis);
    measure(600, 1000);
    expect(faded()).toEqual({ start: false, end: true });
    scrollTo(200);
    expect(faded()).toEqual({ start: true, end: true });
    // At the end the last row shows whole
    scrollTo(400);
    expect(faded()).toEqual({ start: true, end: false });
  },
);

it('leaves a list that fits as it is', () => {
  const { measure, faded } = setUp('vertical');
  measure(600, 600);
  expect(faded()).toEqual({ start: false, end: false });
});

it('has no mask in the apps', () => {
  platformEnv.isNative = true;
  const { result, measure } = setUp('vertical');
  measure(600, 1000);
  expect(result.current.fadeStyle).toBeUndefined();
});
