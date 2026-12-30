/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { WALLET_TYPE_WATCHING } from '@onekeyhq/shared/src/consts/dbConsts';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import {
  HomeHeaderContainer,
  useHomeHeaderLayout,
} from './HomeHeaderContainer';

let mockWalletId: string;

function Box({ children }: { children?: ReactNode }) {
  return <div>{children}</div>;
}

jest.mock('react-intl', () => ({ useIntl: () => ({ locale: 'en-US' }) }));
jest.mock('@onekeyhq/components', () => ({
  Stack: Box,
  XStack: Box,
  YStack: Box,
  SizableText: Box,
  Icon: () => null,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { account: { wallet: { homePageViewed: jest.fn() } } },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [
    { keylessSunsetConfig: { phase: EKeylessSunsetPhase.RecoveryOnly } },
  ],
  useDevSettingsPersistAtom: () => [{}],
}));
jest.mock('../../../hooks/useHomeBalanceState', () => ({
  useHomeBalanceState: () => 'zero',
}));
jest.mock('../../../states/jotai/contexts/accountOverview', () => ({
  useWalletTopBannersAtom: () => [{ banners: [] }],
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: { wallet: { id: mockWalletId } } }),
}));
jest.mock('../components/HomeHeaderGesture', () => ({
  HomeHeaderGesture: Box,
}));
jest.mock('../components/PullToRefresh', () => ({
  onHomePageRefresh: jest.fn(),
}));
jest.mock('../components/WalletActions', () => ({
  WalletActions: () => null,
}));
jest.mock('../components/WalletBanner', () => ({
  __esModule: true,
  default: ({ hidden }: { hidden: boolean }) =>
    hidden ? null : <div>Wallet banner</div>,
}));
jest.mock('./HomeOverviewContainer', () => ({
  HomeOverviewContainer: () => <div>Balance</div>,
}));

function Header() {
  const layout = useHomeHeaderLayout();
  return <HomeHeaderContainer layout={layout} />;
}

describe('HomeHeaderContainer Keyless notice', () => {
  it('shows the sunset warning even when the regular banner is hidden', () => {
    mockWalletId = 'hd-keyless-1';
    render(<Header />);
    expect(screen.getByText('Balance')).toBeTruthy();
    expect(screen.getByText('Keyless wallet is retiring soon')).toBeTruthy();
    expect(screen.queryByText('Wallet banner')).toBeNull();
  });

  it('keeps the balance without a Keyless notice for a watched URL account', () => {
    mockWalletId = WALLET_TYPE_WATCHING;
    render(<Header />);
    expect(screen.getByText('Balance')).toBeTruthy();
    expect(screen.queryByText('Keyless wallet is retiring soon')).toBeNull();
  });
});
