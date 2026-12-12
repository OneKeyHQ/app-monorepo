/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { EarnPortfolioDesktopHeader } from './EarnPortfolioDesktopHeader';

import type { IEarnAccountTotalEarned } from '../../../hooks/usePortfolioEarnings';

jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    IconButton: () => null,
    SizableText: ({
      children,
      size,
    }: {
      children?: ReactNode;
      size?: string;
    }) => <span data-size={size}>{children}</span>,
    Tooltip: () => null,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  settingsValuePersistAtom: {},
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('../../../components/desktopHome/earnDesktopColorEase', () => ({
  ANIMATE_ONLY_BG_COLOR: [],
}));
jest.mock('../../../components/desktopHome/EarnDesktopProtocolSplit', () => ({
  SkeletonLine: () => <span>skeleton</span>,
}));
jest.mock('../../../components/desktopHome/EarnEarnings24hLine', () => ({
  EarnEarnings24hLine: ({
    earnings24h,
    useDesktopHomeHint,
    large,
  }: {
    earnings24h?: string;
    useDesktopHomeHint?: boolean;
    large?: boolean;
  }) => (
    <span
      data-desktop-hint={String(useDesktopHomeHint)}
      data-large={String(Boolean(large))}
    >
      24h {earnings24h ?? 'none'}
    </span>
  ),
  TEXT_BEFORE_ICON_SPACE: 2,
}));
jest.mock('../../../components/desktopHome/EarnTickingTotal', () => ({
  TotalValue: ({ value, fontSize }: { value: number; fontSize: number }) => (
    <span data-testid="net-worth-value" data-font-size={fontSize}>
      net worth {value}
    </span>
  ),
}));
jest.mock('../../../components/EarnTotalEarned/EarnAccountTotalEarned', () => ({
  EarnAccountTotalEarnedLine: ({
    totalEarned,
    currency,
    paused,
    hiddenColor,
    lowerHiddenAsterisks,
    valueSize,
    labelSize,
  }: {
    totalEarned: IEarnAccountTotalEarned;
    currency: string;
    paused?: boolean;
    hiddenColor?: string;
    lowerHiddenAsterisks?: boolean;
    valueSize?: string;
    labelSize?: string;
  }) => (
    <span
      data-testid="total-earned-line"
      data-paused={String(paused)}
      data-hidden-color={hiddenColor}
      data-lowered={String(lowerHiddenAsterisks)}
      data-value-size={valueSize}
      data-label-size={labelSize}
    >
      {`${currency}${totalEarned.value}`}
    </span>
  ),
}));

const totalEarned: IEarnAccountTotalEarned = {
  data: {
    unit: { currency: '$' },
    sources: ['yield'],
    periods: {
      '7d': { total: '1', yield: '1', rewards: '0', loanInterest: '0' },
      '30d': { total: '2', yield: '2', rewards: '0', loanInterest: '0' },
      '365d': { total: '5', yield: '5', rewards: '0', loanInterest: '0' },
      all: { total: '12.5', yield: '12.5', rewards: '0', loanInterest: '0' },
    },
  },
  value: '12.5',
  ratePerDay: '0.2',
  asOf: 1,
};

it("keeps the day's earnings until every position is counted, then shows Total earned in their place (PORT-01)", () => {
  const view = render(
    <EarnPortfolioDesktopHeader
      netWorth="100"
      earnings24h="0.4"
      showEarnings
      isLoading={false}
    />,
  );
  expect(screen.getByText('24h 0.4')).toBeTruthy();
  expect(screen.queryByTestId('total-earned-line')).toBeNull();
  view.rerender(
    <EarnPortfolioDesktopHeader
      netWorth="100"
      earnings24h="0.4"
      totalEarned={totalEarned}
      isTotalEarnedPaused
      showEarnings
      isLoading={false}
    />,
  );
  const line = screen.getByTestId('total-earned-line');
  expect(line.textContent).toBe('$12.5');
  // It stands still off screen, and is masked the way Net Worth above it is
  expect(line.dataset.paused).toBe('true');
  expect(line.dataset.hiddenColor).toBe('$textSubdued');
  expect(line.dataset.lowered).toBe('true');
  expect(screen.queryByText('24h 0.4')).toBeNull();
  // Net Worth stands still beside it
  expect(screen.getByText('net worth 100')).toBeTruthy();
});

it("waits on the first load as the day's line does", () => {
  render(
    <EarnPortfolioDesktopHeader
      netWorth="100"
      totalEarned={totalEarned}
      showEarnings
      isLoading
    />,
  );
  // Net Worth's and the line's
  expect(screen.getAllByText('skeleton')).toHaveLength(2);
  expect(screen.queryByTestId('total-earned-line')).toBeNull();
});

it('draws the phone design top smaller on the same line, its notes opened by a press (P150)', () => {
  const view = render(
    <EarnPortfolioDesktopHeader
      phone
      netWorth="128.53"
      earnings24h="0.4"
      showEarnings
      isLoading={false}
    />,
  );
  expect(screen.getByTestId('net-worth-value').dataset.fontSize).toBe('40');
  expect(screen.getByText('defi.net_worth').dataset.size).toBe('$bodyMd');
  expect(screen.getByText('24h 0.4').dataset.desktopHint).toBe('false');
  // In Total earned's place at its size until the server counts every position
  expect(screen.getByText('24h 0.4').dataset.large).toBe('true');
  expect(screen.queryByText('earn_defi_scope_note__desc')).toBeNull();
  view.rerender(
    <EarnPortfolioDesktopHeader
      phone
      netWorth="128.53"
      totalEarned={totalEarned}
      showEarnings
      isLoading={false}
    />,
  );
  const line = screen.getByTestId('total-earned-line');
  expect(line.dataset.valueSize).toBe('$bodyLgMedium');
  expect(line.dataset.labelSize).toBe('$bodyLg');
});

it("keeps the wide layout's figure at the DeFi home's size", () => {
  render(
    <EarnPortfolioDesktopHeader
      netWorth="128.53"
      totalEarned={totalEarned}
      isLoading={false}
    />,
  );
  expect(screen.getByTestId('net-worth-value').dataset.fontSize).toBe('48');
  expect(screen.getByText('defi.net_worth').dataset.size).toBe('$bodyLgMedium');
  expect(
    screen.getByTestId('total-earned-line').dataset.valueSize,
  ).toBeUndefined();
});
