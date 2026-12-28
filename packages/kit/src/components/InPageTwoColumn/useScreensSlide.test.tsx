/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import { I18nManager } from 'react-native';

import { useScreensSlide } from './useScreensSlide';

import type { SharedValue } from 'react-native-reanimated';

type IFrame = { timeSincePreviousFrame: number | null };

let mockReducedMotion = false;
let mockFrame: (frame: IFrame) => void = () => undefined;
let mockIsRunning = false;
// The list's width on screen. Null until the view is there.
let mockListOnScreen: { width: number } | null = null;

jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  I18nManager: { isRTL: false },
}));
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  const setActive = (isActive: boolean) => {
    mockIsRunning = isActive;
  };
  return {
    Easing: { bezierFn: () => (progress: number) => progress },
    measure: () => mockListOnScreen,
    runOnJS: (callback: (...args: unknown[]) => void) => callback,
    useAnimatedRef: () => ({ current: null }),
    // Read at any time, as the UI thread does.
    useAnimatedStyle: (style: () => unknown) => style,
    useFrameCallback: (callback: (frame: IFrame) => void) => {
      mockFrame = callback;
      return { setActive };
    },
    useReducedMotion: () => mockReducedMotion,
    useSharedValue: (initial: unknown) => {
      const ref = useRef<{ value: unknown } | undefined>(undefined);
      if (!ref.current) ref.current = { value: initial };
      return ref.current;
    },
  };
});

const WINDOW_WIDTH = 1200;
const COLUMN_WIDTH = 600;

// How far the list page on the left has moved off the window.
const mockLeft = { value: 0 } as SharedValue<number>;

type IProps = Parameters<typeof useScreensSlide>[0];

const landscapeHome: IProps = {
  pageKey: undefined,
  isTwoColumn: true,
  columnWidth: 0,
  windowWidth: WINDOW_WIDTH,
  left: mockLeft,
};
const landscapeDetail: IProps = {
  ...landscapeHome,
  pageKey: 'detail',
  columnWidth: COLUMN_WIDTH,
};
const landscapeTopic: IProps = { ...landscapeHome, pageKey: 'topic' };
const portraitHome: IProps = {
  pageKey: undefined,
  isTwoColumn: false,
  columnWidth: 0,
  windowWidth: 800,
  left: mockLeft,
};
const portraitDetail: IProps = { ...portraitHome, pageKey: 'detail' };

function setup(initialProps: IProps) {
  const hook = renderHook(useScreensSlide, { initialProps });
  const runFrame = () =>
    act(() => {
      if (mockIsRunning) mockFrame({ timeSincePreviousFrame: 16 });
    });
  const read = (style: unknown) =>
    (style as () => Record<string, unknown>)() as {
      width: number;
      transform: { translateX: number }[];
    };
  return {
    ...hook,
    runFrame,
    runToEnd: () => {
      for (let i = 0; i < 100; i += 1) runFrame();
    },
    getListWidth: () => read(hook.result.current.listStyle).width,
    getOffset: () =>
      read(hook.result.current.screensStyle).transform[0].translateX,
  };
}

beforeEach(() => {
  mockReducedMotion = false;
  mockIsRunning = false;
  mockListOnScreen = null;
  mockLeft.value = 0;
  I18nManager.isRTL = false;
});

