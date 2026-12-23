import type { ReactNode } from 'react';

import { render } from '@testing-library/react-native';

import type { IAccountToken } from '@onekeyhq/shared/types/token';

import TokenDetailsOverview from './TokenDetailsOverview';

let mockTabFocused = true;
const mockUseAggregateBalanceRefresh = jest.fn<void, [unknown]>();

jest.mock('./useAggregateBalanceRefresh', () => ({
  useAggregateBalanceRefresh: (params: unknown) =>
    mockUseAggregateBalanceRefresh(params),
}));
jest.mock('@onekeyhq/kit/src/components/AppPager/useAppPagerPage', () => ({
  useAppPagerPage: () => ({ isFocused: mockTabFocused }),
}));

jest.mock('@onekeyfe/react-native-native-list', () => ({
  NativeList: () => null,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  LazyTooltip: () => null,
  Notice: () => null,
  SizableText: () => null,
  Stack: ({ children }: { children?: ReactNode }) => children,
  Toast: {},
  useTheme: () => new Proxy({}, { get: () => ({ val: '#000' }) }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({ defaultLogger: {} }));
jest.mock('@onekeyhq/shared/src/routes', () => ({
  EAssetSelectorRoutes: {},
  EModalReceiveRoutes: {},
  EModalRoutes: {},
  EModalSignatureConfirmRoutes: {},
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd' } }],
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/components/AppPager/AppPagerContent', () => ({
  AppPagerContent: ({ children }: { children: ReactNode }) => children,
}));
jest.mock(
  '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard',
  () => ({ blockIfWalletLocalSecretEnvelopeUnavailable: async () => false }),
);
jest.mock('@onekeyhq/kit/src/components/ReviewControl', () => ({
  ReviewControl: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus', () => ({
  useBotWalletDeactivatedStatus: () => ({
    isBotWallet: false,
    isBotWalletDeactivated: false,
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ isLoading: false }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('@onekeyhq/kit/src/hooks/useUserWalletProfile', () => ({
  useUserWalletProfile: () => ({ isSoftwareWalletOnlyUser: false }),
}));
jest.mock('@onekeyhq/kit/src/utils/botWalletDisabledToast', () => ({
  showBotWalletDisabledToast: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/utils/fiatConvert', () => ({
  convertFiat: jest.fn(),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/DeFiListBlock/formatPortfolioPercent',
  () => ({ formatPortfolioPercent: jest.fn() }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/WalletActions/RawActions',
  () => ({ RawActions: () => null }),
);
jest.mock('./ActionBuy', () => ({ openFiatCryptoWidget: jest.fn() }));
jest.mock('./TokenDetailsBalanceHero', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('./TokenDetailsContext', () => ({
  useTokenDetailsContext: () => ({ updateTokenDetails: jest.fn() }),
}));
jest.mock('./TokenDetailsDeFiBlock', () => ({
  TokenDetailsDeFiBlock: () => null,
}));
jest.mock('./TokenDetailsHeader', () => ({
  pushSwapFromTokenDetails: jest.fn(),
}));
jest.mock('./useAggregateTokenDetails', () => ({
  useAggregateTokenDetails: () => ({ rows: [], hasBalanceData: false }),
}));
jest.mock('./useTokenDetailsSwapEntry', () => ({
  useTokenDetailsSwapEntry: () => ({ pressSwap: jest.fn() }),
}));

const tokens = [
  { $key: 'arbitrum-usdc', accountId: 'evm-account', networkId: 'evm--42161' },
  { $key: 'base-usdc', accountId: 'evm-account', networkId: 'evm--8453' },
] as IAccountToken[];

const renderOverview = () => (
  <TokenDetailsOverview
    accountId="home-account"
    networkId="aggregate--0"
    walletId="hd-1"
    tokenInfo={{ $key: 'usdc', symbol: 'USDC' } as IAccountToken}
    tokens={tokens}
    isAllNetworks
    // A new callback each time, so a rerender gets past the memo.
    onSelectToken={() => {}}
  />
);

it('keeps the member balances current only while it is the tab in view', () => {
  mockTabFocused = true;
  const { rerender } = render(renderOverview());
  expect(mockUseAggregateBalanceRefresh).toHaveBeenLastCalledWith({
    accountId: 'home-account',
    tokens,
    isAllNetworks: true,
    isActive: true,
  });

  mockTabFocused = false;
  rerender(renderOverview());
  expect(mockUseAggregateBalanceRefresh).toHaveBeenLastCalledWith({
    accountId: 'home-account',
    tokens,
    isAllNetworks: true,
    isActive: false,
  });
});
