/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { REPEAT_AFTER_MS, useIntroRuns } from './introParts.web';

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

const renderRuns = (playsFirst = true) =>
  renderHook(() => useIntroRuns(playsFirst));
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
    const { result } = renderRuns(false);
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
    const { result } = renderRuns(false);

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
    const { result } = renderRuns(false);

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
    const { result, rerender } = renderRuns(false);

    mockInFront = false;
    rerender();
    wait(REPEAT_AFTER_MS * 2);
    expect(result.current.playing).toBe(false);

    mockInFront = true;
    rerender();
    act(() => result.current.setHoveredFeature(1));
    wait(REPEAT_AFTER_MS * 2);
    expect(result.current.playing).toBe(false);

    act(() => result.current.setHoveredFeature(undefined));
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
    const { result } = renderRuns(false);

    act(() => result.current.playAgain());
    expect(result.current.playing).toBe(true);
    endRun(result);
    expect(result.current.playing).toBe(false);
  });

  it('starts a run over when the pointer leaves a feature that stopped it', () => {
    const { result } = renderRuns();

    act(() => result.current.setHoveredFeature(1));
    wait(100);
    expect(result.current.settledFeature).toBe(1);
    expect(result.current.replay).toBe(0);

    act(() => result.current.setHoveredFeature(undefined));
    wait(100);
    expect(result.current.settledFeature).toBeUndefined();
    expect(result.current.replay).toBe(1);

    // After a run has ended, the demo goes back to its last moment instead.
    endRun(result);
    act(() => result.current.setHoveredFeature(1));
    wait(100);
    act(() => result.current.setHoveredFeature(undefined));
    wait(100);
    expect(result.current.replay).toBe(1);
  });
});
