/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  EarnFormPageTouchContext,
  type IEarnFormPageTouchTarget,
  useAmountKeypadRaise,
  useEarnFormPageTouch,
  useIsKeyboardOrKeypadShown,
} from './useAmountKeypadRaise';

import type { GestureResponderEvent } from 'react-native';

let mockKeyboardShown = false;
jest.mock('@onekeyhq/components', () => ({
  useIsKeyboardShown: () => mockKeyboardShown,
}));
const mockBackListeners = new Set<() => boolean>();
jest.mock('react-native', () => ({
  BackHandler: {
    addEventListener: (_event: string, listener: () => boolean) => {
      mockBackListeners.add(listener);
      return { remove: () => mockBackListeners.delete(listener) };
    },
  },
}));

const touch = (timestamp: number) =>
  ({ nativeEvent: { timestamp } }) as GestureResponderEvent;

const blurAmount = jest.fn();
const renderRaise = ({
  isLocked = false,
  pageTouchTarget,
}: {
  isLocked?: boolean;
  pageTouchTarget?: IEarnFormPageTouchTarget;
} = {}) =>
  renderHook(
    (props: { isLocked: boolean }) =>
      useAmountKeypadRaise({ blurAmount, isLocked: props.isLocked }),
    {
      initialProps: { isLocked },
      wrapper: ({ children }: { children: ReactNode }) => (
        <EarnFormPageTouchContext.Provider value={pageTouchTarget}>
          {children}
        </EarnFormPageTouchContext.Provider>
      ),
    },
  );
const focusAmount = (hook: ReturnType<typeof renderRaise>, isFocused = true) =>
  act(() => hook.result.current.onKeypadFocusChange(isFocused));

const initialAndroid = platformEnv.isNativeAndroid;
beforeEach(() => {
  blurAmount.mockClear();
  mockBackListeners.clear();
  mockKeyboardShown = false;
});
afterEach(() => {
  platformEnv.isNativeAndroid = initialAndroid;
});

it('opens lowered, and is up only while the amount has the focus', () => {
  const hook = renderRaise();
  expect(hook.result.current.keypadRaised).toBe(false);
  focusAmount(hook);
  expect(hook.result.current.keypadRaised).toBe(true);
  focusAmount(hook, false);
  expect(hook.result.current.keypadRaised).toBe(false);
});

it('goes down as the form locks', () => {
  const hook = renderRaise();
  focusAmount(hook);
  hook.rerender({ isLocked: true });
  expect(hook.result.current.keypadRaised).toBe(false);
});

describe('a touch', () => {
  it('off the amount puts the keypad away, one on it does not', () => {
    const hook = renderRaise();
    focusAmount(hook);
    // It bubbles from the amount up to the form
    hook.result.current.markAmountTouch(touch(1));
    hook.result.current.onFormTouchStart?.(touch(1));
    expect(blurAmount).not.toHaveBeenCalled();
    hook.result.current.onFormTouchStart?.(touch(2));
    expect(blurAmount).toHaveBeenCalledTimes(1);
  });

  it('does nothing while the keypad is down', () => {
    const hook = renderRaise();
    hook.result.current.onFormTouchStart?.(touch(1));
    expect(blurAmount).not.toHaveBeenCalled();
  });

  it('comes from the page where it hands its touches over', () => {
    const pageTouchTarget: IEarnFormPageTouchTarget = { current: undefined };
    const hook = renderRaise({ pageTouchTarget });
    expect(hook.result.current.onFormTouchStart).toBeUndefined();
    expect(pageTouchTarget.current).toBeUndefined();
    focusAmount(hook);
    pageTouchTarget.current?.(touch(1));
    expect(blurAmount).toHaveBeenCalledTimes(1);
    focusAmount(hook, false);
    expect(pageTouchTarget.current).toBeUndefined();
  });

  it("comes through the page's scroll view, whose drag puts the keypad away from the amount too", () => {
    const page = renderHook(() => useEarnFormPageTouch()).result.current;
    const { onTouchStart, onScrollBeginDrag } = page.pageTouchProps;
    const hook = renderRaise({ pageTouchTarget: page.pageTouchTarget });
    // Down, there is nothing to put away
    onScrollBeginDrag();
    expect(blurAmount).not.toHaveBeenCalled();
    focusAmount(hook);
    hook.result.current.markAmountTouch(touch(1));
    onTouchStart(touch(1));
    expect(blurAmount).not.toHaveBeenCalled();
    onScrollBeginDrag();
    expect(blurAmount).toHaveBeenCalledTimes(1);
  });

  it("is also a press on the control it lands on, not only the typing's end", () => {
    const page = renderHook(() => useEarnFormPageTouch()).result.current;
    expect(page.pageTouchProps.keyboardShouldPersistTaps).toBe('handled');
  });

  it("leaves the page's other form its touches", () => {
    const pageTouchTarget: IEarnFormPageTouchTarget = { current: undefined };
    const hook = renderRaise({ pageTouchTarget });
    focusAmount(hook);
    const otherForm = jest.fn();
    pageTouchTarget.current = otherForm;
    hook.unmount();
    expect(pageTouchTarget.current).toBe(otherForm);
  });
});

describe('what gives way to the keyboard', () => {
  const renderShown = () => renderHook(() => useIsKeyboardOrKeypadShown());

  it('gives way to a raised keypad, which Android reports no keyboard for', () => {
    const shown = renderShown();
    const hook = renderRaise();
    expect(shown.result.current).toBe(false);
    focusAmount(hook);
    expect(shown.result.current).toBe(true);
    focusAmount(hook, false);
    expect(shown.result.current).toBe(false);
    focusAmount(hook);
    hook.unmount();
    expect(shown.result.current).toBe(false);
  });

  it('stays out of the way as the typing moves to another form', () => {
    const shown = renderShown();
    const left = renderRaise();
    const entered = renderRaise();
    focusAmount(left);
    focusAmount(entered);
    focusAmount(left, false);
    expect(shown.result.current).toBe(true);
    focusAmount(entered, false);
    expect(shown.result.current).toBe(false);
  });

  it('gives way to the system keyboard', () => {
    mockKeyboardShown = true;
    expect(renderShown().result.current).toBe(true);
  });
});

describe('Android back', () => {
  it('puts the keypad away before it leaves the page', () => {
    platformEnv.isNativeAndroid = true;
    const hook = renderRaise();
    expect(mockBackListeners.size).toBe(0);
    focusAmount(hook);
    const [back] = mockBackListeners;
    expect(back()).toBe(true);
    expect(blurAmount).toHaveBeenCalledTimes(1);
    focusAmount(hook, false);
    expect(mockBackListeners.size).toBe(0);
  });

  it('is left alone elsewhere', () => {
    platformEnv.isNativeAndroid = false;
    focusAmount(renderRaise());
    expect(mockBackListeners.size).toBe(0);
  });
});
