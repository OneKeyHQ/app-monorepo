/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { PortfolioTotalsHeader } from './PortfolioTotalsHeader';

import type { IEarnAccountTotalEarned } from '../../../hooks/usePortfolioEarnings';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    flexShrink,
    minWidth,
  }: {
    children?: ReactNode;
    flexShrink?: number;
    minWidth?: number;
  }) => (
    <div
      data-flex-shrink={
        flexShrink !== undefined ? String(flexShrink) : undefined
      }
      data-min-width={minWidth !== undefined ? String(minWidth) : undefined}
    >
      {children}
    </div>
  );
  return {
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Skeleton: () => null,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ symbol: '$' }),
}));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/DottedUnderline',
  () => ({
    DottedUnderlineText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnTooltip',
  () => ({
    EarnTooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => (
      <>{renderTrigger}</>
    ),
  }),
);
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('../../../components/EarnTotalEarned/EarnAccountTotalEarned', () => ({
  EarnAccountTotalEarnedLine: ({
    totalEarned,
    currency,
    paused,
  }: {
    totalEarned: IEarnAccountTotalEarned;
    currency: string;
    paused?: boolean;
  }) => (
    <span data-testid="total-earned-line" data-paused={String(paused)}>
      {`${currency}${totalEarned.value}`}
    </span>
  ),
}));

const totalEarned = {
  value: '12.5',
  ratePerDay: '0.2',
  asOf: 1,
} as IEarnAccountTotalEarned;

it('puts Total earned under the first figure once every position is counted (P150), and not before', () => {
  const view = render(
    <PortfolioTotalsHeader defiAssetsFiatValue="100" rewardsFiatValue="4" />,
  );
  expect(screen.queryByTestId('total-earned-line')).toBeNull();
  view.rerender(
    <PortfolioTotalsHeader
      defiAssetsFiatValue="100"
      rewardsFiatValue="4"
      totalEarned={totalEarned}
      isTotalEarnedPaused={false}
    />,
  );
  const line = screen.getByTestId('total-earned-line');
  expect(line.textContent).toBe('$12.5');
  expect(line.dataset.paused).toBe('false');
  // In the DeFi Assets cell, under its figure, not in the Rewards one
  const cell = line.parentElement?.textContent ?? '';
  expect(cell).toContain('earn_defi_assets__title');
  expect(cell.indexOf('100')).toBeLessThan(cell.indexOf('$12.5'));
  expect(screen.getByText('referral_earnings__title')).toBeTruthy();
  expect(cell).not.toContain('referral_earnings__title');
});

it('waits for the first figure on a first load', () => {
  render(
    <PortfolioTotalsHeader
      defiAssetsFiatValue="100"
      totalEarned={totalEarned}
      isLoading
    />,
  );
  expect(screen.queryByTestId('total-earned-line')).toBeNull();
});

it('constrains the DeFi Assets figure box so the retry button does not overflow into Rewards or multi-line Total earned (OK-69470)', () => {
  render(
    <PortfolioTotalsHeader
      defiAssetsFiatValue="1206756.32"
      rewardsFiatValue="10.55"
      totalEarned={totalEarned}
      isTotalEarnedPaused={false}
      refreshButton={<button type="button">refresh</button>}
    />,
  );
  const figureEl = screen.getByText('1206756.32');
  const buttonEl = screen.getByText('refresh');
  const earnedEl = screen.getByTestId('total-earned-line');
  expect(figureEl.parentElement?.dataset).toMatchObject({
    flexShrink: '1',
    minWidth: '0',
  });
  expect(buttonEl.parentElement?.dataset).toMatchObject({
    flexShrink: '0',
  });
  // Refresh button sits inside the figure row above Total earned, never inside the multi-line Total earned container
  expect(figureEl.parentElement?.parentElement).toBe(
    buttonEl.parentElement?.parentElement,
  );
  expect(figureEl.parentElement?.parentElement?.contains(earnedEl)).toBe(false);
  expect(screen.getByText('10.55')).toBeTruthy();
});
