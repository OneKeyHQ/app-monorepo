/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import { DeFiPortfolioStackedBar } from '@onekeyhq/kit/src/views/Home/components/DeFiListBlock/DeFiPortfolioStackedBar';
import { loadLocaleMessages } from '@onekeyhq/shared/src/locale/localeLoaders';

import { EarnDesktopHero } from './EarnDesktopHero';

import type { IEarnAccountTotalEarned } from '../../hooks/usePortfolioEarnings';

let mockHideValue = false;
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: {} }),
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatarGroup: () => null,
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('./earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
jest.mock('./earnDesktopWarm', () => ({ warmEarnPositions: jest.fn() }));
jest.mock('../../hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => true,
}));
jest.mock('./EarnDesktopRewardPills', () => ({
  EarnDesktopRewardPillsSkeleton: () => null,
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    bg,
    h,
    flex,
    position,
    testID,
    role,
    onPress,
  }: {
    children?: ReactNode;
    bg?: string;
    h?: number;
    flex?: number;
    position?: string;
    testID?: string;
    role?: string;
    onPress?: () => void;
  }) =>
    onPress ? (
      <button
        type="button"
        data-background={bg}
        data-height={h}
        data-flex={flex}
        data-position={position}
        data-testid={testID}
        role={role}
        onClick={onPress}
      >
        {children}
      </button>
    ) : (
      <div
        data-background={bg}
        data-height={h}
        data-flex={flex}
        data-position={position}
        data-testid={testID}
        role={role}
      >
        {children}
      </div>
    );

  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    Icon: () => null,
    IconButton: () => null,
    Skeleton: () => <i data-testid="skeleton" />,
    SizableText: ({
      children,
      color,
    }: {
      children?: ReactNode;
      color?: string;
    }) => <span data-color={color}>{children}</span>,
    NumberSizeableText: ({
      hideValue,
      children,
      color,
    }: {
      hideValue?: boolean;
      children?: ReactNode;
      color?: string;
    }) => <span data-color={color}>{hideValue ? '****' : children}</span>,
    Tooltip: ({
      renderTrigger,
      triggerAsChild,
    }: {
      renderTrigger: ReactNode;
      triggerAsChild?: boolean | string;
    }) => (
      <span data-trigger-as-child={String(triggerAsChild ?? '')}>
        {renderTrigger}
      </span>
    ),
    Popover: ({ renderTrigger }: { renderTrigger: ReactNode }) => renderTrigger,
    getFontSize: () => 14,
  };
});

const props: ComponentProps<typeof EarnDesktopHero> = {
  totalFiatValue: '30.45',
  hasUnpricedPosition: true,
  hasPricedPrincipal: true,
  isValueUpdating: false,
  earnings24h: '0.0034',
  hasPositions: true,
  isLoading: false,
  useDesktopHomeHint: true,
  shares: {
    top: [{ key: 'etherfi', name: 'ether.fi', percent: 100, value: 30.45 }],
    total: 30.45,
  },
  onOpenPortfolio: jest.fn(),
};

// The server's figures once it counts every position (state C)
const totalEarned = (
  overrides: Partial<IEarnAccountTotalEarned> = {},
): IEarnAccountTotalEarned => {
  const period = (total: string) => ({
    total,
    yield: total,
    rewards: '0',
    loanInterest: '0',
  });
  return {
    data: {
      unit: { currency: '$' },
      sources: ['yield'],
      periods: {
        '7d': period('0.07'),
        '30d': period('0.31'),
        '365d': period('1.21'),
        all: period('1.553180214377'),
      },
    },
    value: '1.553180214377',
    ratePerDay: '0',
    asOf: Date.now(),
    ...overrides,
  };
};

let messages: Awaited<ReturnType<typeof loadLocaleMessages>>;
beforeAll(async () => {
  messages = await loadLocaleMessages('zh-CN');
});
afterEach(() => {
  mockHideValue = false;
});

function hero(overrides: Partial<typeof props> = {}) {
  return (
    <IntlProvider locale="zh-CN" messages={messages}>
      <EarnDesktopHero {...props} {...overrides} />
    </IntlProvider>
  );
}

