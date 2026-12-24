/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { render } from '@testing-library/react';

import { AmountKeypadCover } from './AmountKeypadCover';

const mockKeypadHeight = 320;
const mockWithTiming = jest.fn((value: number) => value);

type IMockViewProps = PropsWithChildren<{
  style?: unknown;
  pointerEvents?: string;
  accessibilityElementsHidden?: boolean;
  importantForAccessibility?: string;
  onLayout?: (event: unknown) => void;
}>;

jest.mock('@onekeyhq/components', () => ({
  YStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
jest.mock('react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    StyleSheet: {
      absoluteFill: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
      },
      create: (styles: object) => styles,
    },
    View: ({
      children,
      style,
      pointerEvents,
      accessibilityElementsHidden,
      importantForAccessibility,
      onLayout,
    }: IMockViewProps) => {
      React.useLayoutEffect(() => {
        onLayout?.({ nativeEvent: { layout: { height: mockKeypadHeight } } });
      });
      return (
        <div
          data-style={JSON.stringify(
            Object.assign({}, ...[style].flat().filter(Boolean)),
          )}
          data-pointer-events={pointerEvents}
          data-hidden-ios={accessibilityElementsHidden}
          data-hidden-android={importantForAccessibility}
        >
          {children}
        </div>
      );
    },
  };
});
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: {
      View: jest.requireMock<{ View: unknown }>('react-native').View,
    },
    Easing: { bezier: () => undefined },
    // Runs the worklets on render, an animation being at its end at once
    useAnimatedStyle: (updater: () => object) => updater(),
    useReducedMotion: () => false,
    useSharedValue: (initial: unknown) =>
      React.useRef({ value: initial }).current,
    withTiming: (value: number) => mockWithTiming(value),
  };
});

const cover = (raised: boolean) => (
  <AmountKeypadCover raised={raised} keypad={<span>keys</span>}>
    <button type="button">Supply</button>
  </AmountKeypadCover>
);
// Rendered again, the styles read the measured height and the progress
const renderCover = (raised: boolean) => {
  const view = render(cover(raised));
  view.rerender(cover(raised));
  const parts = () => {
    const content = view.getByText('Supply').parentElement as HTMLElement;
    const zone = content.parentElement as HTMLElement;
    const keypad = view.getByText('keys').parentElement
      ?.parentElement as HTMLElement;
    return { content, zone, keypad };
  };
  return { ...view, parts };
};
const styleOf = (element: HTMLElement) =>
  JSON.parse(element.dataset.style ?? '{}') as Record<string, unknown>;

// OK-70031
describe('AmountKeypadCover', () => {
  it('leaves the block as it is without the keypad while lowered', () => {
    const { content, zone, keypad } = renderCover(false).parts();
    expect(styleOf(zone).minHeight).toBe(0);
    expect(styleOf(content).pointerEvents).toBe('auto');
    expect(content.dataset.hiddenAndroid).toBe('auto');
    expect(content.dataset.hiddenIos).toBe('false');
    // Out of sight under the zone's edge, for touches and screen readers too
    expect(styleOf(keypad)).toMatchObject({
      opacity: 0,
      transform: [{ translateY: mockKeypadHeight }],
    });
    expect(keypad.dataset.pointerEvents).toBe('none');
    expect(keypad.dataset.hiddenAndroid).toBe('no-hide-descendants');
    expect(keypad.dataset.hiddenIos).toBe('true');
  });

  it('comes up over the block, which keeps to the bottom', () => {
    const { content, zone, keypad } = renderCover(true).parts();
    // The page above ends at the keypad's top, the block at the same bottom
    expect(styleOf(zone)).toEqual({
      justifyContent: 'flex-end',
      minHeight: mockKeypadHeight,
    });
    expect(styleOf(keypad)).toMatchObject({
      position: 'absolute',
      bottom: 0,
      opacity: 1,
      transform: [{ translateY: 0 }],
    });
    expect(keypad.dataset.pointerEvents).toBe('auto');
    expect(keypad.dataset.hiddenAndroid).toBe('auto');
    expect(keypad.dataset.hiddenIos).toBe('false');
    // Covered, a screen reader can't press through the keys
    expect(content.dataset.hiddenAndroid).toBe('no-hide-descendants');
    expect(content.dataset.hiddenIos).toBe('true');
  });

  it('lets no press through to the block while the keypad slides away', () => {
    const view = renderCover(true);
    mockWithTiming.mockReturnValueOnce(0.1);
    view.rerender(cover(false));
    view.rerender(cover(false));
    // Almost down, its keys can still be seen over the block
    expect(styleOf(view.parts().keypad).opacity).toBe(1);
    expect(styleOf(view.parts().content).pointerEvents).toBe('none');
    view.rerender(cover(true));
    view.rerender(cover(false));
    view.rerender(cover(false));
    expect(styleOf(view.parts().content).pointerEvents).toBe('auto');
  });

  it('keeps the block mounted through both', () => {
    const view = renderCover(false);
    const button = view.getByText('Supply');
    view.rerender(cover(true));
    expect(view.getByText('Supply')).toBe(button);
    view.rerender(cover(false));
    expect(view.getByText('Supply')).toBe(button);
  });
});
