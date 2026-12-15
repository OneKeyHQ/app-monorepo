/** @jest-environment jsdom */

import { forwardRef } from 'react';
import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import { getLaidOutWidth, readLaidOutWidth } from './laidOutWidth';
import {
  SignatureConfirmLabelColumn,
  SignatureConfirmRow,
} from './SignatureConfirmRow';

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
// that rect, are scaled; its computed width is not.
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
// from under another modal the same way; read then, the label was 56.2 wide and the column a step wider (96) until the
// next layout, so every value moved 8 to the right and back.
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
