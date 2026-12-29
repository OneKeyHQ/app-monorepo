/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { StakingAmountInput } from './StakingAmountInput';

jest.mock('react-native', () => ({
  InputAccessoryView: () => null,
  TextInput: { State: { currentlyFocusedInput: () => null } },
}));
jest.mock('@onekeyhq/components', () => {
  function Container({
    children,
    backgroundColor,
    testID,
  }: {
    children?: ReactNode;
    backgroundColor?: string;
    testID?: string;
  }) {
    return (
      <div data-background={backgroundColor} data-testid={testID}>
        {children}
      </div>
    );
  }
  return {
    AnimatePresence: Container,
    SizableText: Container,
    XStack: Container,
    YStack: Container,
  };
});
jest.mock('@onekeyhq/kit/src/components/AmountInput', () => ({
  AmountInput: ({ onChange }: { onChange?: (value: string) => void }) => (
    <input
      data-testid="amount-input"
      onChange={(event) => onChange?.(event.target.value)}
    />
  ),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopPressable',
  () => ({ buildKeyboardPressProps: () => ({}) }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Swap/components/PercentageStageOnKeyboard',
  () => ({ PercentageStageOnKeyboard: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Swap/components/SwapPercentageStageBadge',
  () => ({
    __esModule: true,
    default: ({
      stage,
      disabled,
      onSelectStage,
      'aria-disabled': ariaDisabled,
    }: {
      stage: number;
      disabled?: boolean;
      onSelectStage?: (stage: number) => void;
      'aria-disabled'?: boolean;
    }) => (
      <button
        type="button"
        data-dimmed={String(Boolean(disabled))}
        aria-disabled={ariaDisabled}
        onClick={() => onSelectStage?.(stage)}
      >
        {stage}%
      </button>
    ),
  }),
);
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: false,
    isNativeIOS: false,
    isNativeIOSPhone: false,
    isNativeAndroid: false,
    isRuntimeBrowser: false,
  },
}));

const onSelectPercentageStage = jest.fn();
const onChange = jest.fn();

function box(props: { disabled?: boolean; holdsLook?: boolean }) {
  return (
    <StakingAmountInput
      title="Deposit"
      value="12.5"
      boxTestID="box"
      onSelectPercentageStage={onSelectPercentageStage}
      onChange={onChange}
      {...props}
    />
  );
}

beforeEach(() => {
  onSelectPercentageStage.mockClear();
  onChange.mockClear();
});

// QA 054: on each switch of protocol in the Earn window the amount box
// dimmed and lost its chips while the next form loaded
describe('the amount box held for another protocol’s form', () => {
  it('dims and drops its chips when plainly disabled', () => {
    const view = render(box({ disabled: true }));
    expect(view.getByTestId('box').dataset.background).toBe('$bgDisabled');
    expect(view.queryByText('25%')).toBeNull();
  });

  it('looks as it does in use, and answers nothing', () => {
    const view = render(box({ disabled: true, holdsLook: true }));
    expect(view.getByTestId('box').dataset.background).toBe('$bgSubdued');
    const chips = ['25%', '50%', '75%'].map((label) => view.getByText(label));
    for (const chip of chips) {
      expect(chip.dataset.dimmed).toBe('false');
      expect(chip.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(chip);
    }
    expect(onSelectPercentageStage).not.toHaveBeenCalled();
    fireEvent.change(view.getByTestId('amount-input'), {
      target: { value: '99' },
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('answers again once the form has landed', () => {
    const view = render(box({ disabled: true, holdsLook: true }));
    view.rerender(box({ disabled: false, holdsLook: false }));
    const chip = view.getByText('50%');
    expect(chip.dataset.dimmed).toBe('false');
    expect(chip.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(chip);
    expect(onSelectPercentageStage).toHaveBeenCalledWith(50);
    fireEvent.change(view.getByTestId('amount-input'), {
      target: { value: '99' },
    });
    expect(onChange).toHaveBeenCalledWith('99');
  });
});
