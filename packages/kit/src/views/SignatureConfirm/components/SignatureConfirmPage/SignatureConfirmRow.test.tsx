/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { SignatureConfirmCopyValue } from './SignatureConfirmCopyValue';
import { SignatureConfirmRow } from './SignatureConfirmRow';

type IBoxProps = {
  children?: ReactNode;
  alignSelf?: string;
  flexGrow?: number;
};

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-hook-form', () => ({ useController: jest.fn() }));
jest.mock('../ConfirmSheet/ConfirmModalSize', () => ({
  CONFIRM_HAIRLINE: 1,
  CONFIRM_WIDE_LINE: {},
  useConfirmValueSize: () => '$bodyMd',
  useIsConfirmWide: () => false,
}));
// Jest maps every path under the package to this one mock
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children, alignSelf, flexGrow }: IBoxProps) => (
    <div data-align-self={alignSelf} data-grow={flexGrow}>
      {children}
    </div>
  );
  return {
    ANIMATE_ONLY_TRANSFORM: {},
    DashText: () => null,
    Icon: () => null,
    Input: () => null,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Skeleton: () => null,
    Tooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => renderTrigger,
    XStack: Box,
    YStack: Box,
    useClipboard: () => ({ copyText: jest.fn() }),
  };
});

// The boxes around what is under an address, from the one it sits in out to the row's value area.
function readBoxes(isValueWhole: boolean) {
  const { container } = render(
    <SignatureConfirmRow label="To" alignTop isValueWhole={isValueWhole}>
      <SignatureConfirmCopyValue
        label="To"
        text="0x2cff"
        copyLabel="Copy address"
        onOpenExplorer={jest.fn()}
        note={<i data-testid="names" />}
      >
        0x2cff
      </SignatureConfirmCopyValue>
    </SignatureConfirmRow>,
  );
  const boxes: { grow?: string; alignSelf?: string }[] = [];
  let box = screen.getByTestId('names').parentElement;
  while (box && box.parentElement !== container) {
    boxes.push({ grow: box.dataset.grow, alignSelf: box.dataset.alignSelf });
    box = box.parentElement;
  }
  return boxes;
}

// OK-69830: on a phone two names under an address broke onto two lines with room to spare. Boxes only as wide as what is
// in them leave no room at all, and adding the names' widths up again is off by a rounding: every box between the names
// and the row has to take the row's room. Yoga's own arithmetic isn't run here; this holds the boxes to it.
describe('SignatureConfirmRow', () => {
  it("gives the names under an address the row's room", () => {
    expect(readBoxes(true)).toEqual([
      { grow: '1', alignSelf: undefined },
      { grow: undefined, alignSelf: 'stretch' },
      { grow: '1', alignSelf: undefined },
    ]);
  });

  it('keeps any other value only as wide as it is', () => {
    expect(readBoxes(false).at(-1)).toEqual({
      grow: undefined,
      alignSelf: undefined,
    });
  });
});
