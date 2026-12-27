/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen, within } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { ManagePositionContext } from '../ManagePositionContext';

import { AmountInputSection } from './AmountInputSection';

import type { IManagePositionContextValue } from '../types';

let mockGtMd = false;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: { short?: string }) =>
      values?.short ? `${id} ${values.short}` : id,
  }),
}));
jest.mock('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow', () => ({
  formatEarnWayAmount: jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/earnWays.utils')
  >('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/earnWays.utils')
    .formatEarnWayAmount,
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
    Notice: ({ title }: { title?: string }) => <div role="alert">{title}</div>,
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
let mockCurrency: string | undefined;

jest.mock('@onekeyhq/kit/src/components/EarnAlertContent', () => ({
  EarnText: () => null,
  getCheckAmountAlertProps: ({
    title,
    description,
  }: Record<'title' | 'description', { text: string } | undefined>) => ({
    title: title?.text ?? description?.text,
  }),
}));

jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/StakingAmountInput',
  () => ({
    useEarnAmountBoxCarry: () => null,
    StakingAmountInput: ({
      onSelectPercentageStage,
      usePercentageKeyboardAccessory,
      inAppKeypad,
      valueProps,
    }: {
      onSelectPercentageStage: (percentage: number) => void;
      usePercentageKeyboardAccessory?: boolean;
      inAppKeypad?: boolean;
      valueProps?: { currency?: string };
    }) => {
      mockInAppKeypad = inAppKeypad;
      mockCurrency = valueProps?.currency;
      return (
        <div data-accessory={String(usePercentageKeyboardAccessory)}>
          <input aria-label="Amount" />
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

// The form's own (ManagePosition): off native it leaves the box as it is
const amountKeypad = { renderAmountBox: (box: ReactNode) => box };
const earnErrorContext = {
  amountKeypad,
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
          <AmountInputSection afterInput={<div data-testid="offer-card" />} />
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
        <AmountInputSection />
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
        <AmountInputSection afterInput={offer} />
      </ManagePositionContext.Provider>,
    );
    const button = screen.getByRole('button', { name: 'Select offer' });
    expect(screen.queryByTestId('earn-amount-error')).toBeNull();
    view.rerender(
      <ManagePositionContext.Provider value={earnErrorContext}>
        <AmountInputSection afterInput={offer} />
      </ManagePositionContext.Provider>,
    );
    expect(screen.getByTestId('earn-amount-error')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Select offer' })).toBe(button);
    fireEvent.click(button);
    expect(selectOffer).toHaveBeenCalledTimes(1);
    view.rerender(
      <ManagePositionContext.Provider value={earnReadyContext}>
        <AmountInputSection afterInput={offer} />
      </ManagePositionContext.Provider>,
    );
    expect(screen.queryByTestId('earn-amount-error')).toBeNull();
    expect(screen.getByRole('button', { name: 'Select offer' })).toBe(button);
    fireEvent.click(button);
    expect(selectOffer).toHaveBeenCalledTimes(2);
  });

  it('rejects percentage selections while approval locks the form and restores them afterward', () => {
    let amount = 0;
    const onSelectPercentageStage = jest.fn((stage: number) => {
      amount = stage;
    });
    const context = (isFormInteractionLocked: boolean) =>
      ({
        amountKeypad,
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
        <AmountInputSection />
      </ManagePositionContext.Provider>,
    );
    const percentage = screen.getByRole('button', { name: '50%' });
    expect(percentage.parentElement?.getAttribute('data-accessory')).toBe(
      'true',
    );
    fireEvent.click(percentage);
    expect(onSelectPercentageStage).toHaveBeenCalledTimes(1);
    expect(onSelectPercentageStage).toHaveBeenLastCalledWith(50);
    expect(amount).toBe(50);

    view.rerender(
      <ManagePositionContext.Provider value={lockedContext}>
        <AmountInputSection />
      </ManagePositionContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '100%' }));
    expect(onSelectPercentageStage).toHaveBeenCalledTimes(1);
    expect(amount).toBe(50);

    view.rerender(
      <ManagePositionContext.Provider value={unlockedContext}>
        <AmountInputSection />
      </ManagePositionContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '100%' }));
    expect(onSelectPercentageStage).toHaveBeenCalledTimes(2);
    expect(onSelectPercentageStage).toHaveBeenLastCalledWith(100);
    expect(amount).toBe(100);
  });
});

const nativeKeypadContext = {
  ...earnReadyContext,
  amountKeypad: {
    inputProps: { inAppKeypad: true },
    renderAmountBox: (box: ReactNode) => (
      <div data-testid="keypad-box">{box}</div>
    ),
  },
} as unknown as IManagePositionContextValue;

// OK-69465: on native the modal's form types its amount on the in-app keypad
// (in the footer), as the Earn forms do; the box keeps no system keyboard
it("draws the amount on the form's in-app keypad", () => {
  render(
    <ManagePositionContext.Provider value={nativeKeypadContext}>
      <AmountInputSection />
    </ManagePositionContext.Provider>,
  );
  expect(mockInAppKeypad).toBe(true);
  expect(
    within(screen.getByTestId('keypad-box')).getByRole('textbox'),
  ).toBeTruthy();
});

const emptyRepayContext = {
  ...earnReadyContext,
  state: {
    action: 'repay',
    amountValue: '',
    balance: '1',
    currencySymbol: '$',
  },
} as unknown as IManagePositionContextValue;

// Every window of the desktop design reads "$0.00" before an amount
it.each([
  ['the desktop design', true, '$'],
  ['a narrow web window', false, undefined],
])('shows an empty repay in %s with its currency or not', (_, gtMd, shown) => {
  mockGtMd = gtMd;
  render(
    <ManagePositionContext.Provider value={emptyRepayContext}>
      <AmountInputSection />
    </ManagePositionContext.Provider>,
  );
  expect(mockCurrency).toBe(shown);
});

// OK-70234: the desktop's button tops up what is short, so the box says how
// much, in place of the server's "Insufficient balance"
describe('an amount over what the wallet holds', () => {
  const INSUFFICIENT = 'earn.insufficient_balance';
  const loanContext = (
    state: Record<string, unknown>,
    checkAmountMessage = '',
  ) =>
    ({
      ...earnErrorContext,
      state: {
        action: 'repay',
        amountValue: '120.5',
        balance: '100',
        debtBalance: '300',
        token: { symbol: 'DAI', decimals: 18, address: '0xdai' },
        isDisabled: false,
        isInsufficientBalance: true,
        ...state,
      },
      // The server's own check of the balance comes as a warning
      actionResult: {
        isCheckAmountMessageError: Boolean(checkAmountMessage),
        checkAmountMessage,
        checkAmountAlerts: checkAmountMessage
          ? []
          : [
              { description: { text: INSUFFICIENT } },
              { title: { text: 'Paused market' } },
            ],
      },
    }) as unknown as IManagePositionContextValue;
  const renderLoan = (value: IManagePositionContextValue) =>
    render(
      <ManagePositionContext.Provider value={value}>
        <AmountInputSection />
      </ManagePositionContext.Provider>,
    );
  const notices = () =>
    screen.getAllByRole('alert').map((notice) => notice.textContent);

  it.each(['repay', 'supply'])(
    'says once how much a %s is short of on the desktop',
    (action) => {
      mockGtMd = true;
      renderLoan(loanContext({ action }));
      expect(screen.getByTestId('earn-amount-error').textContent).toBe(
        'defi_emode_amount_short__desc 20.5 DAI',
      );
      expect(notices()).toEqual(['Paused market']);
    },
  );

  // It keeps the amount off once topped up, so it shows from the start
  it('still shows any other refusal beside it', () => {
    mockGtMd = true;
    renderLoan(loanContext({ action: 'supply' }, 'Supply cap reached'));
    expect(screen.getByTestId('earn-amount-error').textContent).toBe(
      'defi_emode_amount_short__desc 20.5 DAI',
    );
    expect(notices()).toEqual(['Supply cap reached']);
  });

  // No top-up pays more than the debt
  it("keeps the server's words for a repay over the debt", () => {
    mockGtMd = true;
    renderLoan(loanContext({ amountValue: '301' }));
    expect(screen.queryByTestId('earn-amount-error')).toBeNull();
    expect(notices()).toEqual([INSUFFICIENT, 'Paused market']);
  });

  it("keeps the server's words on the phone, and for a withdrawal", () => {
    platformEnv.isNative = true;
    const phone = renderLoan(loanContext({}));
    expect(screen.queryByTestId('earn-amount-error')).toBeNull();
    expect(notices()).toEqual([INSUFFICIENT, 'Paused market']);
    phone.unmount();
    platformEnv.isNative = initialIsNative;
    mockGtMd = true;
    renderLoan(loanContext({ action: 'withdraw' }));
    expect(screen.queryByTestId('earn-amount-error')).toBeNull();
  });
});
