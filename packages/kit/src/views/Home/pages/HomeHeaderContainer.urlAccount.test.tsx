/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { HomeHeaderContainer } from './HomeHeaderContainer';

import type { IHomeHeaderContainerProps } from './HomeHeaderContainer';

let mockSceneName = EAccountSelectorSceneName.home;
let mockWalletId: string | undefined;
const mockNavigation = { pushModal: jest.fn() };
const mockLoadMigration = jest.fn();
const mockOpenKeylessMigration = jest.fn();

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
  Button: ({
    children,
    onPress,
  }: {
    children: ReactNode;
    onPress: () => void;
  }) => (
    <button type="button" onClick={onPress}>
      {children}
    </button>
  ),
  useMedia: () => ({ gtLg: false }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [
    { keylessSunsetConfig: { phase: EKeylessSunsetPhase.RecoveryOnly } },
  ],
  useDevSettingsPersistAtom: () => [{}],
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
  useActiveAccount: () => ({ activeAccount: { wallet: { id: mockWalletId } } }),
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('../../KeylessMigration/openKeylessMigration', () => {
  mockLoadMigration();
  return { openKeylessMigration: mockOpenKeylessMigration };
});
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
    mockWalletId = undefined;
    mockSceneName = EAccountSelectorSceneName.home;
  });

  it('keeps the account button on the home page', () => {
    render(<HomeHeaderContainer layout={layout} />);
    expect(screen.getByText('Account trigger')).toBeTruthy();
    expect(screen.getByText('Balance')).toBeTruthy();
  });

  it('defers migration until the Keyless action is pressed even when ordinary banners are hidden', async () => {
    mockWalletId = 'hd-keyless-1';
    render(<HomeHeaderContainer layout={layout} />);
    expect(screen.queryByText('Wallet banner')).toBeNull();
    expect(
      require.cache[
        require.resolve('../../KeylessMigration/transfer/transferCopy')
      ],
    ).toBeUndefined();
    expect(mockLoadMigration).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Transfer Assets' }));
    await waitFor(() => {
      expect(mockOpenKeylessMigration).toHaveBeenCalledWith(
        mockNavigation,
        mockWalletId,
      );
    });
    expect(mockLoadMigration).toHaveBeenCalledTimes(1);
  });

  it('hides the account name of an address opened from a link', () => {
    mockSceneName = EAccountSelectorSceneName.homeUrlAccount;
    mockWalletId = 'watching';
    render(<HomeHeaderContainer layout={layout} />);
    expect(screen.queryByText('Account trigger')).toBeNull();
    expect(screen.queryByText('Transfer Assets')).toBeNull();
    expect(screen.getByText('Balance')).toBeTruthy();
  });
});
