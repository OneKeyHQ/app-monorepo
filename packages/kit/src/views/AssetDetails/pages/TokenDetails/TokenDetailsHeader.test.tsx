/**
 * @jest-environment jsdom
 */
import { useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react-native';

import type { IFetchTokenDetailItem } from '@onekeyhq/shared/types/token';

import {
  TokenDetailsContext,
  buildTokenDetailsKey,
} from './TokenDetailsContext';
import TokenDetailsHeader from './TokenDetailsHeader';

import type { IProps } from '.';
import type { ITokenDetailsContextValue } from './TokenDetailsContext';

let mockHeroProps: { balanceParsed?: string };
const mockFetchTokensDetails = jest.fn<
  Promise<{ balanceParsed: string }[]>,
  [{ accountId: string; networkId: string }]
>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('./TokenDetailsBalanceHero', () => ({
  __esModule: true,
  default: (props: typeof mockHeroProps) => {
    mockHeroProps = props;
    return null;
  },
}));

// The balance request runs through the real usePromiseResult, which takes
// these hooks from the components package.
jest.mock('@onekeyhq/components', () => {
  const deferredPromiseModule = require('../../../../../../components/src/hooks/useDeferredPromise');
  const netInfoModule = require('../../../../../../components/src/hooks/useNetInfo');
  const container = ({ children }: { children?: ReactNode }) => children;
  return {
    __esModule: true,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useDeferredPromise: deferredPromiseModule.useDeferredPromise,
    useNetInfo: netInfoModule.useNetInfo,
    useClipboard: () => ({ copyText: jest.fn() }),
    DebugRenderTracker: container,
    Stack: container,
    XStack: container,
    YStack: container,
    Divider: () => null,
    Icon: () => null,
    Notice: () => null,
    SizableText: () => null,
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd' } }],
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({ defaultLogger: {} }));
jest.mock('@onekeyhq/shared/src/routes', () => ({
  EModalRoutes: {},
  EModalSignatureConfirmRoutes: {},
  EModalSwapRoutes: {},
}));
jest.mock('@onekeyhq/shared/src/style', () => ({ listItemPressStyle: {} }));
jest.mock('@onekeyhq/kit/src/components/AppPager/useAppPagerPage', () => ({
  useAppPagerPage: () => ({ isFocused: true }),
}));
jest.mock(
  '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard',
  () => ({
    blockIfWalletLocalSecretEnvelopeUnavailable: async () => false,
    useWalletLocalSecretEnvelopeIssue: () => undefined,
  }),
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
jest.mock('@onekeyhq/kit/src/hooks/useCopyAccountAddress', () => ({
  useCopyAccountAddress: () => jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/hooks/useDisplayAccountAddress', () => ({
  useDisplayAccountAddress: () => ({ hideAccountAddress: false }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useReceiveToken', () => ({
  useReceiveToken: () => ({ handleOnReceive: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useUserWalletProfile', () => ({
  useUserWalletProfile: () => ({ isSoftwareWalletOnlyUser: false }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/privacyChainPool', () => ({
  privacyChainPoolOwnerKey: () => 'pool-owner',
  usePrivacyChainPoolDisplayAtom: () => [undefined],
  withPrivacyChainPoolProvider: (component: unknown) => component,
}));
jest.mock('@onekeyhq/kit/src/utils/botWalletDisabledToast', () => ({
  showBotWalletDisabledToast: jest.fn(),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/WalletActions/RawActions',
  () => ({ RawActions: () => null }),
);
jest.mock('./ActionBuy', () => ({ __esModule: true, default: () => null }));
jest.mock('./LocalWalletPoolStatus', () => ({
  LocalWalletPoolStatus: () => null,
}));
jest.mock('./StarknetPrivacyBlock', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('./TokenDetailsDeFiBlock', () => ({
  TokenDetailsDeFiBlock: () => null,
}));
jest.mock('./TokenPrivacyPanel', () => ({ TokenPrivacyPanel: () => null }));
jest.mock('./TokenPrivacyStatus', () => ({
  TokenPrivacyPreviewEntry: () => null,
  useTokenPrivacyStatus: () => ({ state: 'idle' }),
}));
jest.mock('./useLocalWalletPool', () => ({
  resolveSelectedPoolId: () => undefined,
  useLocalWalletPool: () => ({ isReady: true, enabled: false }),
}));
jest.mock('./useTokenDetailsSwapEntry', () => ({
  useTokenDetailsSwapEntry: () => ({ pressSwap: jest.fn() }),
}));
jest.mock('./WalletTokenDividend', () => ({ WalletTokenDividend: () => null }));

const networkId = 'evm--42161';
const noop = () => {};
const noDetails = {};
const noSeq = {};

function Header({
  accountId,
  balanceRefreshSeq,
  tokenDetails = noDetails,
  isStale,
}: {
  accountId: string;
  tokenDetails?: ITokenDetailsContextValue['tokenDetails'];
  isStale?: boolean;
  balanceRefreshSeq: ITokenDetailsContextValue['balanceRefreshSeq'];
}) {
  const readTokenDetails = useCallback<
    ITokenDetailsContextValue['readTokenDetails']
  >(
    async (params) => {
      const [data] = await mockFetchTokensDetails(params);
      return isStale ? { isStale } : { data: data as IFetchTokenDetailItem };
    },
    [isStale],
  );
  const context = useMemo<ITokenDetailsContextValue>(
    () => ({
      updateTokenMetadata: noop,
      updateIsLoadingTokenDetails: noop,
      tokenDetails,
      updateTokenDetails: noop,
      batchUpdateTokenDetails: noop,
      tokenAccountMap: {},
      setTokenAccountMap: noop,
      balanceRefreshSeq,
      requestBalanceRefresh: noop,
      readTokenDetails,
    }),
    [balanceRefreshSeq, tokenDetails, readTokenDetails],
  );
  const props = {
    accountId,
    networkId,
    walletId: 'hd-1',
    tokenInfo: { address: '0xusdc', symbol: 'USDC', decimals: 6 },
  } as IProps;
  return (
    <TokenDetailsContext.Provider value={context}>
      <TokenDetailsHeader {...props} />
    </TokenDetailsContext.Provider>
  );
}

// The balance request is debounced by POLLING_DEBOUNCE_INTERVAL.
const settleBalanceRequest = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });

describe('balance refresh', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockFetchTokensDetails.mockReset();
  });

  // Declared in the block so real timers are back before the library's own
  // cleanup unmounts the header.
  afterEach(() => {
    jest.useRealTimers();
  });

  it('reads the balance again when a refresh is requested for its account and network', async () => {
    const accountId = 'account-that-sent';
    mockFetchTokensDetails
      .mockResolvedValueOnce([{ balanceParsed: '12.5' }])
      .mockResolvedValueOnce([{ balanceParsed: '0' }]);

    const { rerender } = render(
      <Header accountId={accountId} balanceRefreshSeq={{}} />,
    );
    await settleBalanceRequest();
    expect(mockFetchTokensDetails).toHaveBeenCalledTimes(1);
    expect(mockHeroProps.balanceParsed).toBe('12.5');

    rerender(
      <Header
        accountId={accountId}
        balanceRefreshSeq={{ [`${accountId}_${networkId}`]: 1 }}
      />,
    );
    await settleBalanceRequest();
    expect(mockFetchTokensDetails).toHaveBeenCalledTimes(2);
    expect(mockHeroProps.balanceParsed).toBe('0');
  });

  it('drops its response when a newer balance was already written', async () => {
    const accountId = 'account-overtaken';
    mockFetchTokensDetails.mockResolvedValue([{ balanceParsed: '12.5' }]);

    render(
      <Header
        accountId={accountId}
        balanceRefreshSeq={{}}
        tokenDetails={{
          [buildTokenDetailsKey({
            accountId,
            networkId,
            tokenAddress: '0xusdc',
          })]: {
            init: true,
            data: { balanceParsed: '0' } as IFetchTokenDetailItem,
          },
        }}
        isStale
      />,
    );
    await settleBalanceRequest();
    expect(mockFetchTokensDetails).toHaveBeenCalledTimes(1);
    expect(mockHeroProps.balanceParsed).toBe('0');
  });

  it('shows a balance read elsewhere after its own', async () => {
    const accountId = 'account-read-by-overview';
    mockFetchTokensDetails.mockResolvedValue([{ balanceParsed: '12.5' }]);
    const { rerender } = render(
      <Header accountId={accountId} balanceRefreshSeq={noSeq} />,
    );
    await settleBalanceRequest();
    expect(mockHeroProps.balanceParsed).toBe('12.5');

    rerender(
      <Header
        accountId={accountId}
        balanceRefreshSeq={noSeq}
        tokenDetails={{
          [buildTokenDetailsKey({
            accountId,
            networkId,
            tokenAddress: '0xusdc',
          })]: {
            init: true,
            data: { balanceParsed: '0' } as IFetchTokenDetailItem,
          },
        }}
      />,
    );
    expect(mockHeroProps.balanceParsed).toBe('0');
  });

  it('keeps the balance it has when the refresh is for another account or network', async () => {
    const accountId = 'account-left-alone';
    mockFetchTokensDetails.mockResolvedValue([{ balanceParsed: '12.5' }]);

    const { rerender } = render(
      <Header accountId={accountId} balanceRefreshSeq={{}} />,
    );
    await settleBalanceRequest();

    rerender(
      <Header
        accountId={accountId}
        balanceRefreshSeq={{
          [`another-account_${networkId}`]: 1,
          [`${accountId}_evm--1`]: 1,
        }}
      />,
    );
    await settleBalanceRequest();
    expect(mockFetchTokensDetails).toHaveBeenCalledTimes(1);
    expect(mockHeroProps.balanceParsed).toBe('12.5');
  });
});
