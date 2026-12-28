/** @jest-environment jsdom */
import type { ReactNode, Ref } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import { useIsPerpTabInFront } from '../../PerpTabLayout/perpTabLayoutState';

import { FooterTickerMarquee } from './FooterTickerMarquee.web';

jest.mock('@onekeyhq/components', () => ({
  XStack: ({
    children,
    ref,
    testID,
    onMouseEnter,
    onMouseLeave,
  }: {
    children?: ReactNode;
    ref?: Ref<HTMLDivElement>;
    testID?: string;
    onMouseEnter?: () => void;
    onMouseLeave?: () => void;
  }) => (
    <div
      ref={ref}
      data-testid={testID}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {children}
    </div>
  ),
}));
jest.mock('./FooterTickerItem.web', () => ({ FooterTickerItem: () => null }));
jest.mock('../../PerpTabLayout/perpTabLayoutState', () => ({
  useIsPerpTabInFront: jest.fn(),
}));

const isTabInFront = jest.mocked(useIsPerpTabInFront);

it('runs frames only for overflowing, visible, unpaused content', () => {
  jest.useFakeTimers();
  const width = jest
    .spyOn(Element.prototype, 'clientWidth', 'get')
    .mockReturnValue(500);
  jest.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(400);
  let resize: () => void;
  globalThis.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) {
      resize = () => callback([], this);
    }

    observe() {}

    unobserve() {}

    disconnect() {}
  };
  const showTab = (inFront: boolean) => {
    isTabInFront.mockReturnValue(inFront);
    // A new array gets past the memo.
    return <FooterTickerMarquee items={[]} onItemPress={jest.fn()} />;
  };
  const frames: Pick<Window, 'requestAnimationFrame'> = globalThis;
  const requestFrame = jest.spyOn(frames, 'requestAnimationFrame');
  const countFrames = () => {
    requestFrame.mockClear();
    act(() => jest.advanceTimersByTime(100));
    return requestFrame.mock.calls.length;
  };
  const view = render(showTab(true));
  expect(countFrames()).toBe(0);
  width.mockReturnValue(200);
  act(() => resize());
  expect(countFrames()).toBeGreaterThan(0);
  const track = view.getByTestId('perp-footer-ticker-track');
  fireEvent.mouseEnter(track);
  expect(countFrames()).toBe(0);
  fireEvent.mouseLeave(track);
  expect(countFrames()).toBeGreaterThan(0);
  view.rerender(showTab(false));
  expect(countFrames()).toBe(0);
  view.rerender(showTab(true));
  expect(countFrames()).toBeGreaterThan(0);
  width.mockReturnValue(500);
  act(() => resize());
  expect(countFrames()).toBe(0);
  expect(track.style.transform).toBe('translate3d(0, 0, 0)');
  view.unmount();
  jest.restoreAllMocks();
  jest.useRealTimers();
});
