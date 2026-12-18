/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useTabSceneWindows } from './useTabSceneWindows';

let mockWindow = { width: 756, height: 1158 };

jest.mock('react-native', () => ({
  useWindowDimensions: () => mockWindow,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeIOSPad: true },
}));

const PORTRAIT = { width: 756, height: 1158 };
const LANDSCAPE = { width: 1158, height: 756 };
const ROUTE_KEYS = ['home', 'market', 'swap'];

function renderTabs(initialKey = 'swap') {
  let focusedKey = initialKey;
  const hook = renderHook(() =>
    useTabSceneWindows({ routeKeys: ROUTE_KEYS, focusedKey }),
  );
  return {
    windows: () =>
      ROUTE_KEYS.map((key) => hook.result.current.getSceneWindow(key)),
    resize: (window: typeof PORTRAIT) => {
      mockWindow = window;
      hook.rerender();
    },
    focus: (key: string) => {
      focusedKey = key;
      hook.rerender();
    },
  };
}

describe('useTabSceneWindows', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    platformEnv.isNativeIOSPad = true;
    mockWindow = PORTRAIT;
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('resizes the tab in front first and the others one by one after it', () => {
    const tabs = renderTabs();
    expect(tabs.windows()).toEqual([PORTRAIT, PORTRAIT, PORTRAIT]);

    tabs.resize(LANDSCAPE);
    expect(tabs.windows()).toEqual([PORTRAIT, PORTRAIT, LANDSCAPE]);

    act(() => jest.advanceTimersToNextTimer());
    expect(tabs.windows()).toEqual([LANDSCAPE, PORTRAIT, LANDSCAPE]);

    act(() => jest.advanceTimersToNextTimer());
    expect(tabs.windows()).toEqual([LANDSCAPE, LANDSCAPE, LANDSCAPE]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('resizes a tab at once when it comes to the front', () => {
    const tabs = renderTabs();
    tabs.resize(LANDSCAPE);

    tabs.focus('market');

    expect(tabs.windows()).toEqual([PORTRAIT, LANDSCAPE, LANDSCAPE]);
  });

  it('leaves the other tabs alone when the window turns back', () => {
    const tabs = renderTabs();
    tabs.resize(LANDSCAPE);
    tabs.resize(PORTRAIT);

    expect(tabs.windows()).toEqual([PORTRAIT, PORTRAIT, PORTRAIT]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('starts waiting again while the window keeps changing', () => {
    const tabs = renderTabs();
    const between = { width: 900, height: 756 };
    tabs.resize(between);
    act(() => jest.advanceTimersByTime(300));
    tabs.resize(LANDSCAPE);
    act(() => jest.advanceTimersByTime(300));

    expect(tabs.windows()).toEqual([PORTRAIT, PORTRAIT, LANDSCAPE]);
  });

  it('gives no window of their own to the tabs of other devices', () => {
    platformEnv.isNativeIOSPad = false;
    const tabs = renderTabs();
    tabs.resize(LANDSCAPE);

    expect(tabs.windows()).toEqual([undefined, undefined, undefined]);
    expect(jest.getTimerCount()).toBe(0);
  });
});