it('keeps the earnings row and known protocol shares when an airdrop cannot be valued', () => {
  const view = render(hero());
  expect(screen.getByText('预计 24 小时收益')).toBeTruthy();
  expect(screen.getAllByText('30.45').length).toBeGreaterThan(0);
  // Signed and green on the wide home too; under a cent, two significant
  // digits rather than "< $0.01" (PORT-03)
  expect(
    screen.getByText('+$0.0034', { selector: '[data-color="$textSuccess"]' }),
  ).toBeTruthy();
  expect(screen.getByText('ether.fi')).toBeTruthy();
  expect(screen.getByText('100.0%')).toBeTruthy();
  expect(screen.queryByText('部分记录暂时无法加载')).toBeNull();

  view.rerender(hero({ earnings24h: undefined }));
  expect(screen.getByText('预计 24 小时收益')).toBeTruthy();
  expect(screen.getByText('—')).toBeTruthy();
  expect(screen.queryByText('+$0.0034')).toBeNull();
  expect(screen.queryByText('+$0.00')).toBeNull();

  view.rerender(hero({ earnings24h: '0' }));
  expect(
    screen.getByText('+$0.00', { selector: '[data-color="$text"]' }),
  ).toBeTruthy();
  expect(screen.queryByText('—')).toBeNull();

  // A loss keeps the plain color, never green
  view.rerender(hero({ earnings24h: '-0.42' }));
  expect(
    screen.getByText('-$0.42', { selector: '[data-color="$text"]' }),
  ).toBeTruthy();
});

it('hides both the subtotal and the estimated earnings when values are hidden', () => {
  mockHideValue = true;
  const view = render(hero());
  expect(screen.getByText('预计 24 小时收益')).toBeTruthy();
  expect(screen.getAllByText('****').length).toBeGreaterThan(1);
  expect(screen.queryByText('30.45')).toBeNull();
  expect(screen.queryByText('+$0.0034')).toBeNull();
  view.rerender(hero({ earnings24h: undefined }));
  expect(screen.queryByText('—')).toBeNull();
});

it('uses neutral zero earnings and hides the allocation bar for a confirmed empty home', () => {
  const empty = {
    hasPositions: false,
    hasPricedPrincipal: false,
    hasUnpricedPosition: false,
    totalFiatValue: '0',
    earnings24h: undefined,
    shares: { top: [], total: 0 },
  };
  const view = render(
    hero({
      ...empty,
      isEmptyPortfolio: true,
      cachedShares: {
        top: [{ key: 'aave', name: 'Aave', value: 100, percent: 100 }],
        total: 100,
      },
    }),
  );
  expect(screen.getByText('预计 24 小时收益')).toBeTruthy();
  expect(
    screen.getByText('+$0.00', { selector: '[data-color="$text"]' }),
  ).toBeTruthy();
  expect(screen.queryByTestId('defi-stacked-bar-empty')).toBeNull();
  expect(screen.queryByText('Aave')).toBeNull();

  view.rerender(hero({ ...empty, hasUnpricedPosition: true }));
  expect(screen.queryByText('预计 24 小时收益')).toBeNull();
  expect(screen.queryByText('+$0.00')).toBeNull();
  expect(screen.queryByTestId('defi-stacked-bar-empty')).toBeNull();
});

it('reuses cachedShares while loading or on partial read failure, and waits for loading without cache', () => {
  const cachedShares = {
    top: [
      { key: 'aave', name: 'Aave', value: 60, percent: 60 },
      { key: 'morpho', name: 'Morpho', value: 40, percent: 40 },
    ],
    total: 100,
  };
  const view = render(
    hero({
      isLoading: true,
      shares: { top: [], total: 0 },
    }),
  );
  expect(screen.queryByText('Aave')).toBeNull();

  view.rerender(
    hero({
      isLoading: true,
      shares: { top: [], total: 0 },
      cachedShares,
    }),
  );
  expect(screen.getByText(/Aave/)).toBeTruthy();
  expect(screen.getByText(/Morpho/)).toBeTruthy();

  view.rerender(
    hero({
      isLoading: false,
      hasUnpricedPosition: true,
      earnings24h: undefined,
      shares: {
        top: [{ key: 'aave', name: 'Aave', value: 60, percent: 100 }],
        total: 60,
      },
      cachedShares,
    }),
  );
  expect(screen.getByText(/Aave/)).toBeTruthy();
  expect(screen.getByText(/Morpho/)).toBeTruthy();
});

