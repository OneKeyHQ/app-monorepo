/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorageKeys';

import {
  REPEAT_AFTER_MS,
  forgetIntroExpandedForTest,
  useIntroRuns,
} from './introParts.web';

// Where the user is: on the Swap page or another one, and under a dialog or
// not.
let mockInFront = true;
let mockTabListener: ((isFocus: boolean) => void) | undefined;

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockInFront,
}));
jest.mock('@onekeyhq/kit/src/hooks/useListenTabFocusState', () => ({
  __esModule: true,
  default: (_tab: string, listener: (isFocus: boolean) => void) => {
    mockTabListener = listener;
  },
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

const EXPANDED_KEY = EAppSyncStorageKeys.onekey_swap_pre_quote_intro_expanded;

const renderRuns = (
  initialProps: Parameters<typeof useIntroRuns>[0] = { autoPlay: true },
) => renderHook((props) => useIntroRuns(props), { initialProps });
type IRuns = ReturnType<typeof renderRuns>['result'];

const endRun = (result: IRuns) =>
  act(() => result.current.onRunEnd(result.current.replay));
const wait = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

describe('useIntroRuns', () => {
  let hasFocus: jest.SpyInstance<boolean, []>;
  // jest-setup stubs it, and these tests need the page's events.
  const stubbedAddEventListener = globalThis.addEventListener;

  beforeEach(() => {
    jest.useFakeTimers();
    // Uncovers the real one.
    Reflect.deleteProperty(globalThis, 'addEventListener');
    mockInFront = true;
    mockTabListener = undefined;
    hasFocus = jest.spyOn(document, 'hasFocus').mockReturnValue(true);
    mockSyncStore.clear();
    mockGetBoolean.mockClear();
    forgetIntroExpandedForTest();
  });

  afterEach(() => {
    hasFocus.mockRestore();
    globalThis.addEventListener = stubbedAddEventListener;
    jest.useRealTimers();
  });

  it('plays as the card opens', () => {
    const { result } = renderRuns();

    expect(result.current.autoPlay).toBe(true);
    expect(result.current.playing).toBe(true);
  });

  it('opens on the last moment after a quote, and plays once left alone', () => {
    const { result } = renderRuns({ autoPlay: false });
    expect(result.current.playing).toBe(false);

    wait(REPEAT_AFTER_MS - 1);
    expect(result.current.playing).toBe(false);
    wait(1);
    expect(result.current.playing).toBe(true);
  });

  it('plays again each time the page is left alone for a while', () => {
    const { result } = renderRuns();

    // The wait starts where a run ends, however long the run takes.
    wait(REPEAT_AFTER_MS * 2);
    expect(result.current.replay).toBe(0);
    endRun(result);
    wait(REPEAT_AFTER_MS);
    expect(result.current.replay).toBe(1);
    endRun(result);
    wait(REPEAT_AFTER_MS);
    expect(result.current.replay).toBe(2);
  });

  it('starts the wait over while the user is busy on the page', () => {
    const { result } = renderRuns({ autoPlay: false });

    ['pointerdown', 'keydown'].forEach((name) => {
      wait(REPEAT_AFTER_MS - 1);
      act(() => {
        document.body.dispatchEvent(new Event(name, { bubbles: true }));
      });
    });
    wait(REPEAT_AFTER_MS - 1);
    expect(result.current.playing).toBe(false);
    wait(1);
    expect(result.current.playing).toBe(true);
  });

  it('waits only while the window has the focus', () => {
    const { result } = renderRuns({ autoPlay: false });

    hasFocus.mockReturnValue(false);
    act(() => {
      globalThis.dispatchEvent(new Event('blur'));
    });
    wait(REPEAT_AFTER_MS * 2);
    expect(result.current.playing).toBe(false);

    hasFocus.mockReturnValue(true);
    act(() => {
      globalThis.dispatchEvent(new Event('focus'));
    });
    wait(REPEAT_AFTER_MS);
    expect(result.current.playing).toBe(true);
  });

  it('does not start under a dialog, or while the pointer holds the demo', () => {
    mockSyncStore.set(EXPANDED_KEY, true);
    const { result, rerender } = renderRuns({ autoPlay: false });

    mockInFront = false;
    rerender({ autoPlay: false });
    wait(REPEAT_AFTER_MS * 2);
    expect(result.current.playing).toBe(false);

    mockInFront = true;
    rerender({ autoPlay: false, held: true });
    wait(REPEAT_AFTER_MS * 2);
    expect(result.current.playing).toBe(false);

    rerender({ autoPlay: false });
    act(() => result.current.setHoveredStep(1));
    wait(REPEAT_AFTER_MS * 2);
    expect(result.current.playing).toBe(false);

    act(() => result.current.setHoveredStep(undefined));
    wait(REPEAT_AFTER_MS);
    expect(result.current.playing).toBe(true);
  });

  it('plays at once when the user comes back from another page', () => {
    const { result } = renderRuns();
    endRun(result);

    // A dialog opening and closing is a change of route on the same page.
    act(() => mockTabListener?.(true));
    expect(result.current.playing).toBe(false);

    act(() => mockTabListener?.(false));
    expect(result.current.playing).toBe(false);
    act(() => mockTabListener?.(true));
    expect(result.current.playing).toBe(true);
  });

  it('plays at once on replay', () => {
    const { result } = renderRuns({ autoPlay: false });

    act(() => result.current.playAgain());
    expect(result.current.playing).toBe(true);
    endRun(result);
    expect(result.current.playing).toBe(false);
  });

  it('starts collapsed when the card was never expanded', () => {
    const { result } = renderRuns();

    expect(result.current.collapsed).toBe(true);
  });

  it('opens expanded when the card was left expanded, as after a reload', () => {
    mockSyncStore.set(EXPANDED_KEY, true);
    const { result } = renderRuns();

    expect(result.current.collapsed).toBe(false);
  });

  it('remembers a toggle on both cards and across a page switch', () => {
    const swap = renderRuns();
    const twap = renderRuns();

    act(() => swap.result.current.toggleCollapsed());
    expect(swap.result.current.collapsed).toBe(false);
    expect(twap.result.current.collapsed).toBe(false);
    expect(mockSyncStore.get(EXPANDED_KEY)).toBe(true);

    // The page switch: the card goes away, and another one comes.
    swap.unmount();
    twap.unmount();
    const next = renderRuns();
    expect(next.result.current.collapsed).toBe(false);

    act(() => next.result.current.toggleCollapsed());
    expect(next.result.current.collapsed).toBe(true);
    expect(mockSyncStore.get(EXPANDED_KEY)).toBe(false);
  });

  it('lets go of the step when the card collapses, without a replay', () => {
    mockSyncStore.set(EXPANDED_KEY, true);
    const { result } = renderRuns();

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
    mockSyncStore.set(EXPANDED_KEY, false);
    const { result } = renderRuns({ autoPlay: true, collapsible: false });
    expect(result.current.collapsed).toBe(false);

    // Its cells answer the pointer, whatever the TWAP card was left as.
    act(() => result.current.setHoveredStep(1));
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(result.current.settledStep).toBe(1);
  });

  it('reads the storage once, since desktop reads it over blocking IPC', () => {
    renderRuns().unmount();
    renderRuns();

    expect(mockGetBoolean).toHaveBeenCalledTimes(1);
  });
});
