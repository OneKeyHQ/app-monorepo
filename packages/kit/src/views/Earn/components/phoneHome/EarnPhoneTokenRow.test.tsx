/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';

import { EarnPhoneTokenRow } from './EarnPhoneTokenRow';

import type { IEarnHomeListRow } from '../desktopHome/earnDesktopHome.utils';

let mockHideValue = false;
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('../desktopHome/renderEarnBonusMark', () => ({
  renderEarnBonusMark: () => null,
}));
jest.mock('../AprText', () => ({
  AprText: ({
    asset,
  }: {
    asset: { aprWithoutFee?: string; aprInfo?: { normal?: { text?: string } } };
  }) => (
    <span data-testid="apr">
      {asset.aprInfo?.normal?.text ?? asset.aprWithoutFee}
    </span>
  ),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    role,
    onPress,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: string;
    onPress?: () => void;
  }) => (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events
    <div data-testid={testID} role={role} onClick={onPress}>
      {children}
    </div>
  );
  return {
    XStack: Box,
    YStack: Box,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    NumberSizeableText: ({
      hideValue,
      children,
    }: {
      hideValue?: boolean;
      children?: ReactNode;
    }) => <span>{hideValue ? '****' : children}</span>,
  };
});

const usdc = {
  name: 'USD Coin',
  symbol: 'USDC',
  logoURI: 'usdc.png',
  aprWithoutFee: '5.2',
  protocols: [{ networkId: 'evm--1' }],
} as unknown as IEarnAvailableAsset;

const row = (overrides: Partial<IEarnHomeListRow> = {}): IEarnHomeListRow => ({
  key: 'earn:USDC',
  asset: usdc,
  isFixedRate: false,
  networkIds: ['evm--1'],
  depositedFiatValue: 0,
  tvl: 0,
  ...overrides,
});

afterEach(() => {
  mockHideValue = false;
});

it('names what the account deposited, masked behind the eye while the rate stays (P468)', () => {
  const view = render(
    <EarnPhoneTokenRow
      row={row({ depositedFiatValue: 120 })}
      showsFixedRate
      onPress={jest.fn()}
    />,
  );
  expect(screen.getByText(ETranslations.earn_deposited)).toBeTruthy();
  expect(screen.getByText('120')).toBeTruthy();
  expect(screen.getByTestId('apr').textContent).toBe('5.2');
  mockHideValue = true;
  view.rerender(
    <EarnPhoneTokenRow
      row={row({ depositedFiatValue: 121 })}
      showsFixedRate
      onPress={jest.fn()}
    />,
  );
  expect(screen.queryByText('121')).toBeNull();
  expect(screen.getByText('****')).toBeTruthy();
  expect(screen.getByTestId('apr').textContent).toBe('5.2');
});

it('marks a fixed-rate token, except under Fixed Income itself', () => {
  const fixed = row({ key: 'fixed:USDC', isFixedRate: true });
  const view = render(
    <EarnPhoneTokenRow row={fixed} showsFixedRate onPress={jest.fn()} />,
  );
  expect(screen.getByText(ETranslations.defi_fixed_rate)).toBeTruthy();
  view.rerender(
    <EarnPhoneTokenRow
      row={fixed}
      showsFixedRate={false}
      onPress={jest.fn()}
    />,
  );
  expect(screen.queryByText(ETranslations.defi_fixed_rate)).toBeNull();
});

it('shows the rate on the picked networks, a dash where nothing there pays (P472)', () => {
  const view = render(
    <EarnPhoneTokenRow
      row={row()}
      view={{ networkIds: ['evm--1'], aprRange: { min: 3, max: 4.5 } }}
      showsFixedRate
      onPress={jest.fn()}
    />,
  );
  expect(screen.getByTestId('apr').textContent).toBe('3.00% - 4.50%');
  view.rerender(
    <EarnPhoneTokenRow
      row={row()}
      view={{ networkIds: [] }}
      showsFixedRate
      onPress={jest.fn()}
    />,
  );
  expect(screen.queryByTestId('apr')).toBeNull();
  expect(screen.getByText('-')).toBeTruthy();
});

it('opens with its own row', () => {
  const onPress = jest.fn();
  const item = row();
  render(<EarnPhoneTokenRow row={item} showsFixedRate onPress={onPress} />);
  fireEvent.click(screen.getByTestId('earn-phone-row-earn:USDC'));
  expect(onPress).toHaveBeenCalledWith(item);
});