it('shows a confirmed empty account Net Worth and +$0.00 on the phone layout, never Ready to earn', () => {
  render(
    hero({
      hasPositions: false,
      hasPricedPrincipal: false,
      hasUnpricedPosition: false,
      totalFiatValue: '0',
      earnings24h: undefined,
      shares: { top: [], total: 0 },
      isEmptyPortfolio: true,
      hidesSplit: true,
      useDesktopHomeHint: false,
    }),
  );
  expect(screen.getByText('净值')).toBeTruthy();
  expect(screen.getByText('+$0.00')).toBeTruthy();
  expect(screen.queryByText('可生息资产')).toBeNull();
});

it('keeps its rows when a read fails: the earnings line with a dash', () => {
  render(
    hero({
      hasPositions: false,
      earnings24h: undefined,
      hasReadError: true,
    }),
  );
  expect(screen.getByText('净值')).toBeTruthy();
  expect(screen.getByText('预计 24 小时收益')).toBeTruthy();
  expect(screen.getByText('—')).toBeTruthy();
});

// QA 075, 105: a subtotal standing in while the rest of the account was read
// showed a dash for the day's earnings and a gap where the split goes, as if
// there were nothing to show
it('shows the figures still on their way as loading, not as missing', () => {
  const view = render(
    hero({
      isValueUpdating: true,
      hasUnpricedPosition: false,
      earnings24h: undefined,
    }),
  );
  expect(screen.getAllByText('30.45').length).toBeGreaterThan(0);
  expect(screen.queryByText('—')).toBeNull();
  expect(screen.queryByText('预计 24 小时收益')).toBeNull();
  expect(screen.queryByText('ether.fi')).toBeNull();
  // The earnings line's bar and the split's
  expect(screen.getAllByTestId('skeleton').length).toBeGreaterThan(1);

  // Total earned is the account's own figure: it stays beside the subtotal
  view.rerender(
    hero({
      isValueUpdating: true,
      hasUnpricedPosition: false,
      earnings24h: undefined,
      totalEarned: totalEarned(),
    }),
  );
  expect(screen.getByText('累计收益')).toBeTruthy();
  expect(screen.getAllByTestId('skeleton').length).toBeGreaterThan(0);

  view.rerender(hero({ isValueUpdating: false, hasUnpricedPosition: false }));
  expect(screen.queryByTestId('skeleton')).toBeNull();
  expect(screen.getByText('预计 24 小时收益')).toBeTruthy();
  expect(screen.getByText('ether.fi')).toBeTruthy();
});

it('leaves the split out once a read has failed: a part would pass for the whole', () => {
  render(hero({ hasUnpricedPosition: true, earnings24h: undefined }));
  expect(screen.getByText('—')).toBeTruthy();
  expect(screen.queryByText('ether.fi')).toBeNull();
  expect(screen.queryByTestId('skeleton')).toBeNull();
});

it('holds Net Worth still between reads, whatever the day earns', () => {
  jest.useFakeTimers();
  try {
    render(hero({ earnings24h: '86400' }));
    const before = screen.getAllByText('30.45').length;
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(screen.getAllByText('30.45')).toHaveLength(before);
  } finally {
    jest.useRealTimers();
  }
});