describe('useScreensSlide', () => {
  it('keeps the list full width on the market home', () => {
    const { getListWidth, getOffset } = setup(landscapeHome);
    expect(getListWidth()).toBe(WINDOW_WIDTH);
    expect(getOffset()).toBe(WINDOW_WIDTH);
  });

  it('slides a detail in beside the list, which gives way with it', () => {
    const { rerender, runFrame, runToEnd, getListWidth, getOffset } =
      setup(landscapeHome);
    rerender(landscapeDetail);
    expect(getOffset()).toBe(WINDOW_WIDTH);
    runFrame();
    expect(getOffset()).toBeLessThan(COLUMN_WIDTH);
    expect(getOffset()).toBeGreaterThan(0);
    // The detail's left edge stays on the list's right one.
    expect(COLUMN_WIDTH + getOffset()).toBe(getListWidth());
    runToEnd();
    expect(getOffset()).toBe(0);
    expect(getListWidth()).toBe(COLUMN_WIDTH);
  });

  it('slides a detail in from the left where the columns are mirrored', () => {
    I18nManager.isRTL = true;
    const { rerender, runFrame, runToEnd, getListWidth, getOffset } =
      setup(landscapeHome);
    expect(getOffset()).toBe(-WINDOW_WIDTH);
    rerender(landscapeDetail);
    runFrame();
    expect(COLUMN_WIDTH - getOffset()).toBe(getListWidth());
    runToEnd();
    expect(getOffset()).toBeCloseTo(0);
  });

  it('waits for the screen to catch up instead of jumping ahead', () => {
    const { rerender, runFrame, getListWidth } = setup(landscapeHome);
    mockListOnScreen = { width: WINDOW_WIDTH };
    rerender(landscapeDetail);
    runFrame();
    const firstStep = getListWidth();
    expect(firstStep).toBeLessThan(WINDOW_WIDTH);
    for (let i = 0; i < 10; i += 1) runFrame();
    expect(getListWidth()).toBe(firstStep);
    mockListOnScreen = { width: firstStep };
    runFrame();
    expect(getListWidth()).toBeLessThan(firstStep);
  });

  it('finishes even if the screen never reports the new width', () => {
    const { rerender, runFrame, getListWidth } = setup(landscapeHome);
    mockListOnScreen = { width: WINDOW_WIDTH };
    rerender(landscapeDetail);
    for (let i = 0; i < 400; i += 1) runFrame();
    expect(getListWidth()).toBe(COLUMN_WIDTH);
  });

  it.each([
    { name: 'a page in portrait', from: portraitHome, to: portraitDetail },
    { name: 'a topic page', from: landscapeHome, to: landscapeTopic },
  ])('leaves opening $name to the native stack', ({ from, to }) => {
    const { rerender, getListWidth, getOffset } = setup(from);
    rerender(to);
    expect(getOffset()).toBe(0);
    expect(getListWidth()).toBe(from.windowWidth);
    expect(mockIsRunning).toBe(false);
  });

  it('starts in place with a detail opened from another tab', () => {
    const { getListWidth, getOffset } = setup(landscapeDetail);
    expect(getOffset()).toBe(0);
    expect(getListWidth()).toBe(COLUMN_WIDTH);
  });

  it.each([
    { name: 'the detail', page: landscapeDetail },
    { name: 'a topic page', page: landscapeTopic },
    { name: 'a portrait page', page: portraitDetail },
  ])('slides $name out before it is closed', ({ page }) => {
    const { result, runFrame, runToEnd, getListWidth, getOffset } = setup(page);
    const leave = jest.fn();
    act(() => result.current.closePage(leave));
    runFrame();
    expect(result.current.isClosing).toBe(true);
    expect(getOffset()).toBeGreaterThan(0);
    expect(leave).not.toHaveBeenCalled();
    runToEnd();
    expect(leave).toHaveBeenCalledTimes(1);
    // Off the window wherever the screens are laid out next: closing the
    // detail moves them back over the list before the offset follows.
    expect(getOffset()).toBe(page.windowWidth);
    expect(getListWidth()).toBe(page.windowWidth);
  });

  it('moves off the window with the list page beside the detail', () => {
    const { result, rerender, getListWidth, getOffset } =
      setup(landscapeDetail);
    mockLeft.value = 0.5;
    expect(getOffset()).toBe(WINDOW_WIDTH / 2);
    // The list keeps its place: the page in it moves by itself.
    expect(getListWidth()).toBe(COLUMN_WIDTH);
    mockLeft.value = 1;
    act(() => result.current.hideScreens());
    rerender(landscapeHome);
    expect(getListWidth()).toBe(WINDOW_WIDTH);
    expect(mockIsRunning).toBe(false);
    mockLeft.value = 0;
    expect(getOffset()).toBe(WINDOW_WIDTH);
  });

  it('closes once for a second tap on the back button', () => {
    const { result, runToEnd } = setup(landscapeDetail);
    const leave = jest.fn();
    const leaveAgain = jest.fn();
    act(() => result.current.closePage(leave));
    act(() => result.current.closePage(leaveAgain));
    runToEnd();
    expect(leave).toHaveBeenCalledTimes(1);
    expect(leaveAgain).not.toHaveBeenCalled();
  });

  it('stays open for another page that arrives on the way out', () => {
    const { result, rerender, runFrame, runToEnd, getOffset } =
      setup(landscapeDetail);
    const leave = jest.fn();
    act(() => result.current.closePage(leave));
    runFrame();
    rerender({ ...landscapeDetail, pageKey: 'other' });
    expect(result.current.isClosing).toBe(false);
    runToEnd();
    expect(leave).not.toHaveBeenCalled();
    expect(getOffset()).toBe(0);
  });

  it('comes back for a row tapped on the way out', () => {
    const { result, rerender, runFrame, runToEnd, getOffset } = setup({
      ...landscapeDetail,
      content: { key: 'btc' },
    });
    const leave = jest.fn();
    act(() => result.current.closePage(leave));
    runFrame();
    // The list reuses the detail's screen, so the page stays the same. So does
    // the row, when it is the one being closed.
    rerender({ ...landscapeDetail, content: { key: 'btc' } });
    expect(result.current.isClosing).toBe(false);
    runToEnd();
    expect(leave).not.toHaveBeenCalled();
    expect(getOffset()).toBe(0);
  });

  it('closes at once when the device is turned on the way out', () => {
    const { result, rerender, runFrame } = setup(landscapeDetail);
    const leave = jest.fn();
    act(() => result.current.closePage(leave));
    runFrame();
    rerender(portraitDetail);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('keeps a page in place while the device is turned', () => {
    const { rerender, getListWidth, getOffset } = setup(portraitDetail);
    rerender(landscapeDetail);
    expect(getOffset()).toBe(0);
    expect(getListWidth()).toBe(COLUMN_WIDTH);
    expect(mockIsRunning).toBe(false);
  });

  it('opens and closes at once with reduced motion', () => {
    mockReducedMotion = true;
    const { result, rerender, getOffset } = setup(landscapeHome);
    rerender(landscapeDetail);
    expect(getOffset()).toBe(0);
    const leave = jest.fn();
    act(() => result.current.closePage(leave));
    expect(leave).toHaveBeenCalledTimes(1);
    expect(mockIsRunning).toBe(false);
  });
});
