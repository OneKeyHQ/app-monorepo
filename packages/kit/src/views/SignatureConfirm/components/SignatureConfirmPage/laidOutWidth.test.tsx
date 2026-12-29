/** @jest-environment jsdom */

import { forwardRef } from 'react';
import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import { getLaidOutWidth, readLaidOutWidth } from './laidOutWidth';
import {
  SignatureConfirmLabelColumn,
  SignatureConfirmRow,
} from './SignatureConfirmRow';
import { MeasuredWords } from './SignGuardButton';

import type { LayoutChangeEvent } from 'react-native';

type IBoxProps = {
  children?: ReactNode;
  minWidth?: number;
  onLayout?: (event: LayoutChangeEvent) => void;
};

// The label's layout handler, as Tamagui would call it.
const mockLayout: { fire?: (event: LayoutChangeEvent) => void } = {};

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-hook-form', () => ({ useController: jest.fn() }));
// The measuring is under test; the drawing (Reanimated) is not.
jest.mock('react-native-reanimated', () => ({
  Easing: { bezier: () => (t: number) => t },
}));
jest.mock('./SignGuardWords', () => ({
  SignGuardWords: () => null,
  useSignGuardSurfaceStyle: () => ({}),
}));
jest.mock('@onekeyhq/components/src/utils/animationConstants', () => ({
  ANIMATE_ONLY_TRANSFORM: {},
}));
jest.mock('../ConfirmSheet/ConfirmModalSize', () => ({
  CONFIRM_HAIRLINE: 1,
  CONFIRM_WIDE_LINE: {},
  useConfirmValueSize: () => '$bodyMd',
  useIsConfirmWide: () => true,
}));
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Box = React.forwardRef<HTMLDivElement, IBoxProps>(
    ({ children, minWidth, onLayout }, ref) => {
      if (onLayout) {
        mockLayout.fire = onLayout;
      }
      return (
        <div
          ref={ref}
          data-measured={onLayout ? '' : undefined}
          data-min-width={minWidth}
        >
          {children}
        </div>
      );
    },
  );
  Box.displayName = 'Box';
  return {
    YStack: Box,
    XStack: Box,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Icon: () => null,
    DashText: () => null,
    Input: () => null,
    Skeleton: () => null,
  };
});

// A label as wide as the layout makes it, inside a modal scaled by `scale`: its rect, and the layout event read from
// that rect, are scaled; its computed width and its offsetWidth (whole pixels) are not, as in a browser.
const label = { width: 56, scale: 1 };

function layoutEvent() {
  return {
    nativeEvent: { layout: { width: label.width * label.scale } },
  } as LayoutChangeEvent;
}

const realGetComputedStyle = globalThis.getComputedStyle;

function computeWidth(width: () => string) {
  globalThis.getComputedStyle = (() => ({
    width: width(),
  })) as unknown as typeof globalThis.getComputedStyle;
}

beforeEach(() => {
  label.width = 56;
  label.scale = 1;
  mockLayout.fire = undefined;
  jest
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(
      () => ({ width: label.width * label.scale }) as DOMRect,
    );
  computeWidth(() => `${label.width}px`);
  // jsdom lays nothing out and answers 0; a browser answers the laid-out width.
  jest
    .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
    .mockImplementation(() => Math.round(label.width));
});

afterEach(() => {
  jest.restoreAllMocks();
  globalThis.getComputedStyle = realGetComputedStyle;
});

describe('readLaidOutWidth', () => {
  it('reads the width the element is laid out at, not its scaled rect', () => {
    label.width = 97.5;
    label.scale = 0.95;
    const node = document.createElement('div');
    expect(node.getBoundingClientRect().width).toBeCloseTo(92.625);
    expect(readLaidOutWidth(node)).toBe(97.5);
    expect(getLaidOutWidth(layoutEvent(), node)).toBe(97.5);
  });

  it('falls back to the element’s own width where none is computed', () => {
    computeWidth(() => 'auto');
    const node = document.createElement('div');
    Object.defineProperty(node, 'offsetWidth', { value: 98 });
    expect(readLaidOutWidth(node)).toBe(98);
  });

  it('takes the event’s width where there is no element to read (native)', () => {
    label.scale = 0.95;
    expect(getLaidOutWidth(layoutEvent(), undefined)).toBeCloseTo(53.2);
  });
});

const Wrapper = forwardRef<HTMLDivElement, { children: ReactNode }>(
  ({ children }, ref) => <div ref={ref}>{children}</div>,
);
Wrapper.displayName = 'Wrapper';

function renderRow() {
  const view = render(
    <Wrapper>
      <SignatureConfirmLabelColumn isEnabled>
        <SignatureConfirmRow label="网络费用">value</SignatureConfirmRow>
      </SignatureConfirmLabelColumn>
    </Wrapper>,
  );
  const column = () =>
    view.container
      .querySelector('[data-measured]')
      ?.parentElement?.getAttribute('data-min-width');
  return { column };
}

// OK-69454: four CJK characters are 56 wide, on a step of the column (88). A modal eases in past its size and comes back
// from under another modal the same way; read from the label's rect or its layout event then, the label was 56.2 wide
// and the column a step wider (96) until the next layout, so every value moved 8 to the right and back. These hold for
// any read of the label's own width (its offsetWidth, as #15235 first read it, or its computed width) and fail for a
// read that goes back to the rect or the event.
describe('the labels’ column inside a scaled modal', () => {
  it('keeps its width when first read while the modal eases in past its size', () => {
    label.scale = 1.004;
    expect(renderRow().column()).toBe('88');
  });

  it('keeps its width through the layouts a modal’s scale sends', () => {
    const { column } = renderRow();
    expect(column()).toBe('88');
    // Covered by another modal, then eased back past its size, then settled.
    for (const scale of [0.95, 1.004, 1]) {
      label.scale = scale;
      act(() => mockLayout.fire?.(layoutEvent()));
      expect(column()).toBe('88');
    }
  });

  it('still follows a label that is laid out wider (the font arriving)', () => {
    const { column } = renderRow();
    label.width = 60;
    act(() => mockLayout.fire?.(layoutEvent()));
    expect(column()).toBe('96');
  });
});

// OK-69454: the desktop button is as wide as its words, measured out of sight. Read from their rect, then from each
// layout event, the words were narrower while another modal covered the page (56 × 0.95) and wider as it eased back,
// and the button changed width with them.
describe('a button’s measured words inside a scaled modal', () => {
  function renderWords() {
    const onWidth = jest.fn<void, [number]>();
    render(<MeasuredWords text="确认交易" onWidth={onWidth} />);
    return onWidth;
  }

  it('reads the words’ own width when first read while the modal eases in past its size', () => {
    label.scale = 1.004;
    expect(renderWords()).toHaveBeenLastCalledWith(56);
  });

  it('reads the same width through the layouts a modal’s scale sends', () => {
    const onWidth = renderWords();
    expect(onWidth).toHaveBeenLastCalledWith(56);
    // Covered by another modal, then eased back past its size, then settled.
    for (const scale of [0.95, 1.004, 1]) {
      label.scale = scale;
      act(() => mockLayout.fire?.(layoutEvent()));
      expect(onWidth).toHaveBeenLastCalledWith(56);
    }
  });

  it('still follows words that are laid out wider (the font arriving)', () => {
    const onWidth = renderWords();
    label.width = 60;
    act(() => mockLayout.fire?.(layoutEvent()));
    expect(onWidth).toHaveBeenLastCalledWith(60);
  });
});