it("puts Total earned in the 24h estimate's place once the server counts every position", () => {
  const view = render(hero());
  // State A: no figures from the server, the estimate stays
  expect(screen.getByText('预计 24 小时收益')).toBeTruthy();
  expect(screen.queryByText('累计收益')).toBeNull();

  view.rerender(hero({ totalEarned: totalEarned() }));
  expect(screen.getByText('累计收益')).toBeTruthy();
  expect(
    screen.getByText('+$1.55', { selector: '[data-color="$textSuccess"]' }),
  ).toBeTruthy();
  // No 24h figure under the Total earned label
  expect(screen.queryByText('预计 24 小时收益')).toBeNull();
  expect(screen.queryByText('+$0.0034')).toBeNull();
  expect(
    screen.getByTestId('earn-total-earned-trigger').getAttribute('role'),
  ).toBe('button');
});

it('masks Total earned with the figures above it, and opens nothing', () => {
  mockHideValue = true;
  render(hero({ totalEarned: totalEarned() }));
  expect(screen.getByText('累计收益')).toBeTruthy();
  expect(screen.queryByText('+$1.55')).toBeNull();
  expect(
    screen.getAllByText('****', { selector: '[data-color="$textSubdued"]' })
      .length,
  ).toBeGreaterThan(0);
  expect(
    screen.getByTestId('earn-total-earned-trigger').getAttribute('role'),
  ).toBeNull();
});

it('reads a plain $0.00 for a confirmed empty account that never earned', () => {
  render(
    hero({
      hasPositions: false,
      hasPricedPrincipal: false,
      hasUnpricedPosition: false,
      totalFiatValue: '0',
      earnings24h: undefined,
      shares: { top: [], total: 0 },
      isEmptyPortfolio: true,
      totalEarned: totalEarned({
        data: {
          unit: { currency: '$' },
          sources: [],
          periods: {
            '7d': { total: '0', yield: '0', rewards: '0', loanInterest: '0' },
            '30d': { total: '0', yield: '0', rewards: '0', loanInterest: '0' },
            '365d': {
              total: '0',
              yield: '0',
              rewards: '0',
              loanInterest: '0',
            },
            all: { total: '0', yield: '0', rewards: '0', loanInterest: '0' },
          },
        },
        value: '0',
      }),
    }),
  );
  expect(
    screen.getByText('$0.00', { selector: '[data-color="$text"]' }),
  ).toBeTruthy();
  expect(screen.getByText('累计收益')).toBeTruthy();
  expect(screen.queryByText('+$0.00')).toBeNull();
  expect(
    screen.getByTestId('earn-total-earned-trigger').getAttribute('role'),
  ).toBeNull();
});

it('attaches Tooltip with triggerAsChild="except-style" directly to flex=1 bar segments so slice clicks work on Desktop/Web', () => {
  const onPressSlice = jest.fn();
  render(
    <IntlProvider locale="zh-CN" messages={messages}>
      <DeFiPortfolioStackedBar
        onPressSlice={onPressSlice}
        slices={[
          {
            key: 'morpho',
            label: 'Morpho',
            percent: 70,
            netWorth: 70,
            colorToken: '$chart1',
            networkIds: ['evm--1'],
            protocolKeys: ['morpho'],
          },
          {
            key: 'others',
            label: 'Others',
            percent: 30,
            netWorth: 30,
            colorToken: '$chart2',
            networkIds: ['evm--8453'],
            protocolKeys: ['aave', 'spark'],
          },
        ]}
      />
    </IntlProvider>,
  );

  const segment = screen.getByTestId('defi-stacked-bar-segment-morpho');
  expect(segment.getAttribute('data-flex')).toBe('1');
  expect(segment.getAttribute('data-position')).toBeNull();
  expect(segment.parentElement?.getAttribute('data-trigger-as-child')).toBe(
    'except-style',
  );

  fireEvent.click(segment);
  expect(onPressSlice).toHaveBeenLastCalledWith(['morpho']);

  fireEvent.click(screen.getByTestId('defi-stacked-bar-segment-others'));
  expect(onPressSlice).toHaveBeenLastCalledWith(['aave', 'spark']);

  fireEvent.click(screen.getByTestId('defi-stacked-bar-legend-morpho'));
  expect(onPressSlice).toHaveBeenLastCalledWith(['morpho']);
});
