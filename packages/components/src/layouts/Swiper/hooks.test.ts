/**
 * @jest-environment jsdom
 */

import { act, renderHook } from '@testing-library/react';

import { useScrollEvent } from './hooks';

import type { ISwiperProps } from './type';

type IViewableInfo = Parameters<
  NonNullable<ISwiperProps<unknown>['onViewableItemsChanged']>
>[0];

function renderScrollEvent(initialIndex = 0) {
  const onChangeIndex = jest.fn();
  const hook = renderHook(() =>
    useScrollEvent({
      initialIndex,
      autoplay: false,
      autoplayDelayMs: 3000,
      autoplayLoop: false,
      autoplayLoopKeepAnimation: false,
      dataLength: 11,
      onChangeIndex,
    }),
  );
  const reportViewable = (index: number) => {
    act(() => {
      hook.result.current.onViewableItemsChanged?.({
        viewableItems: [{ index, isViewable: true }],
        changed: [],
      } as unknown as IViewableInfo);
    });
  };
  const scrollTo = (index: number) => {
    act(() => {
      hook.result.current.scrollToIndex({ index, animated: true });
    });
  };
  return { hook, reportViewable, scrollTo };
}

describe('Swiper useScrollEvent', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('ignores a late report for the page an animated scroll is leaving', () => {
    const { hook, reportViewable, scrollTo } = renderScrollEvent();

    scrollTo(1);
    scrollTo(2);
    // Page 1 became viewable during the first animation; its report lands
    // after the second tap already targeted page 2.
    reportViewable(1);
    expect(hook.result.current.currentIndex).toBe(2);

    reportViewable(2);
    expect(hook.result.current.currentIndex).toBe(2);
  });

  it('follows viewability again once the target page is reported', () => {
    const { hook, reportViewable, scrollTo } = renderScrollEvent();

    scrollTo(3);
    reportViewable(3);
    reportViewable(4);
    expect(hook.result.current.currentIndex).toBe(4);
  });

  it('stops waiting for the target when no report arrives', () => {
    const { hook, reportViewable, scrollTo } = renderScrollEvent(2);

    scrollTo(3);
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    reportViewable(2);
    expect(hook.result.current.currentIndex).toBe(2);
  });

  it('lets a touch drag take over from a pending scroll', () => {
    const { hook, reportViewable, scrollTo } = renderScrollEvent();

    scrollTo(5);
    act(() => {
      hook.result.current.onScrollBeginDrag();
    });
    reportViewable(4);
    expect(hook.result.current.currentIndex).toBe(4);
  });
});
