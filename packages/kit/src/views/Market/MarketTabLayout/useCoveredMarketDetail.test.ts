/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { marketCoveredDetailStore } from './marketTabLayoutState';
import { useCoveredMarketDetail } from './useCoveredMarketDetail';

type IParams = Parameters<typeof useCoveredMarketDetail>[0];

const setOptions = jest.fn();
const navigation = { setOptions } as unknown as IParams['navigation'];

const beside: IParams = {
  detailKey: 'detail',
  topKey: 'detail',
  navigation,
};
const below: IParams = { ...beside, topKey: 'banner' };

function setup(initialProps = beside) {
  return renderHook((props: IParams) => useCoveredMarketDetail(props), {
    initialProps,
  });
}

function openBanner() {
  const hook = setup();
  act(() => hook.result.current.coverDetail());
  hook.rerender(below);
  return hook;
}

beforeEach(() => {
  jest.useFakeTimers();
  setOptions.mockClear();
  marketCoveredDetailStore.set(undefined);
});
afterEach(() => jest.useRealTimers());

describe('useCoveredMarketDetail', () => {
  it('marks the detail before the page above it opens', () => {
    const { result } = setup();
    expect(result.current.isCovered).toBe(false);
    act(() => result.current.coverDetail());
    expect(marketCoveredDetailStore.get()).toBe('detail');
  });

  it('keeps the mark for as long as the detail is covered', () => {
    const { result, rerender } = openBanner();
    expect(result.current.isCovered).toBe(true);
    rerender({ ...below, topKey: 'detail-from-banner' });
    act(() => jest.runAllTimers());
    expect(marketCoveredDetailStore.get()).toBe('detail');
  });

  it('shows the page above even if it never reports itself ready', () => {
    openBanner();
    expect(setOptions).not.toHaveBeenCalled();
    act(() => jest.runAllTimers());
    expect(setOptions).toHaveBeenCalledWith({ contentReady: true });
  });

  it('shows the two columns again once they had time to lay out', () => {
    const { result, rerender } = openBanner();
    act(() => jest.runAllTimers());
    setOptions.mockClear();
    rerender(beside);
    expect(result.current.isCovered).toBe(false);
    // Still holding the page that was above.
    expect(marketCoveredDetailStore.get()).toBe('detail');
    expect(setOptions).not.toHaveBeenCalled();
    act(() => jest.runAllTimers());
    expect(marketCoveredDetailStore.get()).toBeUndefined();
    // Makes the navigator read the screen options again.
    expect(setOptions).toHaveBeenCalledWith({});
  });

  it('drops the mark when the window turns to one column', () => {
    const { rerender } = openBanner();
    rerender({ ...below, detailKey: undefined });
    expect(marketCoveredDetailStore.get()).toBeUndefined();
    expect(setOptions).toHaveBeenCalledWith({});
  });

  it('leaves the screens alone while nothing covers the detail', () => {
    const { rerender } = setup();
    rerender({ ...beside, detailKey: undefined, topKey: 'home' });
    act(() => jest.runAllTimers());
    expect(setOptions).not.toHaveBeenCalled();
  });
});
