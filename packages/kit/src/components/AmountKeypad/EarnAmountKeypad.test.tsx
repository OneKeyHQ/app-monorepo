/** @jest-environment jsdom */

import type { ComponentProps, ReactNode } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { EarnAmountKeypad } from './EarnAmountKeypad';

type IKeypadProps = {
  testID: string;
  value: string;
  maxDecimals?: number;
  disabled?: boolean;
  accessibilityAnnouncement: string;
};
let mockKeypadProps: IKeypadProps | undefined;
let mockOnEscape: (() => void) | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({
  View: ({
    children,
    onAccessibilityEscape,
  }: {
    children?: ReactNode;
    onAccessibilityEscape?: () => void;
  }) => {
    mockOnEscape = onAccessibilityEscape;
    return <div>{children}</div>;
  },
}));

jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountKeypadPanel: ({
    action,
    showAction,
    shortcuts,
    children,
  }: {
    action?: ReactNode;
    showAction: boolean;
    shortcuts?: ReactNode;
    children?: ReactNode;
  }) => (
    <div>
      {showAction ? action : shortcuts}
      {children}
    </div>
  ),
  AmountKeypadShortcut: ({
    children,
    testID,
    onPress,
    disabled,
    'aria-label': label,
  }: {
    children?: ReactNode;
    testID: string;
    onPress: () => void;
    disabled?: boolean;
    'aria-label'?: string;
  }) => (
    <button
      type="button"
      data-testid={testID}
      aria-label={label}
      disabled={disabled}
      onClick={onPress}
    >
      {children}
    </button>
  ),
  AmountKeypad: (props: IKeypadProps) => {
    mockKeypadProps = props;
    return <div data-testid={props.testID} />;
  },
}));

const onSelectStage = jest.fn();
const renderKeypad = (
  props: Partial<ComponentProps<typeof EarnAmountKeypad>> = {},
) =>
  render(
    <EarnAmountKeypad
      testIDPrefix="earn-amount"
      value=""
      onChange={jest.fn()}
      maxDecimals={6}
      balance="10"
      tokenSymbol="USDC"
      onSelectStage={onSelectStage}
      {...props}
    />,
  );
const labels = (view: ReturnType<typeof render>) =>
  view.queryAllByRole('button').map((button) => button.textContent);

beforeEach(() => {
  mockKeypadProps = undefined;
  onSelectStage.mockClear();
});

// OK-70031: the button stays on the page, so an amount doesn't bring it here
it.each(['', '1'])(
  'holds only the percentages over the keys at "%s"',
  (value) => {
    const view = renderKeypad({ value });
    expect(labels(view)).toEqual(['25%', '50%', '100%']);
    expect(view.getByTestId('earn-amount-keypad')).toBeTruthy();
    expect(mockKeypadProps).toMatchObject({ value, maxDecimals: 6 });
  },
);

it('hands the form the share that was pressed', () => {
  const view = renderKeypad();
  [25, 50, 100].forEach((stage) => {
    fireEvent.click(view.getByTestId(`earn-amount-shortcut-${stage}`));
    expect(onSelectStage).toHaveBeenLastCalledWith(stage);
  });
});

it.each(['0', ''])('offers no share of a balance of "%s"', (balance) => {
  const view = renderKeypad({ balance });
  view.getAllByRole('button').forEach((button) => {
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });
  expect(mockKeypadProps?.disabled).toBeFalsy();
});

it('stops with the form', () => {
  const view = renderKeypad({ disabled: true });
  view.getAllByRole('button').forEach((button) => {
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });
  expect(mockKeypadProps?.disabled).toBe(true);
});

// Without it, only a tap beside the form brought the button back (OK-70031)
it.each([false, true])(
  'ends the row with a key that puts it away, the form disabled: %s',
  (disabled) => {
    const blur = jest.fn();
    const view = renderKeypad({
      disabled,
      editor: { applyKey: jest.fn(), decimalSelected: false, blur },
    });
    const key = view.getByRole('button', { name: 'global.done' });
    expect(view.getAllByRole('button').at(-1)).toBe(key);
    fireEvent.click(key);
    expect(blur).toHaveBeenCalledTimes(1);
  },
);

// VoiceOver can't reach the button under the keypad (OK-70031)
it("puts itself away on VoiceOver's go-back gesture", () => {
  const blur = jest.fn();
  renderKeypad({
    editor: { applyKey: jest.fn(), decimalSelected: false, blur },
  });
  mockOnEscape?.();
  expect(blur).toHaveBeenCalledTimes(1);
});

it('reads the amount out with its token', () => {
  renderKeypad({ value: '1.5' });
  expect(mockKeypadProps?.accessibilityAnnouncement).toBe('1.5 USDC');
});
