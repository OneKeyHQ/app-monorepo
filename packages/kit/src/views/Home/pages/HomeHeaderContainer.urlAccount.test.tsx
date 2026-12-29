/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { HomeHeaderContainer } from './HomeHeaderContainer';

import type { IHomeHeaderContainerProps } from './HomeHeaderContainer';

let mockSceneName = EAccountSelectorSceneName.home;

function Box({ children }: { children?: ReactNode }) {
  return <div>{children}</div>;
}

jest.mock('@onekeyhq/components', () => ({
  Stack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  XStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  useMedia: () => ({ gtLg: false }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { account: { wallet: { homePageViewed: jest.fn() } } },
}));
jest.mock(
  '../../../components/TabPageHeader/components/WalletConnectionGroup',
  () => ({
    HomeBalanceAccountTrigger: () => <div>Account trigger</div>,
  }),
);
jest.mock('../../../hooks/useHomeBalanceState', () => ({
  useHomeBalanceState: () => 'positive',
}));
jest.mock('../../../states/jotai/contexts/accountOverview', () => ({
  useWalletTopBannersAtom: () => [[]],
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useAccountSelectorSceneInfo: () => ({ sceneName: mockSceneName }),
  useActiveAccount: () => ({ activeAccount: {} }),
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
  default: () => null,
}));
jest.mock('./homeHeaderMotion', () => ({
  useHomeHeaderInMotion: () => false,
}));
jest.mock('./HomeOverviewContainer', () => ({
  HomeOverviewContainer: () => <div>Balance</div>,
}));

const layout = {
  wallet: undefined,
  isWalletNotBackedUp: false,
  homeBalanceState: 'positive',
  shouldShowBanner: false,
  nativeMinHeight: undefined,
  onActionsPresentationChange: jest.fn(),
} as unknown as IHomeHeaderContainerProps['layout'];

// OK-69392: an address opened from a link shows no account name above its
// balance on phones; the wallet's own home keeps its account button
describe('HomeHeaderContainer account button', () => {
  beforeEach(() => {
    platformEnv.isNative = true;
  });

  it('keeps the account button on the home page', () => {
    mockSceneName = EAccountSelectorSceneName.home;
    render(<HomeHeaderContainer layout={layout} />);
    expect(screen.getByText('Account trigger')).toBeTruthy();
    expect(screen.getByText('Balance')).toBeTruthy();
  });

  it('hides the account name of an address opened from a link', () => {
    mockSceneName = EAccountSelectorSceneName.homeUrlAccount;
    render(<HomeHeaderContainer layout={layout} />);
    expect(screen.queryByText('Account trigger')).toBeNull();
    expect(screen.getByText('Balance')).toBeTruthy();
  });
});
