/** @jest-environment jsdom */
import type { ReactNode, Ref } from 'react';

import { act, render } from '@testing-library/react';

import { useIsPerpTabInFront } from '../../PerpTabLayout/perpTabLayoutState';

import { FooterTickerMarquee } from './FooterTickerMarquee.web';

jest.mock('@onekeyhq/components', () => ({
  XStack: ({
    children,
    ref,
    testID,
  }: {
    children?: ReactNode;
    ref?: Ref<HTMLDivElement>;
    testID?: string;
  }) => (
    <div ref={ref} data-testid={testID}>
      {children}
    </div>
  ),
}));
jest.mock('./FooterTickerItem.web', () => ({ FooterTickerItem: () => null }));
jest.mock('../../PerpTabLayout/perpTabLayoutState', () => ({
  useIsPerpTabInFront: jest.fn(),
}));

const isTabInFront = jest.mocked(useIsPerpTabInFront);

it('runs its frame loop only while the Perps tab is in front', () => {
  jest.useFakeTimers();
  globalThis.ResizeObserver = class {
    observe() {}

    unobserve() {}

    disconnect() {}
  };
  const showTab = (inFront: boolean) => {
    isTabInFront.mockReturnValue(inFront);
    // A new array gets past the memo.
    return <FooterTickerMarquee items={[]} onItemPress={jest.fn()} />;
  };
  let frames = 0;
  const requestFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (callback) => {
    frames += 1;
    return requestFrame(callback);
  };
  const countFrames = () => {
    frames = 0;
    act(() => jest.advanceTimersByTime(100));
    return frames;
  };
  const view = render(showTab(true));
  expect(countFrames()).toBeGreaterThan(0);
  view.rerender(showTab(false));
  expect(countFrames()).toBe(0);
  view.rerender(showTab(true));
  expect(countFrames()).toBeGreaterThan(0);
  jest.useRealTimers();
});
