/** @jest-environment jsdom */

import { forwardRef } from 'react';
import type { ReactNode } from 'react';

import { act, render, renderHook } from '@testing-library/react';
import { Animated } from 'react-native';

import { SpotlightScrollStateContext } from '@onekeyhq/kit/src/components/Spotlight/SpotlightScrollStateContext';

import {
  STRIP_AUTO_ADVANCE_MS,
  StripDwellFill,
  runStackMoves,
  stackCardMoves,
  useAutoAdvanceTimer,
  useStripAutoAdvancePause,
  useTouchHold,
} from './stripAutoAdvance';

import type { GestureResponderEvent } from 'react-native';

// Animated as it runs: under test react-native-web swaps in one whose
// animations end at once.
jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native-web'),
  Animated: jest.requireActual<object>(
    'react-native-web/dist/cjs/vendor/react-native/Animated/AnimatedImplementation',
  ),
}));
let mockDialogOpen = false;
jest.mock('@onekeyhq/components', () => ({
  useIsDialogOpen: () => mockDialogOpen,
  Stack: forwardRef<HTMLDivElement, { children?: ReactNode; testID?: string }>(
    ({ children, testID }, ref) => (
      <div ref={ref} data-testid={testID}>
        {children}
      </div>
    ),
  ),
}));

type IFakeAnimation = {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  pause: jest.Mock;
  play: jest.Mock;
  cancel: jest.Mock;
  onfinish: (() => void) | null;
};

let animations: IFakeAnimation[] = [];

// jest-setup.js turns window listeners off.
beforeAll(() => {
  delete (globalThis as { addEventListener?: unknown }).addEventListener;
});

beforeEach(() => {
  animations = [];
  (HTMLElement.prototype as { animate?: unknown }).animate = jest.fn(
    (keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
      const animation: IFakeAnimation = {
        keyframes,
        options,
        pause: jest.fn(),
        play: jest.fn(),
        cancel: jest.fn(),
        onfinish: null,
      };
      animations.push(animation);
      return animation;
    },
  );
  jest.spyOn(document, 'hasFocus').mockReturnValue(true);
});

afterEach(() => {
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
  jest.restoreAllMocks();
});

