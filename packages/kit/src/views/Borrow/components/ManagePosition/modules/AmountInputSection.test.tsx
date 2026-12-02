/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { ManagePositionContext } from '../ManagePositionContext';

import { AmountInputSection } from './AmountInputSection';

import type { IManagePositionContextValue } from '../types';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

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

jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({
    EarnText: () => null,
  }),
);

jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/StakingAmountInput',
  () => ({
    StakingAmountInput: ({
      onSelectPercentageStage,
      onAmountFocusChange,
      usePercentageKeyboardAccessory,
    }: {
      onSelectPercentageStage: (percentage: number) => void;
      onAmountFocusChange: (inputId: string, focused: boolean) => void;
      usePercentageKeyboardAccessory?: boolean;
    }) => (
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
    ),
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

describe('Borrow percentage input', () => {
  it.each([true, false])(
    'places the Earn amount error around the offer according to desktop=%s',
    (isDesktop) => {
      const wasDesktop = platformEnv.isDesktop;
      platformEnv.isDesktop = isDesktop;
      try {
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
            error.compareDocumentPosition(offer) &
            Node.DOCUMENT_POSITION_FOLLOWING,
          ),
        ).toBe(isDesktop);
      } finally {
        platformEnv.isDesktop = wasDesktop;
      }
    },
  );

  it('keeps the desktop offer interactive while an amount error appears and clears', () => {
    const wasDesktop = platformEnv.isDesktop;
    platformEnv.isDesktop = true;
    try {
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
    } finally {
      platformEnv.isDesktop = wasDesktop;
    }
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
