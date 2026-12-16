/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { ManagePositionContext } from '../ManagePositionContext';

import { AmountInputSection } from './AmountInputSection';

import type { IManagePositionContextValue } from '../types';

let mockGtMd = false;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

// The real rule on a mocked width: each row sets the platform and the width,
// so a placement that came to depend on either would show
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout')
  >('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout');
  return {
    ...actual,
    useIsEarnDesktopDesign: () =>
      actual.isEarnDesktopDesignPlatform() && mockGtMd,
  };
});

jest.mock('@onekeyhq/components', () => {
  function Container({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) {
    return <div data-testid={testID}>{children}</div>;
  }
  return {
    Notice: Container,
    NoticeGroup: Container,
    HeightTransition: Container,
    SizableText: Container,
    Stack: Container,
    YStack: Container,
  };
});

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserAction: () => ({ current: { handleOpenWebSite: jest.fn() } }),
}));

let mockInAppKeypad: boolean | undefined;
let mockAutoFocus: boolean | undefined;
let mockKeypadFocusChange: ((focused: boolean) => void) | undefined;
let mockActionInline = false;
jest.mock('@onekeyhq/kit/src/views/Staking/components/EarnFormFooter', () => ({
  useIsEarnActionInline: () => mockActionInline,
}));
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountRejectShake: ({ children }: { children?: ReactNode }) => (
    <div data-testid="amount-reject-shake">{children}</div>
  ),
}));

jest.mock('@onekeyhq/kit/src/components/EarnAlertContent', () => ({
  EarnText: () => null,
}));

jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/StakingAmountInput',
  () => ({
    useEarnAmountBoxCarry: () => null,
    StakingAmountInput: ({
      onSelectPercentageStage,
      onAmountFocusChange,
      usePercentageKeyboardAccessory,
      inAppKeypad,
      inputProps,
      onKeypadFocusChange,
    }: {
      onSelectPercentageStage: (percentage: number) => void;
      onAmountFocusChange: (inputId: string, focused: boolean) => void;
      usePercentageKeyboardAccessory?: boolean;
      inAppKeypad?: boolean;
      inputProps?: { autoFocus?: boolean };
      onKeypadFocusChange?: (focused: boolean) => void;
    }) => {
      mockInAppKeypad = inAppKeypad;
      mockAutoFocus = inputProps?.autoFocus;
      mockKeypadFocusChange = onKeypadFocusChange;
      return (
        <div data-accessory={String(usePercentageKeyboardAccessory)}>
          <input
            aria-label="Amount"
            onFocus={() => onAmountFocusChange('amount-input', true)}
            onBlur={() => onAmountFocusChange('amount-input', false)}
          />
          {[50, 100].map((stage) => (
            <button
              type="button"
              key={stage}
              onClick={() => onSelectPercentageStage(stage)}
            >
              {stage}%
            </button>
          ))}
        </div>
      );
    },
  }),
);

const earnErrorContext = {
  state: {
    action: 'supply',
    amountValue: '500',
    balance: '1',
    isDisabled: false,
    isEarnForm: true,
    isInsufficientBalance: true,
  },
  actions: {
    onChangeAmountValue: jest.fn(),
    onMax: jest.fn(),
    onSelectPercentageStage: jest.fn(),
    onBlurAmountValue: jest.fn(),
    onKeypadFocusChange: jest.fn(),
  },
  actionResult: { checkAmountAlerts: [] },
  approval: { isFormInteractionLocked: false },
} as unknown as IManagePositionContextValue;

const earnReadyContext = {
  ...earnErrorContext,
  state: {
    ...earnErrorContext.state,
    amountValue: '1',
    isInsufficientBalance: false,
  },
} as IManagePositionContextValue;

const initialIsNative = platformEnv.isNative;

afterEach(() => {
  mockGtMd = false;
  mockActionInline = false;
  mockInAppKeypad = undefined;
  platformEnv.isNative = initialIsNative;
});

