/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { LoanPhoneMarketCard } from './LoansSheetPhoneLayout';

import type { ILoanRouteItem } from '../LoanRouterParts';

type IBoxProps = {
  children?: ReactNode;
  testID?: string;
  opacity?: number;
  onPress?: () => void;
  'aria-disabled'?: boolean;
};

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    opacity,
    onPress,
    'aria-disabled': ariaDisabled,
  }: IBoxProps) =>
    onPress ? (
      <button
        type="button"
        data-testid={testID}
        aria-disabled={ariaDisabled}
        onClick={onPress}
      >
        {children}
      </button>
    ) : (
      <div
        data-testid={testID}
        data-opacity={opacity}
        aria-disabled={ariaDisabled}
      >
        {children}
      </div>
    );
  return {
    Icon: () => null,
    SizableText: Box,
    Skeleton: () => null,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('../../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({ aYear: 'a year' }),
}));
jest.mock('../../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => undefined,
}));
jest.mock('../../EarnRouter/phone/EarnSheetPhoneLayout', () => ({
  EarnPhoneContent: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
}));
jest.mock('../LoanRouterParts', () => ({
  LoanMarketCell: ({ route }: { route: { marketLabel: string } }) => (
    <span>{route.marketLabel}</span>
  ),
  formatLoanNet: (value: number) => `${value} a year`,
  formatLoanPercent: (value?: number) => `${value ?? '-'}%`,
  getLoanBlockText: ({ block }: { block: { kind: string } }) =>
    `blocked: ${block.kind}`,
  isLoanGain: (value?: number) => (value ?? 0) > 0,
}));
jest.mock('../loanToneColors', () => ({
  useLoanToneColors: () => ({ note: 'orange' }),
}));

const itemOf = (block?: { kind: string }) =>
  ({
    route: { key: 'aave', marketLabel: 'Aave Core' },
    metrics: { netApy: 3.2, block },
  }) as unknown as ILoanRouteItem;

function renderCard({
  item = itemOf(),
  isLoading = false,
  disabled = false,
  onPress = jest.fn(),
}: {
  item?: ILoanRouteItem;
  isLoading?: boolean;
  disabled?: boolean;
  onPress?: jest.Mock;
} = {}) {
  render(
    <LoanPhoneMarketCard
      item={item}
      isLoading={isLoading}
      currency="$"
      disabled={disabled}
      onPress={onPress}
    />,
  );
  return onPress;
}

describe('LoanPhoneMarketCard', () => {
  it('reads the market the panel is on with its Net APY, and opens the Markets page (P430, P432)', () => {
    const onPress = renderCard();
    const card = screen.getByTestId('earn-loan-phone-market');
    expect(card.textContent).toContain('Aave Core');
    expect(card.textContent).toContain('3.2%');
    // The rate alone: no label under it (12-08)
    expect(card.textContent).toBe('Aave Core3.2%');
    expect(screen.queryByTestId('earn-loan-phone-market-reason')).toBeNull();
    fireEvent.click(card);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("dims a market that can't take the plan and says why in one line, the Markets page a press away (LOANS-14)", () => {
    const onPress = renderCard({ item: itemOf({ kind: 'maxLtv' }) });
    expect(
      screen.getByTestId('earn-loan-phone-market-reason').textContent,
    ).toBe('blocked: maxLtv');
    expect(
      screen.getByText('Aave Core').parentElement?.getAttribute('data-opacity'),
    ).toBe('0.6');
    fireEvent.click(screen.getByTestId('earn-loan-phone-market'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not repeat the LTV warning when the borrow box shows the deficit threshold', () => {
    const item = itemOf({ kind: 'maxLtv' });
    item.metrics.supplyThreshold = '10.00';
    renderCard({ item });
    expect(screen.queryByTestId('earn-loan-phone-market-reason')).toBeNull();
    expect(
      screen.getByText('Aave Core').parentElement?.getAttribute('data-opacity'),
    ).toBe('0.6');
  });

  it('keeps its room while the markets load (P437)', () => {
    renderCard({ isLoading: true });
    expect(screen.getByTestId('earn-loan-phone-market-loading')).toBeTruthy();
    expect(screen.queryByTestId('earn-loan-phone-market')).toBeNull();
  });

  it('holds while a press runs', () => {
    const onPress = renderCard({ disabled: true });
    const card = screen.getByTestId('earn-loan-phone-market');
    expect(card.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(card);
    expect(onPress).not.toHaveBeenCalled();
  });
});
