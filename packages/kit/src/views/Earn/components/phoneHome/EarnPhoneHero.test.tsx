/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import { loadLocaleMessages } from '@onekeyhq/shared/src/locale/localeLoaders';

import { EarnTestIDs } from '../../testIDs';

import { EarnPhoneHero } from './EarnPhoneHero';

import type { IEarnAccountTotalEarned } from '../../hooks/usePortfolioEarnings';

let mockHideValue = false;
const mockSetHideValue = jest.fn();
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
  settingsValuePersistAtom: {
    get: async () => ({ hideValue: mockHideValue }),
    set: async (value: { hideValue: boolean }) => {
      mockSetHideValue(value);
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('../desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => false,
}));
jest.mock('../../pages/EarnPositions/desktop/EarnPortfolioOverview', () => ({
  usePortfolioValueShares: () => ({ top: [], total: 0 }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    bg,
    h,
    testID,
    role,
    onPress,
    'aria-label': label,
  }: {
    children?: ReactNode;
    bg?: string;
    h?: number;
    testID?: string;
    role?: string;
    onPress?: () => void;
    'aria-label'?: string;
  }) => (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events
    <div
      data-background={bg}
      data-height={h}
      data-testid={testID}
      role={role}
      aria-label={label}
      onClick={onPress}
    >
      {children}
    </div>
  );

  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    Icon: () => null,
    IconButton: ({
      testID,
      onPress,
      'aria-label': label,
    }: {
      testID?: string;
      onPress?: () => void;
      'aria-label'?: string;
    }) => (
      <button
        type="button"
        data-testid={testID}
        aria-label={label}
        onClick={onPress}
      />
    ),
    Skeleton: () => <span data-testid="skeleton" />,
    SegmentControl: () => null,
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
    Tooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => renderTrigger,
    Popover: ({ renderTrigger }: { renderTrigger: ReactNode }) => renderTrigger,
    PROPORTIONAL_NUMS: {},
    getFontSize: () => 14,
  };
});

const props: ComponentProps<typeof EarnPhoneHero> = {
  totalFiatValue: '30.45',
  hasUnpricedPosition: false,
  hasPricedPrincipal: true,
  isValueUpdating: false,
  earnings24h: '0.0034',
  hasPositions: true,
  isEmptyPortfolio: false,
  hasReadError: false,
  isLoading: false,
  shares: {
    top: [{ key: 'etherfi', name: 'ether.fi', percent: 100, value: 30.45 }],
    total: 30.45,
  },
  onOpenPortfolio: jest.fn(),
};

// The server's figures once it counts every position (state C)
const totalEarned = (): IEarnAccountTotalEarned => {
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
  };
};

let messages: Awaited<ReturnType<typeof loadLocaleMessages>>;
beforeAll(async () => {
  messages = await loadLocaleMessages('zh-CN');
});
afterEach(() => {
  mockHideValue = false;
  mockSetHideValue.mockReset();
});

function hero(overrides: Partial<typeof props> = {}) {
  return (
    <IntlProvider locale="zh-CN" messages={messages}>
      <EarnPhoneHero {...props} {...overrides} />
    </IntlProvider>
  );
}

it('labels the 24h estimate until the server counts every position (P469)', () => {
  render(hero());
  expect(screen.getByText('净值')).toBeTruthy();
  expect(screen.getAllByText('30.45').length).toBeGreaterThan(0);
  expect(screen.getByText('预计 24 小时收益')).toBeTruthy();
  expect(
    screen.getByText('+$0.0034', { selector: '[data-color="$textSuccess"]' }),
  ).toBeTruthy();
  // The split by protocol (P470)
  expect(screen.getByTestId('earn-phone-shares')).toBeTruthy();
  expect(screen.getByText('ether.fi')).toBeTruthy();
  expect(screen.getByText('100%')).toBeTruthy();
});

it("puts Total earned in the estimate's place, never a 24h figure under its label", () => {
  render(hero({ totalEarned: totalEarned() }));
  expect(screen.getByText('累计收益')).toBeTruthy();
  expect(
    screen.getByText('+$1.55', { selector: '[data-color="$textSuccess"]' }),
  ).toBeTruthy();
  expect(screen.queryByText('预计 24 小时收益')).toBeNull();
  expect(screen.queryByText('+$0.0034')).toBeNull();
});

it('hides every amount behind the eye while the shares stay (P468)', () => {
  mockHideValue = true;
  const view = render(hero());
  expect(screen.queryByText('30.45')).toBeNull();
  expect(screen.queryByText('+$0.0034')).toBeNull();
  expect(screen.getAllByText('****').length).toBeGreaterThan(1);
  expect(screen.getByText('100%')).toBeTruthy();
  view.rerender(hero({ totalEarned: totalEarned() }));
  expect(screen.queryByText('+$1.55')).toBeNull();
  // Masked, Total earned opens no window
  expect(
    screen.getByTestId('earn-total-earned-trigger').getAttribute('role'),
  ).toBeNull();
});

it('turns the eye over the stored setting', async () => {
  render(hero());
  fireEvent.click(screen.getByTestId('earn-phone-hide-value'));
  await Promise.resolve();
  await Promise.resolve();
  expect(mockSetHideValue).toHaveBeenCalledWith({ hideValue: true });
});

it("shows an empty account's hero at zero with the bare track (P467)", () => {
  render(
    hero({
      hasPositions: false,
      hasPricedPrincipal: false,
      totalFiatValue: '0',
      earnings24h: undefined,
      shares: { top: [], total: 0 },
      isEmptyPortfolio: true,
    }),
  );
  expect(screen.getByText('净值')).toBeTruthy();
  expect(screen.getByText('预计 24 小时收益')).toBeTruthy();
  expect(
    screen.getByText('+$0.00', { selector: '[data-color="$text"]' }),
  ).toBeTruthy();
  expect(screen.getByTestId('earn-phone-shares-empty')).toBeTruthy();
});

it('keeps its rows when a read fails, a dash for what it could not read', () => {
  render(
    hero({
      hasPositions: false,
      hasUnpricedPosition: true,
      hasPricedPrincipal: false,
      earnings24h: undefined,
      hasReadError: true,
    }),
  );
  expect(screen.getByText('预计 24 小时收益')).toBeTruthy();
  expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  expect(screen.queryByText('30.45')).toBeNull();
});

it('opens My portfolio from the figure, and refreshes only where asked', () => {
  const onOpenPortfolio = jest.fn();
  const onRefresh = jest.fn();
  const view = render(hero({ onOpenPortfolio }));
  // Native refreshes by pulling down
  expect(screen.queryByTestId('earn-phone-refresh')).toBeNull();
  fireEvent.click(screen.getByTestId(EarnTestIDs.portfolioEntry));
  expect(onOpenPortfolio).toHaveBeenCalledTimes(1);
  view.rerender(hero({ onOpenPortfolio, onRefresh }));
  fireEvent.click(screen.getByTestId('earn-phone-refresh'));
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

it('draws skeletons in place of the figures while they load', () => {
  render(hero({ isLoading: true, rewards: <span>rewards</span> }));
  expect(screen.getByText('净值')).toBeTruthy();
  expect(screen.queryByText('30.45')).toBeNull();
  expect(screen.queryByText('预计 24 小时收益')).toBeNull();
  expect(screen.queryByText('rewards')).toBeNull();
  expect(screen.getAllByTestId('skeleton').length).toBeGreaterThan(1);
});