describe('Borrow percentage input', () => {
  it.each([
    ['the desktop design width', false, true],
    ['a narrow web window', false, false],
    ['a wide native screen', true, true],
    ['a phone', true, false],
  ])(
    'puts the Earn amount error under the offer at %s',
    (_layout, isNative, gtMd) => {
      platformEnv.isNative = isNative;
      mockGtMd = gtMd;
      render(
        <ManagePositionContext.Provider value={earnErrorContext}>
          <AmountInputSection
            onAmountFocusChange={jest.fn()}
            afterInput={<div data-testid="offer-card" />}
          />
        </ManagePositionContext.Provider>,
      );
      const error = screen.getByTestId('earn-amount-error');
      const offer = screen.getByTestId('offer-card');
      expect(
        Boolean(
          offer.compareDocumentPosition(error) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      ).toBe(true);
    },
  );

  it('keeps the Earn amount error under the box when nothing follows it', () => {
    render(
      <ManagePositionContext.Provider value={earnErrorContext}>
        <AmountInputSection onAmountFocusChange={jest.fn()} />
      </ManagePositionContext.Provider>,
    );
    const amount = screen.getByRole('textbox', { name: 'Amount' });
    const error = screen.getByTestId('earn-amount-error');
    expect(
      Boolean(
        amount.compareDocumentPosition(error) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
  });

  it('keeps the desktop offer interactive while an amount error appears and clears', () => {
    mockGtMd = true;
    const selectOffer = jest.fn();
    const offer = (
      <button type="button" onClick={selectOffer}>
        Select offer
      </button>
    );
    const view = render(
      <ManagePositionContext.Provider value={earnReadyContext}>
        <AmountInputSection
          onAmountFocusChange={jest.fn()}
          afterInput={offer}
        />
      </ManagePositionContext.Provider>,
    );
    const button = screen.getByRole('button', { name: 'Select offer' });
    expect(screen.queryByTestId('earn-amount-error')).toBeNull();
    view.rerender(
      <ManagePositionContext.Provider value={earnErrorContext}>
        <AmountInputSection
          onAmountFocusChange={jest.fn()}
          afterInput={offer}
        />
      </ManagePositionContext.Provider>,
    );
    expect(screen.getByTestId('earn-amount-error')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Select offer' })).toBe(button);
    fireEvent.click(button);
    expect(selectOffer).toHaveBeenCalledTimes(1);
    view.rerender(
      <ManagePositionContext.Provider value={earnReadyContext}>
        <AmountInputSection
          onAmountFocusChange={jest.fn()}
          afterInput={offer}
        />
      </ManagePositionContext.Provider>,
    );
    expect(screen.queryByTestId('earn-amount-error')).toBeNull();
    expect(screen.getByRole('button', { name: 'Select offer' })).toBe(button);
    fireEvent.click(button);
    expect(selectOffer).toHaveBeenCalledTimes(2);
  });

  it('rejects percentage selections while approval locks the form and restores them afterward', () => {
    let amount = 0;
    const onAmountFocusChange = jest.fn();
    const onSelectPercentageStage = jest.fn((stage: number) => {
      amount = stage;
    });
    const context = (isFormInteractionLocked: boolean) =>
      ({
        state: {
          action: 'supply',
          amountValue: '',
          balance: '100',
          isDisabled: false,
          isInModalContext: true,
        },
        actions: {
          onChangeAmountValue: jest.fn(),
          onMax: jest.fn(),
          onSelectPercentageStage,
          onBlurAmountValue: jest.fn(),
        },
        actionResult: { checkAmountAlerts: [] },
        approval: { isFormInteractionLocked },
      }) as unknown as IManagePositionContextValue;

    const unlockedContext = context(false);
    const lockedContext = context(true);
    const view = render(
      <ManagePositionContext.Provider value={unlockedContext}>
        <AmountInputSection onAmountFocusChange={onAmountFocusChange} />
      </ManagePositionContext.Provider>,
    );
    const percentage = screen.getByRole('button', { name: '50%' });
    expect(percentage.parentElement?.getAttribute('data-accessory')).toBe(
      'true',
    );
    fireEvent.focus(screen.getByRole('textbox', { name: 'Amount' }));
    expect(onAmountFocusChange).toHaveBeenLastCalledWith('amount-input', true);
    fireEvent.blur(screen.getByRole('textbox', { name: 'Amount' }));
    expect(onAmountFocusChange).toHaveBeenLastCalledWith('amount-input', false);
    fireEvent.click(percentage);
    expect(onSelectPercentageStage).toHaveBeenCalledTimes(1);
    expect(onSelectPercentageStage).toHaveBeenLastCalledWith(50);
    expect(amount).toBe(50);

    view.rerender(
      <ManagePositionContext.Provider value={lockedContext}>
        <AmountInputSection onAmountFocusChange={onAmountFocusChange} />
      </ManagePositionContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '100%' }));
    expect(onSelectPercentageStage).toHaveBeenCalledTimes(1);
    expect(amount).toBe(50);

    view.rerender(
      <ManagePositionContext.Provider value={unlockedContext}>
        <AmountInputSection onAmountFocusChange={onAmountFocusChange} />
      </ManagePositionContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '100%' }));
    expect(onSelectPercentageStage).toHaveBeenCalledTimes(2);
    expect(onSelectPercentageStage).toHaveBeenLastCalledWith(100);
    expect(amount).toBe(100);
  });
});

// OK-69465: on native the modal's form types its amount on the in-app keypad
// (in the footer), as the Earn forms do; the box keeps no system keyboard
describe('the in-app keypad', () => {
  const renderSection = () =>
    render(
      <ManagePositionContext.Provider value={earnReadyContext}>
        <AmountInputSection onAmountFocusChange={jest.fn()} />
      </ManagePositionContext.Provider>,
    );

  it('types the amount on the keypad in a native modal', () => {
    platformEnv.isNative = true;
    renderSection();
    expect(mockInAppKeypad).toBe(true);
    expect(screen.getByTestId('amount-reject-shake')).toBeTruthy();
  });

  // OK-69465: the form opens with the keys down, and the amount's focus
  // raises and lowers them
  it('opens with the keys down and raises them with the amount', () => {
    platformEnv.isNative = true;
    renderSection();
    expect(mockAutoFocus).toBe(false);
    expect(mockKeypadFocusChange).toBe(
      earnReadyContext.actions.onKeypadFocusChange,
    );
  });

  it('keeps the system keyboard where the button stands inline', () => {
    platformEnv.isNative = true;
    mockActionInline = true;
    renderSection();
    expect(mockInAppKeypad).toBe(false);
    expect(screen.queryByTestId('amount-reject-shake')).toBeNull();
  });

  it('keeps no keypad off native', () => {
    platformEnv.isNative = false;
    renderSection();
    expect(mockInAppKeypad).toBe(false);
    expect(mockAutoFocus).toBe(true);
    expect(mockKeypadFocusChange).toBeUndefined();
  });
});