describe('StripDwellFill', () => {
  it('fills over the dwell and moves on when it runs out', () => {
    const onDone = jest.fn();
    render(<StripDwellFill paused={false} onDone={onDone} />);
    expect(animations).toHaveLength(1);
    expect(animations[0].options).toMatchObject({
      duration: STRIP_AUTO_ADVANCE_MS,
      easing: 'linear',
      fill: 'forwards',
    });
    expect(animations[0].keyframes).toEqual([
      { transform: 'scaleX(0)' },
      { transform: 'scaleX(1)' },
    ]);
    expect(STRIP_AUTO_ADVANCE_MS).toBe(6000);
    act(() => animations[0].onfinish?.());
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('holds while paused and carries on from where it stopped', () => {
    const onDone = jest.fn();
    const { rerender } = render(<StripDwellFill paused onDone={onDone} />);
    const [animation] = animations;
    expect(animation.pause).toHaveBeenCalled();

    rerender(<StripDwellFill paused={false} onDone={onDone} />);
    expect(animation.play).toHaveBeenCalled();
    // Resuming plays the same animation; it does not start a new dwell.
    expect(animations).toHaveLength(1);
  });

  it('waits for the pause to end when the dwell runs out as it lands', () => {
    const onDone = jest.fn();
    const { rerender } = render(
      <StripDwellFill paused={false} onDone={onDone} />,
    );
    rerender(<StripDwellFill paused onDone={onDone} />);
    act(() => animations[0].onfinish?.());
    expect(onDone).not.toHaveBeenCalled();

    rerender(<StripDwellFill paused={false} onDone={onDone} />);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('stops its animation when it unmounts', () => {
    const { unmount } = render(
      <StripDwellFill paused={false} onDone={jest.fn()} />,
    );
    const [animation] = animations;
    unmount();
    expect(animation.cancel).toHaveBeenCalled();
    expect(animation.onfinish).toBeNull();
  });

  it('does nothing where the page cannot animate', () => {
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
    const onDone = jest.fn();
    render(<StripDwellFill paused={false} onDone={onDone} />);
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('useStripAutoAdvancePause', () => {
  let observerCallback: IntersectionObserverCallback | undefined;
  beforeEach(() => {
    observerCallback = undefined;
    (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver =
      class {
        constructor(callback: IntersectionObserverCallback) {
          observerCallback = callback;
        }

        observe() {}

        disconnect() {}
      };
  });
  afterEach(() => {
    delete (globalThis as { IntersectionObserver?: unknown })
      .IntersectionObserver;
  });

  let paused = false;
  function Strip() {
    const pause = useStripAutoAdvancePause();
    paused = pause.paused;
    return (
      <div ref={pause.ref} data-testid="strip">
        <button type="button">inside</button>
      </div>
    );
  }
  const pointer = (
    type: string,
    pointerType: string,
    pointerId = 1,
    buttons = 1,
  ) => {
    const event = new Event(type);
    Object.entries({
      pointerType,
      pointerId,
      buttons,
      isPrimary: pointerId === 1,
    }).forEach(([key, value]) => Object.defineProperty(event, key, { value }));
    return event;
  };

  it('holds under a mouse pointer, not after a touch', () => {
    const { getByTestId } = render(<Strip />);
    const strip = getByTestId('strip');
    expect(paused).toBe(false);
    act(() => {
      strip.dispatchEvent(pointer('pointerenter', 'touch'));
    });
    expect(paused).toBe(false);
    act(() => {
      strip.dispatchEvent(pointer('pointerenter', 'mouse'));
    });
    expect(paused).toBe(true);
    act(() => {
      strip.dispatchEvent(pointer('pointerleave', 'mouse'));
    });
    expect(paused).toBe(false);
  });

  it('holds while it is pressed, by a finger too, until that lifts anywhere', () => {
    const { getByText } = render(<Strip />);
    // A drag inside keeps the event from bubbling up.
    getByText('inside').addEventListener('pointerdown', (event) =>
      event.stopPropagation(),
    );
    ['pointerup', 'pointercancel'].forEach((end) => {
      act(() => {
        getByText('inside').dispatchEvent(pointer('pointerdown', 'touch'));
      });
      expect(paused).toBe(true);
      act(() => {
        document.dispatchEvent(pointer(end, 'touch'));
      });
      expect(paused).toBe(false);
    });
  });

  it('holds until the last finger on it lifts, whichever that is', () => {
    const { getByText } = render(<Strip />);
    [
      [1, 2],
      [2, 1],
    ].forEach(([first, last]) => {
      act(() => {
        getByText('inside').dispatchEvent(pointer('pointerdown', 'touch'));
        getByText('inside').dispatchEvent(pointer('pointerdown', 'touch', 2));
      });
      act(() => {
        document.dispatchEvent(pointer('pointerup', 'touch', first));
      });
      expect(paused).toBe(true);
      act(() => {
        document.dispatchEvent(pointer('pointerup', 'touch', last));
      });
      expect(paused).toBe(false);
    });
  });

  it('forgets a finger whose release went missing at the next press', () => {
    const { getByText } = render(<Strip />);
    act(() => {
      getByText('inside').dispatchEvent(pointer('pointerdown', 'touch', 2));
    });
    act(() => {
      getByText('inside').dispatchEvent(pointer('pointerdown', 'touch'));
    });
    expect(paused).toBe(true);
    act(() => {
      document.dispatchEvent(pointer('pointerup', 'touch'));
    });
    expect(paused).toBe(false);
  });

  it('lets go of a press whose release the page never saw', () => {
    const { getByText } = render(<Strip />);
    const press = () =>
      act(() => {
        getByText('inside').dispatchEvent(pointer('pointerdown', 'mouse'));
      });
    press();
    act(() => {
      document.dispatchEvent(pointer('pointermove', 'mouse'));
    });
    expect(paused).toBe(true);
    // The mouse comes back with no button down.
    act(() => {
      document.dispatchEvent(pointer('pointermove', 'mouse', 1, 0));
    });
    expect(paused).toBe(false);

    press();
    expect(paused).toBe(true);
    act(() => {
      globalThis.dispatchEvent(new Event('blur'));
    });
    expect(paused).toBe(false);
  });

  it('holds while keyboard focus is inside', () => {
    const { getByText } = render(<Strip />);
    act(() => getByText('inside').focus());
    expect(paused).toBe(true);
    act(() => getByText('inside').blur());
    expect(paused).toBe(false);
  });

  it('keeps going when a click leaves focus on a button inside', () => {
    // Close or an indicator bar keeps focus after a click; that focus is not
    // :focus-visible and must not hold the strip until the user clicks away.
    const original = Object.getOwnPropertyDescriptor(
      Element.prototype,
      'matches',
    )?.value as (this: Element, selector: string) => boolean;
    jest
      .spyOn(Element.prototype, 'matches')
      .mockImplementation(function matchesWithoutFocusVisible(
        this: Element,
        selector: string,
      ) {
        return selector === ':focus-visible'
          ? false
          : original.call(this, selector);
      });
    const { getByText } = render(<Strip />);
    act(() => getByText('inside').focus());
    expect(paused).toBe(false);
  });

  it('holds while less than half of it is in view', () => {
    render(<Strip />);
    act(() =>
      observerCallback?.(
        [{ intersectionRatio: 0.3 } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      ),
    );
    expect(paused).toBe(true);
    act(() =>
      observerCallback?.(
        [{ intersectionRatio: 1 } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      ),
    );
    expect(paused).toBe(false);
  });

  it('holds under a dialog', () => {
    const { rerender } = render(<Strip />);
    mockDialogOpen = true;
    rerender(<Strip />);
    expect(paused).toBe(true);
    mockDialogOpen = false;
    rerender(<Strip />);
    expect(paused).toBe(false);
  });

  it('holds while a phone page is scrolled away from its top', () => {
    const atTop = { pageKey: 'spot', headerSettledAtTop: true };
    const scrolled = { pageKey: 'spot', headerSettledAtTop: false };
    const onPage = (state: typeof atTop | null) => (
      <SpotlightScrollStateContext.Provider value={state}>
        <Strip />
      </SpotlightScrollStateContext.Provider>
    );
    // The pager hasn't said anything yet.
    const { rerender } = render(onPage(null));
    expect(paused).toBe(false);
    rerender(onPage(scrolled));
    expect(paused).toBe(true);
    rerender(onPage(atTop));
    expect(paused).toBe(false);
  });

  it('holds while the page is hidden or the window is in the background', () => {
    render(<Strip />);
    const visibility = jest
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(paused).toBe(true);
    visibility.mockReturnValue('visible');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(paused).toBe(false);

    jest.spyOn(document, 'hasFocus').mockReturnValue(false);
    act(() => {
      globalThis.dispatchEvent(new Event('blur'));
    });
    expect(paused).toBe(true);
  });
});

describe('useTouchHold', () => {
  // As React Native reports touches: those still down, and the ones that just
  // started or ended.
  const touch = (down: number[], changed: number[]) =>
    ({
      nativeEvent: {
        touches: down.map((identifier) => ({ identifier })),
        changedTouches: changed.map((identifier) => ({ identifier })),
      },
    }) as unknown as GestureResponderEvent;

  it('tells of the first finger down and the last one gone', () => {
    const onChange = jest.fn();
    const { result } = renderHook(() => useTouchHold(onChange));
    const send = (
      type: keyof typeof result.current,
      down: number[],
      changed: number[],
    ) => {
      onChange.mockClear();
      result.current[type](touch(down, changed));
      return onChange.mock.calls.map(([held]) => held as boolean);
    };
    expect(send('onTouchStart', [0], [0])).toEqual([true]);
    expect(send('onTouchStart', [0, 1], [1])).toEqual([]);
    expect(send('onTouchEnd', [1], [0])).toEqual([]);
    expect(send('onTouchEnd', [], [1])).toEqual([false]);
    // Taken away, as by a pan that starts.
    expect(send('onTouchStart', [0, 1], [0, 1])).toEqual([true]);
    expect(send('onTouchCancel', [], [0, 1])).toEqual([false]);
    // Its end went missing: the next finger is the first again.
    expect(send('onTouchStart', [0], [0])).toEqual([true]);
    expect(send('onTouchStart', [0], [0])).toEqual([true]);
    expect(send('onTouchEnd', [], [0])).toEqual([false]);
    // Finger 2 rests on another part of the page.
    expect(send('onTouchStart', [2, 3], [3])).toEqual([true]);
    expect(send('onTouchEnd', [2], [3])).toEqual([false]);
  });
});

describe('useAutoAdvanceTimer', () => {
  let onDone: jest.Mock;
  function Timer(props: {
    enabled?: boolean;
    paused?: boolean;
    runKey?: string;
  }) {
    useAutoAdvanceTimer({
      enabled: props.enabled ?? true,
      paused: props.paused ?? false,
      runKey: props.runKey ?? 'a',
      onDone,
    });
    return null;
  }

  beforeEach(() => {
    jest.useFakeTimers();
    onDone = jest.fn();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('moves on once the dwell has passed', () => {
    render(<Timer />);
    act(() => {
      jest.advanceTimersByTime(STRIP_AUTO_ADVANCE_MS - 1);
    });
    expect(onDone).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('holds while paused and carries on with what was left', () => {
    const view = render(<Timer />);
    act(() => {
      jest.advanceTimersByTime(4000);
    });
    view.rerender(<Timer paused />);
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(onDone).not.toHaveBeenCalled();
    view.rerender(<Timer />);
    act(() => {
      jest.advanceTimersByTime(1999);
    });
    expect(onDone).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('starts over for the next banner', () => {
    const view = render(<Timer runKey="a" />);
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    view.rerender(<Timer runKey="b" />);
    act(() => {
      jest.advanceTimersByTime(STRIP_AUTO_ADVANCE_MS - 1);
    });
    expect(onDone).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('starts over after a pause on another banner', () => {
    const view = render(<Timer runKey="a" />);
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    // A swipe under the finger: paused, and the front banner changed.
    view.rerender(<Timer runKey="b" paused />);
    view.rerender(<Timer runKey="b" />);
    act(() => {
      jest.advanceTimersByTime(STRIP_AUTO_ADVANCE_MS - 1);
    });
    expect(onDone).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('starts over when the banner left and came back during a pause', () => {
    const view = render(<Timer runKey="a" />);
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    ['a', 'b', 'a'].forEach((runKey) =>
      view.rerender(<Timer runKey={runKey} paused />),
    );
    view.rerender(<Timer runKey="a" />);
    act(() => {
      jest.advanceTimersByTime(STRIP_AUTO_ADVANCE_MS - 1);
    });
    expect(onDone).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('runs again when the banner did not change', () => {
    render(<Timer />);
    act(() => {
      jest.advanceTimersByTime(STRIP_AUTO_ADVANCE_MS);
    });
    act(() => {
      jest.advanceTimersByTime(STRIP_AUTO_ADVANCE_MS);
    });
    expect(onDone).toHaveBeenCalledTimes(2);
  });

  it('does nothing while turned off', () => {
    const view = render(<Timer enabled={false} />);
    act(() => {
      jest.advanceTimersByTime(STRIP_AUTO_ADVANCE_MS * 3);
    });
    expect(onDone).not.toHaveBeenCalled();
    view.unmount();
    act(() => {
      jest.advanceTimersByTime(STRIP_AUTO_ADVANCE_MS * 3);
    });
    expect(onDone).not.toHaveBeenCalled();
  });
});

// On phones React Native stops the animations of a card that is no longer
// drawn just after they start. With more banners than places that froze the
// whole deck on its first step, and it faded away card by card.
describe('the phone stack moving up', () => {
  const timing = { duration: 300, useNativeDriver: false };
  const read = (value: Animated.Value) =>
    (value as unknown as { __getValue: () => number }).__getValue();

  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('puts a card that is not drawn at its new place there at once', () => {
    const value = new Animated.Value(0);
    expect(stackCardMoves({ value, toValue: 7, drawn: false, timing })).toEqual(
      [],
    );
    expect(read(value)).toBe(7);
  });

  it('brings the other cards to their places when one is cut short', () => {
    const cards = [1, 2, 3, 4].map((place) => new Animated.Value(place));
    const onEnd = jest.fn();
    runStackMoves(
      cards.flatMap((value, place) =>
        stackCardMoves({ value, toValue: place, drawn: true, timing }),
      ),
      onEnd,
    );
    jest.advanceTimersByTime(40);
    cards[3].stopAnimation();
    expect(onEnd).not.toHaveBeenCalled();
    jest.advanceTimersByTime(400);
    expect(cards.slice(0, 3).map(read)).toEqual([0, 1, 2]);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});
