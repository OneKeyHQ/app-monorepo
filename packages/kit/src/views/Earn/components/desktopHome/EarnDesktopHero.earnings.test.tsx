/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import { loadLocaleMessages } from '@onekeyhq/shared/src/locale/localeLoaders';

import { EarnDesktopHero } from './EarnDesktopHero';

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
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('./earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
jest.mock('./earnDesktopWarm', () => ({ warmEarnPositions: jest.fn() }));
jest.mock('./EarnDesktopRewardPills', () => ({
  EarnDesktopRewardPillsSkeleton: () => null,
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    bg,
    h,
  }: {
    children?: ReactNode;
    bg?: string;
    h?: number;
  }) => (
    <div data-background={bg} data-height={h}>
      {children}
    </div>
  );

  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    Icon: () => null,
    IconButton: () => null,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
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
    getFontSize: () => 14,
  };
});

const props: ComponentProps<typeof EarnDesktopHero> = {
  totalFiatValue: '30.45',
  hasUnpricedPosition: true,
  hasPricedPrincipal: true,
  isValueUpdating: false,
  earnings24h: '0.0034',
  borrowInterest24h: 0,
  hasPositions: true,
  isLoading: false,
  isActive: false,
  useDesktopHomeHint: true,
  shares: {
    top: [{ key: 'etherfi', name: 'ether.fi', percent: 100, value: 30.45 }],
    total: 30.45,
  },
  onOpenPortfolio: jest.fn(),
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
  expect(screen.getByText('0.0034')).toBeTruthy();
  expect(screen.getByText('ether.fi')).toBeTruthy();
  expect(screen.getByText('100%')).toBeTruthy();
  expect(screen.queryByText('部分记录暂时无法加载')).toBeNull();

  view.rerender(hero({ earnings24h: undefined }));
  expect(screen.getByText('预计 24 小时收益')).toBeTruthy();
  expect(screen.getByText('—')).toBeTruthy();
  expect(screen.queryByText('0.0034')).toBeNull();
  expect(screen.queryByText('0')).toBeNull();

  view.rerender(hero({ earnings24h: '0' }));
  expect(screen.getByText('0')).toBeTruthy();
  expect(screen.queryByText('—')).toBeNull();
});

it('hides both the subtotal and the estimated earnings when values are hidden', () => {
  mockHideValue = true;
  const view = render(hero());
  expect(screen.getByText('预计 24 小时收益')).toBeTruthy();
  expect(screen.getAllByText('****').length).toBeGreaterThan(1);
  expect(screen.queryByText('30.45')).toBeNull();
  expect(screen.queryByText('0.0034')).toBeNull();
  view.rerender(hero({ earnings24h: undefined }));
  expect(screen.queryByText('—')).toBeNull();
});

it('uses neutral zero earnings and an empty allocation bar only for a confirmed empty home', () => {
  const empty = {
    hasPositions: false,
    hasPricedPrincipal: false,
    hasUnpricedPosition: false,
    totalFiatValue: '0',
    earnings24h: undefined,
    shares: { top: [], total: 0 },
  };
  const view = render(hero({ ...empty, isEmptyPortfolio: true }));
  const bar = '[data-background="$neutral4"][data-height="10"]';
  expect(screen.getByText('预计 24 小时收益')).toBeTruthy();
  expect(
    screen.getByText('0', { selector: '[data-color="$text"]' }),
  ).toBeTruthy();
  expect(view.container.querySelector(bar)).toBeTruthy();

  view.rerender(hero({ ...empty, hasUnpricedPosition: true }));
  expect(screen.queryByText('预计 24 小时收益')).toBeNull();
  expect(screen.queryByText('0')).toBeNull();
  expect(view.container.querySelector(bar)).toBeNull();
});
