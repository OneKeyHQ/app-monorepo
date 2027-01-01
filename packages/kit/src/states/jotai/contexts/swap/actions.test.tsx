/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';
import { createStore } from 'jotai';

import type { IAccountSelectorActiveAccountInfo } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { ESwapDirection } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/useTradeType';
import type { IToken } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/types';
import { getTokenIdentityKey } from '@onekeyhq/kit/src/views/Swap/hooks/swapStockChannelUtils';
import type { useSwapAddressInfo } from '@onekeyhq/kit/src/views/Swap/hooks/useSwapAccount';
import { getTwapTokenKey } from '@onekeyhq/kit/src/views/Swap/twap/utils/twapTokenKey';
import { buildSwapMaxAmountSnapshot } from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import {
  buildSwapBalanceOwner,
  resolveVerifiedSwapBalance,
} from '@onekeyhq/kit/src/views/Swap/utils/swapBalanceOwnerUtils';
import { buildSwapPositionPrefetchScopes } from '@onekeyhq/kit/src/views/Swap/utils/swapPositionPrefetchUtils';
import {
  SWAP_PRO_POSITIONS_CACHE_MAX_TOKENS_PER_OWNER,
  SWAP_PRO_POSITIONS_CACHE_VERSION,
  isSwapProPositionsAccountMatch,
} from '@onekeyhq/kit/src/views/Swap/utils/swapProPositionsCacheUtils';
import { loadSwapProPositions } from '@onekeyhq/kit/src/views/Swap/utils/swapProPositionsLoader';
import { swapProTokenCarryUtils } from '@onekeyhq/kit/src/views/Swap/utils/swapProTokenCarryUtils';
import { getSwapStableTokenKey } from '@onekeyhq/kit/src/views/Swap/utils/swapStableCoinUtils';
import {
  SWAP_TOKEN_SELECTOR_PRELOAD_MAX_AGE_MS,
  buildSwapTokenListCacheKey,
  getSwapTokenSelectorCacheEpoch,
} from '@onekeyhq/kit/src/views/Swap/utils/swapTokenSelectorCacheUtils';
import * as swapTokenSelectorCacheUtils from '@onekeyhq/kit/src/views/Swap/utils/swapTokenSelectorCacheUtils';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  currencyPersistAtom,
  settingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms/jotaiContextStoreMap';
import { globalJotaiStorageReadyHandler } from '@onekeyhq/kit-bg/src/states/jotai/jotaiStorage';
import { writeContextAtomColdStartCacheValues } from '@onekeyhq/kit-bg/src/states/jotai/utils';
import {
  WALLET_NO_IMPORTED,
  WALLET_TYPE_EXTERNAL,
  WALLET_TYPE_HD,
  WALLET_TYPE_HW,
  WALLET_TYPE_IMPORTED,
  WALLET_TYPE_WATCHING,
} from '@onekeyhq/shared/src/consts/dbConsts';
import { CONTEXT_ATOM_COLD_START_CACHE_KEYS } from '@onekeyhq/shared/src/consts/jotaiConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { swapProFeatureConfig } from '@onekeyhq/shared/src/utils/swapTypeUtils';
import { buildSwapAllNetworkTokenListCacheKey } from '@onekeyhq/shared/src/utils/tokenSelectorFilterUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import {
  swapQuoteEventTimeout,
  swapQuoteIntervalMaxCount,
  swapRefreshInterval,
  swapStockTokenListMaxCount,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  IFetchQuoteResult,
  IFetchQuotesParams,
  IFetchTokensParams,
  ISwapNetwork,
  ISwapQuoteEvent,
  ISwapQuoteEventPayload,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapAlertLevel,
  ESwapDirectionType,
  ESwapProTradeType,
  ESwapQuoteKind,
  ESwapQuoteSource,
  ESwapSlippageSegmentKey,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import { jotaiContextStore } from '../../utils/jotaiContextStore';

import { useSwapActions, useSwapRecentTokenPairAttribution } from './actions';
import {
  EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META,
  ProviderJotaiContextSwap,
  rateDifferenceAtom,
  swapActiveSelectedFromTokenBalanceAtom,
  swapAlertsAtom,
  swapAllNetworkActionLockAtom,
  swapAllNetworkTokenListMapAtom,
  swapAllNetworkTokenListStatusAtom,
  swapBalanceDisplayCacheAtom,
  swapDefaultConfigStatusAtom,
  swapFromTokenAmountAtom,
  swapInitialSelectedTokensSyncedAtom,
  swapInputAmountDraftsAtom,
  swapLastNonLimitSelectedTokensAtom,
  swapLimitPriceFromAmountAtom,
  swapLimitPriceToAmountAtom,
  swapLimitPriceUseRateAtom,
  swapManualSelectQuoteProvidersAtom,
  swapNetworkConfigStatusAtom,
  swapNetworks,
  swapProDirectionAtom,
  swapProInputAmountStateAtom,
  swapProPositionsCacheAtom,
  swapProPositionsRuntimeDataAtom,
  swapProReceiveMultiplierLookupFailedAtom,
  swapProSelectTokenAtom,
  swapProSellToTokenAtom,
  swapProTokenBalanceLoadingAtom,
  swapProTradeTypeAtom,
  swapProUseSelectBuyTokenAtom,
  swapProUserSelectedTokenAtom,
  swapQuoteActionLockAtom,
  swapQuoteAutoRefreshTimerAtom,
  swapQuoteCurrentEventProviderKeysAtom,
  swapQuoteCurrentEventReceivedCountAtom,
  swapQuoteCurrentSelectAtom,
  swapQuoteEventCompletedAtom,
  swapQuoteEventErrorAtom,
  swapQuoteEventTotalCountAtom,
  swapQuoteFetchingAtom,
  swapQuoteIntervalCountAtom,
  swapQuoteListAtom,
  swapRecentTokenPairSelectionAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapSelectTokenDetailFetchingAtom,
  swapSelectTokenMultiplierRevisionAtom,
  swapSelectedFromTokenBalanceAtom,
  swapSelectedToTokenBalanceAtom,
  swapSelectedTokenBalanceMetaAtom,
  swapSelectedTokenBalanceRefreshRequestedAtom,
  swapSelectedTokenMultiplierStatusAtom,
  swapSelectedTokensColdStartContextAtom,
  swapShouldRefreshQuoteAtom,
  swapStockExecutionTokenSyncIdAtom,
  swapStockExecutionTokensAtom,
  swapStockSelectedFromTokenBalanceAtom,
  swapStockSelectedTokenAtom,
  swapTabPrefillEditRevisionAtom,
  swapToTokenAmountAtom,
  swapTokenFetchingAtom,
  swapTokenListRequestsAtom,
  swapTokenMapAtom,
  swapTwapPriceProtectionConfirmedAtom,
  swapTwapPriceProtectionEditedAtom,
  swapTwapPriceProtectionPercentAtom,
  swapTwapProtectionDraftAtom,
  swapTwapProtectionRateAtom,
  swapTwapSettledTokenKeysAtom,
  swapTypeSwitchAtom,
  useSwapAllNetworkTokenListMapAtom,
  useSwapBalanceDisplayCacheAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapSelectedFromTokenBalanceAtom,
  useSwapStockSelectedTokenAtom,
  useSwapTokenMapAtom,
} from './atoms';
import { buildSwapQuoteProviderKey } from './quoteProgress';
import {
  SWAP_TOKEN_SELECTOR_LEGACY_STORES,
  SWAP_TOKEN_SELECTOR_SCOPE,
  SWAP_TOKEN_SELECTOR_STORE,
  getSwapTokenSelectorStore,
  sanitizeSwapTokenMapColdStartSnapshot,
  sanitizeSwapTokenSelectorHoldingsSnapshot,
} from './tokenSelectorData';

type IFetchSwapTokenDetailsParams = {
  networkId: string;
  accountAddress?: string;
  accountId?: string;
  contractAddress: string;
  currency?: string;
  direction?: ESwapDirectionType;
  requireFreshBalanceMultiplier?: boolean;
};
type ISwapAddressInfo = ReturnType<typeof useSwapAddressInfo>;

const mockFetchSwapTokenDetails: jest.MockedFunction<
  (params: IFetchSwapTokenDetailsParams) => Promise<Partial<ISwapToken>[]>
> = jest.fn();
const mockGetNativeTokenAddress = jest.fn<
  Promise<string>,
  [{ networkId: string }]
>();
const mockGetNetworkAccount = jest.fn<
  Promise<INetworkAccount | undefined>,
  [{ networkId: string }]
>();
const mockFetchQuotesEvents: jest.MockedFunction<
  (params: unknown) => Promise<void>
> = jest.fn();
const mockCloseApproving: jest.MockedFunction<() => Promise<void>> = jest.fn();
const mockCancelFetchQuoteEvents: jest.MockedFunction<
  (quoteRequestId?: string) => Promise<void>
> = jest.fn();
const mockCheckAccountNetworkNotSupported: jest.MockedFunction<
  (params: {
    walletId?: string;
    accountId?: string;
    activeNetworkId: string;
  }) => Promise<boolean>
> = jest.fn();
const mockSetSwapNetworksSortRawData: jest.MockedFunction<
  (params: { data: unknown[] }) => Promise<void>
> = jest.fn();
const mockSetSwapProSelectToken: jest.MockedFunction<
  (token: ISwapToken) => Promise<void>
> = jest.fn();
const mockGetSwapProSelectToken: jest.MockedFunction<
  () => Promise<ISwapToken | undefined>
> = jest.fn();
const mockGetSupportSwapAllAccounts: jest.MockedFunction<
  (params: unknown) => Promise<{
    supportAccountsFetchFailed: boolean;
    swapSupportAccounts: {
      apiAddress: string;
      networkId: string;
      accountId: string;
    }[];
  }>
> = jest.fn();
const mockFetchSwapTokens: jest.MockedFunction<
  (params: unknown) => Promise<ISwapToken[]>
> = jest.fn();
const mockCancelSwapTokenSearch = jest.fn(
  async (_params: { requestId: string }) => undefined,
);
const mockFetchMarketTokenListBatch: jest.MockedFunction<
  (params: unknown) => Promise<{ list: { stock?: ISwapToken['stock'] }[] }>
> = jest.fn();
jest.mock(
  '@onekeyhq/kit/src/views/Swap/utils/swapTokenSelectorCacheUtils',
  () => ({
    ...jest.requireActual<
      typeof import('@onekeyhq/kit/src/views/Swap/utils/swapTokenSelectorCacheUtils')
    >('@onekeyhq/kit/src/views/Swap/utils/swapTokenSelectorCacheUtils'),
  }),
);
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceToken: {
      getNativeTokenAddress: (params: { networkId: string }) =>
        mockGetNativeTokenAddress(params),
    },
    serviceNetwork: {
      getGlobalDeriveTypeOfNetwork: async () => 'default',
    },
    serviceSwap: {
      fetchSwapTokens: (params: unknown) => mockFetchSwapTokens(params),
      cancelSwapTokenSearch: (params: { requestId: string }) =>
        mockCancelSwapTokenSearch(params),
      fetchSwapTokenDetails: (params: IFetchSwapTokenDetailsParams) =>
        mockFetchSwapTokenDetails(params),
      fetchQuotesEvents: (params: unknown) => mockFetchQuotesEvents(params),
      getSupportSwapAllAccounts: (params: unknown) =>
        mockGetSupportSwapAllAccounts(params),
      closeApproving: () => mockCloseApproving(),
      cancelFetchQuoteEvents: (quoteRequestId?: string) =>
        mockCancelFetchQuoteEvents(quoteRequestId),
    },
    serviceMarketV2: {
      fetchMarketTokenListBatch: (params: unknown) =>
        mockFetchMarketTokenListBatch(params),
    },
    simpleDb: {
      swapProSelectToken: {
        getSwapProSelectToken: () => mockGetSwapProSelectToken(),
        setSwapProSelectToken: (token: ISwapToken) =>
          mockSetSwapProSelectToken(token),
      },
      swapNetworksSort: {
        setRawData: (params: { data: unknown[] }) =>
          mockSetSwapNetworksSortRawData(params),
      },
    },
    serviceAccount: {
      getNetworkAccount: (params: { networkId: string }) =>
        mockGetNetworkAccount(params),
      checkAccountNetworkNotSupported: (params: {
        walletId?: string;
        accountId?: string;
        activeNetworkId: string;
      }) => mockCheckAccountNetworkNotSupported(params),
    },
  },
}));

const ethToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '',
  symbol: 'ETH',
  decimals: 18,
  isNative: true,
};
const bnbToken: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '',
  symbol: 'BNB',
  decimals: 18,
  isNative: true,
};
const ltcToken: ISwapToken = {
  networkId: 'ltc--0',
  contractAddress: '',
  symbol: 'LTC',
  decimals: 8,
  isNative: true,
};
const trxToken: ISwapToken = {
  networkId: 'tron--0x2b6653dc',
  contractAddress: '',
  symbol: 'TRX',
  decimals: 6,
  isNative: true,
};
const btcToken: ISwapToken = {
  networkId: 'btc--0',
  contractAddress: '',
  symbol: 'BTC',
  decimals: 8,
  isNative: true,
};
const bnbProToken: IToken = {
  ...bnbToken,
  speedSwapDefaultAmount: [0.01, 0.1, 1],
};
const usdcToken: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '0xusdc',
  symbol: 'USDC',
  decimals: 6,
  isNative: false,
};
const usdtToken: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '0xusdt',
  symbol: 'USDT',
  decimals: 6,
  isNative: false,
};
const uniToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xuni',
  symbol: 'UNI',
  decimals: 18,
  isNative: false,
};
const stockTokenA: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '0xstock-a',
  symbol: 'STOCKA',
  decimals: 18,
  isNative: false,
  isStock: true,
};
const appleStockToken: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '0xaapl',
  symbol: 'AAPL',
  decimals: 18,
  isNative: false,
  isStock: true,
};

const buildStableTokenKeys = (...tokens: ISwapToken[]) =>
  new Set(tokens.map(getSwapStableTokenKey).filter(Boolean));
const carryTargetTokenOptions = {
  carryTargetToken: true,
  tokenCarryUtils: swapProTokenCarryUtils,
};

const buildProSupportedNetworkIds = (...tokens: ISwapToken[]) =>
  new Set(tokens.map((token) => token.networkId));
const evmSwapNetwork: ISwapNetwork = {
  networkId: 'evm--1',
  name: 'Ethereum',
  symbol: 'ETH',
};
const ltcSwapNetwork: ISwapNetwork = {
  networkId: 'ltc--0',
  name: 'Litecoin',
  symbol: 'LTC',
};
const trxSwapNetwork: ISwapNetwork = {
  networkId: trxToken.networkId,
  name: 'Tron',
  symbol: 'TRX',
};
const btcSwapNetwork: ISwapNetwork = {
  networkId: btcToken.networkId,
  name: 'Bitcoin',
  symbol: 'BTC',
};
const evmAccount: INetworkAccount = {
  id: 'hd-1--m/44/60/0/0/0',
  name: 'Account 1',
  type: undefined,
  path: "m/44'/60'/0'/0/0",
  coinType: '60',
  impl: 'evm',
  pub: '',
  address: '0xabc',
  addressDetail: {
    isValid: true,
    networkId: 'evm--1',
    address: '0xabc',
    baseAddress: '0xabc',
    normalizedAddress: '0xabc',
    displayAddress: '0xabc',
    allowEmptyAddress: false,
  },
};
const activeAccountInfo: IAccountSelectorActiveAccountInfo = {
  ready: true,
  account: evmAccount,
  indexedAccount: undefined,
  dbAccount: undefined,
  accountName: 'Account 1',
  wallet: undefined,
  device: undefined,
  network: undefined,
  vaultSettings: undefined,
  deriveType: undefined,
  deriveInfoItems: [],
};
const externalWallet: IDBWallet = {
  id: WALLET_TYPE_EXTERNAL,
  name: 'External',
  type: WALLET_TYPE_EXTERNAL,
  backuped: true,
  accounts: [],
  nextIds: {},
  walletNo: 0,
};
const fromAddressInfo: ISwapAddressInfo = {
  address: '0xabc',
  networkId: 'evm--1',
  accountInfo: activeAccountInfo,
  activeAccount: activeAccountInfo,
  isAddressInfoReady: true,
  isRecipientValidationReady: true,
  usesCustomRecipient: false,
  validationScopeKey: 'source|evm--1',
};

function createDeferred<T>() {
  let resolve: ((value: T) => void) | undefined;
  let reject: ((reason?: unknown) => void) | undefined;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return {
    promise,
    reject: (reason?: unknown) => reject?.(reason),
    resolve: (value: T) => resolve?.(value),
  };
}

function createExternalAddressInfo({
  address,
  isAddressInfoReady,
}: Pick<ISwapAddressInfo, 'address' | 'isAddressInfoReady'>): ISwapAddressInfo {
  return {
    ...fromAddressInfo,
    address,
    networkId: usdtToken.networkId,
    accountInfo: {
      ...activeAccountInfo,
      wallet: externalWallet,
    },
    activeAccount: {
      ...activeAccountInfo,
      wallet: externalWallet,
    },
    isAddressInfoReady,
  };
}

function buildRecipientUnsupportedQuote({
  fromToken,
  toToken,
}: {
  fromToken: ISwapToken;
  toToken: ISwapToken;
}) {
  return {
    quoteId: 'recipient-unsupported-quote',
    fromAmount: '1',
    toAmount: '1',
    fromTokenInfo: fromToken,
    toTokenInfo: toToken,
    protocol: EProtocolOfExchange.SWAP,
    kind: ESwapQuoteKind.SELL,
    unSupportReceiveAddressDifferent: true,
    info: {
      provider: 'recipient-unsupported-provider',
      providerName: 'Recipient Unsupported Provider',
    },
  } as IFetchQuoteResult;
}

function createWrapperWithStore(
  setup?: (store: ReturnType<typeof createStore>) => void,
  storeName?: EJotaiContextStoreNames,
) {
  const store = storeName
    ? jotaiContextStore.createStore({ storeName })
    : createStore();
  store.set(swapSelectFromTokenAtom(), ethToken);
  store.set(swapNetworks(), [
    {
      networkId: 'evm--1',
      name: 'Ethereum',
      symbol: 'ETH',
      logoURI: '',
      shortcode: 'eth',
      supportSingleSwap: true,
      supportCrossChainSwap: true,
      supportLimit: true,
      supportTwap: true,
    },
    {
      networkId: 'evm--56',
      name: 'BNB Smart Chain',
      symbol: 'BNB',
      logoURI: '',
      shortcode: 'bsc',
      supportSingleSwap: true,
      supportCrossChainSwap: true,
      supportStock: true,
    },
  ]);
  setup?.(store);

  function Wrapper({ children }: { children?: ReactNode }) {
    return (
      <ProviderJotaiContextSwap store={store}>
        {children}
      </ProviderJotaiContextSwap>
    );
  }

  return { store, Wrapper };
}

async function withMutedConsoleError(fn: () => Promise<void>) {
  const consoleErrorSpy = jest
    .spyOn(console, 'error')
    .mockImplementation(() => {});
  try {
    await fn();
  } finally {
    consoleErrorSpy.mockRestore();
  }
}

function createWrapper(
  setup?: (store: ReturnType<typeof createStore>) => void,
) {
  return createWrapperWithStore(setup).Wrapper;
}

describe('useSwapActions', () => {
  beforeEach(async () => {
    await writeContextAtomColdStartCacheValues({
      entries: [
        SWAP_TOKEN_SELECTOR_STORE,
        ...SWAP_TOKEN_SELECTOR_LEGACY_STORES,
      ].flatMap((storeName) =>
        [
          CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapTokenMapAtom,
          CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapAllNetworkTokenListMapAtom,
        ].map((coldStartCacheKey) => ({
          coldStartScopeKey: `store:${storeName}`,
          coldStartCacheKey,
          value: undefined,
        })),
      ),
      flushImmediately: true,
    });
    jotaiContextStore.storeCache.delete(SWAP_TOKEN_SELECTOR_STORE);
    platformEnv.isNative = false;
    swapProFeatureConfig.enabled = false;
    globalJotaiStorageReadyHandler.resolveReady(true);
    jest.clearAllMocks();
    mockGetNativeTokenAddress.mockResolvedValue('');
    mockGetNetworkAccount.mockImplementation(async ({ networkId }) => ({
      ...evmAccount,
      addressDetail: { ...evmAccount.addressDetail, networkId },
    }));
    mockGetSwapProSelectToken.mockResolvedValue(undefined);
    mockSetSwapProSelectToken.mockResolvedValue(undefined);
    mockSetSwapNetworksSortRawData.mockResolvedValue(undefined);
    mockCloseApproving.mockResolvedValue(undefined);
    mockCancelFetchQuoteEvents.mockResolvedValue(undefined);
    mockCheckAccountNetworkNotSupported.mockResolvedValue(false);
    mockFetchQuotesEvents.mockResolvedValue(undefined);
    mockFetchSwapTokenDetails.mockResolvedValue([]);
    mockFetchSwapTokens.mockResolvedValue([]);
    mockFetchMarketTokenListBatch.mockResolvedValue({ list: [] });
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [],
    });
    jest.spyOn(settingsAtom, 'get').mockResolvedValue({
      swapEnableRecipientAddress: false,
      swapIncognitoMode: false,
      swapSlippagePercentageCustomValue: 0,
      swapSlippagePercentageMode: ESwapSlippageSegmentKey.AUTO,
      swapToAnotherAccountSwitchOn: false,
    });
  });

  afterEach(() => {
    platformEnv.isNative = false;
  });

  describe('quote resume after focus loss or app lock', () => {
    const slippageItem = { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 };
    const resumeParams = {
      slippageItem,
      address: '0xabc',
      accountId: evmAccount.id,
      kind: ESwapQuoteKind.SELL,
      incognito: false,
      pausedQuoteRequestId: 'paused-request',
    };
    const setupResume = (count: number, manual = false) => {
      const entry = createWrapperWithStore((store) => {
        store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        store.set(swapSelectFromTokenAtom(), ethToken);
        store.set(swapSelectToTokenAtom(), bnbToken);
        store.set(swapFromTokenAmountAtom(), { value: '1', isInput: true });
        store.set(swapQuoteIntervalCountAtom(), count);
        store.set(swapShouldRefreshQuoteAtom(), manual);
        store.set(swapQuoteActionLockAtom(), {
          type: ESwapTabSwitchType.SWAP,
          source: ESwapQuoteSource.MARKET,
          actionLock: false,
          fromToken: ethToken,
          toToken: bnbToken,
          fromTokenAmount: '1',
          kind: ESwapQuoteKind.SELL,
          accountId: evmAccount.id,
          address: '0xabc',
          quoteRequestId: 'paused-request',
          slippageItem,
          incognito: false,
        });
      });
      const hook = renderHook(() => useSwapActions().current, {
        wrapper: entry.Wrapper,
      });
      return { ...entry, ...hook };
    };

    it.each([
      ['preparing', false, 0],
      ['awaitingEvent', false, 0],
      ['awaitingProvider', true, 0],
      ['partial', true, 1],
    ] as const)(
      'logs only the active stream timeout locally (%s)',
      (phase, hasTotal, received) => {
        const { store, result } = setupResume(0);
        const emit = jest
          .spyOn(defaultLogger.swap.swapQuote, '_emitLog')
          .mockImplementation(() => undefined);
        try {
          const elapsedMs = swapQuoteEventTimeout + 120;
          const streamStartedAt =
            phase === 'preparing' ? undefined : Date.now();
          const expire = (id: string) =>
            act(() =>
              result.current.requireManualQuoteRefresh(id, {
                elapsedMs,
                streamStartedAt,
              }),
            );
          store.set(swapQuoteActionLockAtom(), (lock) => ({
            ...lock,
            quoteRequestId: 'active',
            streamStartedAt,
            actionLock: true,
          }));
          store.set(swapQuoteEventTotalCountAtom(), {
            count: hasTotal ? 2 : 0,
            totalQuoteCountReceived: hasTotal,
          });
          store.set(swapQuoteCurrentEventReceivedCountAtom(), received);
          store.set(swapQuoteEventCompletedAtom(), true);
          expire('active');
          store.set(swapQuoteEventCompletedAtom(), false);
          expire('old');
          if (streamStartedAt !== undefined) {
            // A delayed preparation timer for the same request is stale too.
            act(() =>
              result.current.requireManualQuoteRefresh('active', { elapsedMs }),
            );
          }
          expect(emit).not.toHaveBeenCalled();
          expect(
            store.get(swapQuoteEventTotalCountAtom()).interrupted,
          ).toBeFalsy();
          expire('active');
          expire('active');
          expect(store.get(swapQuoteEventTotalCountAtom()).interrupted).toBe(
            true,
          );
          expect(store.get(swapShouldRefreshQuoteAtom())).toBe(true);
          expect(emit.mock.calls).toEqual([
            [
              'swapQuoteTimeout',
              [
                {
                  reason:
                    phase === 'preparing' ? 'startupTimeout' : 'streamTimeout',
                  elapsedMs,
                  phase,
                },
              ],
              [{ type: 'local', level: 'warn' }],
            ],
          ]);
        } finally {
          emit.mockRestore();
        }
      },
    );

    it.each(['refocus timeout', 'unlock timeout', 'silent stream'])(
      'allows another quote after a paused partial quote resumes without provider results (%s)',
      async (scenario) => {
        const unlock = scenario === 'unlock timeout';
        const silent = scenario === 'silent stream';
        const manualRefresh = unlock || silent;
        const { store, result } = setupResume(swapQuoteIntervalMaxCount - 1);
        const partial = {
          ...buildRecipientUnsupportedQuote({
            fromToken: ethToken,
            toToken: bnbToken,
          }),
          eventId: 'paused-event',
        };
        store.set(swapQuoteListAtom(), [partial]);
        store.set(swapQuoteEventTotalCountAtom(), {
          eventId: partial.eventId,
          count: 3,
        });
        store.set(swapQuoteCurrentEventProviderKeysAtom(), [
          buildSwapQuoteProviderKey(partial),
        ]);
        store.set(swapQuoteCurrentEventReceivedCountAtom(), 1);
        store.set(swapQuoteEventCompletedAtom(), true);
        expect(store.get(swapQuoteCurrentSelectAtom())).toMatchObject(partial);

        const requestQuote = (reQuote = false) =>
          result.current.quoteAction(
            slippageItem,
            resumeParams.address,
            resumeParams.accountId,
            undefined,
            undefined,
            resumeParams.kind,
            reQuote,
          );
        await act(async () => {
          if (unlock) {
            await result.current.resumeQuoteAction(resumeParams);
          } else {
            await requestQuote();
          }
        });
        const resumed = store.get(swapQuoteActionLockAtom());
        expect(resumed.actionLock).toBe(true);
        expect(resumed.streamStartedAt).toEqual(expect.any(Number));
        expect(resumed.quoteRequestId).toEqual(expect.any(String));
        expect(resumed.quoteRequestId).not.toBe(
          resumeParams.pausedQuoteRequestId,
        );
        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
        expect(store.get(swapQuoteEventCompletedAtom())).toBe(false);
        expect(store.get(swapQuoteFetchingAtom())).toBe(true);
        expect(store.get(swapQuoteEventTotalCountAtom())).toEqual({ count: 0 });
        expect(store.get(swapQuoteCurrentEventProviderKeysAtom())).toEqual([]);
        expect(store.get(swapQuoteCurrentEventReceivedCountAtom())).toBe(0);

        if (silent) {
          act(() => {
            result.current.requireManualQuoteRefresh(
              resumeParams.pausedQuoteRequestId,
            );
          });
          expect(store.get(swapQuoteActionLockAtom()).actionLock).toBe(true);
          expect(store.get(swapQuoteFetchingAtom())).toBe(true);
          expect(store.get(swapShouldRefreshQuoteAtom())).toBe(false);
          expect(mockCancelFetchQuoteEvents).not.toHaveBeenCalledWith(
            resumed.quoteRequestId,
          );
        }
        act(() => {
          if (silent) {
            result.current.requireManualQuoteRefresh(resumed.quoteRequestId);
            return;
          }
          result.current.quoteEventHandler({
            type: 'error',
            event: { type: 'timeout' },
            quoteRequestId: resumed.quoteRequestId ?? '',
            accountId: resumeParams.accountId,
            tokenPairs: { fromToken: ethToken, toToken: bnbToken },
            params: {
              source: resumed.source,
              protocol: EProtocolOfExchange.SWAP,
              fromNetworkId: ethToken.networkId,
              fromTokenAddress: ethToken.contractAddress,
              toNetworkId: bnbToken.networkId,
              toTokenAddress: bnbToken.contractAddress,
              fromTokenAmount: '1',
              slippagePercentage: slippageItem.value,
              userAddress: resumeParams.address,
            },
          });
        });
        expect(mockCancelFetchQuoteEvents).toHaveBeenCalledWith(
          resumed.quoteRequestId,
        );
        expect(store.get(swapQuoteActionLockAtom()).actionLock).toBe(false);
        expect(store.get(swapQuoteFetchingAtom())).toBe(false);
        expect(store.get(swapQuoteEventCompletedAtom())).toBe(true);
        expect(store.get(swapQuoteEventTotalCountAtom()).interrupted).toBe(
          true,
        );
        expect(store.get(swapQuoteCurrentSelectAtom())).toBeUndefined();
        // Unlock consumes the last automatic refresh. Refocus resets the budget.
        expect(store.get(swapShouldRefreshQuoteAtom())).toBe(manualRefresh);
        if (!manualRefresh) {
          expect(store.get(swapQuoteAutoRefreshTimerAtom())).toBeDefined();
        }
        await act(async () => {
          if (!manualRefresh) {
            store.set(swapFromTokenAmountAtom(), { value: '2', isInput: true });
          }
          await requestQuote(manualRefresh);
        });
        const retry = store.get(swapQuoteActionLockAtom());
        expect(retry.actionLock).toBe(true);
        expect(retry.quoteRequestId).not.toBe(resumed.quoteRequestId);
        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(2);
        expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
          expect.objectContaining({
            quoteRequestId: retry.quoteRequestId,
            fromTokenAmount: manualRefresh ? '1' : '2',
          }),
        );
        expect(store.get(swapQuoteAutoRefreshTimerAtom())).toBeUndefined();
        expect(store.get(swapShouldRefreshQuoteAtom())).toBe(false);
        expect(store.get(swapQuoteFetchingAtom())).toBe(true);
        expect(store.get(swapQuoteEventCompletedAtom())).toBe(false);
      },
    );

    it.each(['error', 'close', 'done-then-error'] as const)(
      'marks partial limit rounds interrupted when the stream ends with %s',
      async (ending) => {
        const { store, result } = setupResume(0);
        await act(async () => {
          await result.current.quoteAction(
            slippageItem,
            resumeParams.address,
            resumeParams.accountId,
            undefined,
            undefined,
            resumeParams.kind,
          );
        });
        const active = store.get(swapQuoteActionLockAtom());
        mockFetchSwapTokenDetails.mockClear();
        const baseEvent = {
          quoteRequestId: active.quoteRequestId ?? '',
          accountId: resumeParams.accountId,
          tokenPairs: { fromToken: ethToken, toToken: bnbToken },
          params: {
            source: active.source,
            protocol: EProtocolOfExchange.SWAP,
            fromNetworkId: ethToken.networkId,
            fromTokenAddress: ethToken.contractAddress,
            toNetworkId: bnbToken.networkId,
            toTokenAddress: bnbToken.contractAddress,
            fromTokenAmount: active.rawFromTokenAmount ?? '1',
            slippagePercentage: slippageItem.value,
            userAddress: resumeParams.address,
          },
        };
        act(() => {
          result.current.quoteEventHandler({
            ...baseEvent,
            type: 'message',
            event: {
              type: 'message',
              data: JSON.stringify({
                eventId: 'partial-round',
                totalQuoteCount: 2,
              }),
              lastEventId: null,
              url: '',
            },
          });
          result.current.quoteEventHandler({
            ...baseEvent,
            type: 'message',
            event: {
              type: 'message',
              data: JSON.stringify({
                data: [
                  {
                    eventId: 'partial-round',
                    protocol: EProtocolOfExchange.SWAP,
                    kind: ESwapQuoteKind.SELL,
                    fromTokenInfo: ethToken,
                    toTokenInfo: bnbToken,
                    limit: { min: '30000000000000000000' },
                    info: { provider: 'A', providerName: 'A' },
                  },
                ],
              }),
              lastEventId: null,
              url: '',
            },
          });
          if (ending === 'done-then-error') {
            result.current.quoteEventHandler({
              ...baseEvent,
              type: 'done',
              event: { type: 'done' },
            });
            result.current.quoteEventHandler({
              ...baseEvent,
              type: 'error',
              event: {
                type: 'error',
                message: '',
                xhrState: 4,
                xhrStatus: 0,
              },
            });
          } else if (ending === 'error') {
            result.current.quoteEventHandler({
              ...baseEvent,
              type: 'error',
              event: {
                type: 'error',
                message: '',
                xhrState: 4,
                xhrStatus: 0,
              },
            });
          } else {
            result.current.quoteEventHandler({
              ...baseEvent,
              type: 'close',
              event: { type: 'close' },
            });
          }
        });
        await act(async () => {
          await Promise.resolve();
        });
        expect(store.get(swapQuoteEventCompletedAtom())).toBe(true);
        expect(store.get(swapQuoteEventTotalCountAtom()).interrupted).toBe(
          true,
        );
        expect(store.get(swapQuoteAutoRefreshTimerAtom())).toBeDefined();
        expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2);
      },
    );

    it.each([0, 4])(
      'consumes one remaining automatic refresh and ignores duplicate resume (count=%s)',
      async (count) => {
        const { store, result } = setupResume(count);
        await act(async () => {
          await result.current.resumeQuoteAction(resumeParams);
          await result.current.resumeQuoteAction(resumeParams);
        });
        expect(store.get(swapQuoteIntervalCountAtom())).toBe(count + 1);
        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
        expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
          expect.objectContaining({ source: ESwapQuoteSource.MARKET }),
        );
        expect(store.get(swapShouldRefreshQuoteAtom())).toBe(false);
      },
    );

    it.each([
      [5, false],
      [5, true],
      [0, true],
    ])(
      'retains manual refresh without a request (count=%s, manual=%s)',
      async (count, manual) => {
        const { store, result } = setupResume(
          count as number,
          manual as boolean,
        );
        await act(async () => {
          await result.current.resumeQuoteAction(resumeParams);
        });
        expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
        expect(store.get(swapQuoteIntervalCountAtom())).toBe(count);
        expect(store.get(swapShouldRefreshQuoteAtom())).toBe(true);
        expect(store.get(swapQuoteActionLockAtom()).actionLock).toBe(false);
      },
    );

    it.each(['amount', 'recipient', 'custom slippage', 'privacy'])(
      'starts a new budget when the current %s intent changed',
      async (changed) => {
        const { store, result } = setupResume(5, true);
        if (changed === 'amount')
          store.set(swapFromTokenAmountAtom(), { value: '2', isInput: true });
        const params = {
          ...resumeParams,
          receivingAddress: changed === 'recipient' ? '0xrecipient' : undefined,
          slippageItem:
            changed === 'custom slippage'
              ? { key: ESwapSlippageSegmentKey.CUSTOM, value: 1 }
              : slippageItem,
          incognito: changed === 'privacy',
        };
        await act(async () => {
          await result.current.resumeQuoteAction(params);
        });
        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
        expect(store.get(swapQuoteIntervalCountAtom())).toBe(0);
        expect(store.get(swapShouldRefreshQuoteAtom())).toBe(false);
      },
    );

    it('preserves manual stop for a Pro LIMIT pair different from the generic pair', async () => {
      const { store, result } = setupResume(0, true);
      platformEnv.isNative = true;
      swapProFeatureConfig.enabled = true;
      store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
      store.set(swapProTradeTypeAtom(), ESwapProTradeType.LIMIT);
      store.set(swapProDirectionAtom(), ESwapDirection.BUY);
      store.set(swapProUseSelectBuyTokenAtom(), bnbProToken);
      store.set(swapProSelectTokenAtom(), usdcToken);
      store.set(swapQuoteActionLockAtom(), {
        ...store.get(swapQuoteActionLockAtom()),
        type: ESwapTabSwitchType.LIMIT,
        fromToken: bnbProToken,
        toToken: usdcToken,
      });
      await act(async () => {
        await result.current.resumeQuoteAction(resumeParams);
      });
      expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
      expect(store.get(swapShouldRefreshQuoteAtom())).toBe(true);
    });

    it.each([4, 5])(
      'resumes native Pro MARKET using its own input and remaining budget (count=%s)',
      async (count) => {
        const { store, result } = setupResume(count);
        platformEnv.isNative = true;
        swapProFeatureConfig.enabled = true;
        store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
        store.set(swapProTradeTypeAtom(), ESwapProTradeType.MARKET);
        store.set(swapProDirectionAtom(), ESwapDirection.BUY);
        store.set(swapProUseSelectBuyTokenAtom(), bnbProToken);
        store.set(swapProSelectTokenAtom(), usdcToken);
        store.set(swapProInputAmountStateAtom(), { value: '1', isInput: true });
        store.set(swapFromTokenAmountAtom(), { value: '', isInput: false });
        store.set(swapQuoteActionLockAtom(), {
          ...store.get(swapQuoteActionLockAtom()),
          fromToken: bnbProToken,
          toToken: usdcToken,
          receivingAddress: '0xabc',
        });
        await act(async () => {
          await result.current.resumeQuoteAction({
            ...resumeParams,
            receivingAddress: '0xabc',
          });
        });
        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(
          count === 4 ? 1 : 0,
        );
        expect(store.get(swapQuoteIntervalCountAtom())).toBe(5);
        expect(store.get(swapShouldRefreshQuoteAtom())).toBe(count === 5);
        if (count === 4)
          expect(store.get(swapQuoteActionLockAtom())).toMatchObject({
            type: ESwapTabSwitchType.SWAP,
            fromToken: bnbProToken,
            toToken: usdcToken,
            fromTokenAmount: '1',
          });
      },
    );

    it.each([ESwapDirection.BUY, ESwapDirection.SELL])(
      'retains the same-network Pro MARKET invariant (%s)',
      async (direction) => {
        const { store, result } = setupResume(0);
        platformEnv.isNative = true;
        swapProFeatureConfig.enabled = true;
        store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
        store.set(swapProTradeTypeAtom(), ESwapProTradeType.MARKET);
        store.set(swapProDirectionAtom(), direction);
        store.set(swapProSelectTokenAtom(), ethToken);
        store.set(swapProUseSelectBuyTokenAtom(), bnbProToken);
        store.set(swapProSellToTokenAtom(), bnbProToken);
        store.set(swapProInputAmountStateAtom(), { value: '1', isInput: true });
        await act(async () => {
          await result.current.resumeQuoteAction(resumeParams);
        });
        expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
        expect(store.get(swapQuoteActionLockAtom()).actionLock).toBe(false);
        expect(store.get(swapQuoteIntervalCountAtom())).toBe(0);
      },
    );

    it('ignores changes to the automatic slippage suggestion', async () => {
      const { store, result } = setupResume(5);
      await act(async () => {
        await result.current.resumeQuoteAction({
          ...resumeParams,
          slippageItem: { ...slippageItem, value: 2 },
        });
      });
      expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
      expect(store.get(swapShouldRefreshQuoteAtom())).toBe(true);
    });

    it.each([1, 5])(
      'preserves a stock market-closed stop even when surfaced in Swap (count=%s)',
      async (count) => {
        const { store, result } = setupResume(count);
        store.set(swapQuoteEventErrorAtom(), {
          message: 'Market closed',
          isStock: true,
          isMarketOpen: false,
          fromToken: ethToken,
          toToken: bnbToken,
          fromTokenAmount: '1',
        });
        await act(async () => {
          await result.current.resumeQuoteAction(resumeParams);
        });
        expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
        expect(store.get(swapQuoteIntervalCountAtom())).toBe(count);
        expect(store.get(swapShouldRefreshQuoteAtom())).toBe(false);
      },
    );

    it.each([ESwapTabSwitchType.PRIVATE_SEND, ESwapTabSwitchType.LIMIT])(
      'preserves the manual stop for %s without adding an automatic timer',
      async (type) => {
        const { store, result } = setupResume(0, true);
        store.set(swapTypeSwitchAtom(), type);
        store.set(swapQuoteActionLockAtom(), {
          ...store.get(swapQuoteActionLockAtom()),
          type,
        });
        await act(async () => {
          await result.current.resumeQuoteAction(resumeParams);
        });
        expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
        expect(store.get(swapShouldRefreshQuoteAtom())).toBe(true);
        expect(store.get(swapQuoteIntervalCountAtom())).toBe(0);
        expect(store.get(swapQuoteAutoRefreshTimerAtom())).toBeUndefined();
      },
    );
  });

  describe('quote refresh and token metadata', () => {
    const fromToken = {
      ...ethToken,
      price: '119',
      currency: 'usd',
      balanceParsed: '5',
      accountAddress: 'balance-owner',
    };
    const toToken = { ...usdcToken, price: '2', currency: 'cny' };
    const protocols = {
      [ESwapTabSwitchType.SWAP]: EProtocolOfExchange.SWAP,
      [ESwapTabSwitchType.BRIDGE]: EProtocolOfExchange.SWAP,
      [ESwapTabSwitchType.LIMIT]: EProtocolOfExchange.LIMIT,
      [ESwapTabSwitchType.TWAP]: EProtocolOfExchange.TWAP,
      [ESwapTabSwitchType.STOCK]: EProtocolOfExchange.STOCK,
      [ESwapTabSwitchType.PRIVATE_SEND]: EProtocolOfExchange.PRIVATE_SEND,
    };

    function prepare({
      swapType = ESwapTabSwitchType.SWAP,
      userMarketPriceRate,
      source,
      quotedFromToken = fromToken,
      quotedToToken = toToken,
    }: {
      swapType?: ESwapTabSwitchType;
      userMarketPriceRate?: string;
      source?: ESwapQuoteSource;
      quotedFromToken?: typeof fromToken;
      quotedToToken?: ISwapToken;
    } = {}) {
      const { store, Wrapper } = createWrapperWithStore((currentStore) => {
        currentStore.set(swapTypeSwitchAtom(), swapType);
        currentStore.set(swapSelectFromTokenAtom(), quotedFromToken);
        currentStore.set(swapSelectToTokenAtom(), quotedToToken);
        currentStore.set(swapFromTokenAmountAtom(), {
          value: '1',
          isInput: true,
        });
        currentStore.set(swapQuoteActionLockAtom(), {
          actionLock: true,
          quoteRequestId: 'price-refresh-request',
          type: swapType,
          source,
          fromToken: quotedFromToken,
          toToken: quotedToToken,
          fromTokenAmount: '1',
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const publish = (type: ISwapQuoteEventPayload['type'], data?: object) => {
        result.current.quoteEventHandler({
          type,
          event: {
            type,
            ...(data ? { data: JSON.stringify(data) } : {}),
          } as ISwapQuoteEvent,
          quoteRequestId: 'price-refresh-request',
          tokenPairs: { fromToken: quotedFromToken, toToken: quotedToToken },
          params: {
            source,
            protocol: protocols[swapType],
            userMarketPriceRate,
            fromNetworkId: quotedFromToken.networkId,
            fromTokenAddress: quotedFromToken.contractAddress,
            toNetworkId: quotedToToken.networkId,
            toTokenAddress: quotedToToken.contractAddress,
            fromTokenAmount: '1',
            slippagePercentage: 0.5,
          },
        });
      };
      return { store, publish, actions: result.current };
    }

    it('binds the submitted limit price to its quote event for savings', () => {
      const { store, publish } = prepare({
        swapType: ESwapTabSwitchType.LIMIT,
        userMarketPriceRate: '2400',
      });
      act(() => publish('message', { totalQuoteCount: 1, eventId: 'limit' }));
      expect(store.get(swapQuoteEventTotalCountAtom())).toMatchObject({
        eventId: 'limit',
        userMarketPriceRate: '2400',
      });
    });

    it('refreshes the native ETH price without accepting multiplier metadata for an XMR pair', async () => {
      const { store, publish } = prepare({
        quotedFromToken: {
          ...fromToken,
          networkId: 'xmr--0',
          symbol: 'XMR',
          decimals: 12,
        },
        quotedToToken: ethToken,
      });
      mockFetchSwapTokenDetails.mockResolvedValue([
        { ...ethToken, price: '3000', balanceMultiplier: '1' },
      ]);

      await act(async () => publish('done'));

      expect(store.get(swapSelectToTokenAtom())).toEqual({
        ...ethToken,
        price: '3000',
        currency: 'usd',
      });
      expect(store.get(swapSelectTokenMultiplierRevisionAtom()).to).toBe(0);
    });

    it('keeps a newer multiplier from a response without a price and accepts the pending raw balance', async () => {
      const quotedFromToken = { ...fromToken, balanceMultiplier: '2' };
      const pendingBalance = createDeferred<Partial<ISwapToken>[]>();
      mockFetchSwapTokenDetails.mockImplementation(async (params) => {
        if (params.direction) return pendingBalance.promise;
        return [
          {
            networkId: params.networkId,
            contractAddress: params.contractAddress,
            balanceMultiplier: '3',
          },
        ];
      });
      const { store, publish, actions } = prepare({ quotedFromToken });
      let balanceRequest: Promise<void> | undefined;
      await act(async () => {
        balanceRequest = actions.loadSwapSelectTokenDetail(
          ESwapDirectionType.FROM,
          fromAddressInfo,
          true,
        );
      });
      await waitFor(() =>
        expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith(
          expect.objectContaining({
            direction: ESwapDirectionType.FROM,
            balanceMultiplier: '2',
          }),
        ),
      );
      await act(async () => {
        publish('done');
      });
      expect(store.get(swapSelectFromTokenAtom())?.balanceMultiplier).toBe('3');
      await act(async () => {
        pendingBalance.resolve([{ ...quotedFromToken, balanceParsed: '8' }]);
        await balanceRequest;
      });
      expect(store.get(swapSelectFromTokenAtom())).toMatchObject({
        balanceMultiplier: '3',
        balanceParsed: '8',
      });
      expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('8');
    });

    it.each([false, true])(
      'rejects a previous Market quote after a multiplier mismatch (other provider: %s)',
      async (hasOtherProvider) => {
        const { store, publish } = prepare({ source: ESwapQuoteSource.MARKET });
        const previousQuote = {
          eventId: 'previous-event',
          quoteId: 'previous-quote',
          kind: ESwapQuoteKind.SELL,
          protocol: EProtocolOfExchange.SWAP,
          info: { provider: 'first', providerName: 'First' },
          fromTokenInfo: fromToken,
          toTokenInfo: toToken,
          fromAmount: '1',
          toAmount: '2',
        } as IFetchQuoteResult;
        const eventId = 'refresh-event';
        const conflictingQuote = {
          ...previousQuote,
          eventId,
          quoteId: 'conflicting-quote',
          toTokenInfo: { ...toToken, balanceMultiplier: '2' },
        };
        const otherQuote = {
          ...previousQuote,
          eventId,
          quoteId: 'other-quote',
          info: {
            ...previousQuote.info,
            provider: 'second',
            providerName: 'Second',
          },
        };
        store.set(swapQuoteListAtom(), [previousQuote]);
        expect(store.get(swapQuoteCurrentSelectAtom())?.quoteId).toBe(
          previousQuote.quoteId,
        );
        act(() => {
          publish('message', {
            eventId,
            totalQuoteCount: hasOtherProvider ? 2 : 1,
          });
          publish('message', {
            data: [conflictingQuote, ...(hasOtherProvider ? [otherQuote] : [])],
          });
          publish('done');
        });
        expect(store.get(swapQuoteEventCompletedAtom())).toBe(true);
        expect(
          store.get(swapQuoteListAtom()).map((quote) => quote.quoteId),
        ).toEqual(hasOtherProvider ? [otherQuote.quoteId] : []);
        expect(store.get(swapQuoteCurrentSelectAtom())?.quoteId).toBe(
          hasOtherProvider ? otherQuote.quoteId : undefined,
        );
        expect(store.get(swapShouldRefreshQuoteAtom())).toBe(!hasOtherProvider);
      },
    );

    it('keeps a refreshed price when an older balance request finishes later', async () => {
      const pendingBalance = createDeferred<Partial<ISwapToken>[]>();
      mockFetchSwapTokenDetails.mockImplementation(async (params) => {
        if (params.direction) return pendingBalance.promise;
        return [
          {
            networkId: params.networkId,
            contractAddress: params.contractAddress,
            price: '104',
          },
        ];
      });
      const { store, publish, actions } = prepare();
      let balanceRequest: Promise<void> | undefined;
      await act(async () => {
        balanceRequest = actions.loadSwapSelectTokenDetail(
          ESwapDirectionType.FROM,
          fromAddressInfo,
          true,
        );
      });
      await waitFor(() =>
        expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith(
          expect.objectContaining({ direction: ESwapDirectionType.FROM }),
        ),
      );
      await act(async () => {
        publish('done');
      });
      expect(store.get(swapSelectFromTokenAtom())?.price).toBe('104');
      await act(async () => {
        pendingBalance.resolve([
          { ...fromToken, balanceParsed: '8', price: '119', fiatValue: '952' },
        ]);
        await balanceRequest;
      });
      expect(store.get(swapSelectFromTokenAtom())).toMatchObject({
        price: '104',
        currency: 'usd',
        balanceParsed: '8',
      });
      expect(store.get(swapSelectFromTokenAtom())?.fiatValue).toBeUndefined();
      expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('8');
    });

    it.each([
      [ESwapDirectionType.FROM, 'usd'],
      [ESwapDirectionType.TO, 'usd'],
      [ESwapDirectionType.FROM, 'cny'],
      [ESwapDirectionType.TO, 'cny'],
    ] as const)(
      'keeps a same-value quote price after an older %s balance with %s currency',
      async (direction, currency) => {
        const pendingBalance = createDeferred<Partial<ISwapToken>[]>();
        mockFetchSwapTokenDetails.mockImplementation(async (params) => {
          if (params.direction) return pendingBalance.promise;
          return [
            {
              networkId: params.networkId,
              contractAddress: params.contractAddress,
              price: '119',
            },
          ];
        });
        const { store, publish, actions } = prepare();
        const tokenAtom =
          direction === ESwapDirectionType.FROM
            ? swapSelectFromTokenAtom()
            : swapSelectToTokenAtom();
        const token = { ...store.get(tokenAtom)!, price: '119', currency };
        store.set(tokenAtom, token);
        let balanceRequest: Promise<void> | undefined;
        await act(async () => {
          balanceRequest = actions.loadSwapSelectTokenDetail(
            direction,
            fromAddressInfo,
            true,
          );
        });
        await waitFor(() =>
          expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith(
            expect.objectContaining({ direction }),
          ),
        );
        await act(async () => {
          publish('done');
        });
        await act(async () => {
          pendingBalance.resolve([
            { ...token, balanceParsed: '8', price: '98', fiatValue: '784' },
          ]);
          await balanceRequest;
        });
        expect(store.get(tokenAtom)).toMatchObject({
          price: '119',
          currency: 'usd',
          balanceParsed: '8',
        });
        expect(store.get(tokenAtom)?.fiatValue).toBeUndefined();
        expect(
          store.get(
            direction === ESwapDirectionType.FROM
              ? swapSelectedFromTokenBalanceAtom()
              : swapSelectedToTokenBalanceAtom(),
          ),
        ).toBe('8');
      },
    );

    it('accepts prices from a later balance request despite unrelated token metadata updates', async () => {
      const pendingBalance = createDeferred<Partial<ISwapToken>[]>();
      mockFetchSwapTokenDetails.mockImplementation(async (params) => {
        if (params.direction) return pendingBalance.promise;
        return [
          {
            networkId: params.networkId,
            contractAddress: params.contractAddress,
            price: '119',
          },
        ];
      });
      const { store, publish, actions } = prepare();
      await act(async () => {
        publish('done');
      });
      let balanceRequest: Promise<void> | undefined;
      await act(async () => {
        balanceRequest = actions.loadSwapSelectTokenDetail(
          ESwapDirectionType.FROM,
          fromAddressInfo,
          true,
        );
      });
      await waitFor(() =>
        expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith(
          expect.objectContaining({ direction: ESwapDirectionType.FROM }),
        ),
      );
      store.set(swapSelectFromTokenAtom(), {
        ...fromToken,
        name: 'Updated token',
      });
      await act(async () => {
        pendingBalance.resolve([
          { ...fromToken, balanceParsed: '8', price: '98', fiatValue: '784' },
        ]);
        await balanceRequest;
      });
      expect(store.get(swapSelectFromTokenAtom())).toMatchObject({
        name: 'Updated token',
        price: '98',
        balanceParsed: '8',
        fiatValue: '784',
      });
    });

    it.each(['', 'native-canonical-address'])(
      'accepts a native detail returned with address %s',
      async (responseAddress) => {
        mockGetNativeTokenAddress.mockResolvedValue('native-canonical-address');
        mockFetchSwapTokenDetails.mockImplementation(
          async ({ networkId, contractAddress }) => [
            {
              networkId,
              contractAddress:
                networkId === fromToken.networkId
                  ? responseAddress
                  : contractAddress,
              price: '104',
            },
          ],
        );
        const { store, publish } = prepare();
        await act(async () => {
          publish('done');
        });
        expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith({
          networkId: fromToken.networkId,
          contractAddress: 'native-canonical-address',
          currency: 'usd',
        });
        expect(store.get(swapSelectFromTokenAtom())?.price).toBe('104');
      },
    );

    it('ignores mismatched token details and keeps unchanged prices referentially stable', async () => {
      mockFetchSwapTokenDetails.mockImplementation(
        async ({ networkId, contractAddress }) => [
          {
            networkId,
            contractAddress:
              networkId === fromToken.networkId
                ? contractAddress
                : 'another-token',
            price: fromToken.price,
          },
        ],
      );
      const { store, publish } = prepare();
      await act(async () => {
        publish('done');
      });
      expect(store.get(swapSelectFromTokenAtom())).toBe(fromToken);
      expect(store.get(swapSelectToTokenAtom())).toBe(toToken);
    });

    it.each([
      ['done', undefined],
      ['error', undefined],
      ['close', undefined],
      ['message', { totalQuoteCount: 0, eventId: 'empty-event' }],
      ['message', { errorMessage: 'No route', eventId: 'error-event' }],
    ] as const)(
      'refreshes both prices once after %s %j',
      async (type, data) => {
        mockFetchSwapTokenDetails.mockImplementation(
          async ({ networkId, contractAddress }) => [
            {
              networkId,
              contractAddress,
              price: networkId === fromToken.networkId ? '104' : '1',
              balanceParsed: '999',
              accountAddress: 'other-owner',
            },
          ],
        );
        const { store, publish } = prepare();
        await act(async () => {
          publish(type, data);
        });
        expect(
          mockFetchSwapTokenDetails.mock.calls.map(([params]) => params),
        ).toEqual(
          expect.arrayContaining([
            {
              networkId: fromToken.networkId,
              contractAddress: fromToken.contractAddress,
              currency: 'usd',
            },
            {
              networkId: toToken.networkId,
              contractAddress: toToken.contractAddress,
              currency: 'usd',
            },
          ]),
        );
        expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2);
        expect(store.get(swapSelectFromTokenAtom())).toEqual({
          ...fromToken,
          price: '104',
        });
        expect(store.get(swapSelectToTokenAtom())).toEqual({
          ...toToken,
          price: '1',
          currency: 'usd',
        });
        expect(store.get(swapFromTokenAmountAtom())).toEqual({
          value: '1',
          isInput: true,
        });
        expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
        await act(async () => {
          publish('done');
          publish('close');
        });
        expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2);
      },
    );

    it('waits for the round to finish and refreshes even at the automatic refresh limit', async () => {
      const { store, publish } = prepare();
      await act(async () => {
        publish('message', { totalQuoteCount: 2, eventId: 'active-event' });
      });
      expect(mockFetchSwapTokenDetails).not.toHaveBeenCalled();
      store.set(swapQuoteIntervalCountAtom(), swapQuoteIntervalMaxCount);
      await act(async () => {
        publish('done');
      });
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2);
      expect(store.get(swapShouldRefreshQuoteAtom())).toBe(true);
    });

    it.each(['next quote', 'token', 'tab', 'reset'] as const)(
      'ignores prices superseded by %s',
      async (change) => {
        const pending = createDeferred<Partial<ISwapToken>[]>();
        mockFetchSwapTokenDetails.mockReturnValue(pending.promise);
        const { store, publish } = prepare();
        await act(async () => {
          publish('done');
        });
        expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2);
        act(() => {
          if (change === 'next quote')
            store.set(swapQuoteActionLockAtom(), (previous) => ({
              ...previous,
              quoteRequestId: 'next-request',
            }));
          if (change === 'token') store.set(swapSelectToTokenAtom(), usdtToken);
          if (change === 'tab')
            store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
          if (change === 'reset')
            store.set(swapQuoteEventCompletedAtom(), false);
        });
        await act(async () => {
          pending.resolve([
            { ...fromToken, price: '200' },
            { ...toToken, price: '300' },
          ]);
        });
        expect(store.get(swapSelectFromTokenAtom())).toBe(fromToken);
        expect(store.get(swapSelectToTokenAtom())).toBe(
          change === 'token' ? usdtToken : toToken,
        );
      },
    );

    it.each(['0', '-1', 'NaN', 'Infinity', ''])(
      'retains an invalid %s price while refreshing the other side',
      async (price) => {
        mockFetchSwapTokenDetails.mockImplementation(
          async ({ networkId, contractAddress }) => [
            {
              networkId,
              contractAddress,
              price: networkId === fromToken.networkId ? price : '1',
            },
          ],
        );
        const { store, publish } = prepare();
        await act(async () => {
          publish('done');
        });
        expect(store.get(swapSelectFromTokenAtom())).toBe(fromToken);
        expect(store.get(swapSelectToTokenAtom())?.price).toBe('1');
      },
    );

    it('isolates a failed price request from the successful side', async () => {
      mockFetchSwapTokenDetails.mockImplementation(async ({ networkId }) => {
        if (networkId === fromToken.networkId) {
          throw new OneKeyLocalError('Price unavailable');
        }
        return [{ ...toToken, price: '1' }];
      });
      const { store, publish } = prepare();
      await act(async () => {
        publish('done');
      });
      expect(store.get(swapSelectFromTokenAtom())).toBe(fromToken);
      expect(store.get(swapSelectToTokenAtom())?.price).toBe('1');
    });

    it.each([
      { swapType: ESwapTabSwitchType.STOCK },
      { swapType: ESwapTabSwitchType.LIMIT },
      { swapType: ESwapTabSwitchType.PRIVATE_SEND },
      { source: ESwapQuoteSource.MARKET },
    ])('preserves independent price owners for %j', async (options) => {
      const { publish } = prepare(options);
      await act(async () => {
        publish('done');
      });
      expect(mockFetchSwapTokenDetails).not.toHaveBeenCalled();
    });
  });

  describe('quotes deferred by balance multiplier verification', () => {
    const scaledToken: ISwapToken = {
      ...ethToken,
      networkId: 'sol--101',
      contractAddress: 'scaled-mint',
      isNative: false,
      decimals: 8,
      balanceMultiplier: '2',
    };
    const owner = {
      address: 'sender',
      accountId: evmAccount.id,
      receivingAddress: 'receiver',
    };
    const slippage = { key: ESwapSlippageSegmentKey.CUSTOM, value: 0.8 };

    const prepare = (type = ESwapTabSwitchType.SWAP) => {
      const toToken = {
        ...bnbToken,
        networkId:
          type === ESwapTabSwitchType.SWAP
            ? scaledToken.networkId
            : bnbToken.networkId,
      };
      const { store, Wrapper } = createWrapperWithStore((s) => {
        s.set(swapTypeSwitchAtom(), type);
        s.set(swapSelectFromTokenAtom(), scaledToken);
        s.set(swapSelectToTokenAtom(), toToken);
        s.set(swapFromTokenAmountAtom(), { value: '12', isInput: true });
        s.set(swapQuoteActionLockAtom(), {
          ...owner,
          type,
          fromToken: scaledToken,
          toToken,
          fromTokenAmount: '12',
          kind: ESwapQuoteKind.SELL,
          actionLock: false,
          quoteRequestId: 'settled-quote',
          slippageItem: slippage,
          incognito: true,
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const setChecking = (checking: boolean) =>
        store.set(swapSelectedTokenBalanceRefreshRequestedAtom(), {
          from: checking,
          to: false,
        });
      return { store, actions: result.current, setChecking };
    };

    it.each([ESwapTabSwitchType.SWAP, ESwapTabSwitchType.BRIDGE])(
      'preserves the capped %s until a queued manual quote can be sent once',
      async (type) => {
        const { store, actions, setChecking } = prepare(type);
        store.set(swapShouldRefreshQuoteAtom(), true);
        store.set(swapQuoteIntervalCountAtom(), swapQuoteIntervalMaxCount);
        mockFetchSwapTokenDetails.mockResolvedValueOnce([
          { ...scaledToken, balanceMultiplier: '2.00', balanceParsed: '10' },
        ]);
        await act(async () => {
          await actions.loadSwapSelectTokenDetail(
            ESwapDirectionType.FROM,
            {
              ...fromAddressInfo,
              address: owner.address,
              networkId: scaledToken.networkId,
            },
            true,
          );
          expect(actions.replayDeferredQuote(owner)).toBe(false);
        });
        expect(store.get(swapSelectFromTokenAtom())?.balanceMultiplier).toBe(
          '2',
        );
        expect(store.get(swapQuoteIntervalCountAtom())).toBe(
          swapQuoteIntervalMaxCount,
        );
        expect(store.get(swapShouldRefreshQuoteAtom())).toBe(true);
        expect(store.get(swapQuoteActionLockAtom()).quoteRequestId).toBe(
          'settled-quote',
        );
        expect(mockFetchQuotesEvents).not.toHaveBeenCalled();

        await act(async () => {
          setChecking(true);
          await actions.quoteAction(
            slippage,
            owner.address,
            owner.accountId,
            undefined,
            undefined,
            ESwapQuoteKind.BUY,
            true,
            owner.receivingAddress,
            true,
          );
          expect(actions.replayDeferredQuote(owner)).toBe(false);
        });
        expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
        expect(store.get(swapQuoteIntervalCountAtom())).toBe(
          swapQuoteIntervalMaxCount,
        );
        expect(store.get(swapShouldRefreshQuoteAtom())).toBe(true);

        await act(async () => {
          setChecking(false);
          expect(actions.replayDeferredQuote(owner)).toBe(true);
          expect(actions.replayDeferredQuote(owner)).toBe(false);
        });
        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
        expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
          expect.objectContaining({
            kind: ESwapQuoteKind.SELL,
            fromTokenAmount: '6',
            receivingAddress: owner.receivingAddress,
            slippagePercentage: slippage.value,
            incognito: true,
          }),
        );
        expect(store.get(swapQuoteIntervalCountAtom())).toBe(0);
        expect(store.get(swapShouldRefreshQuoteAtom())).toBe(false);
      },
    );

    it.each([
      'current',
      'amount changed',
      'recipient changed',
      'multiplier changed',
    ] as const)(
      'revalidates a deferred automatic quote and counts only a dispatched refresh (%s)',
      async (change) => {
        const { store, actions, setChecking } = prepare();
        store.set(swapQuoteIntervalCountAtom(), 2);
        await act(async () => {
          setChecking(true);
          await actions.resumeQuoteAction({
            ...owner,
            slippageItem: slippage,
            kind: ESwapQuoteKind.SELL,
            pausedQuoteRequestId: 'settled-quote',
            incognito: true,
          });
        });
        expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
        expect(store.get(swapQuoteIntervalCountAtom())).toBe(2);

        const currentOwner = { ...owner };
        await act(async () => {
          if (change === 'amount changed') {
            store.set(swapFromTokenAmountAtom(), { value: '8', isInput: true });
          } else if (change === 'recipient changed') {
            currentOwner.receivingAddress = 'new-receiver';
          } else if (change === 'multiplier changed') {
            store.set(swapSelectFromTokenAtom(), {
              ...scaledToken,
              balanceMultiplier: '4',
            });
          }
          setChecking(false);
          expect(actions.replayDeferredQuote(currentOwner)).toBe(
            change === 'current',
          );
          expect(actions.replayDeferredQuote(owner)).toBe(false);
        });
        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(
          change === 'current' ? 1 : 0,
        );
        expect(store.get(swapQuoteIntervalCountAtom())).toBe(
          change === 'current' ? 3 : 2,
        );
        if (change === 'current') {
          expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
            expect.objectContaining({ fromTokenAmount: '6' }),
          );
        }
      },
    );
  });

  it.each([true, false])(
    'clears draft, locked rate and confirmation on TWAP prefill (edited: %s)',
    (edited) => {
      const { store, Wrapper } = createWrapperWithStore((current) => {
        current.set(swapTwapProtectionDraftAtom(), {
          field: 'rate',
          pairKey: 'pair',
          text: '1200',
          toIsBase: false,
        });
        current.set(swapTwapProtectionRateAtom(), {
          pairKey: 'pair',
          rate: '1200',
          toIsBase: false,
        });
        current.set(swapTwapPriceProtectionConfirmedAtom(), {
          orderKey: 'order',
          maxPercent: 40,
          confirmedAtMs: 1_700_000_000_000,
        });
        current.set(swapTwapPriceProtectionEditedAtom(), !edited);
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      act(() => {
        result.current.applyTwapProtectionPrefill({
          priceProtectionPercent: 10,
          priceProtectionEdited: edited,
        });
      });
      expect(store.get(swapTwapProtectionDraftAtom())).toBeUndefined();
      expect(store.get(swapTwapProtectionRateAtom())).toBeUndefined();
      expect(store.get(swapTwapPriceProtectionConfirmedAtom())).toBeUndefined();
      expect(store.get(swapTwapPriceProtectionEditedAtom())).toBe(edited);
      expect(store.get(swapTwapPriceProtectionPercentAtom())).toBe(10);
    },
  );

  it('quotes the raw amount while keeping the user-entered amount in the request scope', async () => {
    const scaledToken = { ...ethToken, balanceMultiplier: '2' };
    const { store, Wrapper } = createWrapperWithStore((currentStore) => {
      currentStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      currentStore.set(swapSelectFromTokenAtom(), scaledToken);
      currentStore.set(swapSelectToTokenAtom(), bnbToken);
      currentStore.set(swapFromTokenAmountAtom(), {
        value: '3',
        isInput: true,
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    await act(async () => {
      await result.current.quoteAction(
        { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
        '0xabc',
        evmAccount.id,
        undefined,
        undefined,
        ESwapQuoteKind.SELL,
      );
    });
    expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
      expect.objectContaining({ fromTokenAmount: '1.5' }),
    );
    expect(store.get(swapQuoteActionLockAtom())).toMatchObject({
      fromTokenAmount: '3',
      rawFromTokenAmount: '1.5',
    });
  });

  it('waits for Solana token metadata and quotes the raw amount from the resolved multiplier', async () => {
    const scaledToken = {
      ...ethToken,
      networkId: 'sol--101',
      contractAddress: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
      isNative: false,
      decimals: 8,
    };
    const { store, Wrapper } = createWrapperWithStore((s) => {
      s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      s.set(swapSelectFromTokenAtom(), scaledToken);
      s.set(swapSelectToTokenAtom(), usdcToken);
      s.set(swapFromTokenAmountAtom(), { value: '1', isInput: true });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const quote = () =>
      result.current.quoteAction(
        { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
        'account-address',
        'account-id',
        undefined,
        undefined,
        ESwapQuoteKind.SELL,
      );
    await act(quote);
    expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
    act(() => {
      store.set(swapSelectFromTokenAtom(), {
        ...scaledToken,
        balanceMultiplier: '1.001701196801074',
      });
    });
    await act(quote);
    expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
      expect.objectContaining({ fromTokenAmount: '0.99830169' }),
    );
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('1');
  });

  it('converts exact-output input using the receiving token multiplier', async () => {
    const receive = { ...bnbToken, balanceMultiplier: '3', decimals: 2 };
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    await act(async () => {
      await result.current.quoteAction(
        { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
        '0xabc',
        evmAccount.id,
        undefined,
        undefined,
        ESwapQuoteKind.BUY,
        undefined,
        undefined,
        undefined,
        {
          fromToken: ethToken,
          toToken: receive,
          fromTokenAmount: '',
          toTokenAmount: '1',
          type: ESwapTabSwitchType.LIMIT,
        },
      );
    });
    expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
      expect.objectContaining({ toTokenAmount: '0.34' }),
    );
    expect(store.get(swapQuoteActionLockAtom())).toMatchObject({
      toTokenAmount: '1',
      rawToTokenAmount: '0.34',
    });
  });

  it.each([
    {
      kind: ESwapQuoteKind.SELL,
      rate: '100',
      reverseRate: '0.01',
      shownFrom: '1.03',
      shownTo: '103',
      toMultiplier: undefined,
      fromRaw: '0.51',
      toRaw: '102',
    },
    {
      kind: ESwapQuoteKind.BUY,
      rate: '1',
      reverseRate: '1',
      shownFrom: '1.01',
      shownTo: '1.01',
      toMultiplier: '3',
      fromRaw: '0.51',
      toRaw: '0.34',
    },
    {
      kind: ESwapQuoteKind.BUY,
      rate: '3.33',
      reverseRate: '0.3',
      priceRatio: { from: '0.3', to: '1' },
      fromDecimals: 6,
      fromMultiplier: '1',
      shownFrom: '30',
      shownTo: '100',
      toMultiplier: '2',
      fromRaw: '30',
      toRaw: '50',
    },
    {
      kind: ESwapQuoteKind.SELL,
      rate: '4.33',
      reverseRate: '0.230947',
      priceRatio: { from: '0.3', to: '1.3' },
      isPro: true,
      fromDecimals: 6,
      fromMultiplier: '1',
      shownFrom: '30',
      shownTo: '130',
      toMultiplier: '2',
      fromRaw: '30',
      toRaw: '65',
    },
  ])(
    'freezes the scaled Limit pair after quantizing the $kind input',
    async ({
      kind,
      rate,
      reverseRate,
      priceRatio,
      isPro,
      fromDecimals = 2,
      fromMultiplier = '2',
      shownFrom,
      shownTo,
      toMultiplier,
      fromRaw,
      toRaw,
    }) => {
      const from = {
        ...ethToken,
        decimals: fromDecimals,
        balanceMultiplier: fromMultiplier,
      };
      const to = { ...bnbToken, decimals: 2, balanceMultiplier: toMultiplier };
      const price = {
        fromToken: from,
        toToken: to,
        rate,
        reverseRate,
        priceRatio,
      };
      const { store, Wrapper } = createWrapperWithStore((s) => {
        s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
        if (isPro) {
          s.set(swapProTradeTypeAtom(), ESwapProTradeType.LIMIT);
          s.set(swapProDirectionAtom(), ESwapDirection.BUY);
          s.set(swapProUseSelectBuyTokenAtom(), {
            ...from,
            speedSwapDefaultAmount: [],
          });
          s.set(swapProSelectTokenAtom(), to);
        } else {
          s.set(swapSelectFromTokenAtom(), from);
          s.set(swapSelectToTokenAtom(), to);
        }
        s.set(swapFromTokenAmountAtom(), {
          value: shownFrom,
          isInput: kind === ESwapQuoteKind.SELL,
        });
        s.set(swapToTokenAmountAtom(), {
          value: shownTo,
          isInput: kind === ESwapQuoteKind.BUY,
        });
        s.set(swapLimitPriceUseRateAtom(), price);
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });

      await act(async () => {
        await result.current.quoteAction(
          { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
          '0xabc',
          evmAccount.id,
          undefined,
          undefined,
          kind,
          undefined,
          undefined,
          undefined,
          {
            fromToken: from,
            toToken: to,
            fromTokenAmount: shownFrom,
            toTokenAmount: shownTo,
            type: ESwapTabSwitchType.LIMIT,
          },
        );
      });

      expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
        expect.objectContaining({
          kind,
          fromTokenAmount: fromRaw,
          toTokenAmount: toRaw,
        }),
      );
      expect(store.get(swapQuoteActionLockAtom())).toMatchObject({
        rawFromTokenAmount: fromRaw,
        rawToTokenAmount: toRaw,
      });
      if (priceRatio) {
        const isExactOutput = kind === ESwapQuoteKind.BUY;
        expect(
          store.get(
            isExactOutput
              ? swapLimitPriceFromAmountAtom()
              : swapLimitPriceToAmountAtom(),
          ),
        ).toBe(isExactOutput ? shownFrom : shownTo);
      }

      const currentLimitQuote: IFetchQuoteResult = {
        quoteId: 'current-limit',
        eventId: 'limit-event',
        kind,
        protocol: EProtocolOfExchange.LIMIT,
        fromAmount: fromRaw,
        toAmount: toRaw,
        fromTokenInfo: from,
        toTokenInfo: to,
        info: { provider: 'first', providerName: 'First' },
      };
      store.set(swapQuoteListAtom(), [currentLimitQuote]);
      store.set(swapQuoteEventTotalCountAtom(), {
        count: 1,
        eventId: currentLimitQuote.eventId,
      });
      store.set(swapQuoteCurrentEventProviderKeysAtom(), ['first-First']);
      const selectedLimitQuote = store.get(swapQuoteCurrentSelectAtom());
      expect(selectedLimitQuote?.quoteId).toBe(currentLimitQuote.quoteId);
      if (!selectedLimitQuote) return;
      const readPreviewAmounts = () =>
        result.current.readScaledSwapLimitReviewAmounts(
          selectedLimitQuote,
          '0xabc',
          evmAccount.id,
        );
      expect(readPreviewAmounts()).toEqual({
        fromTokenAmount: fromRaw,
        toTokenAmount: toRaw,
      });
      if (priceRatio) {
        store.set(swapLimitPriceUseRateAtom(), {
          ...price,
          inputRate: rate,
        });
        expect(readPreviewAmounts()).toEqual({
          fromTokenAmount: fromRaw,
          toTokenAmount: toRaw,
        });
        const updatedPrice = {
          ...price,
          priceRatio: { ...priceRatio, from: '0.3001' },
        };
        store.set(swapLimitPriceUseRateAtom(), updatedPrice);
      } else {
        store.set(swapLimitPriceUseRateAtom(), { ...price, rate: '101' });
      }
      expect(readPreviewAmounts()).toBeUndefined();
    },
  );

  it('quotes the exact raw balance when Max was selected for the same account and token', async () => {
    const scaledToken = {
      ...ethToken,
      balanceMultiplier: '1.0005117992960542',
      decimals: 8,
    };
    const displayAmount = '0.027537976707526673234838';
    const { store, Wrapper } = createWrapperWithStore((currentStore) => {
      currentStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      currentStore.set(swapSelectFromTokenAtom(), scaledToken);
      currentStore.set(swapSelectToTokenAtom(), bnbToken);
      currentStore.set(swapFromTokenAmountAtom(), {
        value: displayAmount,
        isInput: true,
        maxAmountSnapshot: {
          rawAmount: '0.02752389',
          displayAmount,
          networkId: scaledToken.networkId,
          contractAddress: scaledToken.contractAddress,
          decimals: scaledToken.decimals,
          accountId: evmAccount.id,
          accountAddress: '0xabc',
          balanceMultiplier: scaledToken.balanceMultiplier,
        },
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    await act(async () => {
      await result.current.quoteAction(
        { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
        '0xabc',
        evmAccount.id,
        undefined,
        undefined,
        ESwapQuoteKind.SELL,
      );
    });
    expect(store.get(swapQuoteActionLockAtom()).rawFromTokenAmount).toBe(
      '0.02752389',
    );
    expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
      expect.objectContaining({ fromTokenAmount: '0.02752389' }),
    );
  });

  it.each(['1', '4'])(
    'invalidates Max instead of quoting its old display amount with multiplier %s',
    async (balanceMultiplier) => {
      const scaledToken = { ...ethToken, balanceMultiplier };
      const { store, Wrapper } = createWrapperWithStore((currentStore) => {
        currentStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        currentStore.set(swapSelectFromTokenAtom(), scaledToken);
        currentStore.set(swapSelectToTokenAtom(), bnbToken);
        currentStore.set(swapFromTokenAmountAtom(), {
          value: '20',
          isInput: true,
          maxAmountSnapshot: {
            rawAmount: '10',
            displayAmount: '20',
            networkId: scaledToken.networkId,
            contractAddress: scaledToken.contractAddress,
            decimals: scaledToken.decimals,
            accountId: evmAccount.id,
            accountAddress: '0xabc',
            balanceMultiplier: '2',
          },
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      await act(async () => {
        await result.current.quoteAction(
          { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
          '0xabc',
          evmAccount.id,
          undefined,
          undefined,
          ESwapQuoteKind.SELL,
        );
      });
      expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
      expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
    },
  );

  it.each(['sol--101', 'ton--mainnet'])(
    "keeps a %s Max filled from Wallet's answer unchanged through the next check",
    async (networkId) => {
      const addressInfo = { ...fromAddressInfo, networkId, address: 'owner' };
      // The token list sent this balance already scaled and without a
      // multiplier, so neither the raw amount nor the scale is known yet.
      const token = {
        ...ethToken,
        networkId,
        contractAddress: 'scaled-mint',
        isNative: false,
        balanceMultiplier: undefined,
        decimals: 6,
        balanceParsed: '15',
        accountAddress: addressInfo.address,
      };
      const { store, Wrapper } = createWrapperWithStore((s) => {
        s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        s.set(swapSelectFromTokenAtom(), token);
        s.set(swapSelectToTokenAtom(), usdcToken);
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const load = () =>
        result.current.loadSwapSelectTokenDetail(
          ESwapDirectionType.FROM,
          addressInfo,
          true,
        );
      expect(
        store.get(swapSelectFromTokenAtom())?.balanceMultiplier,
      ).toBeUndefined();

      const walletAnswer = {
        ...token,
        balanceParsed: '10',
        balanceMultiplier: '1.5',
      };
      mockFetchSwapTokenDetails.mockResolvedValueOnce([walletAnswer]);
      await act(load);
      const confirmedToken = store.get(swapSelectFromTokenAtom());
      expect(confirmedToken?.balanceMultiplier).toBe('1.5');
      expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('10');

      const maxAmountSnapshot = buildSwapMaxAmountSnapshot({
        rawAmount: store.get(swapSelectedFromTokenBalanceAtom()),
        token: confirmedToken,
        accountId: evmAccount.id,
        accountAddress: addressInfo.address,
      });
      expect(maxAmountSnapshot?.displayAmount).toBe('15');
      const filled = { value: '15', isInput: true, maxAmountSnapshot };
      act(() => store.set(swapFromTokenAmountAtom(), filled));

      const pending = createDeferred<ISwapToken[]>();
      mockFetchSwapTokenDetails.mockReturnValueOnce(pending.promise);
      let refresh: Promise<void> | undefined;
      await act(async () => {
        refresh = load();
      });
      expect(store.get(swapSelectedTokenMultiplierStatusAtom())).toBe(
        'checking',
      );
      expect(store.get(swapFromTokenAmountAtom())).toBe(filled);
      await act(async () => {
        pending.resolve([walletAnswer]);
        await refresh;
      });
      expect(store.get(swapSelectedTokenMultiplierStatusAtom())).toBe('ready');
      expect(store.get(swapFromTokenAmountAtom())).toBe(filled);

      await act(async () => {
        await result.current.quoteAction(
          { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
          addressInfo.address,
          evmAccount.id,
          undefined,
          undefined,
          ESwapQuoteKind.SELL,
        );
      });
      expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
        expect.objectContaining({ fromTokenAmount: '10' }),
      );
    },
  );

  it.each(['sol--101', 'ton--mainnet'])(
    'invalidates a unit-multiplier Max and quote after verifying %s',
    async (networkId) => {
      const addressInfo = { ...fromAddressInfo, networkId, address: '0xabc' };
      const token = {
        ...ethToken,
        networkId,
        contractAddress: 'scaled-token',
        isNative: false,
        balanceMultiplier: '1',
        decimals: 6,
        balanceParsed: '10',
        accountAddress: addressInfo.address,
      };
      const oldQuote = {
        quoteId: 'old-unit-multiplier-quote',
        fromAmount: '10',
        toAmount: '3',
        fromTokenInfo: token,
        toTokenInfo: usdcToken,
        info: { provider: 'mock', providerName: 'Mock' },
      } as IFetchQuoteResult;
      const { store, Wrapper } = createWrapperWithStore((s) => {
        s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        s.set(swapSelectFromTokenAtom(), token);
        s.set(swapSelectToTokenAtom(), usdcToken);
        s.set(swapFromTokenAmountAtom(), {
          value: '10',
          isInput: true,
          maxAmountSnapshot: {
            rawAmount: '10',
            displayAmount: '10',
            networkId,
            contractAddress: token.contractAddress,
            decimals: token.decimals,
            accountId: evmAccount.id,
            accountAddress: addressInfo.address,
            balanceMultiplier: '1',
          },
        });
        s.set(swapQuoteListAtom(), [oldQuote]);
        s.set(swapQuoteActionLockAtom(), {
          actionLock: false,
          quoteRequestId: 'unit-request',
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const pending = createDeferred<ISwapToken[]>();
      mockFetchSwapTokenDetails.mockReturnValueOnce(pending.promise);
      let refresh: Promise<void> | undefined;
      await act(async () => {
        refresh = result.current.loadSwapSelectTokenDetail(
          ESwapDirectionType.FROM,
          addressInfo,
          true,
        );
      });
      expect(store.get(swapSelectedTokenMultiplierStatusAtom())).toBe(
        'checking',
      );
      const quote = () =>
        result.current.quoteAction(
          { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
          addressInfo.address,
          evmAccount.id,
          undefined,
          undefined,
          ESwapQuoteKind.SELL,
        );
      await act(quote);
      expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
      expect(
        store.get(swapFromTokenAmountAtom()).maxAmountSnapshot?.rawAmount,
      ).toBe('10');
      await act(async () => {
        pending.resolve([{ ...token, balanceMultiplier: '2' }]);
        await refresh;
      });
      expect(store.get(swapSelectedTokenMultiplierStatusAtom())).toBe('ready');
      expect(store.get(swapSelectFromTokenAtom())?.balanceMultiplier).toBe('2');
      expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('10');
      expect(store.get(swapFromTokenAmountAtom())).toEqual({
        value: '',
        isInput: true,
      });
      expect(store.get(swapQuoteCurrentSelectAtom())).toBeUndefined();
      expect(
        store.get(swapQuoteActionLockAtom()).quoteRequestId,
      ).toBeUndefined();

      act(() =>
        store.set(swapFromTokenAmountAtom(), { value: '20', isInput: true }),
      );
      await act(quote);
      expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
        expect.objectContaining({ fromTokenAmount: '10' }),
      );
    },
  );

  it('retries verification of the restored receiving token after a missing detail', async () => {
    const token = {
      ...usdcToken,
      networkId: 'sol--101',
      contractAddress: 'receiving-mint',
      balanceMultiplier: undefined,
    };
    const { store, Wrapper } = createWrapperWithStore((s) => {
      s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.BRIDGE);
      s.set(swapSelectFromTokenAtom(), ethToken);
      s.set(swapSelectToTokenAtom(), token);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const refresh = () =>
      result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.TO,
        fromAddressInfo,
        true,
      );
    expect(store.get(swapSelectedTokenMultiplierStatusAtom())).toBe('checking');
    mockFetchSwapTokenDetails.mockResolvedValueOnce([]);
    await act(refresh);
    expect(store.get(swapSelectedTokenMultiplierStatusAtom())).toBe('failed');
    expect(
      store.get(swapSelectToTokenAtom())?.balanceMultiplier,
    ).toBeUndefined();
    mockFetchSwapTokenDetails.mockResolvedValueOnce([
      { ...token, balanceMultiplier: '1' },
    ]);
    await act(refresh);
    expect(store.get(swapSelectedTokenMultiplierStatusAtom())).toBe('ready');
  });

  it('reuses the raw amount without dividing it again on automatic refresh', async () => {
    jest.useFakeTimers();
    try {
      const scaledToken = { ...ethToken, balanceMultiplier: '2' };
      const { store, Wrapper } = createWrapperWithStore((s) => {
        s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        s.set(swapSelectFromTokenAtom(), scaledToken);
        s.set(swapSelectToTokenAtom(), bnbToken);
        s.set(swapFromTokenAmountAtom(), { value: '4', isInput: true });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      await act(async () => {
        await result.current.quoteAction(
          { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
          '0xabc',
          evmAccount.id,
          undefined,
          undefined,
          ESwapQuoteKind.SELL,
        );
      });
      const requestId =
        store.get(swapQuoteActionLockAtom()).quoteRequestId ?? '';
      act(() =>
        result.current.quoteEventHandler({
          type: 'done',
          event: {} as ISwapQuoteEvent,
          accountId: evmAccount.id,
          quoteRequestId: requestId,
          tokenPairs: { fromToken: scaledToken, toToken: bnbToken },
          params: {
            fromNetworkId: scaledToken.networkId,
            fromTokenAddress: scaledToken.contractAddress,
            toNetworkId: bnbToken.networkId,
            toTokenAddress: bnbToken.contractAddress,
            fromTokenAmount: '2',
            userAddress: '0xabc',
            protocol: EProtocolOfExchange.SWAP,
            slippagePercentage: 0.5,
          },
        }),
      );
      await act(async () => {
        await jest.advanceTimersByTimeAsync(swapRefreshInterval);
      });
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(2);
      expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
        expect.objectContaining({ fromTokenAmount: '2' }),
      );
      expect(store.get(swapQuoteActionLockAtom())).toMatchObject({
        fromTokenAmount: '4',
        rawFromTokenAmount: '2',
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([false, true])(
    'quotes Swap Pro Market through the Swap endpoint even if ordinary effects run on native (%s)',
    async (isNative) => {
      platformEnv.isNative = isNative;
      swapProFeatureConfig.enabled = isNative;
      jest.mocked(settingsAtom.get).mockResolvedValueOnce({
        swapEnableRecipientAddress: false,
        swapIncognitoMode: true,
        swapSlippagePercentageCustomValue: 0,
        swapSlippagePercentageMode: ESwapSlippageSegmentKey.AUTO,
        swapToAnotherAccountSwitchOn: false,
      });
      const { store, Wrapper } = createWrapperWithStore((currentStore) => {
        currentStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
        currentStore.set(swapProTradeTypeAtom(), ESwapProTradeType.MARKET);
        currentStore.set(swapProSelectTokenAtom(), usdcToken);
        currentStore.set(swapProUseSelectBuyTokenAtom(), bnbProToken);
        currentStore.set(swapProDirectionAtom(), ESwapDirection.BUY);
        currentStore.set(swapProInputAmountStateAtom(), {
          value: '1',
          isInput: true,
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });

      const slippageItem = { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 };
      await act(async () => {
        void result.current.quoteSpeedAction(
          slippageItem,
          '0xabc',
          'account-1',
          '0xabc',
        );
        if (isNative) {
          await result.current.quoteAction(
            slippageItem,
            '0xabc',
            'account-1',
            undefined,
            undefined,
            ESwapQuoteKind.SELL,
          );
        }
      });

      await waitFor(() => {
        expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
          expect.objectContaining({
            protocol: ESwapTabSwitchType.SWAP,
            fromTokenAmount: '1',
            fromToken: bnbProToken,
            source: ESwapQuoteSource.MARKET,
            incognito: false,
            toToken: usdcToken,
          }),
        );
      });
      expect(store.get(swapQuoteActionLockAtom())).toMatchObject({
        type: ESwapTabSwitchType.SWAP,
        fromToken: bnbProToken,
        toToken: usdcToken,
        fromTokenAmount: '1',
      });
    },
  );

  it('retries native Pro after its first receiving multiplier lookup failed before a quote existed', async () => {
    platformEnv.isNative = true;
    swapProFeatureConfig.enabled = true;
    const fromToken = {
      ...bnbProToken,
      networkId: 'sol--101',
      contractAddress: '',
      symbol: 'SOL',
      isNative: true,
      decimals: 9,
    };
    const toToken: ISwapToken = {
      ...usdcToken,
      networkId: fromToken.networkId,
      contractAddress: 'scaled-SPL',
    };
    const { store, Wrapper } = createWrapperWithStore((s) => {
      s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
      s.set(swapProTradeTypeAtom(), ESwapProTradeType.MARKET);
      s.set(swapProDirectionAtom(), ESwapDirection.BUY);
      s.set(swapProUseSelectBuyTokenAtom(), fromToken);
      s.set(swapProSelectTokenAtom(), toToken);
      s.set(swapProInputAmountStateAtom(), { value: '0.5', isInput: true });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const slippageItem = { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 };
    mockFetchSwapTokenDetails.mockRejectedValueOnce(
      new Error('background unavailable'),
    );
    await act(async () => {
      await result.current.syncSwapProReceiveTokenDetail(ESwapDirection.BUY);
      await result.current.quoteSpeedAction(
        slippageItem,
        'address',
        'account-1',
        'address',
      );
    });
    expect(store.get(swapProReceiveMultiplierLookupFailedAtom())).toBe(true);
    expect(store.get(swapQuoteActionLockAtom()).quoteRequestId).toBeUndefined();
    expect(mockFetchQuotesEvents).not.toHaveBeenCalled();

    mockFetchSwapTokenDetails.mockImplementation(({ accountAddress }) =>
      Promise.resolve(
        accountAddress ? [fromToken] : [{ ...toToken, balanceMultiplier: '2' }],
      ),
    );
    await act(async () => {
      await result.current.retrySwapProMarketQuote({
        slippageItem,
        address: 'address',
        accountId: 'account-1',
        isActive: () => true,
      });
    });

    expect(store.get(swapProReceiveMultiplierLookupFailedAtom())).toBe(false);
    expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
    expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
      expect.objectContaining({
        fromTokenAmount: '0.5',
        toToken: expect.objectContaining({ balanceMultiplier: '2' }),
      }),
    );
  });

  it.each(['market reopens', 'amount reentered'] as const)(
    'retries native Pro with current multipliers and resumes after %s',
    async (nextInput) => {
      platformEnv.isNative = true;
      swapProFeatureConfig.enabled = true;
      const address = '0xabc';
      const accountId = 'account-1';
      const slippageItem = { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 };
      const fromToken = { ...usdcToken, balanceMultiplier: '2' };
      const toToken = { ...bnbProToken, balanceMultiplier: '2' };
      const oldQuote: IFetchQuoteResult = {
        quoteId: 'old-pro-quote',
        eventId: 'old-pro-event',
        fromAmount: '4',
        toAmount: '3',
        fromTokenInfo: fromToken,
        toTokenInfo: toToken,
        info: { provider: 'first', providerName: 'First' },
      };
      const { store, Wrapper } = createWrapperWithStore((s) => {
        s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
        s.set(swapProTradeTypeAtom(), ESwapProTradeType.MARKET);
        s.set(swapProDirectionAtom(), ESwapDirection.SELL);
        s.set(swapProSelectTokenAtom(), fromToken);
        s.set(swapProSellToTokenAtom(), toToken);
        s.set(swapProInputAmountStateAtom(), { value: '8', isInput: true });
        s.set(swapQuoteActionLockAtom(), {
          address,
          accountId,
          receivingAddress: address,
          type: ESwapTabSwitchType.SWAP,
          source: ESwapQuoteSource.MARKET,
          actionLock: false,
          fromToken,
          toToken,
          fromTokenAmount: '8',
          kind: ESwapQuoteKind.SELL,
          slippageItem,
          quoteRequestId: 'expired-pro-request',
          hasMultiplierMismatch: true,
        });
        s.set(swapQuoteEventTotalCountAtom(), {
          eventId: oldQuote.eventId,
          count: 1,
        });
        s.set(swapQuoteCurrentEventProviderKeysAtom(), ['first-First']);
        s.set(swapQuoteListAtom(), [oldQuote]);
        s.set(swapShouldRefreshQuoteAtom(), true);
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const receivingDetail = createDeferred<ISwapToken[]>();
      const earlierDetail = createDeferred<ISwapToken[]>();
      mockFetchSwapTokenDetails.mockImplementationOnce(
        () => earlierDetail.promise,
      );
      mockFetchSwapTokenDetails.mockImplementation(({ accountAddress }) =>
        accountAddress
          ? Promise.resolve([
              { ...fromToken, balanceParsed: '10', balanceMultiplier: '4' },
            ])
          : receivingDetail.promise,
      );
      const canPreview = () => {
        const quote = store.get(swapQuoteCurrentSelectAtom());
        return quote
          ? result.current.canPreviewSwapProMarketQuote(
              quote,
              address,
              accountId,
            )
          : false;
      };
      expect(canPreview()).toBe(false);
      let earlierRequest: Promise<void> | undefined;
      await act(async () => {
        earlierRequest = result.current.syncSwapProReceiveTokenDetail(
          ESwapDirection.SELL,
        );
      });
      const retry = () =>
        result.current.retrySwapProMarketQuote({
          address,
          accountId,
          slippageItem,
          isActive: () => true,
        });
      let request: Promise<void> | undefined;
      await act(async () => {
        request = retry();
        await retry();
      });
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(3);
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId,
          accountAddress: address,
          contractAddress: fromToken.contractAddress,
          requireFreshBalanceMultiplier: true,
        }),
      );
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith(
        expect.objectContaining({
          contractAddress: toToken.contractAddress,
          requireFreshBalanceMultiplier: true,
        }),
      );
      expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
      expect(store.get(swapQuoteFetchingAtom())).toBe(true);
      expect(canPreview()).toBe(false);
      await act(async () => {
        receivingDetail.resolve([{ ...toToken, balanceMultiplier: '5' }]);
        await request;
        earlierDetail.resolve([toToken]);
        await earlierRequest;
        await result.current.quoteSpeedAction(
          slippageItem,
          address,
          accountId,
          address,
          'multiplier-change',
        );
      });
      expect(store.get(swapProInputAmountStateAtom()).value).toBe('8');
      expect(store.get(swapProSellToTokenAtom())?.balanceMultiplier).toBe('5');
      expect(store.get(swapQuoteActionLockAtom()).quoteRequestId).not.toBe(
        'expired-pro-request',
      );
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
      expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
        expect.objectContaining({
          fromTokenAmount: '2',
          fromToken: expect.objectContaining({
            balanceMultiplier: '4',
            balanceParsed: '10',
          }),
          toToken: expect.objectContaining({ balanceMultiplier: '5' }),
        }),
      );

      const retainedQuote = { ...oldQuote, eventId: 'new-pro-event' };
      store.set(swapQuoteEventTotalCountAtom(), {
        eventId: retainedQuote.eventId,
        count: 1,
      });
      store.set(swapQuoteListAtom(), [retainedQuote]);
      expect(canPreview()).toBe(false);
      const freshQuote = {
        ...retainedQuote,
        quoteId: 'new-pro-quote',
        fromAmount: '2',
        fromTokenInfo: { ...fromToken, balanceMultiplier: '4' },
        toTokenInfo: { ...toToken, balanceMultiplier: '5' },
      };
      store.set(swapQuoteListAtom(), [freshQuote]);
      store.set(swapQuoteCurrentEventProviderKeysAtom(), ['first-First']);
      expect(canPreview()).toBe(true);

      const retryQuoteRequestId =
        store.get(swapQuoteActionLockAtom()).quoteRequestId ?? '';
      await act(async () => {
        if (nextInput === 'market reopens') {
          result.current.quoteEventHandler({
            type: 'message',
            event: {
              type: 'message',
              data: JSON.stringify({
                eventId: 'market-closed',
                errorMessage: 'Market closed',
                isStock: true,
                isMarketOpen: false,
              }),
            } as ISwapQuoteEvent,
            accountId,
            quoteRequestId: retryQuoteRequestId,
            tokenPairs: {
              fromToken: freshQuote.fromTokenInfo,
              toToken: freshQuote.toTokenInfo,
            },
            params: {
              protocol: EProtocolOfExchange.SWAP,
              source: ESwapQuoteSource.MARKET,
              fromNetworkId: fromToken.networkId,
              fromTokenAddress: fromToken.contractAddress,
              toNetworkId: toToken.networkId,
              toTokenAddress: toToken.contractAddress,
              fromTokenAmount: '2',
              userAddress: address,
              slippagePercentage: slippageItem.value,
            },
          });
          expect(store.get(swapQuoteEventErrorAtom())?.isMarketOpen).toBe(
            false,
          );
        } else {
          store.set(swapProInputAmountStateAtom(), {
            value: '',
            isInput: true,
          });
          await result.current.resetQuoteAction();
          store.set(swapProInputAmountStateAtom(), {
            value: '8',
            isInput: true,
          });
        }

        expect(canPreview()).toBe(false);
        await result.current.quoteSpeedAction(
          slippageItem,
          address,
          accountId,
          address,
        );
      });
      expect(store.get(swapQuoteActionLockAtom()).quoteRequestId).not.toBe(
        retryQuoteRequestId,
      );
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(2);
      expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
        expect.objectContaining({ fromTokenAmount: '2' }),
      );
    },
  );

  it('uses the complete Stock list limit for child-network balance requests', async () => {
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [
        {
          apiAddress: '0xabc',
          networkId: 'evm--56',
          accountId: 'account-bsc',
        },
      ],
    });
    mockFetchSwapTokens.mockResolvedValue([stockTokenA]);
    const { Wrapper } = createWrapperWithStore((store) => {
      store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapLoadAllNetworkTokenList(
        undefined,
        'account-1',
        false,
        'usd',
      );
    });

    expect(mockFetchSwapTokens).toHaveBeenCalledWith(
      expect.objectContaining({
        accountAddress: '0xabc',
        accountId: 'account-bsc',
        accountNetworkId: 'evm--56',
        limit: swapStockTokenListMaxCount,
        networkId: 'evm--56',
        protocol: ESwapTabSwitchType.STOCK,
        throwOnError: true,
      }),
    );
  });

  it('keeps the last-good all-network list during a silent refresh failure', async () => {
    const cacheKey = buildSwapAllNetworkTokenListCacheKey({
      accountId: 'account-1',
      lpToken: false,
      currency: 'usd',
      protocol: ESwapTabSwitchType.STOCK,
    });
    const cachedToken = {
      ...stockTokenA,
      balanceParsed: '1',
      price: '1',
      fiatValue: '1',
    };
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [
        {
          apiAddress: '0xabc',
          networkId: 'evm--56',
          accountId: 'account-bsc',
        },
      ],
    });
    mockFetchSwapTokens.mockRejectedValue(new Error('offline'));
    const { Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      getSwapTokenSelectorStore().set(swapAllNetworkTokenListMapAtom(), {
        [cacheKey]: [cachedToken],
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapLoadAllNetworkTokenList(
        undefined,
        'account-1',
        false,
        'usd',
      );
    });

    expect(
      getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
    ).toEqual({
      [cacheKey]: [cachedToken],
    });
  });

  it.each([true, false])(
    'refreshes successful networks while retaining failed networks once (successful empty: %s)',
    async (successfulEmpty) => {
      const cacheKey = buildSwapAllNetworkTokenListCacheKey({
        accountId: 'account-1',
        lpToken: false,
        currency: 'usd',
        protocol: ESwapTabSwitchType.STOCK,
      });
      const failedNetworkToken = {
        ...stockTokenA,
        networkId: 'evm--56',
        fiatValue: '9',
      };
      const updatedToken = {
        ...stockTokenA,
        networkId: 'evm--1',
        fiatValue: '2',
      };
      mockGetSupportSwapAllAccounts.mockResolvedValue({
        supportAccountsFetchFailed: false,
        swapSupportAccounts: [
          {
            apiAddress: '0xsuccess',
            networkId: 'evm--1',
            accountId: 'account-eth',
          },
          {
            apiAddress: '0xpartial',
            networkId: 'evm--56',
            accountId: 'account-bsc-1',
          },
          {
            apiAddress: '0xfail',
            networkId: 'evm--56',
            accountId: 'account-bsc-2',
          },
        ],
      });
      mockFetchSwapTokens.mockImplementation(async (rawParams) => {
        const params = rawParams as IFetchTokensParams;
        if (params.accountAddress === '0xfail')
          throw new OneKeyLocalError('network unavailable');
        if (params.networkId === 'evm--56')
          return [{ ...failedNetworkToken, fiatValue: '3' }];
        return successfulEmpty ? [] : [updatedToken];
      });
      const { Wrapper } = createWrapperWithStore((storeInstance) => {
        storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
        getSwapTokenSelectorStore().set(swapAllNetworkTokenListMapAtom(), {
          [cacheKey]: [
            failedNetworkToken,
            { ...updatedToken, fiatValue: '1' },
            { ...stockTokenA, networkId: 'evm--137' },
          ],
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      await act(async () => {
        await result.current.swapLoadAllNetworkTokenList(
          undefined,
          'account-1',
          false,
          'usd',
        );
      });
      expect(
        getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom())[
          cacheKey
        ],
      ).toEqual(
        successfulEmpty
          ? [failedNetworkToken]
          : [failedNetworkToken, updatedToken],
      );
    },
  );

  it('clears old holdings when successful discovery has no fetchable addresses', async () => {
    const cacheKey = buildSwapAllNetworkTokenListCacheKey({
      accountId: 'account-1',
      lpToken: false,
      currency: 'usd',
      protocol: ESwapTabSwitchType.STOCK,
    });
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [
        { apiAddress: '', networkId: 'evm--56', accountId: 'account-bsc' },
      ],
    });
    const { Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      getSwapTokenSelectorStore().set(swapAllNetworkTokenListMapAtom(), {
        [cacheKey]: [stockTokenA],
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    await act(async () => {
      await result.current.swapLoadAllNetworkTokenList(
        undefined,
        'account-1',
        false,
        'usd',
      );
    });
    expect(
      getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom())[
        cacheKey
      ],
    ).toEqual([]);
    expect(
      getSwapTokenSelectorStore().get(swapAllNetworkActionLockAtom())[cacheKey],
    ).toBeUndefined();
    expect(mockFetchSwapTokens).not.toHaveBeenCalled();
  });

  describe('shared selector data across Swap entry providers', () => {
    function createEntry(
      storeName:
        | EJotaiContextStoreNames.swap
        | EJotaiContextStoreNames.swapModal,
      setup?: (store: ReturnType<typeof createStore>) => void,
    ) {
      const entry = createWrapperWithStore(setup, storeName);
      const hook = renderHook(
        () => ({
          actions: useSwapActions().current,
          tokens: useSwapTokenMapAtom()[0],
          holdings: useSwapAllNetworkTokenListMapAtom()[0],
        }),
        { wrapper: entry.Wrapper },
      );
      return { ...entry, ...hook };
    }

    it('shares one default request and its snapshot while preserving independent forms', async () => {
      const response = createDeferred<ISwapToken[]>();
      mockFetchSwapTokens.mockReturnValue(response.promise);
      const swap = createEntry(EJotaiContextStoreNames.swap, (store) => {
        store.set(swapFromTokenAmountAtom(), { value: '1', isInput: true });
      });
      const modal = createEntry(EJotaiContextStoreNames.swapModal, (store) => {
        store.set(swapFromTokenAmountAtom(), { value: '7', isInput: true });
        store.set(swapSelectFromTokenAtom(), bnbToken);
      });
      const params = {
        networkId: ethToken.networkId,
        accountAddress: '0xshared',
        currency: 'usd',
      };
      const key = buildSwapTokenListCacheKey({
        ...params,
        protocol: ESwapTabSwitchType.SWAP,
      });
      let swapRequest: Promise<ISwapToken[] | undefined> | undefined;
      let modalRequest: Promise<ISwapToken[] | undefined> | undefined;
      act(() => {
        swapRequest = swap.result.current.actions.tokenListFetchAction(params, {
          policy: 'revalidate',
        });
        modalRequest = modal.result.current.actions.tokenListFetchAction(
          params,
          { policy: 'revalidate' },
        );
      });
      await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1));
      await act(async () => {
        response.resolve([ethToken]);
        await Promise.all([swapRequest, modalRequest]);
      });
      expect(swap.store).not.toBe(modal.store);
      expect(swap.result.current.tokens.tokenCatch?.[key]?.data).toEqual([
        { ...ethToken, networkLogoURI: '' },
      ]);
      expect(modal.result.current.tokens).toBe(swap.result.current.tokens);
      await act(async () => {
        await expect(
          modal.result.current.actions.tokenListFetchAction(params, {
            policy: 'snapshot',
          }),
        ).resolves.toEqual([{ ...ethToken, networkLogoURI: '' }]);
      });
      expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1);
      expect(swap.store.get(swapFromTokenAmountAtom())).toEqual({
        value: '1',
        isInput: true,
      });
      expect(modal.store.get(swapFromTokenAmountAtom())).toEqual({
        value: '7',
        isInput: true,
      });
      expect(swap.store.get(swapSelectFromTokenAtom())).toEqual(ethToken);
      expect(modal.store.get(swapSelectFromTokenAtom())).toEqual(bnbToken);
    });

    it('keeps a shared search alive until both entry subscriptions leave', async () => {
      const response = createDeferred<ISwapToken[]>();
      mockFetchSwapTokens.mockReturnValue(response.promise);
      const swap = createEntry(EJotaiContextStoreNames.swap);
      const modal = createEntry(EJotaiContextStoreNames.swapModal);
      const swapSubscriber = new AbortController();
      const modalSubscriber = new AbortController();
      const params = { networkId: ethToken.networkId, keywords: 'ETH' };
      let swapRequest: Promise<ISwapToken[] | undefined> | undefined;
      let modalRequest: Promise<ISwapToken[] | undefined> | undefined;
      act(() => {
        swapRequest = swap.result.current.actions.tokenListFetchAction(params, {
          subscriberSignal: swapSubscriber.signal,
        });
        modalRequest = modal.result.current.actions.tokenListFetchAction(
          params,
          { subscriberSignal: modalSubscriber.signal },
        );
      });
      await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1));
      await act(async () => {
        swapSubscriber.abort();
        await swapRequest;
      });
      expect(mockCancelSwapTokenSearch).not.toHaveBeenCalled();
      await act(async () => {
        modalSubscriber.abort();
        await modalRequest;
      });
      expect(mockCancelSwapTokenSearch).toHaveBeenCalledTimes(1);
      await act(async () => {
        response.resolve([ethToken]);
      });
      expect(
        getSwapTokenSelectorStore().get(swapTokenListRequestsAtom()),
      ).toEqual({});
    });

    it('shares an aggregate refresh lock and publishes holdings to both entries', async () => {
      const response = createDeferred<ISwapToken[]>();
      const heldToken = { ...ethToken, networkLogoURI: '', balanceParsed: '2' };
      mockFetchSwapTokens.mockReturnValue(response.promise);
      mockGetSupportSwapAllAccounts.mockResolvedValue({
        supportAccountsFetchFailed: false,
        swapSupportAccounts: [
          {
            networkId: ethToken.networkId,
            accountId: 'shared-account',
            apiAddress: '0xshared',
          },
        ],
      });
      const swap = createEntry(EJotaiContextStoreNames.swap);
      const modal = createEntry(EJotaiContextStoreNames.swapModal);
      const key = buildSwapAllNetworkTokenListCacheKey({
        accountId: 'shared-owner',
        protocol: ESwapTabSwitchType.SWAP,
        lpToken: false,
        currency: 'usd',
      });
      let requests: Promise<void>[] = [];
      act(() => {
        requests = [swap, modal].map((entry) =>
          entry.result.current.actions.swapLoadAllNetworkTokenList(
            'shared-owner',
            undefined,
            false,
            'usd',
            { policy: 'revalidate' },
          ),
        );
      });
      await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1));
      expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(1);
      expect(
        getSwapTokenSelectorStore().get(swapAllNetworkActionLockAtom())[key],
      ).toBeDefined();
      await act(async () => {
        response.resolve([heldToken]);
        await Promise.all(requests);
      });
      expect(swap.result.current.holdings[key]).toEqual([heldToken]);
      expect(modal.result.current.holdings).toBe(swap.result.current.holdings);
      expect(
        getSwapTokenSelectorStore().get(swapAllNetworkActionLockAtom()),
      ).toEqual({});
    });

    it.each([
      {
        dimension: 'protocol',
        override: { protocol: ESwapTabSwitchType.LIMIT },
      },
      { dimension: 'currency', override: { currency: 'cny' } },
      { dimension: 'address', override: { accountAddress: '0xother' } },
      { dimension: 'LP filter', override: { lpToken: true } },
    ])(
      'does not share token data across different $dimension values',
      async ({ override }) => {
        const firstResponse = createDeferred<ISwapToken[]>();
        const secondResponse = createDeferred<ISwapToken[]>();
        mockFetchSwapTokens
          .mockReturnValueOnce(firstResponse.promise)
          .mockReturnValueOnce(secondResponse.promise);
        const swap = createEntry(EJotaiContextStoreNames.swap);
        const modal = createEntry(EJotaiContextStoreNames.swapModal);
        const firstParams = {
          networkId: ethToken.networkId,
          protocol: ESwapTabSwitchType.SWAP,
          accountAddress: '0xowner',
          currency: 'usd',
          lpToken: false,
        };
        const secondParams = { ...firstParams, ...override };
        let requests: Promise<ISwapToken[] | undefined>[] = [];
        act(() => {
          requests = [
            swap.result.current.actions.tokenListFetchAction(firstParams),
            modal.result.current.actions.tokenListFetchAction(secondParams),
          ];
        });
        await waitFor(() =>
          expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2),
        );
        await act(async () => {
          firstResponse.resolve([ethToken]);
          secondResponse.resolve([uniToken]);
          await Promise.all(requests);
        });
        const tokens =
          getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch;
        expect(tokens?.[buildSwapTokenListCacheKey(firstParams)].data).toEqual([
          { ...ethToken, networkLogoURI: '' },
        ]);
        expect(tokens?.[buildSwapTokenListCacheKey(secondParams)].data).toEqual(
          [{ ...uniToken, networkLogoURI: '' }],
        );
      },
    );

    it('revalidates a joining plan even when its previous successful status is still cached', async () => {
      const previousDesktop = platformEnv.isDesktop;
      platformEnv.isDesktop = true;
      try {
        const activeResponse = createDeferred<ISwapToken[]>();
        const oldEth = { ...ethToken, balanceParsed: '1' };
        const oldBnb = { ...bnbToken, balanceParsed: '2' };
        const freshEth = { ...ethToken, balanceParsed: '3' };
        const freshBnb = { ...bnbToken, balanceParsed: '4' };
        let refreshing = false;
        let holdNextEth = false;
        mockFetchSwapTokens.mockImplementation(async (rawParams) => {
          const params = rawParams as IFetchTokensParams;
          if (params.networkId === ethToken.networkId) {
            if (holdNextEth) {
              holdNextEth = false;
              return activeResponse.promise;
            }
            return [refreshing ? freshEth : oldEth];
          }
          return [refreshing ? freshBnb : oldBnb];
        });
        mockGetSupportSwapAllAccounts.mockImplementation(async (rawParams) => {
          const params = rawParams as { swapSupportNetworks: ISwapNetwork[] };
          return {
            supportAccountsFetchFailed: false,
            swapSupportAccounts: params.swapSupportNetworks.map(
              ({ networkId }) => ({
                networkId,
                accountId: `account-${networkId}`,
                apiAddress: '0xshared',
              }),
            ),
          };
        });
        const swap = createEntry(EJotaiContextStoreNames.swap, (store) =>
          store.set(swapNetworks(), [evmSwapNetwork]),
        );
        const modal = createEntry(EJotaiContextStoreNames.swapModal, (store) =>
          store.set(swapNetworks(), [
            evmSwapNetwork,
            { networkId: bnbToken.networkId, name: 'BNB', symbol: 'BNB' },
          ]),
        );
        const key = buildSwapAllNetworkTokenListCacheKey({
          accountId: 'shared-owner',
          protocol: ESwapTabSwitchType.SWAP,
          lpToken: false,
          currency: 'usd',
        });
        await act(async () => {
          await modal.result.current.actions.swapLoadAllNetworkTokenList(
            'shared-owner',
            undefined,
            false,
            'usd',
            { policy: 'revalidate' },
          );
        });
        const previousStatus = getSwapTokenSelectorStore().get(
          swapAllNetworkTokenListStatusAtom(),
        )[key];
        expect(previousStatus.status).toBe('success');
        expect(modal.result.current.holdings[key]).toEqual([oldEth, oldBnb]);
        refreshing = true;
        holdNextEth = true;
        let activeRequest: Promise<void> | undefined;
        let joiningRequest: Promise<void> | undefined;
        act(() => {
          activeRequest =
            swap.result.current.actions.swapLoadAllNetworkTokenList(
              'shared-owner',
              undefined,
              false,
              'usd',
              { policy: 'revalidate' },
            );
        });
        await waitFor(() =>
          expect(mockFetchSwapTokens).toHaveBeenCalledTimes(3),
        );
        act(() => {
          joiningRequest =
            modal.result.current.actions.swapLoadAllNetworkTokenList(
              'shared-owner',
              undefined,
              false,
              'usd',
              { policy: 'revalidate' },
            );
        });
        expect(
          getSwapTokenSelectorStore().get(swapAllNetworkActionLockAtom())[key]
            ?.pendingRequestKey,
        ).toBe(previousStatus.requestKey);
        expect(
          getSwapTokenSelectorStore().get(swapAllNetworkTokenListStatusAtom())[
            key
          ],
        ).toBe(previousStatus);
        await act(async () => {
          activeResponse.resolve([freshEth]);
          await Promise.all([activeRequest, joiningRequest]);
        });
        expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(3);
        expect(
          mockFetchSwapTokens.mock.calls.filter(
            ([params]) =>
              (params as IFetchTokensParams).networkId === bnbToken.networkId,
          ),
        ).toHaveLength(2);
        expect(modal.result.current.holdings[key]).toEqual([
          freshEth,
          freshBnb,
        ]);
        expect(
          getSwapTokenSelectorStore().get(swapAllNetworkTokenListStatusAtom())[
            key
          ],
        ).not.toBe(previousStatus);
        expect(
          getSwapTokenSelectorStore().get(swapAllNetworkActionLockAtom()),
        ).toEqual({});
      } finally {
        platformEnv.isDesktop = previousDesktop;
      }
    });

    it('runs the joining entry network configuration after a different aggregate pass finishes', async () => {
      const previousDesktop = platformEnv.isDesktop;
      platformEnv.isDesktop = true;
      try {
        const firstResponse = createDeferred<ISwapToken[]>();
        const heldEth = { ...ethToken, balanceParsed: '1' };
        const heldBnb = { ...bnbToken, balanceParsed: '2' };
        mockFetchSwapTokens.mockImplementation(async (rawParams) => {
          const params = rawParams as IFetchTokensParams;
          return params.networkId === ethToken.networkId
            ? firstResponse.promise
            : [heldBnb];
        });
        mockGetSupportSwapAllAccounts.mockImplementation(async (rawParams) => {
          const params = rawParams as { swapSupportNetworks: ISwapNetwork[] };
          return {
            supportAccountsFetchFailed: false,
            swapSupportAccounts: params.swapSupportNetworks.map(
              ({ networkId }) => ({
                networkId,
                accountId: `account-${networkId}`,
                apiAddress: '0xshared',
              }),
            ),
          };
        });
        const swap = createEntry(EJotaiContextStoreNames.swap, (store) =>
          store.set(swapNetworks(), [evmSwapNetwork]),
        );
        const modal = createEntry(EJotaiContextStoreNames.swapModal, (store) =>
          store.set(swapNetworks(), [
            evmSwapNetwork,
            { networkId: bnbToken.networkId, name: 'BNB', symbol: 'BNB' },
          ]),
        );
        const key = buildSwapAllNetworkTokenListCacheKey({
          accountId: 'shared-owner',
          protocol: ESwapTabSwitchType.SWAP,
          lpToken: false,
          currency: 'usd',
        });
        let firstRequest: Promise<void> | undefined;
        let joiningRequest: Promise<void> | undefined;
        act(() => {
          firstRequest =
            swap.result.current.actions.swapLoadAllNetworkTokenList(
              'shared-owner',
              undefined,
              false,
              'usd',
              { policy: 'revalidate' },
            );
        });
        await waitFor(() =>
          expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1),
        );
        act(() => {
          joiningRequest =
            modal.result.current.actions.swapLoadAllNetworkTokenList(
              'shared-owner',
              undefined,
              false,
              'usd',
              { policy: 'revalidate' },
            );
        });
        expect(
          getSwapTokenSelectorStore().get(swapAllNetworkActionLockAtom())[key]
            ?.pendingRequestKey,
        ).toBeDefined();
        await act(async () => {
          firstResponse.resolve([heldEth]);
          await Promise.all([firstRequest, joiningRequest]);
        });
        expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(2);
        expect(mockFetchSwapTokens).toHaveBeenCalledWith(
          expect.objectContaining({ networkId: bnbToken.networkId }),
        );
        expect(
          getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom())[
            key
          ],
        ).toEqual([heldEth, heldBnb]);
        expect(
          getSwapTokenSelectorStore().get(swapAllNetworkActionLockAtom()),
        ).toEqual({});
      } finally {
        platformEnv.isDesktop = previousDesktop;
      }
    });
  });

  it('persists complete single-chain snapshots for desktop Swap selection', () => {
    const transform = sanitizeSwapTokenMapColdStartSnapshot;
    const key = buildSwapTokenListCacheKey({ networkId: 'evm--1' });
    const source = {
      version: 1,
      updatedAt: 1,
      tokenCatch: { [key]: { data: [stockTokenA], updatedAt: 1 } },
    };
    const snapshot = transform(source);
    expect(transform(source)).toBe(snapshot);
    expect(snapshot).toEqual({
      version: 1,
      updatedAt: 1,
      tokenCatch: {
        [key]: {
          data: [stockTokenA],
          updatedAt: 1,
          identityVersion: 0,
          persisted: true,
        },
      },
    });
  });

  it.each(['desktop', 'web', 'native', 'extension'] as const)(
    'preserves Swap and Stock aggregate snapshots on %s',
    (platform) => {
      const previousPlatform = {
        isDesktop: platformEnv.isDesktop,
        isWeb: platformEnv.isWeb,
        isNative: platformEnv.isNative,
        isExtension: platformEnv.isExtension,
      };
      Object.assign(platformEnv, {
        isDesktop: platform === 'desktop',
        isWeb: platform === 'web',
        isNative: platform === 'native',
        isExtension: platform === 'extension',
      });
      try {
        const transform = sanitizeSwapTokenSelectorHoldingsSnapshot;
        const swapKey = buildSwapAllNetworkTokenListCacheKey({
          accountId: 'wallet-1',
          protocol: ESwapTabSwitchType.SWAP,
          currency: 'usd',
        });
        const stockKey = buildSwapAllNetworkTokenListCacheKey({
          accountId: 'wallet-1',
          protocol: ESwapTabSwitchType.STOCK,
          currency: 'usd',
        });
        const source = {
          [swapKey]: [ethToken],
          [stockKey]: [stockTokenA],
        };
        const snapshot = transform(source);
        expect(transform(source)).toEqual(snapshot);
        expect(snapshot).toEqual(source);
      } finally {
        Object.assign(platformEnv, previousPlatform);
      }
    },
  );

  it.each([201, 2000, 2001])(
    'persists complete desktop aggregates or omits the whole oversized entry (%s holdings)',
    (tokenCount) => {
      const previousDesktop = platformEnv.isDesktop;
      platformEnv.isDesktop = true;
      try {
        const transform = sanitizeSwapTokenSelectorHoldingsSnapshot;
        const cacheKey = buildSwapAllNetworkTokenListCacheKey({
          accountId: 'wallet-many-holdings',
          protocol: ESwapTabSwitchType.SWAP,
          currency: 'usd',
        });
        const otherCacheKey = buildSwapAllNetworkTokenListCacheKey({
          accountId: 'wallet-other',
          protocol: ESwapTabSwitchType.SWAP,
          currency: 'usd',
        });
        // The second chain appears after the old 200-token truncation boundary.
        const tokens: ISwapToken[] = [
          ...Array.from({ length: tokenCount - 1 }, (_, index) => ({
            ...ethToken,
            contractAddress: `0x${index.toString(16).padStart(40, '0')}`,
            isNative: false,
            balanceParsed: '1',
            fiatValue: '1',
          })),
          { ...bnbToken, balanceParsed: '2', fiatValue: '9' },
        ];
        const otherTokens = [
          { ...ethToken, balanceParsed: '1', fiatValue: '2' },
        ];
        const source = {
          [otherCacheKey]: otherTokens,
          [cacheKey]: tokens,
        };
        const snapshot = transform(source);
        expect(JSON.parse(JSON.stringify(snapshot))).toEqual(
          tokenCount <= 2000 ? source : { [otherCacheKey]: otherTokens },
        );
        expect(source[cacheKey]).toHaveLength(tokenCount);
        expect(source[cacheKey].at(-1)?.networkId).toBe(bnbToken.networkId);
      } finally {
        platformEnv.isDesktop = previousDesktop;
      }
    },
  );

  it.each([
    { platform: 'native', protocol: ESwapTabSwitchType.SWAP },
    { platform: 'extension', protocol: ESwapTabSwitchType.SWAP },
    { platform: 'desktop', protocol: ESwapTabSwitchType.STOCK },
    { platform: 'desktop', protocol: ESwapTabSwitchType.SWAP },
    { platform: 'web', protocol: ESwapTabSwitchType.SWAP },
  ] as const)(
    'restores the $platform $protocol holdings in a fresh UI store during a failed refresh',
    async ({ platform, protocol }) => {
      const previousPlatform = {
        isDesktop: platformEnv.isDesktop,
        isWeb: platformEnv.isWeb,
        isNative: platformEnv.isNative,
        isExtension: platformEnv.isExtension,
      };
      Object.assign(platformEnv, {
        isDesktop: platform === 'desktop',
        isWeb: platform === 'web',
        isNative: platform === 'native',
        isExtension: platform === 'extension',
      });
      const globalCache = globalThis as typeof globalThis & {
        __ONEKEY_CTX_ATOM_SNAPSHOT__?: Record<string, unknown>;
      };
      const previousSnapshot = globalCache.__ONEKEY_CTX_ATOM_SNAPSHOT__;
      const scope = SWAP_TOKEN_SELECTOR_SCOPE;
      const snapshotKey = `${scope}::${CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapAllNetworkTokenListMapAtom}`;
      const cacheKey = buildSwapAllNetworkTokenListCacheKey({
        accountId: 'wallet-1',
        protocol,
        lpToken: false,
        currency: 'usd',
      });
      const heldToken = {
        ...stockTokenA,
        networkId: 'evm--56',
        networkLogoURI: '',
        balanceParsed: '1',
        fiatValue: '7',
      };
      const setup = (store: ReturnType<typeof createStore>) => {
        store.set(swapTypeSwitchAtom(), protocol);
      };
      const epochSpy = jest
        .spyOn(swapTokenSelectorCacheUtils, 'getSwapTokenSelectorCacheEpoch')
        .mockReturnValue({ identity: 0, refresh: 0 });
      const source = createWrapperWithStore(setup);
      const sourceUi = renderHook(
        () => ({
          actions: useSwapActions().current,
          holdings: useSwapAllNetworkTokenListMapAtom()[0],
        }),
        { wrapper: source.Wrapper },
      );
      let freshUi: typeof sourceUi | undefined;
      try {
        mockGetSupportSwapAllAccounts.mockResolvedValue({
          supportAccountsFetchFailed: false,
          swapSupportAccounts: [
            {
              networkId: heldToken.networkId,
              accountId: 'account-bsc',
              apiAddress: '0xbsc',
            },
          ],
        });
        mockFetchSwapTokens.mockResolvedValue([heldToken]);
        await act(async () => {
          await sourceUi.result.current.actions.swapLoadAllNetworkTokenList(
            'wallet-1',
            undefined,
            false,
            'usd',
          );
        });
        expect(sourceUi.result.current.holdings[cacheKey]).toEqual([heldToken]);
        const fullChainLists =
          (platform === 'desktop' || platform === 'web') &&
          protocol !== ESwapTabSwitchType.STOCK;
        expect(mockFetchSwapTokens).toHaveBeenCalledWith(
          expect.objectContaining(
            fullChainLists
              ? { isTokenListPrefetch: true, accountId: 'account-bsc' }
              : {
                  onlyAccountTokens: protocol !== ESwapTabSwitchType.STOCK,
                  isAllNetworkFetchAccountTokens: true,
                },
          ),
        );
        if (fullChainLists) {
          expect(mockFetchSwapTokens).not.toHaveBeenCalledWith(
            expect.objectContaining({ onlyAccountTokens: true }),
          );
        }
        // Serialize the shared data snapshot, then hydrate a fresh data owner.
        // No background-runtime memory or full-chain cache is carried forward.
        const serialized = JSON.stringify({
          [snapshotKey]:
            globalCache.__ONEKEY_CTX_ATOM_SNAPSHOT__?.[snapshotKey],
        });
        sourceUi.unmount();
        await writeContextAtomColdStartCacheValues({
          entries: [
            {
              coldStartScopeKey: scope,
              coldStartCacheKey:
                CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapTokenMapAtom,
              value: undefined,
            },
          ],
          flushImmediately: true,
        });
        globalCache.__ONEKEY_CTX_ATOM_SNAPSHOT__ = JSON.parse(serialized);
        const sourceDataStore = getSwapTokenSelectorStore();
        jotaiContextStore.storeCache.delete(SWAP_TOKEN_SELECTOR_STORE);
        const fresh = createWrapperWithStore(setup);
        freshUi = renderHook(
          () => ({
            actions: useSwapActions().current,
            holdings: useSwapAllNetworkTokenListMapAtom()[0],
          }),
          { wrapper: fresh.Wrapper },
        );
        expect(fresh.store).not.toBe(source.store);
        expect(getSwapTokenSelectorStore()).not.toBe(sourceDataStore);
        expect(freshUi.result.current.holdings[cacheKey]).toEqual([heldToken]);
        expect(
          Object.keys(
            getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch ??
              {},
          ),
        ).toEqual([]);
        const response = createDeferred<ISwapToken[]>();
        mockFetchSwapTokens.mockReturnValue(response.promise);
        let refresh: Promise<void> | undefined;
        act(() => {
          refresh = freshUi?.result.current.actions.swapLoadAllNetworkTokenList(
            'wallet-1',
            undefined,
            false,
            'usd',
            { policy: 'revalidate' },
          );
        });
        await waitFor(() =>
          expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2),
        );
        expect(freshUi.result.current.holdings[cacheKey]).toEqual([heldToken]);
        await act(async () => {
          response.reject(new OneKeyLocalError('network unavailable'));
          await refresh;
        });
        expect(freshUi.result.current.holdings[cacheKey]).toEqual([heldToken]);
        expect(
          Object.keys(
            getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch ??
              {},
          ),
        ).toEqual([]);
      } finally {
        sourceUi.unmount();
        freshUi?.unmount();
        epochSpy.mockRestore();
        await writeContextAtomColdStartCacheValues({
          entries: [
            {
              coldStartScopeKey: scope,
              coldStartCacheKey:
                CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapAllNetworkTokenListMapAtom,
              value: undefined,
            },
          ],
          flushImmediately: true,
        });
        globalCache.__ONEKEY_CTX_ATOM_SNAPSHOT__ = previousSnapshot;
        Object.assign(platformEnv, previousPlatform);
      }
    },
  );

  it('keeps the last-good all-network list when account discovery fails', async () => {
    const cacheKey = buildSwapAllNetworkTokenListCacheKey({
      accountId: 'account-1',
      lpToken: false,
      currency: 'usd',
      protocol: ESwapTabSwitchType.STOCK,
    });
    const cachedToken = { ...stockTokenA, fiatValue: '1' };
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: true,
      swapSupportAccounts: [],
    });
    const { Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      getSwapTokenSelectorStore().set(swapAllNetworkTokenListMapAtom(), {
        [cacheKey]: [cachedToken],
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapLoadAllNetworkTokenList(
        undefined,
        'account-1',
        false,
        'usd',
      );
    });

    expect(
      getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
    ).toEqual({
      [cacheKey]: [cachedToken],
    });
  });

  it('clears the all-network list when account discovery succeeds empty', async () => {
    const cacheKey = buildSwapAllNetworkTokenListCacheKey({
      accountId: 'account-1',
      lpToken: false,
      currency: 'usd',
      protocol: ESwapTabSwitchType.STOCK,
    });
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [],
    });
    const { Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      getSwapTokenSelectorStore().set(swapAllNetworkTokenListMapAtom(), {
        [cacheKey]: [stockTokenA],
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapLoadAllNetworkTokenList(
        undefined,
        'account-1',
        false,
        'usd',
      );
    });

    expect(
      getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
    ).toEqual({
      [cacheKey]: [],
    });
  });

  it('preserves a scoped search result when the strict fetch rejects', async () => {
    const params = {
      networkId: 'evm--56',
      keywords: 'stock',
      onlySwapTokens: true,
    };
    const cacheKey = buildSwapTokenListCacheKey({
      ...params,
      protocol: ESwapTabSwitchType.SWAP,
    });
    mockFetchSwapTokens.mockRejectedValue(new Error('incomplete search'));
    const { Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      getSwapTokenSelectorStore().set(swapTokenMapAtom(), {
        updatedAt: Date.now(),
        tokenCatch: {
          [cacheKey]: { data: [stockTokenA], updatedAt: Date.now() },
        },
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.tokenListFetchAction(params);
    });

    expect(
      getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[cacheKey]
        .data,
    ).toEqual([stockTokenA]);
    expect(getSwapTokenSelectorStore().get(swapTokenFetchingAtom())).toBe(
      false,
    );
  });

  it('keeps the just-loaded list visible when older snapshots have future timestamps', async () => {
    const previousDesktop = platformEnv.isDesktop;
    platformEnv.isDesktop = true;
    try {
      const futureUpdatedAt = Date.now() + 60_000;
      const token = { ...stockTokenA, networkId: 'evm--1' };
      mockFetchSwapTokens.mockResolvedValue([token]);
      const { Wrapper } = createWrapperWithStore((instance) => {
        instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        getSwapTokenSelectorStore().set(swapTokenMapAtom(), {
          version: 1,
          updatedAt: futureUpdatedAt,
          tokenCatch: Object.fromEntries(
            Array.from({ length: 100 }, (_, index) => [
              buildSwapTokenListCacheKey({ networkId: `evm--${index + 10}` }),
              { data: [stockTokenA], updatedAt: futureUpdatedAt },
            ]),
          ),
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const params = { networkId: 'evm--1', currency: 'usd' };
      let tokens: ISwapToken[] | undefined;
      await act(async () => {
        tokens = await result.current.tokenListFetchAction(params);
      });
      expect(tokens).toEqual([expect.objectContaining(token)]);
      expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1);
      const key = buildSwapTokenListCacheKey({
        ...params,
        protocol: ESwapTabSwitchType.SWAP,
      });
      expect(
        getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[key]
          ?.data,
      ).toEqual([expect.objectContaining(token)]);
      expect(
        Object.keys(
          getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch ?? {},
        ),
      ).toHaveLength(100);
      expect(
        getSwapTokenSelectorStore().get(swapTokenListRequestsAtom()),
      ).toEqual({});
    } finally {
      platformEnv.isDesktop = previousDesktop;
    }
  });

  it('shares canonical in-flight requests and reuses successful empty snapshots without a TTL', async () => {
    const response = createDeferred<ISwapToken[]>();
    mockFetchSwapTokens
      .mockReturnValueOnce(response.promise)
      .mockResolvedValue([]);
    const { Wrapper } = createWrapperWithStore((instance) => {
      instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const params = { networkId: 'evm--1', currency: 'usd' };
    const requests: Promise<ISwapToken[] | undefined>[] = [];
    act(() => {
      requests.push(
        result.current.tokenListFetchAction(params, { background: true }),
      );
      requests.push(
        result.current.tokenListFetchAction({
          ...params,
          keywords: '',
          limit: 50,
        }),
      );
    });
    await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1));
    await act(async () => {
      response.resolve([]);
      await Promise.all(requests);
      await result.current.tokenListFetchAction(params);
    });
    expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1);
    expect(
      getSwapTokenSelectorStore().get(swapTokenListRequestsAtom()),
    ).toEqual({});
    const key = buildSwapTokenListCacheKey({
      ...params,
      protocol: ESwapTabSwitchType.SWAP,
    });
    const cached =
      getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[key];
    expect(cached?.data).toEqual([]);
    act(() => {
      getSwapTokenSelectorStore().set(swapTokenMapAtom(), {
        updatedAt: 0,
        tokenCatch: {
          [key]: {
            data: [],
            updatedAt: 1,
            refreshVersion: getSwapTokenSelectorCacheEpoch().refresh,
            identityVersion: getSwapTokenSelectorCacheEpoch().identity,
          },
        },
      });
    });
    await act(async () => {
      await result.current.tokenListFetchAction(params);
    });
    expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1);
    await act(async () => {
      await result.current.tokenListFetchAction(params, {
        policy: 'revalidate',
      });
    });
    expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2);
    expect(
      getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[key]
        .updatedAt,
    ).toBeGreaterThanOrEqual(cached?.updatedAt ?? 0);
  });

  it('coalesces transaction refreshes without publishing the response from before the transaction', async () => {
    const first = createDeferred<ISwapToken[]>();
    const second = createDeferred<ISwapToken[]>();
    mockFetchSwapTokens
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { Wrapper } = createWrapperWithStore((instance) =>
      instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP),
    );
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const params = { networkId: 'evm--1' };
    const requests: Promise<ISwapToken[] | undefined>[] = [];
    act(() => {
      requests.push(result.current.tokenListFetchAction(params));
    });
    await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1));
    act(() => {
      appEventBus.emit(EAppEventBusNames.HistoryTxStatusChanged, undefined);
      requests.push(
        result.current.tokenListFetchAction(params, { policy: 'revalidate' }),
      );
      requests.push(
        result.current.tokenListFetchAction(params, { policy: 'revalidate' }),
      );
    });
    await act(async () => {
      first.resolve([stockTokenA]);
    });
    await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2));
    expect(
      Object.keys(
        getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch ?? {},
      ),
    ).toEqual([]);
    await act(async () => {
      second.resolve([]);
      await Promise.all(requests);
    });
    expect(getSwapTokenSelectorStore().get(swapTokenFetchingAtom())).toBe(
      false,
    );
    expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2);
  });

  it('does not lose a transaction refresh arriving while the previous snapshot is published', async () => {
    mockFetchSwapTokens
      .mockResolvedValueOnce([stockTokenA])
      .mockResolvedValueOnce([]);
    const { Wrapper } = createWrapperWithStore((instance) => {
      instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const params = { networkId: stockTokenA.networkId };
    const key = buildSwapTokenListCacheKey({
      ...params,
      protocol: ESwapTabSwitchType.SWAP,
    });
    let transactionRefresh: Promise<ISwapToken[] | undefined> | undefined;
    let transactionEmitted = false;
    const unsubscribe = getSwapTokenSelectorStore().sub(
      swapTokenMapAtom(),
      () => {
        if (!transactionEmitted) {
          transactionEmitted = true;
          appEventBus.emit(EAppEventBusNames.HistoryTxStatusChanged, undefined);
          transactionRefresh = result.current.tokenListFetchAction(params, {
            policy: 'revalidate',
          });
        }
      },
    );
    try {
      await act(async () => {
        await result.current.tokenListFetchAction(params);
        await transactionRefresh;
      });
      expect(transactionEmitted).toBe(true);
      expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2);
      expect(
        getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[key],
      ).toMatchObject({
        data: [],
        refreshVersion: getSwapTokenSelectorCacheEpoch().refresh,
      });
      expect(
        getSwapTokenSelectorStore().get(swapTokenListRequestsAtom()),
      ).toEqual({});
    } finally {
      unsubscribe();
    }
  });

  it('keeps a new transaction request active when the completed request finally runs', async () => {
    const secondResponse = createDeferred<ISwapToken[]>();
    mockFetchSwapTokens
      .mockResolvedValueOnce([stockTokenA])
      .mockReturnValueOnce(secondResponse.promise);
    const { Wrapper } = createWrapperWithStore((instance) => {
      instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const params = { networkId: stockTokenA.networkId };
    const key = buildSwapTokenListCacheKey({
      ...params,
      protocol: ESwapTabSwitchType.SWAP,
    });
    let transactionRefresh: Promise<ISwapToken[] | undefined> | undefined;
    let initialRequestStarted = false;
    let transactionScheduled = false;
    const unsubscribe = getSwapTokenSelectorStore().sub(
      swapTokenListRequestsAtom(),
      () => {
        if (getSwapTokenSelectorStore().get(swapTokenListRequestsAtom())[key]) {
          initialRequestStarted = true;
        } else if (initialRequestStarted && !transactionScheduled) {
          transactionScheduled = true;
          queueMicrotask(() => {
            appEventBus.emit(
              EAppEventBusNames.HistoryTxStatusChanged,
              undefined,
            );
            transactionRefresh = result.current.tokenListFetchAction(params, {
              policy: 'revalidate',
            });
          });
        }
      },
    );
    try {
      await act(async () => {
        await result.current.tokenListFetchAction(params);
      });
      expect(transactionScheduled).toBe(true);
      expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2);
      expect(
        getSwapTokenSelectorStore().get(swapTokenListRequestsAtom())[key]
          ?.refreshVersion,
      ).toBe(getSwapTokenSelectorCacheEpoch().refresh);
      expect(getSwapTokenSelectorStore().get(swapTokenFetchingAtom())).toBe(
        true,
      );
      await act(async () => {
        secondResponse.resolve([]);
        await transactionRefresh;
      });
      expect(
        getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[key]
          .data,
      ).toEqual([]);
      expect(
        getSwapTokenSelectorStore().get(swapTokenListRequestsAtom()),
      ).toEqual({});
      expect(getSwapTokenSelectorStore().get(swapTokenFetchingAtom())).toBe(
        false,
      );
    } finally {
      unsubscribe();
      secondResponse.resolve([]);
    }
  });

  it('shares same-epoch revalidation and never stores completed searches', async () => {
    const response = createDeferred<ISwapToken[]>();
    mockFetchSwapTokens
      .mockReturnValueOnce(response.promise)
      .mockResolvedValue([stockTokenA]);
    const { Wrapper } = createWrapperWithStore((instance) => {
      instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      instance.set(swapNetworks(), [
        {
          networkId: stockTokenA.networkId,
          name: 'Chain',
          symbol: 'CHAIN',
          logoURI: 'chain-logo',
        },
      ]);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const params = { networkId: stockTokenA.networkId, keywords: 'stock' };
    const requests: Promise<ISwapToken[] | undefined>[] = [];
    act(() => {
      requests.push(result.current.tokenListFetchAction(params));
      requests.push(
        result.current.tokenListFetchAction(params, { policy: 'revalidate' }),
      );
    });
    await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1));
    await act(async () => {
      response.resolve([stockTokenA]);
      const results = await Promise.all(requests);
      expect(results[0]?.[0].networkLogoURI).toBe('chain-logo');
      expect(results[1]).toEqual(results[0]);
      await result.current.tokenListFetchAction(params);
    });
    expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2);
    expect(
      Object.keys(
        getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch ?? {},
      ),
    ).toEqual([]);
  });

  it.each(['complete', 'address-changed', 'missing-chain'])(
    'seeds desktop holdings only from every verified account snapshot (snapshot scope: %s)',
    async (snapshotScope) => {
      const previousDesktop = platformEnv.isDesktop;
      platformEnv.isDesktop = true;
      try {
        const response = createDeferred<ISwapToken[]>();
        mockFetchSwapTokens.mockReturnValue(response.promise);
        const account = {
          networkId: 'evm--1',
          accountId: 'account-1',
          apiAddress: '0xcurrent',
        };
        mockGetSupportSwapAllAccounts.mockResolvedValue({
          supportAccountsFetchFailed: false,
          swapSupportAccounts:
            snapshotScope === 'missing-chain'
              ? [
                  account,
                  {
                    networkId: 'evm--2',
                    accountId: 'account-2',
                    apiAddress: '0xsecond',
                  },
                ]
              : [account],
        });
        const persistedToken = {
          ...stockTokenA,
          networkId: account.networkId,
          balanceParsed: '1',
        };
        const snapshotKey = buildSwapTokenListCacheKey({
          protocol: ESwapTabSwitchType.SWAP,
          networkId: account.networkId,
          accountNetworkId: account.networkId,
          accountId: account.accountId,
          accountAddress:
            snapshotScope !== 'address-changed' ? account.apiAddress : '0xold',
          currency: 'usd',
        });
        const { Wrapper } = createWrapperWithStore((instance) => {
          instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
          instance.set(swapNetworks(), [
            { networkId: account.networkId, name: 'Ethereum', symbol: 'ETH' },
          ]);
          getSwapTokenSelectorStore().set(swapTokenMapAtom(), {
            version: 1,
            updatedAt: 1,
            tokenCatch: {
              [snapshotKey]: {
                data: [persistedToken],
                updatedAt: 1,
                identityVersion: getSwapTokenSelectorCacheEpoch().identity,
                persisted: true,
              },
            },
          });
        });
        const { result } = renderHook(() => useSwapActions().current, {
          wrapper: Wrapper,
        });
        let request: Promise<void> | undefined;
        act(() => {
          request = result.current.swapLoadAllNetworkTokenList(
            'wallet-1',
            undefined,
            false,
            'usd',
            { policy: 'revalidate' },
          );
        });
        await waitFor(() =>
          expect(mockFetchSwapTokens).toHaveBeenCalledTimes(
            snapshotScope === 'missing-chain' ? 2 : 1,
          ),
        );
        expect(
          Object.values(
            getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
          ).flat(),
        ).toEqual(snapshotScope === 'complete' ? [persistedToken] : []);
        await act(async () => {
          response.resolve([]);
          await request;
        });
        expect(
          Object.values(
            getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
          ).flat(),
        ).toEqual([]);
      } finally {
        platformEnv.isDesktop = previousDesktop;
      }
    },
  );

  it('does not treat a persisted snapshot as a completed request in this runtime', async () => {
    mockFetchSwapTokens.mockRejectedValue(new Error('offline'));
    const params = { networkId: 'evm--1' };
    const key = buildSwapTokenListCacheKey({
      ...params,
      protocol: ESwapTabSwitchType.SWAP,
    });
    const snapshot = {
      data: [stockTokenA],
      updatedAt: 1,
      identityVersion: getSwapTokenSelectorCacheEpoch().identity,
      persisted: true,
    };
    const { Wrapper } = createWrapperWithStore((instance) => {
      instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      getSwapTokenSelectorStore().set(swapTokenMapAtom(), {
        version: 1,
        updatedAt: 1,
        tokenCatch: { [key]: snapshot },
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    await act(async () => {
      await result.current.tokenListFetchAction(params);
    });
    expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1);
    expect(
      getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[key],
    ).toEqual(snapshot);
  });

  it.each(
    ['desktop', 'web', 'extension'].flatMap((platform) =>
      ['fresh', 'empty', 'expired', 'future', 'missing', 'invalidated'].map(
        (state) => ({ platform, state }),
      ),
    ),
  )(
    'checks $platform $state snapshots before preloading and keeps modal openings forced',
    async ({ platform, state }) => {
      const previousPlatform = {
        isDesktop: platformEnv.isDesktop,
        isWeb: platformEnv.isWeb,
        isExtension: platformEnv.isExtension,
      };
      platformEnv.isDesktop = platform === 'desktop';
      platformEnv.isWeb = platform === 'web';
      platformEnv.isExtension = platform === 'extension';
      let now = Date.now();
      const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
      try {
        const account = {
          networkId: 'evm--1',
          accountId: 'preload-account',
          apiAddress: '0xpreload',
        };
        const token = {
          ...stockTokenA,
          networkId: account.networkId,
          balanceParsed: '1',
        };
        const params = {
          networkId: account.networkId,
          accountNetworkId: account.networkId,
          accountId: account.accountId,
          accountAddress: account.apiAddress,
          protocol: ESwapTabSwitchType.SWAP,
          currency: 'usd',
        };
        const key = buildSwapTokenListCacheKey(params);
        const epoch = getSwapTokenSelectorCacheEpoch();
        mockGetSupportSwapAllAccounts.mockResolvedValue({
          supportAccountsFetchFailed: false,
          swapSupportAccounts: [account],
        });
        mockFetchSwapTokens.mockResolvedValue([token]);
        const { Wrapper } = createWrapperWithStore((instance) => {
          instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
          instance.set(swapNetworks(), [
            { networkId: account.networkId, name: 'Ethereum', symbol: 'ETH' },
          ]);
          getSwapTokenSelectorStore().set(swapTokenMapAtom(), {
            version: 1,
            updatedAt: now,
            tokenCatch:
              state === 'missing'
                ? {}
                : {
                    [key]: {
                      data: state === 'empty' ? [] : [token],
                      updatedAt:
                        state === 'expired'
                          ? now - SWAP_TOKEN_SELECTOR_PRELOAD_MAX_AGE_MS
                          : now + (state === 'future' ? 1 : -1),
                      identityVersion: epoch.identity,
                      refreshVersion:
                        epoch.refresh - (state === 'invalidated' ? 1 : 0),
                    },
                  },
          });
        });
        const { result } = renderHook(() => useSwapActions().current, {
          wrapper: Wrapper,
        });
        await act(async () => {
          await result.current.swapLoadAllNetworkTokenList(
            'preload-owner',
            undefined,
            false,
            'usd',
            { policy: 'preload', fullChainLists: true },
          );
        });
        const reusable = state === 'fresh' || state === 'empty';
        expect(mockFetchSwapTokens).toHaveBeenCalledTimes(reusable ? 0 : 1);
        expect(
          getSwapTokenSelectorStore().get(swapAllNetworkActionLockAtom()),
        ).toEqual({});
        if (reusable) {
          expect(
            getSwapTokenSelectorStore().get(
              swapAllNetworkTokenListStatusAtom(),
            )[
              buildSwapAllNetworkTokenListCacheKey({
                accountId: 'preload-owner',
                protocol: ESwapTabSwitchType.SWAP,
                lpToken: false,
                currency: 'usd',
              })
            ],
          ).toMatchObject({ status: 'partial', updatedAt: 0, dataReady: true });
          expect(
            getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[
              key
            ].updatedAt,
          ).toBe(now - 1);
          await act(async () => {
            await result.current.swapLoadAllNetworkTokenList(
              'preload-owner',
              undefined,
              false,
              'usd',
              { policy: 'revalidate', fullChainLists: true },
            );
          });
          expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1);
          await act(async () => {
            await result.current.swapLoadAllNetworkTokenList(
              'preload-owner',
              undefined,
              false,
              'usd',
              { policy: 'preload', fullChainLists: true },
            );
          });
          expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1);
          now += SWAP_TOKEN_SELECTOR_PRELOAD_MAX_AGE_MS;
          await act(async () => {
            await result.current.swapLoadAllNetworkTokenList(
              'preload-owner',
              undefined,
              false,
              'usd',
              { policy: 'preload', fullChainLists: true },
            );
          });
          expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2);
        }
      } finally {
        clock.mockRestore();
        Object.assign(platformEnv, previousPlatform);
      }
    },
  );

  it('opens a real refresh while a cache-only preload check is still discovering accounts', async () => {
    const previousDesktop = platformEnv.isDesktop;
    platformEnv.isDesktop = true;
    try {
      const account = {
        networkId: 'evm--1',
        accountId: 'preload-race-account',
        apiAddress: '0xpreload-race',
      };
      const accounts = {
        supportAccountsFetchFailed: false,
        swapSupportAccounts: [account],
      };
      const discovery = createDeferred<typeof accounts>();
      const response = createDeferred<ISwapToken[]>();
      mockGetSupportSwapAllAccounts
        .mockReturnValueOnce(discovery.promise)
        .mockResolvedValue(accounts);
      mockFetchSwapTokens.mockReturnValue(response.promise);
      const epoch = getSwapTokenSelectorCacheEpoch();
      const key = buildSwapTokenListCacheKey({
        networkId: account.networkId,
        accountNetworkId: account.networkId,
        accountId: account.accountId,
        accountAddress: account.apiAddress,
        protocol: ESwapTabSwitchType.SWAP,
        currency: 'usd',
      });
      const { Wrapper } = createWrapperWithStore((instance) => {
        instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        instance.set(swapNetworks(), [
          { networkId: account.networkId, name: 'Ethereum', symbol: 'ETH' },
        ]);
        getSwapTokenSelectorStore().set(swapTokenMapAtom(), {
          version: 1,
          updatedAt: Date.now(),
          tokenCatch: {
            [key]: {
              data: [],
              updatedAt: Date.now(),
              identityVersion: epoch.identity,
              refreshVersion: epoch.refresh,
            },
          },
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      let preload: Promise<void> | undefined;
      let opening: Promise<void> | undefined;
      let preloadFinished = false;
      act(() => {
        preload = result.current
          .swapLoadAllNetworkTokenList(
            'preload-race-owner',
            undefined,
            false,
            'usd',
            { policy: 'preload' },
          )
          .then(() => {
            preloadFinished = true;
          });
      });
      expect(
        getSwapTokenSelectorStore().get(swapAllNetworkActionLockAtom()),
      ).toEqual({});
      act(() => {
        opening = result.current.swapLoadAllNetworkTokenList(
          'preload-race-owner',
          undefined,
          false,
          'usd',
          { policy: 'revalidate' },
        );
      });
      await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1));
      await act(async () => {
        discovery.resolve(accounts);
        await Promise.resolve();
      });
      expect(preloadFinished).toBe(false);
      expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(2);
      await act(async () => {
        response.resolve([]);
        await Promise.all([opening, preload]);
      });
      expect(preloadFinished).toBe(true);
      expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1);
    } finally {
      platformEnv.isDesktop = previousDesktop;
    }
  });

  it('refreshes the complete wallet when one of its chain snapshots is missing', async () => {
    const previousDesktop = platformEnv.isDesktop;
    platformEnv.isDesktop = true;
    try {
      const accounts = [
        {
          networkId: 'evm--1',
          accountId: 'preload-complete-1',
          apiAddress: '0x1',
        },
        {
          networkId: 'evm--56',
          accountId: 'preload-complete-2',
          apiAddress: '0x2',
        },
      ];
      mockGetSupportSwapAllAccounts.mockResolvedValue({
        supportAccountsFetchFailed: false,
        swapSupportAccounts: accounts,
      });
      const epoch = getSwapTokenSelectorCacheEpoch();
      const key = buildSwapTokenListCacheKey({
        networkId: accounts[0].networkId,
        accountNetworkId: accounts[0].networkId,
        accountId: accounts[0].accountId,
        accountAddress: accounts[0].apiAddress,
        protocol: ESwapTabSwitchType.SWAP,
        currency: 'usd',
      });
      const { Wrapper } = createWrapperWithStore((instance) => {
        instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        instance.set(
          swapNetworks(),
          accounts.map(({ networkId }) => ({
            networkId,
            name: networkId,
            symbol: 'ETH',
          })),
        );
        getSwapTokenSelectorStore().set(swapTokenMapAtom(), {
          version: 1,
          updatedAt: Date.now(),
          tokenCatch: {
            [key]: {
              data: [],
              updatedAt: Date.now(),
              identityVersion: epoch.identity,
              refreshVersion: epoch.refresh,
            },
          },
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      await act(async () => {
        await result.current.swapLoadAllNetworkTokenList(
          'partial-preload-owner',
          undefined,
          false,
          'usd',
          { policy: 'preload' },
        );
      });
      expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2);
      expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(1);
    } finally {
      platformEnv.isDesktop = previousDesktop;
    }
  });

  it('releases canceled search subscribers without letting an old completion remove a new request', async () => {
    const oldResponse = createDeferred<ISwapToken[]>();
    const newResponse = createDeferred<ISwapToken[]>();
    mockFetchSwapTokens
      .mockReturnValueOnce(oldResponse.promise)
      .mockReturnValueOnce(newResponse.promise);
    const { Wrapper } = createWrapperWithStore((instance) =>
      instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP),
    );
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const params = { networkId: 'evm--1', keywords: 'ETH' };
    const key = buildSwapTokenListCacheKey({
      ...params,
      protocol: ESwapTabSwitchType.SWAP,
    });
    const first = new AbortController();
    const second = new AbortController();
    let old1: Promise<ISwapToken[] | undefined> | undefined;
    let old2: Promise<ISwapToken[] | undefined> | undefined;
    act(() => {
      old1 = result.current.tokenListFetchAction(params, {
        subscriberSignal: first.signal,
      });
      old2 = result.current.tokenListFetchAction(params, {
        subscriberSignal: second.signal,
      });
    });
    await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1));
    first.abort();
    await old1;
    expect(mockCancelSwapTokenSearch).not.toHaveBeenCalled();
    second.abort();
    await old2;
    expect(mockCancelSwapTokenSearch).toHaveBeenCalledTimes(1);
    expect(
      getSwapTokenSelectorStore().get(swapTokenListRequestsAtom()),
    ).toEqual({});
    const latest = new AbortController();
    let current: Promise<ISwapToken[] | undefined> | undefined;
    act(() => {
      current = result.current.tokenListFetchAction(params, {
        subscriberSignal: latest.signal,
      });
    });
    await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2));
    const currentPromise = getSwapTokenSelectorStore().get(
      swapTokenListRequestsAtom(),
    )[key].promise;
    await act(async () => {
      oldResponse.resolve([stockTokenA]);
      await Promise.resolve();
    });
    expect(
      getSwapTokenSelectorStore().get(swapTokenListRequestsAtom())[key].promise,
    ).toBe(currentPromise);
    await act(async () => {
      newResponse.resolve([]);
      await current;
    });
    expect(
      getSwapTokenSelectorStore().get(swapTokenListRequestsAtom()),
    ).toEqual({});
    expect(
      getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[key],
    ).toBeUndefined();
  });

  it('publishes compact extension holdings progressively in batches of three', async () => {
    const previousPlatform = {
      isDesktop: platformEnv.isDesktop,
      isWeb: platformEnv.isWeb,
      isExtension: platformEnv.isExtension,
    };
    Object.assign(platformEnv, {
      isDesktop: false,
      isWeb: false,
      isExtension: true,
    });
    const slow = createDeferred<ISwapToken[]>();
    try {
      const accounts = Array.from({ length: 4 }, (_, index) => ({
        networkId: `evm--${index + 1}`,
        accountId: `compact-${index}`,
        apiAddress: `0x${index}`,
      }));
      mockGetSupportSwapAllAccounts.mockResolvedValue({
        supportAccountsFetchFailed: false,
        swapSupportAccounts: accounts,
      });
      const held = {
        ...stockTokenA,
        networkId: accounts[0].networkId,
        balanceParsed: '1',
      };
      mockFetchSwapTokens.mockImplementation(async (rawParams: unknown) =>
        (rawParams as IFetchTokensParams).networkId === accounts[0].networkId
          ? [held]
          : slow.promise,
      );
      const { Wrapper } = createWrapperWithStore((instance) =>
        instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP),
      );
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const key = buildSwapAllNetworkTokenListCacheKey({
        accountId: 'compact-owner',
        protocol: ESwapTabSwitchType.SWAP,
        lpToken: false,
        currency: 'usd',
      });
      let request: Promise<void> | undefined;
      act(() => {
        request = result.current.swapLoadAllNetworkTokenList(
          'compact-owner',
          undefined,
          false,
          'usd',
          { fullChainLists: false },
        );
      });
      await waitFor(() =>
        expect(
          getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom())[
            key
          ],
        ).toEqual([held]),
      );
      expect(mockFetchSwapTokens).toHaveBeenCalledTimes(3);
      expect(mockFetchSwapTokens).toHaveBeenCalledWith(
        expect.objectContaining({
          onlyAccountTokens: true,
          isAllNetworkFetchAccountTokens: true,
        }),
      );
      expect(
        getSwapTokenSelectorStore().get(swapAllNetworkTokenListStatusAtom())[
          key
        ].dataReady,
      ).toBe(false);
      await act(async () => {
        slow.resolve([]);
        await request;
      });
      expect(mockFetchSwapTokens).toHaveBeenCalledTimes(4);
      expect(
        getSwapTokenSelectorStore().get(swapAllNetworkTokenListStatusAtom())[
          key
        ],
      ).toMatchObject({ status: 'success', dataReady: true });
    } finally {
      slow.resolve([]);
      Object.assign(platformEnv, previousPlatform);
    }
  });

  it.each(['completed', 'inflight'] as const)(
    'runs the wide extension plan after a %s compact plan',
    async (state) => {
      const previousPlatform = {
        isDesktop: platformEnv.isDesktop,
        isWeb: platformEnv.isWeb,
        isExtension: platformEnv.isExtension,
      };
      Object.assign(platformEnv, {
        isDesktop: false,
        isWeb: false,
        isExtension: true,
      });
      const compact = createDeferred<ISwapToken[]>();
      try {
        const account = {
          networkId: 'evm--1',
          accountId: 'mode-account',
          apiAddress: '0xmode',
        };
        const held = {
          ...stockTokenA,
          networkId: account.networkId,
          balanceParsed: '1',
        };
        const recommended = {
          ...appleStockToken,
          networkId: account.networkId,
          balanceParsed: '0',
        };
        mockGetSupportSwapAllAccounts.mockResolvedValue({
          supportAccountsFetchFailed: false,
          swapSupportAccounts: [account],
        });
        mockFetchSwapTokens.mockImplementation(async (rawParams: unknown) =>
          (rawParams as IFetchTokensParams).onlyAccountTokens
            ? compact.promise
            : [held, recommended],
        );
        const { Wrapper } = createWrapperWithStore((instance) => {
          instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
          instance.set(swapNetworks(), [
            { networkId: account.networkId, name: 'Ethereum', symbol: 'ETH' },
          ]);
        });
        const { result } = renderHook(() => useSwapActions().current, {
          wrapper: Wrapper,
        });
        const key = buildSwapAllNetworkTokenListCacheKey({
          accountId: 'mode-owner',
          protocol: ESwapTabSwitchType.SWAP,
          lpToken: false,
          currency: 'usd',
        });
        let first: Promise<void> | undefined;
        let wide: Promise<void> | undefined;
        act(() => {
          first = result.current.swapLoadAllNetworkTokenList(
            'mode-owner',
            undefined,
            false,
            'usd',
            { fullChainLists: false },
          );
        });
        await waitFor(() =>
          expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1),
        );
        if (state === 'completed')
          await act(async () => {
            compact.resolve([held]);
            await first;
          });
        act(() => {
          wide = result.current.swapLoadAllNetworkTokenList(
            'mode-owner',
            undefined,
            false,
            'usd',
            { fullChainLists: true },
          );
        });
        if (state === 'inflight') {
          expect(
            getSwapTokenSelectorStore().get(swapAllNetworkActionLockAtom())[key]
              .pendingRequestKey,
          ).toBeDefined();
          expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1);
        }
        await act(async () => {
          compact.resolve([held]);
          await Promise.all([first, wide]);
        });
        expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2);
        const chainKey = buildSwapTokenListCacheKey({
          networkId: account.networkId,
          accountNetworkId: account.networkId,
          accountId: account.accountId,
          accountAddress: account.apiAddress,
          protocol: ESwapTabSwitchType.SWAP,
          currency: 'usd',
        });
        expect(
          getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[
            chainKey
          ].data,
        ).toEqual(expect.arrayContaining([held, recommended]));
        expect(
          getSwapTokenSelectorStore().get(swapAllNetworkTokenListStatusAtom())[
            key
          ],
        ).toMatchObject({ status: 'success', dataReady: true });
      } finally {
        compact.resolve([]);
        Object.assign(platformEnv, previousPlatform);
      }
    },
  );

  it.each([false, true])(
    'preserves data readiness %s when a wide extension refresh fails completely',
    async (dataReady) => {
      const previousPlatform = {
        isDesktop: platformEnv.isDesktop,
        isWeb: platformEnv.isWeb,
        isExtension: platformEnv.isExtension,
      };
      Object.assign(platformEnv, {
        isDesktop: false,
        isWeb: false,
        isExtension: true,
      });
      try {
        const epoch = getSwapTokenSelectorCacheEpoch();
        const key = buildSwapAllNetworkTokenListCacheKey({
          accountId: 'failed-mode-owner',
          protocol: ESwapTabSwitchType.SWAP,
          lpToken: false,
          currency: 'usd',
        });
        const held = {
          ...stockTokenA,
          networkId: 'evm--1',
          balanceParsed: '1',
        };
        mockGetSupportSwapAllAccounts.mockResolvedValue({
          supportAccountsFetchFailed: false,
          swapSupportAccounts: [
            {
              networkId: 'evm--1',
              accountId: 'failed-account',
              apiAddress: '0xfailed',
            },
          ],
        });
        mockFetchSwapTokens.mockRejectedValue(new Error('offline'));
        const { Wrapper } = createWrapperWithStore((instance) => {
          instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
          getSwapTokenSelectorStore().set(swapAllNetworkTokenListMapAtom(), {
            [key]: [held],
          });
          getSwapTokenSelectorStore().set(swapAllNetworkTokenListStatusAtom(), {
            [key]: {
              requestKey: 'previous-mode',
              status: dataReady ? 'success' : 'partial',
              dataReady,
              identityVersion: epoch.identity,
              refreshVersion: epoch.refresh,
              updatedAt: Date.now(),
            },
          });
        });
        const { result } = renderHook(() => useSwapActions().current, {
          wrapper: Wrapper,
        });
        await act(async () => {
          await result.current.swapLoadAllNetworkTokenList(
            'failed-mode-owner',
            undefined,
            false,
            'usd',
            { fullChainLists: true, policy: 'revalidate' },
          );
        });
        expect(
          getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom())[
            key
          ],
        ).toEqual([held]);
        expect(
          getSwapTokenSelectorStore().get(swapAllNetworkTokenListStatusAtom())[
            key
          ],
        ).toMatchObject({ status: 'error', dataReady });
      } finally {
        Object.assign(platformEnv, previousPlatform);
      }
    },
  );

  it.each(['desktop', 'web', 'extension'] as const)(
    'preloads more than three %s chains in parallel and reuses their complete selection lists',
    async (platform) => {
      const previousPlatform = {
        isDesktop: platformEnv.isDesktop,
        isWeb: platformEnv.isWeb,
        isExtension: platformEnv.isExtension,
      };
      platformEnv.isDesktop = platform === 'desktop';
      platformEnv.isWeb = platform === 'web';
      platformEnv.isExtension = platform === 'extension';
      try {
        const responses = Array.from({ length: 5 }, () =>
          createDeferred<ISwapToken[]>(),
        );
        const accounts = Array.from({ length: 5 }, (_, index) => ({
          networkId: `evm--${index + 1}`,
          accountId: `account-${index}`,
          apiAddress: `0x${index}`,
        }));
        const networks = accounts.map(({ networkId }) => ({
          networkId,
          name: networkId,
          symbol: 'ETH',
        }));
        mockGetSupportSwapAllAccounts.mockResolvedValue({
          supportAccountsFetchFailed: false,
          swapSupportAccounts: accounts,
        });
        mockFetchSwapTokens.mockImplementation((fetchParams: unknown) => {
          const { networkId } = fetchParams as IFetchTokensParams;
          return responses[
            accounts.findIndex((account) => account.networkId === networkId)
          ].promise;
        });
        const { Wrapper } = createWrapperWithStore((instance) => {
          instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
          instance.set(swapNetworks(), networks);
        });
        const { result } = renderHook(() => useSwapActions().current, {
          wrapper: Wrapper,
        });
        let preload: Promise<void> | undefined;
        act(() => {
          preload = result.current.swapLoadAllNetworkTokenList(
            'wallet-1',
            undefined,
            false,
            'usd',
            { policy: 'preload', fullChainLists: true },
          );
        });
        await waitFor(() =>
          expect(mockFetchSwapTokens).toHaveBeenCalledTimes(5),
        );
        expect(
          Object.values(
            getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
          ),
        ).toEqual([]);
        const params = {
          networkId: accounts[0].networkId,
          accountNetworkId: accounts[0].networkId,
          accountId: accounts[0].accountId,
          accountAddress: accounts[0].apiAddress,
          keywords: '',
          currency: 'usd',
        };
        let foreground: Promise<ISwapToken[] | undefined> | undefined;
        act(() => {
          foreground = result.current.tokenListFetchAction(params);
        });
        expect(mockFetchSwapTokens).toHaveBeenCalledTimes(5);
        const chainTokens = accounts.map((account) => [
          { ...stockTokenA, networkId: account.networkId, balanceParsed: '1' },
          {
            ...appleStockToken,
            networkId: account.networkId,
            balanceParsed: '0',
          },
        ]);
        await act(async () => responses[0].resolve(chainTokens[0]));
        expect(
          Object.values(
            getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
          ),
        ).toEqual([]);
        await act(async () => {
          responses
            .slice(1)
            .forEach((response, index) =>
              response.resolve(chainTokens[index + 1]),
            );
          await Promise.all([preload, foreground]);
          await result.current.swapLoadAllNetworkTokenList(
            'wallet-1',
            undefined,
            false,
            'usd',
            { fullChainLists: true },
          );
          await result.current.tokenListFetchAction(params);
        });
        expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(1);
        expect(mockFetchSwapTokens).toHaveBeenCalledTimes(5);
        const key = buildSwapTokenListCacheKey({
          ...params,
          protocol: ESwapTabSwitchType.SWAP,
        });
        expect(
          getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[key]
            .data,
        ).toHaveLength(2);
        expect(
          Object.values(
            getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
          ).flat(),
        ).toHaveLength(5);
        const refreshedTokens = chainTokens.map((tokens) =>
          tokens.map((token) => ({
            ...token,
            balanceParsed: token.balanceParsed === '1' ? '2' : '0',
          })),
        );
        mockFetchSwapTokens.mockImplementation(async (fetchParams: unknown) => {
          const { networkId } = fetchParams as IFetchTokensParams;
          return refreshedTokens[
            accounts.findIndex((account) => account.networkId === networkId)
          ];
        });
        await act(async () => {
          await result.current.swapLoadAllNetworkTokenList(
            'wallet-1',
            undefined,
            false,
            'usd',
            { policy: 'revalidate', fullChainLists: true },
          );
        });
        accounts.forEach((account, index) => {
          const chainKey = buildSwapTokenListCacheKey({
            ...params,
            networkId: account.networkId,
            accountNetworkId: account.networkId,
            accountId: account.accountId,
            accountAddress: account.apiAddress,
            protocol: ESwapTabSwitchType.SWAP,
          });
          expect(
            getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[
              chainKey
            ].data,
          ).toEqual(expect.arrayContaining(refreshedTokens[index]));
        });
        expect(
          Object.values(
            getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
          )
            .flat()
            .map((token) => token.balanceParsed),
        ).toEqual(['2', '2', '2', '2', '2']);
      } finally {
        Object.assign(platformEnv, previousPlatform);
      }
    },
  );

  it('reuses the post-transaction chain refresh in the queued desktop projection pass', async () => {
    const previousDesktop = platformEnv.isDesktop;
    platformEnv.isDesktop = true;
    try {
      const first = createDeferred<ISwapToken[]>();
      const second = createDeferred<ISwapToken[]>();
      mockFetchSwapTokens
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
      mockGetSupportSwapAllAccounts.mockResolvedValue({
        supportAccountsFetchFailed: false,
        swapSupportAccounts: [
          { networkId: 'evm--1', accountId: 'account-1', apiAddress: '0x1' },
        ],
      });
      const { Wrapper } = createWrapperWithStore((instance) => {
        instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        instance.set(swapNetworks(), [
          { networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' },
        ]);
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      let request: Promise<void> | undefined;
      act(() => {
        request = result.current.swapLoadAllNetworkTokenList(
          'wallet-1',
          undefined,
          false,
          'usd',
          { policy: 'revalidate' },
        );
      });
      await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1));
      await act(async () => {
        appEventBus.emit(EAppEventBusNames.HistoryTxStatusChanged, undefined);
        first.resolve([
          { ...stockTokenA, networkId: 'evm--1', balanceParsed: '1' },
        ]);
      });
      await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2));
      expect(
        Object.values(
          getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
        ),
      ).toEqual([]);
      await act(async () => {
        second.resolve([
          { ...stockTokenA, networkId: 'evm--1', balanceParsed: '2' },
        ]);
        await request;
      });
      expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(2);
      expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2);
      expect(
        Object.values(
          getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
        )
          .flat()
          .map((token) => token.balanceParsed),
      ).toEqual(['2']);
    } finally {
      platformEnv.isDesktop = previousDesktop;
    }
  });

  it('does not publish or clean up a newer request when an old identity completes late', async () => {
    const epoch = getSwapTokenSelectorCacheEpoch();
    const oldResponse = createDeferred<ISwapToken[]>();
    const newResponse = createDeferred<ISwapToken[]>();
    mockFetchSwapTokens
      .mockReturnValueOnce(oldResponse.promise)
      .mockReturnValueOnce(newResponse.promise);
    const { Wrapper } = createWrapperWithStore((instance) =>
      instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP),
    );
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const params = { networkId: 'evm--1' };
    const key = buildSwapTokenListCacheKey({
      ...params,
      protocol: ESwapTabSwitchType.SWAP,
    });
    let oldRequest: Promise<ISwapToken[] | undefined> | undefined;
    let newRequest: Promise<ISwapToken[] | undefined> | undefined;
    act(() => {
      oldRequest = result.current.tokenListFetchAction(params);
    });
    await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1));
    appEventBus.emit(EAppEventBusNames.GlobalDeriveTypeUpdate, {
      networkImpl: 'evm',
    });
    try {
      act(() => {
        newRequest = result.current.tokenListFetchAction(params);
      });
      await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2));
      await act(async () => {
        oldResponse.resolve([stockTokenA]);
        await oldRequest;
      });
      expect(
        getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[key],
      ).toBeUndefined();
      expect(
        getSwapTokenSelectorStore().get(swapTokenListRequestsAtom())[key]
          .identityVersion,
      ).toBe(epoch.identity + 1);
      expect(getSwapTokenSelectorStore().get(swapTokenFetchingAtom())).toBe(
        true,
      );
      await act(async () => {
        newResponse.resolve([]);
        await newRequest;
      });
      expect(
        getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[key]
          .data,
      ).toEqual([]);
      expect(
        getSwapTokenSelectorStore().get(swapTokenListRequestsAtom()),
      ).toEqual({});
      expect(getSwapTokenSelectorStore().get(swapTokenFetchingAtom())).toBe(
        false,
      );
    } finally {
      oldResponse.resolve([]);
      newResponse.resolve([]);
    }
  });

  it('does not bless an old identity snapshot when account discovery fails after derivation changes', async () => {
    const epoch = getSwapTokenSelectorCacheEpoch();
    const key = buildSwapAllNetworkTokenListCacheKey({
      accountId: 'account-1',
      protocol: ESwapTabSwitchType.SWAP,
      lpToken: false,
      currency: 'usd',
    });
    const { Wrapper } = createWrapperWithStore((instance) => {
      instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      getSwapTokenSelectorStore().set(swapAllNetworkTokenListMapAtom(), {
        [key]: [stockTokenA],
      });
      getSwapTokenSelectorStore().set(swapAllNetworkTokenListStatusAtom(), {
        [key]: {
          requestKey: 'old',
          status: 'success',
          updatedAt: 0,
          identityVersion: epoch.identity,
          refreshVersion: epoch.refresh,
        },
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: true,
      swapSupportAccounts: [],
    });
    await act(async () => {
      appEventBus.emit(EAppEventBusNames.GlobalDeriveTypeUpdate, {
        networkImpl: 'evm',
      });
      await result.current.swapLoadAllNetworkTokenList(
        undefined,
        'account-1',
        false,
        'usd',
      );
    });
    expect(
      getSwapTokenSelectorStore().get(swapAllNetworkTokenListStatusAtom())[key]
        .identityVersion,
    ).toBe(epoch.identity);
    expect(
      getSwapTokenSelectorStore().get(swapAllNetworkTokenListStatusAtom())[key]
        .status,
    ).toBe('error');
    expect(getSwapTokenSelectorCacheEpoch().identity).toBe(epoch.identity + 1);
  });

  it.each([
    { platform: 'native', extension: false, protocol: ESwapTabSwitchType.SWAP },
    {
      platform: 'extension stock',
      extension: true,
      protocol: ESwapTabSwitchType.STOCK,
    },
  ])(
    'keeps $platform first-load progress and three-request batches without merging a previous identity',
    async ({ extension, protocol }) => {
      const previousDesktop = platformEnv.isDesktop;
      const previousWeb = platformEnv.isWeb;
      const previousExtension = platformEnv.isExtension;
      platformEnv.isDesktop = false;
      platformEnv.isWeb = false;
      platformEnv.isExtension = extension;
      try {
        const epoch = getSwapTokenSelectorCacheEpoch();
        const key = buildSwapAllNetworkTokenListCacheKey({
          accountId: 'account-1',
          protocol,
          lpToken: false,
          currency: 'usd',
        });
        const delayed = createDeferred<ISwapToken[]>();
        const accounts = Array.from({ length: 4 }, (_, index) => ({
          networkId: `evm--${index + 1}`,
          accountId: `account-${index}`,
          apiAddress: `0x${index}`,
        }));
        mockGetSupportSwapAllAccounts.mockResolvedValue({
          supportAccountsFetchFailed: false,
          swapSupportAccounts: accounts,
        });
        mockFetchSwapTokens.mockImplementation(async (params: unknown) =>
          (params as IFetchTokensParams).networkId === 'evm--1'
            ? [{ ...stockTokenA, networkId: 'evm--1' }]
            : delayed.promise,
        );
        const { Wrapper } = createWrapperWithStore((instance) => {
          instance.set(swapTypeSwitchAtom(), protocol);
          getSwapTokenSelectorStore().set(swapAllNetworkTokenListMapAtom(), {
            [key]: [{ ...stockTokenA, networkId: 'old-network' }],
          });
          getSwapTokenSelectorStore().set(swapAllNetworkTokenListStatusAtom(), {
            [key]: {
              requestKey: 'old',
              status: 'success',
              updatedAt: 0,
              identityVersion: epoch.identity - 1,
              refreshVersion: epoch.refresh - 1,
            },
          });
        });
        const { result } = renderHook(() => useSwapActions().current, {
          wrapper: Wrapper,
        });
        let pending: Promise<void> | undefined;
        act(() => {
          pending = result.current.swapLoadAllNetworkTokenList(
            undefined,
            'account-1',
            false,
            'usd',
          );
        });
        await waitFor(() => {
          const tokens = getSwapTokenSelectorStore().get(
            swapAllNetworkTokenListMapAtom(),
          )[key];
          expect(tokens.map((token) => token.networkId)).toEqual(['evm--1']);
        });
        expect(mockFetchSwapTokens).toHaveBeenCalledTimes(3);
        await act(async () => {
          delayed.resolve([]);
          await pending;
        });
        expect(mockFetchSwapTokens).toHaveBeenCalledTimes(4);
      } finally {
        platformEnv.isDesktop = previousDesktop;
        platformEnv.isWeb = previousWeb;
        platformEnv.isExtension = previousExtension;
      }
    },
  );

  it('puts the holdings in use last when the selector reopens without a reload', async () => {
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [],
    });
    const { Wrapper } = createWrapperWithStore(() => undefined);
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const open = (accountId: string) =>
      act(async () => {
        await result.current.swapLoadAllNetworkTokenList(
          undefined,
          accountId,
          false,
          'usd',
          { background: true },
        );
      });
    const accountsInOrder = () =>
      Object.keys(
        getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
      ).map((key) => key.split('__')[0]);

    await open('account-1');
    await open('account-2');
    await open('account-3');
    await open('account-4');
    await open('account-1');

    expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(4);
    expect(accountsInOrder()).toEqual([
      'account-2',
      'account-3',
      'account-4',
      'account-1',
    ]);
  });

  it('retries cold account discovery without caching the failure as empty', async () => {
    const cacheKey = buildSwapAllNetworkTokenListCacheKey({
      accountId: 'account-1',
      lpToken: false,
      currency: 'usd',
      protocol: ESwapTabSwitchType.STOCK,
    });
    mockGetSupportSwapAllAccounts
      .mockResolvedValueOnce({
        supportAccountsFetchFailed: true,
        swapSupportAccounts: [],
      })
      .mockResolvedValueOnce({
        supportAccountsFetchFailed: false,
        swapSupportAccounts: [],
      });
    const { Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapLoadAllNetworkTokenList(
        undefined,
        'account-1',
        false,
        'usd',
      );
    });
    expect(
      getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom())[
        cacheKey
      ],
    ).toBeUndefined();
    expect(
      getSwapTokenSelectorStore().get(swapAllNetworkActionLockAtom())[cacheKey],
    ).toBeUndefined();

    await act(async () => {
      await result.current.swapLoadAllNetworkTokenList(
        undefined,
        'account-1',
        false,
        'usd',
      );
    });
    expect(
      getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom())[
        cacheKey
      ],
    ).toEqual([]);
    expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(2);
  });

  it('clears a scoped token list when a successful fetch returns empty', async () => {
    const params = { networkId: 'evm--56' };
    const cacheKey = buildSwapTokenListCacheKey({
      ...params,
      protocol: ESwapTabSwitchType.SWAP,
    });
    mockFetchSwapTokens.mockResolvedValue([]);
    const { Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      getSwapTokenSelectorStore().set(swapTokenMapAtom(), {
        updatedAt: Date.now(),
        tokenCatch: {
          [cacheKey]: {
            data: [stockTokenA],
            updatedAt: Date.now(),
          },
        },
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.tokenListFetchAction(params);
    });

    expect(mockFetchSwapTokens).toHaveBeenCalledWith({
      networkId: 'evm--56',
      protocol: ESwapTabSwitchType.SWAP,
      throwOnError: true,
    });
    expect(
      getSwapTokenSelectorStore().get(swapTokenMapAtom()).tokenCatch?.[cacheKey]
        .data,
    ).toEqual([]);
  });

  it('queues the latest Stock network generation without duplicating the active generation', async () => {
    const firstAccountsRequest = createDeferred<{
      supportAccountsFetchFailed: boolean;
      swapSupportAccounts: {
        apiAddress: string;
        networkId: string;
        accountId: string;
      }[];
    }>();
    mockGetSupportSwapAllAccounts
      .mockImplementationOnce(() => firstAccountsRequest.promise)
      .mockResolvedValueOnce({
        supportAccountsFetchFailed: false,
        swapSupportAccounts: [
          {
            apiAddress: '0xaaa',
            networkId: 'evm--1',
            accountId: 'account-eth',
          },
          {
            apiAddress: '0xbbb',
            networkId: 'evm--56',
            accountId: 'account-bsc',
          },
        ],
      });
    mockFetchSwapTokens.mockImplementation(async (params) => {
      const { networkId } = params as { networkId: string };
      return networkId === 'evm--1'
        ? [{ ...stockTokenA, networkId }]
        : [appleStockToken];
    });
    const networkA: ISwapNetwork = {
      networkId: 'evm--1',
      name: 'Ethereum',
      symbol: 'ETH',
      supportStock: true,
    };
    const networkB: ISwapNetwork = {
      networkId: 'evm--56',
      name: 'BNB Smart Chain',
      symbol: 'BNB',
      supportStock: true,
    };
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapNetworks(), [networkA]);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    let activeRequest: Promise<void> | undefined;
    act(() => {
      activeRequest = result.current.swapLoadAllNetworkTokenList(
        undefined,
        'account-1',
        false,
        'usd',
      );
    });
    await waitFor(() =>
      expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(1),
    );

    let duplicateRequestSettled = false;
    let duplicateRequest: Promise<void> | undefined;
    act(() => {
      duplicateRequest = result.current
        .swapLoadAllNetworkTokenList(undefined, 'account-1', false, 'usd')
        .then(() => {
          duplicateRequestSettled = true;
        });
    });
    await Promise.resolve();
    expect(duplicateRequestSettled).toBe(false);
    expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(1);

    act(() => {
      store.set(swapNetworks(), [networkA, networkB]);
    });
    let queuedRequestSettled = false;
    let queuedRequest: Promise<void> | undefined;
    act(() => {
      queuedRequest = result.current
        .swapLoadAllNetworkTokenList(undefined, 'account-1', false, 'usd')
        .then(() => {
          queuedRequestSettled = true;
        });
    });
    await Promise.resolve();
    expect(queuedRequestSettled).toBe(false);
    expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(1);

    await act(async () => {
      firstAccountsRequest.resolve({
        supportAccountsFetchFailed: false,
        swapSupportAccounts: [
          {
            apiAddress: '0xaaa',
            networkId: 'evm--1',
            accountId: 'account-eth',
          },
        ],
      });
      await Promise.all([activeRequest, duplicateRequest, queuedRequest]);
    });

    expect(duplicateRequestSettled).toBe(true);
    expect(queuedRequestSettled).toBe(true);
    expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(2);
    expect(
      mockFetchSwapTokens.mock.calls.filter(
        ([params]) => (params as { networkId: string }).networkId === 'evm--56',
      ),
    ).toHaveLength(1);
    expect(
      Object.values(
        getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
      )
        .flat()
        .map((token) => token.networkId),
    ).toEqual(expect.arrayContaining(['evm--1', 'evm--56']));
    expect(
      getSwapTokenSelectorStore().get(swapAllNetworkActionLockAtom()),
    ).toEqual({});
  });

  it('reruns all-network discovery when a transaction settles during an in-flight request', async () => {
    const firstAccountsRequest = createDeferred<{
      supportAccountsFetchFailed: boolean;
      swapSupportAccounts: {
        apiAddress: string;
        networkId: string;
        accountId: string;
      }[];
    }>();
    const accounts = {
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [
        { apiAddress: '0xaaa', networkId: 'evm--1', accountId: 'account-eth' },
      ],
    };
    mockGetSupportSwapAllAccounts
      .mockImplementationOnce(() => firstAccountsRequest.promise)
      .mockResolvedValueOnce(accounts);
    // The first wallet snapshot predates the swap; the queued rerun sees it.
    let walletFetches = 0;
    mockFetchSwapTokens.mockImplementation(async () => {
      walletFetches += 1;
      return [
        {
          ...stockTokenA,
          networkId: 'evm--1',
          balanceParsed: walletFetches === 1 ? '5' : '4',
        },
      ];
    });
    const { Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapNetworks(), [
        { networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' },
      ]);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    let activeRequest: Promise<void> | undefined;
    act(() => {
      activeRequest = result.current.swapLoadAllNetworkTokenList(
        undefined,
        'account-1',
        false,
        'usd',
      );
    });
    await waitFor(() =>
      expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(1),
    );

    let forcedRequest: Promise<void> | undefined;
    act(() => {
      appEventBus.emit(EAppEventBusNames.HistoryTxStatusChanged, undefined);
      forcedRequest = result.current.swapLoadAllNetworkTokenList(
        undefined,
        'account-1',
        false,
        'usd',
        { policy: 'revalidate' },
      );
    });
    await Promise.resolve();
    expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(1);

    await act(async () => {
      firstAccountsRequest.resolve(accounts);
      await Promise.all([activeRequest, forcedRequest]);
    });

    expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(2);
    expect(
      Object.values(
        getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
      )
        .flat()
        .map((token) => token.balanceParsed),
    ).toEqual(['4']);
    expect(
      getSwapTokenSelectorStore().get(swapAllNetworkActionLockAtom()),
    ).toEqual({});
  });

  it('keeps a transaction rerun when a snapshot call joins before the active load ends', async () => {
    const firstAccountsRequest = createDeferred<{
      supportAccountsFetchFailed: boolean;
      swapSupportAccounts: {
        apiAddress: string;
        networkId: string;
        accountId: string;
      }[];
    }>();
    const accounts = {
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [
        { apiAddress: '0xaaa', networkId: 'evm--1', accountId: 'account-eth' },
      ],
    };
    mockGetSupportSwapAllAccounts
      .mockImplementationOnce(() => firstAccountsRequest.promise)
      .mockResolvedValueOnce(accounts);
    let walletFetches = 0;
    mockFetchSwapTokens.mockImplementation(async () => {
      walletFetches += 1;
      return [
        {
          ...stockTokenA,
          networkId: 'evm--1',
          balanceParsed: walletFetches === 1 ? '5' : '4',
        },
      ];
    });
    const { Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapNetworks(), [
        { networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' },
      ]);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    const requests: Promise<void>[] = [];
    act(() => {
      requests.push(
        result.current.swapLoadAllNetworkTokenList(
          undefined,
          'account-1',
          false,
          'usd',
        ),
      );
    });
    await waitFor(() =>
      expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(1),
    );
    act(() => {
      appEventBus.emit(EAppEventBusNames.HistoryTxStatusChanged, undefined);
      requests.push(
        result.current.swapLoadAllNetworkTokenList(
          undefined,
          'account-1',
          false,
          'usd',
          { policy: 'revalidate' },
        ),
      );
    });
    act(() => {
      requests.push(
        result.current.swapLoadAllNetworkTokenList(
          undefined,
          'account-1',
          false,
          'usd',
        ),
      );
    });

    await act(async () => {
      firstAccountsRequest.resolve(accounts);
      await Promise.all(requests);
    });

    expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(2);
    expect(
      Object.values(
        getSwapTokenSelectorStore().get(swapAllNetworkTokenListMapAtom()),
      )
        .flat()
        .map((token) => token.balanceParsed),
    ).toEqual(['4']);
    expect(
      getSwapTokenSelectorStore().get(swapAllNetworkActionLockAtom()),
    ).toEqual({});
  });

  it('requests balances only for the currently selected sides without loading token lists', () => {
    const { store, Wrapper } = createWrapperWithStore((currentStore) => {
      currentStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      currentStore.set(swapSelectToTokenAtom(), undefined);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    act(() => {
      result.current.requestSelectedTokenBalanceRefresh();
    });
    expect(store.get(swapSelectedTokenBalanceRefreshRequestedAtom())).toEqual({
      from: true,
      to: false,
    });
    act(() => {
      store.set(swapSelectToTokenAtom(), {
        ...ethToken,
        networkId: 'sol--101',
      });
      result.current.requestSelectedTokenBalanceRefresh();
    });
    expect(store.get(swapSelectedTokenBalanceRefreshRequestedAtom())).toEqual({
      from: true,
      to: true,
    });
    expect(mockFetchSwapTokenDetails).not.toHaveBeenCalled();
    expect(mockFetchSwapTokens).not.toHaveBeenCalled();
  });

  it.each([
    { type: ESwapTabSwitchType.STOCK, native: false },
    { type: ESwapTabSwitchType.LIMIT, native: true },
  ])(
    'does not request shared balances for $type on native=$native',
    ({ type, native }) => {
      platformEnv.isNative = native;
      swapProFeatureConfig.enabled =
        native && type === ESwapTabSwitchType.LIMIT;
      const { store, Wrapper } = createWrapperWithStore((currentStore) => {
        currentStore.set(swapTypeSwitchAtom(), type);
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      act(() => {
        result.current.requestSelectedTokenBalanceRefresh();
      });
      expect(store.get(swapSelectedTokenBalanceRefreshRequestedAtom())).toEqual(
        { from: false, to: false },
      );
    },
  );

  it('pins selected token detail price fetches to USD for rate-difference math', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([
      {
        balanceParsed: '1.23',
        price: '3000',
        fiatValue: '3690',
      },
    ]);

    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;
        const [balanceDisplayCache] = useSwapBalanceDisplayCacheAtom();
        const [fromToken] = useSwapSelectFromTokenAtom();
        const [balance] = useSwapSelectedFromTokenBalanceAtom();

        return {
          actions,
          balanceDisplayCache,
          fromToken,
          balance,
        };
      },
      {
        wrapper: createWrapper(),
      },
    );

    await act(async () => {
      await result.current.actions.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
      );
    });

    expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith({
      networkId: 'evm--1',
      accountAddress: '0xabc',
      accountId: 'hd-1--m/44/60/0/0/0',
      contractAddress: '',
      direction: ESwapDirectionType.FROM,
      currency: 'usd',
    });
    expect(result.current.fromToken?.price).toBe('3000');
    expect(result.current.fromToken?.currency).toBe('usd');
    expect(result.current.balance).toBe('1.23');
    expect(result.current.balanceDisplayCache.entries[0]).toMatchObject({
      accountAddress: '0xabc',
      balance: '1.23',
      contractAddress: '',
      isNative: true,
      networkId: 'evm--1',
    });
  });

  it.each([ESwapDirectionType.FROM, ESwapDirectionType.TO])(
    'resolves the Aptos native address for the %s display balance',
    async (direction) => {
      const nativeAddress = '0x1::aptos_coin::AptosCoin';
      const aptosToken: ISwapToken = {
        networkId: 'aptos--1',
        contractAddress: '',
        isNative: true,
        symbol: 'APT',
        decimals: 8,
      };
      mockGetNativeTokenAddress.mockResolvedValue(nativeAddress);
      mockFetchSwapTokenDetails.mockImplementation(async (params) => [
        {
          balanceParsed:
            params.contractAddress === nativeAddress ? '6.6044' : '0',
        },
      ]);
      const selectedTokenAtom =
        direction === ESwapDirectionType.FROM
          ? swapSelectFromTokenAtom
          : swapSelectToTokenAtom;
      const selectedBalanceAtom =
        direction === ESwapDirectionType.FROM
          ? swapSelectedFromTokenBalanceAtom
          : swapSelectedToTokenBalanceAtom;
      const { store, Wrapper } = createWrapperWithStore((currentStore) => {
        currentStore.set(selectedTokenAtom(), aptosToken);
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });

      await act(async () => {
        await result.current.loadSwapSelectTokenDetail(direction, {
          ...fromAddressInfo,
          networkId: aptosToken.networkId,
        });
      });

      expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith(
        expect.objectContaining({
          networkId: aptosToken.networkId,
          contractAddress: nativeAddress,
          direction,
        }),
      );
      expect(store.get(selectedBalanceAtom())).toBe('6.6044');
      expect(store.get(selectedTokenAtom())?.contractAddress).toBe('');
    },
  );

  it.each(['token', 'account'] as const)(
    'does not send a stale native balance request after switching %s during address resolution',
    async (switchTarget) => {
      const nativeAddress = '0x1::aptos_coin::AptosCoin';
      const pendingAddress = createDeferred<string>();
      const aptosToken: ISwapToken = {
        networkId: 'aptos--1',
        contractAddress: '',
        isNative: true,
        symbol: 'APT',
        decimals: 8,
      };
      mockGetNativeTokenAddress
        .mockImplementationOnce(() => pendingAddress.promise)
        .mockResolvedValue(nativeAddress);
      mockFetchSwapTokenDetails.mockResolvedValue([{ balanceParsed: '7' }]);
      const { store, Wrapper } = createWrapperWithStore((currentStore) => {
        currentStore.set(swapSelectFromTokenAtom(), aptosToken);
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const addressInfo = {
        ...fromAddressInfo,
        networkId: aptosToken.networkId,
      };
      let pendingBalance: Promise<void> | undefined;
      await act(async () => {
        pendingBalance = result.current.loadSwapSelectTokenDetail(
          ESwapDirectionType.FROM,
          addressInfo,
          true,
        );
      });
      await act(async () => {
        if (switchTarget === 'token') {
          store.set(swapSelectFromTokenAtom(), {
            ...aptosToken,
            contractAddress: 'aptos-usdc',
            isNative: false,
            symbol: 'USDC',
          });
        }
        await result.current.loadSwapSelectTokenDetail(
          ESwapDirectionType.FROM,
          {
            ...addressInfo,
            address: switchTarget === 'account' ? '0xdef' : addressInfo.address,
          },
          true,
        );
        pendingAddress.resolve(nativeAddress);
        await pendingBalance;
      });

      expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(1);
      expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('7');
    },
  );

  it('preserves the raw detail balance and updates the token multiplier', async () => {
    const scaledToken: ISwapToken = {
      ...ethToken,
      balanceMultiplier: '1.5',
    };
    mockFetchSwapTokenDetails.mockResolvedValueOnce([
      { balanceParsed: '15', balanceMultiplier: '1.7' },
    ]);
    const { store, Wrapper } = createWrapperWithStore((currentStore) => {
      currentStore.set(swapSelectFromTokenAtom(), scaledToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
        true,
      );
    });

    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('15');
    expect(store.get(swapSelectFromTokenAtom())?.balanceMultiplier).toBe('1.7');
  });

  it.each([
    ['sol--101', ESwapTabSwitchType.SWAP],
    ['ton--mainnet', ESwapTabSwitchType.BRIDGE],
  ] as const)(
    'replaces an unchanged invalid multiplier after verifying the %s token',
    async (networkId, type) => {
      const token: ISwapToken = {
        networkId,
        contractAddress: 'scaled-token',
        symbol: 'SCALED',
        decimals: 6,
        isNative: false,
        balanceMultiplier: '0',
      };
      mockFetchSwapTokenDetails.mockResolvedValueOnce([
        { ...token, balanceParsed: '15', balanceMultiplier: '2' },
      ]);
      const { store, Wrapper } = createWrapperWithStore((currentStore) => {
        currentStore.set(swapTypeSwitchAtom(), type);
        currentStore.set(swapSelectFromTokenAtom(), token);
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });

      await act(async () => {
        await result.current.loadSwapSelectTokenDetail(
          ESwapDirectionType.FROM,
          { ...fromAddressInfo, networkId },
          true,
        );
      });

      expect(store.get(swapSelectFromTokenAtom())?.balanceMultiplier).toBe('2');
      expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('15');
    },
  );

  it('keeps loading and balance owned by the latest account when responses arrive out of order', async () => {
    const oldDetail = createDeferred<{ balanceParsed: string }[]>();
    const newDetail = createDeferred<{ balanceParsed: string }[]>();
    mockFetchSwapTokenDetails
      .mockImplementationOnce(() => oldDetail.promise)
      .mockImplementationOnce(() => newDetail.promise);
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    let oldRequest: Promise<void> | undefined;
    let newRequest: Promise<void> | undefined;
    await act(async () => {
      oldRequest = result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
        true,
      );
    });
    await act(async () => {
      newRequest = result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        { ...fromAddressInfo, address: '0xdef' },
        true,
      );
    });
    await act(async () => {
      oldDetail.resolve([{ balanceParsed: '99' }]);
      await oldRequest;
    });
    expect(store.get(swapSelectTokenDetailFetchingAtom()).from).toBe(true);
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('');
    expect(store.get(swapSelectFromTokenAtom())?.accountAddress).not.toBe(
      '0xabc',
    );
    expect(store.get(swapBalanceDisplayCacheAtom()).entries).toHaveLength(0);

    await act(async () => {
      newDetail.resolve([{ balanceParsed: '7' }]);
      await newRequest;
    });
    expect(store.get(swapSelectTokenDetailFetchingAtom()).from).toBe(false);
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('7');
    expect(store.get(swapSelectFromTokenAtom())?.accountAddress).toBe('0xdef');
    expect(store.get(swapBalanceDisplayCacheAtom()).entries).toEqual([
      expect.objectContaining({ accountAddress: '0xdef', balance: '7' }),
    ]);
  });

  it('does not persist an error fallback as a display balance', async () => {
    mockFetchSwapTokenDetails.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;
        const [balanceDisplayCache] = useSwapBalanceDisplayCacheAtom();
        const [balance] = useSwapSelectedFromTokenBalanceAtom();
        return {
          actions,
          balance,
          balanceDisplayCache,
        };
      },
      {
        wrapper: createWrapper(),
      },
    );

    await act(async () => {
      await result.current.actions.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
      );
    });

    expect(result.current.balance).toBe('0.0');
    expect(result.current.balanceDisplayCache.entries).toEqual([]);
  });

  it("does not lend a newly selected From token the previous token's zero", async () => {
    mockFetchSwapTokenDetails.mockResolvedValueOnce([{ balanceParsed: '0' }]);
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    await act(async () => {
      await result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
        true,
      );
    });
    const verifiedBalanceFor = (token: ISwapToken) =>
      resolveVerifiedSwapBalance({
        balance: store.get(swapSelectedFromTokenBalanceAtom()),
        balanceMeta: store.get(swapSelectedTokenBalanceMetaAtom()).from,
        token,
        accountAddress: fromAddressInfo.address,
        isAddressInfoReady: true,
      });
    expect(verifiedBalanceFor(ethToken)).toBe('0');

    await act(async () => {
      await result.current.selectFromToken(uniToken);
    });

    // The balance atom keeps ETH's zero until the debounced detail reload
    // replaces it; readers must not take it for UNI's balance meanwhile.
    expect(store.get(swapSelectFromTokenAtom())).toEqual(uniToken);
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('0');
    expect(verifiedBalanceFor(uniToken)).toBeUndefined();
  });

  it('keeps the balance carried by alternation usable while the From address resolves', async () => {
    mockFetchSwapTokenDetails.mockResolvedValueOnce([{ balanceParsed: '0' }]);
    const { store, Wrapper } = createWrapperWithStore((currentStore) => {
      currentStore.set(swapSelectToTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    await act(async () => {
      await result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.TO,
        fromAddressInfo,
        true,
      );
    });
    expect(store.get(swapSelectedToTokenBalanceAtom())).toBe('0');

    act(() => {
      result.current.alternationToken();
    });

    const verifiedFromBalance = ({
      accountAddress,
      isAddressInfoReady,
    }: {
      accountAddress?: string;
      isAddressInfoReady: boolean;
    }) =>
      resolveVerifiedSwapBalance({
        balance: store.get(swapSelectedFromTokenBalanceAtom()),
        balanceMeta: store.get(swapSelectedTokenBalanceMetaAtom()).from,
        token: uniToken,
        accountAddress,
        isAddressInfoReady,
      });
    // Pending cross-network lookup: same token, so the zero stays usable.
    expect(
      verifiedFromBalance({
        accountAddress: undefined,
        isAddressInfoReady: false,
      }),
    ).toBe('0');
    // Resolved to the account it was fetched for, whatever the letter case.
    expect(
      verifiedFromBalance({
        accountAddress: '0xABC',
        isAddressInfoReady: true,
      }),
    ).toBe('0');
    // Resolved to another account: not this balance.
    expect(
      verifiedFromBalance({
        accountAddress: '0xdef',
        isAddressInfoReady: true,
      }),
    ).toBeUndefined();
  });

  it('keeps the last verified zero when a same-owner refresh fails', async () => {
    mockFetchSwapTokenDetails.mockResolvedValueOnce([{ balanceParsed: '0' }]);
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    await act(async () => {
      await result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
        true,
      );
    });
    const readVerifiedBalance = () =>
      resolveVerifiedSwapBalance({
        balance: store.get(swapSelectedFromTokenBalanceAtom()),
        balanceMeta: store.get(swapSelectedTokenBalanceMetaAtom()).from,
        token: ethToken,
        accountAddress: fromAddressInfo.address,
        isAddressInfoReady: true,
      });
    expect(readVerifiedBalance()).toBe('0');

    mockFetchSwapTokenDetails.mockRejectedValueOnce(new Error('network down'));
    await act(async () => {
      await result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
        true,
      );
    });

    // The failed refresh must not replace the verified zero with a '0.0'
    // fallback: the deposit entry, the Top up chip and the balance refresh
    // control all read this figure, and dropping it leaves the user on a
    // disabled "Enter amount" with no way to retry.
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('0');
    expect(store.get(swapSelectedTokenBalanceMetaAtom()).from.unverified).toBe(
      false,
    );
    expect(readVerifiedBalance()).toBe('0');
  });

  it('clears an XMR spendable snapshot when the local balance becomes unknown', async () => {
    const accountAddress = 'XmrAddress';
    const xmrToken: ISwapToken = {
      networkId: 'xmr--0',
      contractAddress: '',
      symbol: 'XMR',
      decimals: 12,
      isNative: true,
    };
    mockFetchSwapTokenDetails
      .mockResolvedValueOnce([
        { ...xmrToken, accountAddress, balanceParsed: '7' },
      ])
      .mockResolvedValueOnce([xmrToken]);
    const { store, Wrapper } = createWrapperWithStore((currentStore) => {
      currentStore.set(swapSelectFromTokenAtom(), xmrToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const addressInfo = {
      ...fromAddressInfo,
      networkId: xmrToken.networkId,
      address: accountAddress,
    };
    await act(async () => {
      await result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        addressInfo,
        true,
      );
    });
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('7');

    await act(async () => {
      await result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        addressInfo,
        true,
      );
    });
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('');
    expect(store.get(swapSelectFromTokenAtom())?.balanceParsed).toBeUndefined();
    expect(
      store.get(swapSelectedTokenBalanceMetaAtom()).from.accountAddress,
    ).toBeUndefined();
  });

  it('still records a fallback as unverified when the first load fails', async () => {
    mockFetchSwapTokenDetails.mockRejectedValueOnce(new Error('network down'));
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    await act(async () => {
      await result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
        true,
      );
    });

    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('0.0');
    expect(store.get(swapSelectedTokenBalanceMetaAtom()).from.unverified).toBe(
      true,
    );
    expect(
      resolveVerifiedSwapBalance({
        balance: store.get(swapSelectedFromTokenBalanceAtom()),
        balanceMeta: store.get(swapSelectedTokenBalanceMetaAtom()).from,
        token: ethToken,
        accountAddress: fromAddressInfo.address,
        isAddressInfoReady: true,
      }),
    ).toBeUndefined();
  });

  it.each(['detail', 'recipient account'] as const)(
    'does not replace a refresh with cached balance while %s is resolving',
    async (stage) => {
      const direction =
        stage === 'detail' ? ESwapDirectionType.FROM : ESwapDirectionType.TO;
      const selectedTokenAtom =
        direction === ESwapDirectionType.FROM
          ? swapSelectFromTokenAtom
          : swapSelectToTokenAtom;
      const selectedBalanceAtom =
        direction === ESwapDirectionType.FROM
          ? swapSelectedFromTokenBalanceAtom
          : swapSelectedToTokenBalanceAtom;
      const oldDetail = createDeferred<{ balanceParsed: string }[]>();
      const oldAccount = createDeferred<INetworkAccount | undefined>();
      if (stage === 'detail') {
        mockFetchSwapTokenDetails
          .mockImplementationOnce(() => oldDetail.promise)
          .mockResolvedValueOnce([{ balanceParsed: '5' }]);
      } else {
        mockGetNetworkAccount.mockImplementationOnce(() => oldAccount.promise);
        mockFetchSwapTokenDetails.mockResolvedValueOnce([
          { balanceParsed: '5' },
        ]);
      }
      const { store, Wrapper } = createWrapperWithStore((currentStore) => {
        currentStore.set(selectedTokenAtom(), {
          ...ethToken,
          balanceParsed: '10',
          accountAddress: fromAddressInfo.address,
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      let refresh: Promise<void> | undefined;
      await act(async () => {
        refresh = result.current.loadSwapSelectTokenDetail(
          direction,
          fromAddressInfo,
          true,
        );
      });
      await act(async () => {
        await result.current.loadSwapSelectTokenDetail(
          direction,
          fromAddressInfo,
          false,
        );
        oldDetail.resolve([{ balanceParsed: '7' }]);
        oldAccount.resolve(evmAccount);
        await refresh;
      });

      expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(
        stage === 'detail' ? 2 : 1,
      );
      expect(store.get(selectedBalanceAtom())).toBe('5');
      expect(store.get(swapSelectTokenDetailFetchingAtom())[direction]).toBe(
        false,
      );
    },
  );

  it.each([
    { tab: ESwapTabSwitchType.TWAP, viaStock: false },
    { tab: ESwapTabSwitchType.LIMIT, viaStock: false },
    { tab: ESwapTabSwitchType.TWAP, viaStock: true },
  ])(
    'reloads restored ETH without reusing its pre-$tab balance (via Stock: $viaStock)',
    async ({ tab, viaStock }) => {
      const { store, Wrapper } = createWrapperWithStore((s) => {
        s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        s.set(swapSelectToTokenAtom(), uniToken);
        s.set(swapNetworks(), (networks) =>
          networks.map((network) => ({ ...network, supportStock: true })),
        );
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const load = () =>
        result.current.loadSwapSelectTokenDetail(
          ESwapDirectionType.FROM,
          fromAddressInfo,
        );
      mockFetchSwapTokenDetails.mockResolvedValueOnce([
        {
          balanceParsed: '1',
          price: '3000',
          fiatValue: '3000',
          reservationValue: '0.001',
        },
      ]);
      await act(load);
      expect(store.get(swapSelectFromTokenAtom())?.balanceParsed).toBe('1');
      await act(async () => {
        await result.current.swapTypeSwitchAction(tab, ethToken.networkId);
        expect(store.get(swapSelectFromTokenAtom())?.symbol).toBe('WETH');
        if (viaStock) {
          await result.current.swapTypeSwitchAction(ESwapTabSwitchType.STOCK);
        }
        await result.current.swapTypeSwitchAction(ESwapTabSwitchType.SWAP);
      });
      expect(store.get(swapSelectFromTokenAtom())).toMatchObject({
        ...ethToken,
        price: '3000',
      });
      const restored = store.get(swapSelectFromTokenAtom());
      expect(restored?.balanceParsed).toBeUndefined();
      expect(restored?.accountAddress).toBeUndefined();
      expect(restored?.fiatValue).toBeUndefined();
      expect(restored?.reservationValue).toBeUndefined();
      expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('');
      mockFetchSwapTokenDetails.mockResolvedValueOnce([
        { balanceParsed: '0.998' },
      ]);
      await act(load);
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2);
      expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('0.998');
    },
  );

  it('settles a missing TWAP price only for the current token and tab visit', async () => {
    const { store, Wrapper } = createWrapperWithStore((s) => {
      s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      s.set(swapSelectFromTokenAtom(), uniToken);
      s.set(swapSelectToTokenAtom(), ethToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const load = () =>
      result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
        true,
      );
    const enterTwap = () =>
      result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.TWAP,
        ethToken.networkId,
      );
    await act(async () => {
      await enterTwap();
    });
    const requestDetails = async () => {
      const details = createDeferred<{ balanceParsed: string }[]>();
      mockFetchSwapTokenDetails.mockReturnValueOnce(details.promise);
      let pending: Promise<void> | undefined;
      await act(async () => {
        pending = load();
      });
      return () =>
        act(async () => {
          details.resolve([]);
          await pending;
        });
    };

    const finishOtherToken = await requestDetails();
    store.set(swapSelectFromTokenAtom(), usdcToken);
    await finishOtherToken();
    expect(store.get(swapTwapSettledTokenKeysAtom()).from).toBeUndefined();

    store.set(swapSelectFromTokenAtom(), uniToken);
    const finishOldVisit = await requestDetails();
    await act(async () => {
      await result.current.swapTypeSwitchAction(ESwapTabSwitchType.SWAP);
      await enterTwap();
    });
    expect(store.get(swapSelectFromTokenAtom())?.symbol).toBe(uniToken.symbol);
    await finishOldVisit();
    expect(store.get(swapTwapSettledTokenKeysAtom()).from).toBeUndefined();

    mockFetchSwapTokenDetails.mockRejectedValueOnce(new Error('offline'));
    await act(load);
    expect(store.get(swapTwapSettledTokenKeysAtom()).from).toBe(
      getTwapTokenKey(uniToken),
    );
  });

  it('carries only settled TWAP details across a token flip in the same visit', async () => {
    const usd = { ...usdcToken, networkId: uniToken.networkId };
    const { store, Wrapper } = createWrapperWithStore((s) => {
      s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.TWAP);
      s.set(swapSelectFromTokenAtom(), uniToken);
      s.set(swapSelectToTokenAtom(), usd);
      s.set(swapTwapSettledTokenKeysAtom(), {
        visit: 3,
        from: getTwapTokenKey(uniToken),
        to: getTwapTokenKey(usd),
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    act(() => result.current.alternationToken());
    expect(store.get(swapTwapSettledTokenKeysAtom())).toEqual({
      visit: 3,
      from: getTwapTokenKey(usd),
      to: getTwapTokenKey(uniToken),
    });
    store.set(swapSelectFromTokenAtom(), ethToken);
    act(() => result.current.alternationToken());
    expect(store.get(swapTwapSettledTokenKeysAtom())).toEqual({
      visit: 3,
      from: getTwapTokenKey(uniToken),
    });
  });

  it('keeps the newer details of a token unchanged across TWAP and Swap', async () => {
    const { store, Wrapper } = createWrapperWithStore((s) => {
      s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      s.set(swapSelectToTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const updated = {
      ...uniToken,
      price: '7',
      balanceParsed: '2',
      accountAddress: fromAddressInfo.address,
    };
    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.TWAP,
        ethToken.networkId,
      );
      store.set(swapSelectToTokenAtom(), updated);
      await result.current.swapTypeSwitchAction(ESwapTabSwitchType.SWAP);
    });
    expect(store.get(swapSelectToTokenAtom())).toEqual(updated);
  });

  it('ignores a late ETH response from before a round trip through TWAP', async () => {
    const oldDetail = createDeferred<{ balanceParsed: string }[]>();
    mockFetchSwapTokenDetails.mockReturnValueOnce(oldDetail.promise);
    const { store, Wrapper } = createWrapperWithStore((s) => {
      s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      s.set(swapSelectToTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    let pending: Promise<void> | undefined;
    await act(async () => {
      pending = result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
        true,
      );
    });
    expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(1);
    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.TWAP,
        ethToken.networkId,
      );
      await result.current.swapTypeSwitchAction(ESwapTabSwitchType.SWAP);
      oldDetail.resolve([{ balanceParsed: '7' }]);
      await pending;
    });
    expect(store.get(swapSelectTokenDetailFetchingAtom()).from).toBe(false);
    expect(store.get(swapSelectFromTokenAtom())?.balanceParsed).toBeUndefined();
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('');
    mockFetchSwapTokenDetails.mockResolvedValueOnce([{ balanceParsed: '5' }]);
    await act(async () => {
      await result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
      );
    });
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('5');
  });

  it('rejects a previous TWAP visit detail response before it writes a token price', async () => {
    const oldDetail =
      createDeferred<{ price: string; balanceParsed: string }[]>();
    mockFetchSwapTokenDetails.mockReturnValueOnce(oldDetail.promise);
    const unpricedEth = { ...ethToken, price: undefined };
    const { store, Wrapper } = createWrapperWithStore((s) => {
      s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.TWAP);
      s.set(swapSelectFromTokenAtom(), unpricedEth);
      s.set(swapSelectToTokenAtom(), uniToken);
      s.set(swapTwapSettledTokenKeysAtom(), { visit: 1 });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    let pending: Promise<void> | undefined;
    await act(async () => {
      pending = result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
        true,
      );
    });
    await act(async () => {
      await result.current.swapTypeSwitchAction(ESwapTabSwitchType.SWAP);
      store.set(swapSelectFromTokenAtom(), unpricedEth);
      store.set(swapSelectToTokenAtom(), uniToken);
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.TWAP,
        ethToken.networkId,
      );
      oldDetail.resolve([{ price: '2500', balanceParsed: '3' }]);
      await pending;
    });
    expect(store.get(swapTwapSettledTokenKeysAtom())).toEqual({ visit: 2 });
    expect(store.get(swapSelectFromTokenAtom())?.price).toBeUndefined();
    expect(store.get(swapSelectTokenDetailFetchingAtom()).from).toBe(false);
  });

  it('keeps a pending refresh ahead of cached details for an unchanged token', async () => {
    const pending = createDeferred<{ balanceParsed: string }[]>();
    mockFetchSwapTokenDetails
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue([{ balanceParsed: '5' }]);
    const { store, Wrapper } = createWrapperWithStore((s) => {
      s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      s.set(swapSelectFromTokenAtom(), {
        ...uniToken,
        accountAddress: fromAddressInfo.address,
        balanceParsed: '10',
      });
      s.set(swapSelectToTokenAtom(), ethToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const load = (force: boolean) =>
      result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
        force,
      );
    let refresh: Promise<void> | undefined;
    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.TWAP,
        ethToken.networkId,
      );
      refresh = load(true);
    });
    expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(1);
    await act(async () => {
      await result.current.swapTypeSwitchAction(ESwapTabSwitchType.SWAP);
      await load(false);
      pending.resolve([{ balanceParsed: '7' }]);
      await refresh;
    });
    expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2);
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('5');
  });

  it('drops both unowned balances after reversing TWAP and returning via Stock', async () => {
    const { store, Wrapper } = createWrapperWithStore((s) => {
      s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      s.set(swapSelectToTokenAtom(), uniToken);
      s.set(swapNetworks(), (networks) =>
        networks.map((network) => ({ ...network, supportStock: true })),
      );
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.TWAP,
        ethToken.networkId,
      );
      // Cold start can populate balances before the first detail request.
      store.set(swapSelectedFromTokenBalanceAtom(), '0');
      store.set(swapSelectedToTokenBalanceAtom(), '2');
      result.current.alternationToken();
      expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('2');
      expect(
        store.get(swapSelectedTokenBalanceMetaAtom()).from.tokenKey,
      ).toBeUndefined();
      await result.current.swapTypeSwitchAction(ESwapTabSwitchType.STOCK);
      await result.current.selectStockExecutionTokens({
        fromToken: usdcToken,
        toToken: appleStockToken,
        syncId: 1,
      });
      await result.current.swapTypeSwitchAction(ESwapTabSwitchType.SWAP);
    });
    expect(store.get(swapSelectFromTokenAtom())).toEqual(ethToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(uniToken);
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('');
    expect(store.get(swapSelectedToTokenBalanceAtom())).toBe('');
    const reload = () =>
      result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
        true,
      );
    mockFetchSwapTokenDetails
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ balanceParsed: '8' }]);
    await act(reload);
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('');
    await act(reload);
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('8');
  });

  it('does not let the ordinary Swap balance loader run for Stock tokens', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), {
        ...ethToken,
        symbol: 'USDT',
        balanceParsed: '2.2279',
      });
      storeInstance.set(swapSelectedFromTokenBalanceAtom(), '0.01001');
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.loadSwapSelectTokenDetail(
        ESwapDirectionType.FROM,
        fromAddressInfo,
      );
    });

    expect(mockFetchSwapTokenDetails).not.toHaveBeenCalled();
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('0.01001');
  });

  it('keeps the latest Stock execution token sync when network sorting resolves out of order', async () => {
    let resolveFirstSort: (() => void) | undefined;
    mockSetSwapNetworksSortRawData
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveFirstSort = resolve;
          }),
      )
      .mockResolvedValue(undefined);

    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;
        const [fromToken] = useSwapSelectFromTokenAtom();
        const [toToken] = useSwapSelectToTokenAtom();
        const [stockSelectedToken] = useSwapStockSelectedTokenAtom();

        return {
          actions,
          fromToken,
          stockSelectedToken,
          toToken,
        };
      },
      {
        wrapper: createWrapper(),
      },
    );

    await act(async () => {
      const firstSync = result.current.actions.selectStockExecutionTokens({
        fromToken: usdcToken,
        toToken: stockTokenA,
        syncId: 1,
      });
      await Promise.resolve();

      await result.current.actions.selectStockExecutionTokens({
        fromToken: usdtToken,
        toToken: appleStockToken,
        syncId: 2,
      });

      resolveFirstSort?.();
      await firstSync;
    });

    expect(result.current.fromToken).toMatchObject({
      symbol: 'USDT',
      contractAddress: '0xusdt',
    });
    expect(result.current.toToken).toMatchObject({
      symbol: 'AAPL',
      contractAddress: '0xaapl',
    });
    expect(result.current.stockSelectedToken).toMatchObject({
      symbol: 'AAPL',
      contractAddress: '0xaapl',
    });
  });

  it('clears the stale pay token while a Stock pair changes network', async () => {
    const solanaStockToken = {
      ...appleStockToken,
      networkId: 'sol--101',
    };
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), stockTokenA);
      storeInstance.set(swapStockExecutionTokensAtom(), {
        syncId: 1,
        fromToken: usdcToken,
        toToken: stockTokenA,
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.selectStockExecutionTokens({
        toToken: solanaStockToken,
        clearFromToken: true,
        syncId: 2,
      });
    });

    expect(store.get(swapSelectFromTokenAtom())).toBeUndefined();
    expect(store.get(swapSelectToTokenAtom())).toEqual(solanaStockToken);
    expect(store.get(swapStockExecutionTokensAtom())).toBeUndefined();
  });

  it('does not clear the Stock selected owner on a pay-token-only execution sync', async () => {
    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;
        const [stockSelectedToken] = useSwapStockSelectedTokenAtom();

        return {
          actions,
          stockSelectedToken,
        };
      },
      {
        wrapper: createWrapper((storeInstance) => {
          storeInstance.set(swapStockSelectedTokenAtom(), stockTokenA);
        }),
      },
    );

    await act(async () => {
      await result.current.actions.selectStockExecutionTokens({
        fromToken: usdcToken,
        syncId: 1,
      });
    });

    expect(result.current.stockSelectedToken).toBe(stockTokenA);
  });

  it('checks warnings for a current-event quote while providers are still fetching', async () => {
    const fromToken = {
      ...ethToken,
      price: '100',
      currency: 'usd',
    };
    const toToken = {
      ...usdcToken,
      price: '100',
      currency: 'usd',
    };
    const quote = {
      eventId: 'event-warning',
      quoteId: 'quote-warning',
      fromAmount: '1',
      toAmount: '1.2',
      kind: ESwapQuoteKind.SELL,
      protocol: EProtocolOfExchange.SWAP,
      instantRate: '1.2',
      fromTokenInfo: fromToken,
      toTokenInfo: toToken,
      info: {
        provider: 'mock',
        providerName: 'mock',
      },
    } as IFetchQuoteResult;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapSelectFromTokenAtom(), fromToken);
      storeInstance.set(swapSelectToTokenAtom(), toToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '1',
        isInput: true,
      });
      storeInstance.set(swapQuoteListAtom(), [quote]);
      storeInstance.set(swapQuoteEventTotalCountAtom(), {
        eventId: 'event-warning',
        count: 2,
      });
      storeInstance.set(swapQuoteCurrentEventProviderKeysAtom(), ['mock-mock']);
      storeInstance.set(swapQuoteCurrentEventReceivedCountAtom(), 1);
      storeInstance.set(swapQuoteEventCompletedAtom(), false);
    });
    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;

        return {
          actions,
        };
      },
      {
        wrapper: Wrapper,
      },
    );

    await act(async () => {
      await result.current.actions.checkSwapWarning(
        fromAddressInfo,
        fromAddressInfo,
        { allowNoConnectWallet: true },
      );
    });

    expect(store.get(swapAlertsAtom())).toMatchObject({
      quoteId: 'quote-warning',
      states: [
        {
          noConnectWallet: true,
        },
      ],
    });
  });

  it.each([
    [ESwapTabSwitchType.STOCK, EProtocolOfExchange.STOCK, undefined],
    [ESwapTabSwitchType.STOCK, EProtocolOfExchange.SWAP, undefined],
    [ESwapTabSwitchType.SWAP, EProtocolOfExchange.STOCK, undefined],
    [ESwapTabSwitchType.SWAP, EProtocolOfExchange.SWAP, '+100.00%'],
  ])(
    'keeps Stock warning impact strict for entry %s and protocol %s',
    async (swapType, protocol, expected) => {
      const fromToken = { ...usdcToken, price: '1', currency: 'usd' };
      const toToken = { ...stockTokenA, price: '100', currency: 'cny' };
      const quote = {
        eventId: 'impact-event',
        quoteId: 'impact-quote',
        fromAmount: '1',
        toAmount: '0.02',
        kind: ESwapQuoteKind.SELL,
        protocol,
        instantRate: '0.02',
        fromTokenInfo: fromToken,
        toTokenInfo: toToken,
        info: { provider: 'mock', providerName: 'mock' },
      } as IFetchQuoteResult;
      const currencySpy = jest
        .spyOn(currencyPersistAtom, 'get')
        .mockResolvedValue({
          currencyMap: {
            usd: {
              id: 'usd',
              unit: '$',
              name: 'US Dollar',
              type: ['fiat'],
              value: '1',
            },
            cny: {
              id: 'cny',
              unit: '¥',
              name: 'Chinese Yuan',
              type: ['fiat'],
              value: '0',
            },
          },
        });
      try {
        const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
          storeInstance.set(swapTypeSwitchAtom(), swapType);
          storeInstance.set(swapSelectFromTokenAtom(), fromToken);
          storeInstance.set(swapSelectToTokenAtom(), toToken);
          storeInstance.set(swapFromTokenAmountAtom(), {
            value: '1',
            isInput: true,
          });
          storeInstance.set(swapQuoteListAtom(), [quote]);
          storeInstance.set(swapQuoteEventTotalCountAtom(), {
            eventId: 'impact-event',
            count: 1,
          });
          storeInstance.set(swapQuoteCurrentEventProviderKeysAtom(), [
            'mock-mock',
          ]);
          storeInstance.set(swapQuoteCurrentEventReceivedCountAtom(), 1);
          storeInstance.set(swapQuoteEventCompletedAtom(), true);
        });
        const { result } = renderHook(() => useSwapActions().current, {
          wrapper: Wrapper,
        });
        const addressInfo = createExternalAddressInfo({
          address: '0xabc',
          isAddressInfoReady: true,
        });
        await act(async () => {
          await result.current.checkSwapWarning(addressInfo, addressInfo);
        });
        expect(store.get(rateDifferenceAtom())?.value).toBe(expected);
      } finally {
        currencySpy.mockRestore();
      }
    },
  );

  it('does not add token-risk presentation to the blocking action alerts', async () => {
    const fromToken = {
      ...ethToken,
      price: '100',
      currency: 'usd',
    };
    const toToken = {
      ...usdcToken,
      price: '100',
      currency: 'usd',
    };
    const quote = {
      quoteId: 'quote-risk-warning',
      fromAmount: '1',
      toAmount: '1',
      kind: ESwapQuoteKind.SELL,
      protocol: EProtocolOfExchange.SWAP,
      fromTokenInfo: fromToken,
      toTokenInfo: toToken,
      honeypot: true,
      lowLiquidity: true,
      info: {
        provider: 'mock',
        providerName: 'mock',
      },
    } as IFetchQuoteResult;
    const externalAddressInfo = createExternalAddressInfo({
      address: '0xabc',
      isAddressInfoReady: true,
    });
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapSelectFromTokenAtom(), fromToken);
      storeInstance.set(swapSelectToTokenAtom(), toToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '1',
        isInput: true,
      });
      storeInstance.set(swapQuoteListAtom(), [quote]);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          externalAddressInfo,
          externalAddressInfo,
        );
      });
    });

    expect(store.get(swapAlertsAtom()).states).toEqual([]);
  });

  it('ignores stale Stock quote limits when the current input amount changed', async () => {
    const quote = {
      quoteId: 'stale-stock-limit-quote',
      fromAmount: '2',
      toAmount: '0',
      kind: ESwapQuoteKind.SELL,
      protocol: EProtocolOfExchange.STOCK,
      fromTokenInfo: usdcToken,
      toTokenInfo: appleStockToken,
      limit: {
        min: '10',
      },
      info: {
        provider: 'mock',
        providerName: 'mock',
      },
    } as IFetchQuoteResult;
    const connectedAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      networkId: usdcToken.networkId,
      accountInfo: {
        ...activeAccountInfo,
        wallet: externalWallet,
      },
      activeAccount: {
        ...activeAccountInfo,
        wallet: externalWallet,
      },
    };
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '21',
        isInput: true,
      });
      storeInstance.set(swapQuoteListAtom(), [quote]);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          connectedAddressInfo,
          connectedAddressInfo,
          { allowNoConnectWallet: true },
        );
      });
    });

    expect(store.get(swapAlertsAtom())).toEqual({
      quoteId: '',
      states: [],
    });
  });

  it('scopes Swap provider-limit alerts to the current request and clears them when the amount changes', async () => {
    const connectedAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      networkId: usdcToken.networkId,
      accountInfo: {
        ...activeAccountInfo,
        wallet: externalWallet,
      },
      activeAccount: {
        ...activeAccountInfo,
        wallet: externalWallet,
      },
    };
    const limitQuote = {
      eventId: 'limit-round',
      quoteId: 'limit-quote',
      kind: ESwapQuoteKind.SELL,
      protocol: EProtocolOfExchange.SWAP,
      fromTokenInfo: usdcToken,
      toTokenInfo: ethToken,
      limit: {
        min: '30000000',
      },
      info: {
        provider: 'mock',
        providerName: 'mock',
      },
    } as IFetchQuoteResult;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapNetworks(), [evmSwapNetwork]);
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), ethToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '1',
        isInput: true,
      });
      storeInstance.set(swapQuoteActionLockAtom(), {
        actionLock: false,
        quoteRequestId: 'req-1',
        type: ESwapTabSwitchType.SWAP,
        kind: ESwapQuoteKind.SELL,
        fromToken: usdcToken,
        toToken: ethToken,
        fromTokenAmount: '1',
        accountId: connectedAddressInfo.accountInfo?.account?.id,
        address: connectedAddressInfo.address,
        receivingAddress: connectedAddressInfo.address,
      });
      storeInstance.set(swapQuoteEventTotalCountAtom(), {
        eventId: 'limit-round',
        count: 1,
      });
      storeInstance.set(swapQuoteCurrentEventProviderKeysAtom(), ['mock-mock']);
      storeInstance.set(swapQuoteCurrentEventReceivedCountAtom(), 1);
      storeInstance.set(swapQuoteEventCompletedAtom(), true);
      storeInstance.set(swapQuoteListAtom(), [limitQuote]);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.checkSwapWarning(
        connectedAddressInfo,
        connectedAddressInfo,
      );
    });
    expect(store.get(swapAlertsAtom()).states).toContainEqual(
      expect.objectContaining({
        alertLevel: ESwapAlertLevel.ERROR,
        inputShowError: true,
      }),
    );

    act(() => {
      result.current.setSwapUserInputAmount(ESwapDirectionType.FROM, {
        value: '20',
        isInput: true,
      });
    });
    expect(store.get(swapAlertsAtom()).states).toEqual([]);

    await act(async () => {
      await result.current.checkSwapWarning(
        connectedAddressInfo,
        connectedAddressInfo,
      );
    });
    expect(store.get(swapAlertsAtom()).states).toEqual([]);

    store.set(swapAlertsAtom(), {
      quoteId: 'limit-quote',
      states: [
        {
          message: 'stale limit',
          alertLevel: ESwapAlertLevel.ERROR,
          inputShowError: true,
        },
      ],
    });
    store.set(swapQuoteFetchingAtom(), true);
    store.set(swapQuoteEventCompletedAtom(), false);
    await act(async () => {
      await result.current.checkSwapWarning(
        connectedAddressInfo,
        connectedAddressInfo,
      );
    });
    expect(store.get(swapAlertsAtom()).states).toEqual([]);
  });

  it('does not write Stock quote min limits as generic red swap alerts', async () => {
    const quote = {
      quoteId: 'current-stock-limit-quote',
      fromAmount: '1',
      toAmount: '0',
      kind: ESwapQuoteKind.SELL,
      protocol: EProtocolOfExchange.STOCK,
      fromTokenInfo: usdcToken,
      toTokenInfo: appleStockToken,
      limit: {
        min: '10',
      },
      info: {
        provider: 'mock',
        providerName: 'mock',
      },
    } as IFetchQuoteResult;
    const connectedAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      networkId: usdcToken.networkId,
      accountInfo: {
        ...activeAccountInfo,
        wallet: externalWallet,
      },
      activeAccount: {
        ...activeAccountInfo,
        wallet: externalWallet,
      },
    };
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '1',
        isInput: true,
      });
      storeInstance.set(swapQuoteListAtom(), [quote]);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          connectedAddressInfo,
          connectedAddressInfo,
          { allowNoConnectWallet: true },
        );
      });
    });

    expect(store.get(swapAlertsAtom())).toEqual({
      quoteId: 'current-stock-limit-quote',
      states: [],
    });
  });

  it('does not write stale Stock quote limit alerts after the amount changes mid-check', async () => {
    const quote = {
      quoteId: 'async-stale-stock-limit-quote',
      fromAmount: '1',
      toAmount: '0',
      kind: ESwapQuoteKind.SELL,
      protocol: EProtocolOfExchange.STOCK,
      fromTokenInfo: usdcToken,
      toTokenInfo: appleStockToken,
      limit: {
        min: '10',
      },
      info: {
        provider: 'mock',
        providerName: 'mock',
      },
    } as IFetchQuoteResult;
    const connectedAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      networkId: usdcToken.networkId,
      accountInfo: {
        ...activeAccountInfo,
        wallet: externalWallet,
      },
      activeAccount: {
        ...activeAccountInfo,
        wallet: externalWallet,
      },
    };
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '1',
        isInput: true,
      });
      storeInstance.set(swapQuoteListAtom(), [quote]);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const settings = {
      swapEnableRecipientAddress: false,
      swapIncognitoMode: false,
      swapSlippagePercentageCustomValue: 0,
      swapSlippagePercentageMode: ESwapSlippageSegmentKey.AUTO,
      swapToAnotherAccountSwitchOn: false,
    };
    let resolveSettings: (value: typeof settings) => void = () => {};
    const settingsGetMock = settingsAtom.get as jest.MockedFunction<
      typeof settingsAtom.get
    >;
    settingsGetMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSettings = resolve;
        }),
    );

    const warningPromise = result.current.checkSwapWarning(
      connectedAddressInfo,
      connectedAddressInfo,
      { allowNoConnectWallet: true },
    );
    store.set(swapFromTokenAmountAtom(), {
      value: '0.0',
      isInput: true,
    });

    await act(async () => {
      resolveSettings(settings);
      await warningPromise;
    });

    expect(store.get(swapAlertsAtom())).toEqual({
      quoteId: '',
      states: [],
    });
  });

  it('clears stale Stock quote event errors when the current input amount changed', async () => {
    const connectedAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      networkId: usdcToken.networkId,
      accountInfo: {
        ...activeAccountInfo,
        wallet: externalWallet,
      },
      activeAccount: {
        ...activeAccountInfo,
        wallet: externalWallet,
      },
    };
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '21',
        isInput: true,
      });
      storeInstance.set(swapQuoteEventErrorAtom(), {
        message: 'Min amount/request 10 USDC',
        fromToken: usdcToken,
        toToken: appleStockToken,
        fromTokenAmount: '2',
        isStock: true,
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          connectedAddressInfo,
          connectedAddressInfo,
          { allowNoConnectWallet: true },
        );
      });
    });

    expect(store.get(swapQuoteEventErrorAtom())).toBeUndefined();
    expect(store.get(swapAlertsAtom())).toEqual({
      quoteId: '',
      states: [],
    });
  });

  it('does not write current Stock quote event errors as generic red swap alerts', async () => {
    const connectedAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      networkId: usdcToken.networkId,
      accountInfo: {
        ...activeAccountInfo,
        wallet: externalWallet,
      },
      activeAccount: {
        ...activeAccountInfo,
        wallet: externalWallet,
      },
    };
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '21',
        isInput: true,
      });
      storeInstance.set(swapQuoteEventErrorAtom(), {
        message: 'Market is closed',
        fromToken: usdcToken,
        toToken: appleStockToken,
        fromTokenAmount: '21',
        isStock: true,
        isMarketOpen: false,
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          connectedAddressInfo,
          connectedAddressInfo,
          { allowNoConnectWallet: true },
        );
      });
    });

    expect(store.get(swapQuoteEventErrorAtom())).toEqual(
      expect.objectContaining({
        message: 'Market is closed',
        isStock: true,
        isMarketOpen: false,
      }),
    );
    expect(store.get(swapAlertsAtom())).toEqual({
      quoteId: '',
      states: [],
    });
  });

  it('clears stale Stock quote alerts when quote state is reset', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '0.0',
        isInput: true,
      });
      storeInstance.set(swapAlertsAtom(), {
        quoteId: '',
        states: [
          {
            message: 'Min amount/request 10 USDC',
            alertLevel: undefined,
          },
        ],
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.resetQuoteAction();
    });

    expect(store.get(swapAlertsAtom())).toEqual({
      quoteId: '',
      states: [],
    });
  });

  it('keeps the account-network alert when Stock quote state is reset', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapAlertsAtom(), {
        quoteId: 'stale-stock-quote',
        states: [
          {
            message: 'Account does not support this network',
            alertLevel: ESwapAlertLevel.ERROR,
            isAccountNetworkUnsupported: true,
          },
          {
            message: 'Min amount/request 10 USDC',
          },
        ],
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.resetQuoteAction();
    });

    expect(store.get(swapAlertsAtom())).toEqual({
      quoteId: '',
      states: [
        expect.objectContaining({
          isAccountNetworkUnsupported: true,
        }),
      ],
    });
  });

  it('keeps Stock current quote selected when service normalizes amount formatting', () => {
    const quote = {
      quoteId: 'stock-numeric-match-quote',
      fromAmount: '1000',
      toAmount: '10',
      kind: ESwapQuoteKind.SELL,
      protocol: EProtocolOfExchange.STOCK,
      fromTokenInfo: usdcToken,
      toTokenInfo: appleStockToken,
      info: {
        provider: 'mock',
        providerName: 'mock',
      },
    } as IFetchQuoteResult;
    const { store } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '1000.0',
        isInput: true,
      });
      storeInstance.set(swapToTokenAmountAtom(), {
        value: '',
        isInput: false,
      });
      storeInstance.set(swapQuoteListAtom(), [quote]);
    });

    expect(store.get(swapQuoteCurrentSelectAtom())?.quoteId).toBe(
      'stock-numeric-match-quote',
    );
  });

  it('keeps previous Stock provider quotes display-only when amount formatting is normalized', async () => {
    const oldQuote = {
      quoteId: 'old-stock-provider-quote',
      eventId: 'previous-event',
      fromAmount: '1000',
      // Keep the previous quote more attractive so the test proves that it
      // cannot become executable merely because it is retained for display.
      toAmount: '99',
      kind: ESwapQuoteKind.SELL,
      protocol: EProtocolOfExchange.STOCK,
      fromTokenInfo: usdcToken,
      toTokenInfo: appleStockToken,
      info: {
        provider: 'old-provider',
        providerName: 'Old Provider',
      },
    } as IFetchQuoteResult;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '1000.0',
        isInput: true,
      });
      storeInstance.set(swapQuoteEventTotalCountAtom(), {
        eventId: 'normalized-event',
        count: 2,
      });
      storeInstance.set(swapQuoteActionLockAtom(), {
        actionLock: true,
        quoteRequestId: 'normalized-request',
      });
      storeInstance.set(swapQuoteListAtom(), [oldQuote]);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const quoteEvent = {
      data: JSON.stringify({
        data: [
          {
            quoteId: 'new-stock-provider-quote',
            eventId: 'normalized-event',
            info: {
              provider: 'new-provider',
              providerName: 'New Provider',
            },
            fromAmount: '1000',
            fromTokenInfo: usdcToken,
            toAmount: '10.1',
            toTokenInfo: appleStockToken,
            protocol: EProtocolOfExchange.STOCK,
          },
        ],
      }),
    } as ISwapQuoteEvent;
    const quoteParams: IFetchQuotesParams = {
      fromNetworkId: usdcToken.networkId,
      fromTokenAddress: usdcToken.contractAddress,
      fromTokenAmount: '1000.0',
      protocol: EProtocolOfExchange.STOCK,
      slippagePercentage: 0.5,
      toNetworkId: appleStockToken.networkId,
      toTokenAddress: appleStockToken.contractAddress,
    };
    const tokenPairs = {
      fromToken: usdcToken,
      toToken: appleStockToken,
    };

    await act(async () => {
      result.current.quoteEventHandler({
        event: quoteEvent,
        type: 'message',
        params: quoteParams,
        quoteRequestId: 'normalized-request',
        tokenPairs,
      });
    });

    expect(store.get(swapQuoteListAtom())).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventId: 'normalized-event',
          quoteId: 'old-stock-provider-quote',
        }),
        expect.objectContaining({
          eventId: 'normalized-event',
          quoteId: 'new-stock-provider-quote',
        }),
      ]),
    );
    expect(store.get(swapQuoteCurrentEventProviderKeysAtom())).toEqual([
      'new-provider-New Provider',
    ]);
    expect(store.get(swapQuoteCurrentEventReceivedCountAtom())).toBe(1);
    expect(store.get(swapQuoteCurrentSelectAtom())?.quoteId).toBe(
      'new-stock-provider-quote',
    );

    await act(async () => {
      result.current.quoteEventHandler({
        event: {} as ISwapQuoteEvent,
        type: 'done',
        params: quoteParams,
        quoteRequestId: 'normalized-request',
        tokenPairs,
      });
    });

    expect(store.get(swapQuoteEventCompletedAtom())).toBe(true);
    expect(store.get(swapQuoteCurrentSelectAtom())?.quoteId).toBe(
      'new-stock-provider-quote',
    );
  });

  it.each(['from', 'to', 'reverse'] as const)(
    'treats %s token selection as user intent even for the existing default pair',
    async (direction) => {
      const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
        storeInstance.set(swapSelectToTokenAtom(), usdcToken);
        storeInstance.set(swapSelectedTokensColdStartContextAtom(), {
          accountKey: 'wallet|account|default',
          updatedAt: 0,
          networkId: 'evm--1',
          swapType: ESwapTabSwitchType.SWAP,
          defaultTokenSeed: {
            fromToken: ethToken,
            toToken: usdcToken,
          },
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      await act(async () => {
        if (direction === 'from') {
          await result.current.selectFromToken(ethToken);
        } else if (direction === 'to') {
          await result.current.selectToToken(usdcToken);
        } else {
          result.current.alternationToken();
        }
      });
      expect(
        store.get(swapSelectedTokensColdStartContextAtom())?.defaultTokenSeed,
      ).toBeUndefined();
      expect(store.get(swapSelectFromTokenAtom())?.symbol).toBe(
        direction === 'reverse' ? 'USDC' : 'ETH',
      );
      expect(store.get(swapSelectToTokenAtom())?.symbol).toBe(
        direction === 'reverse' ? 'ETH' : 'USDC',
      );
    },
  );

  it.each(['success', 'failed'] as const)(
    'uses the network result for manual selection after automatic defaults settled locally (network=%s)',
    async (networkStatus) => {
      const { store, Wrapper } = createWrapperWithStore((instance) => {
        instance.set(swapDefaultConfigStatusAtom(), 'failed');
        instance.set(swapNetworkConfigStatusAtom(), networkStatus);
        instance.set(swapSelectToTokenAtom(), undefined);
        instance.set(swapNetworks(), [
          {
            ...instance.get(swapNetworks())[0],
            defaultSelectTokenDetail: {
              from: ethToken,
              to: { ...usdtToken, networkId: ethToken.networkId },
            },
          },
        ]);
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      await act(async () => result.current.selectFromToken(ethToken));
      expect(store.get(swapSelectToTokenAtom())?.symbol).toBe(
        networkStatus === 'success' ? 'USDT' : 'USDC',
      );
      expect(store.get(swapDefaultConfigStatusAtom())).toBe('failed');
    },
  );

  it.each([true, false])(
    'defers cold Stock-to-Swap defaults only for the Home-owned entry (%s)',
    async (initializeSwapDefaultsFromHome) => {
      const { store, Wrapper } = createWrapperWithStore((instance) => {
        instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
        instance.set(swapSelectFromTokenAtom(), usdcToken);
        instance.set(swapSelectToTokenAtom(), appleStockToken);
        instance.set(swapSelectedFromTokenBalanceAtom(), '2');
        instance.set(swapSelectedToTokenBalanceAtom(), '0');
        instance.set(swapSelectedTokensColdStartContextAtom(), {
          accountKey: 'test-account',
          networkId: 'evm--56',
          swapType: ESwapTabSwitchType.STOCK,
          updatedAt: 1,
        });
        instance.set(swapInitialSelectedTokensSyncedAtom(), true);
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });

      await act(async () =>
        result.current.swapTypeSwitchAction(
          ESwapTabSwitchType.SWAP,
          'evm--56',
          {
            initializeSwapDefaultsFromHome,
          },
        ),
      );

      expect(store.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.SWAP);
      expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('');
      expect(store.get(swapSelectedToTokenBalanceAtom())).toBe('');
      if (initializeSwapDefaultsFromHome) {
        expect(store.get(swapSelectFromTokenAtom())).toBeUndefined();
        expect(store.get(swapSelectToTokenAtom())).toBeUndefined();
      } else {
        expect(store.get(swapSelectFromTokenAtom())?.symbol).toBe('BNB');
        expect(store.get(swapSelectToTokenAtom())?.networkId).toBe('evm--56');
      }
      expect(
        store.get(swapSelectedTokensColdStartContextAtom()),
      ).toBeUndefined();
      expect(store.get(swapInitialSelectedTokensSyncedAtom())).toBe(false);
    },
  );

  it('restores Limit defaults after leaving Stock with cleared tokens', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
    });
    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;

        return {
          actions,
        };
      },
      {
        wrapper: Wrapper,
      },
    );

    await act(async () => {
      await result.current.actions.resetSwapTokenData(ESwapDirectionType.FROM);
      await result.current.actions.resetSwapTokenData(ESwapDirectionType.TO);
      await result.current.actions.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        'evm--56',
      );
    });

    expect(store.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.LIMIT);
    expect(store.get(swapSelectFromTokenAtom())).toEqual(
      expect.objectContaining({
        networkId: 'evm--1',
        contractAddress: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
        symbol: 'WETH',
      }),
    );
    expect(store.get(swapSelectToTokenAtom())).toEqual(
      expect.objectContaining({
        networkId: 'evm--1',
        contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
        symbol: 'USDC',
      }),
    );
  });

  it('does not carry Stock selected tokens through a direct Limit switch', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
      storeInstance.set(swapStockSelectedFromTokenBalanceAtom(), '999');
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '10',
        isInput: true,
      });
      storeInstance.set(swapSelectedTokensColdStartContextAtom(), {
        accountKey: 'test-account',
        networkId: 'evm--56',
        swapType: ESwapTabSwitchType.STOCK,
        updatedAt: 1,
      });
      storeInstance.set(swapInitialSelectedTokensSyncedAtom(), true);
    });
    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;

        return {
          actions,
        };
      },
      {
        wrapper: Wrapper,
      },
    );

    await act(async () => {
      await result.current.actions.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        'evm--56',
      );
    });

    expect(store.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.LIMIT);
    expect(store.get(swapSelectFromTokenAtom())).toEqual(
      expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'WETH',
      }),
    );
    expect(store.get(swapSelectToTokenAtom())).toEqual(
      expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'USDC',
      }),
    );
    expect(store.get(swapSelectedTokensColdStartContextAtom())).toBeUndefined();
    expect(store.get(swapInitialSelectedTokensSyncedAtom())).toBe(false);
    expect(store.get(swapLastNonLimitSelectedTokensAtom())).toBeUndefined();
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('');
    expect(store.get(swapStockSelectedFromTokenBalanceAtom())).toBe('');

    await act(async () => {
      await result.current.actions.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        'evm--56',
      );
    });

    expect(store.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.SWAP);
    expect(store.get(swapSelectFromTokenAtom())).not.toMatchObject({
      contractAddress: usdcToken.contractAddress,
    });
    expect(store.get(swapSelectToTokenAtom())).not.toMatchObject({
      contractAddress: appleStockToken.contractAddress,
    });
  });

  it('restores the previous Swap pair without exposing the Stock balance', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), usdtToken);
      storeInstance.set(swapSelectedFromTokenBalanceAtom(), '0.1724');
    });
    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;

        return {
          actions,
        };
      },
      {
        wrapper: Wrapper,
      },
    );

    await act(async () => {
      await result.current.actions.swapTypeSwitchAction(
        ESwapTabSwitchType.STOCK,
        'evm--56',
      );
    });

    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('0.1724');
    expect(store.get(swapSelectedTokenBalanceMetaAtom()).from).toEqual({
      tokenKey: getTokenIdentityKey(bnbToken),
      unverified: true,
    });
    expect(store.get(swapStockSelectedFromTokenBalanceAtom())).toBe('');
    expect(store.get(swapActiveSelectedFromTokenBalanceAtom())).toBe('');

    store.set(swapSelectFromTokenAtom(), usdcToken);
    store.set(swapSelectToTokenAtom(), appleStockToken);
    store.set(swapStockSelectedFromTokenBalanceAtom(), '999');
    expect(store.get(swapActiveSelectedFromTokenBalanceAtom())).toBe('999');

    await act(async () => {
      await result.current.actions.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        'evm--56',
      );
    });

    expect(store.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.SWAP);
    expect(store.get(swapSelectFromTokenAtom())).toEqual(
      expect.objectContaining({
        networkId: bnbToken.networkId,
        contractAddress: bnbToken.contractAddress,
        symbol: bnbToken.symbol,
      }),
    );
    expect(store.get(swapSelectToTokenAtom())).toEqual(usdtToken);
    expect(store.get(swapFromTokenAmountAtom())).toEqual({
      value: '',
      isInput: false,
    });
    expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('0.1724');
    expect(store.get(swapStockSelectedFromTokenBalanceAtom())).toBe('');
    expect(store.get(swapActiveSelectedFromTokenBalanceAtom())).toBe('0.1724');

    store.set(swapStockSelectedFromTokenBalanceAtom(), '999');
    expect(store.get(swapActiveSelectedFromTokenBalanceAtom())).toBe('0.1724');
  });

  it.each([
    { isNative: false, platform: 'web' },
    { isNative: true, platform: 'native' },
  ])(
    'keeps Swap and Stock input amounts isolated and restores each draft on $platform',
    async ({ isNative }) => {
      platformEnv.isNative = isNative;
      const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
        storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
        storeInstance.set(swapSelectToTokenAtom(), usdtToken);
        storeInstance.set(swapFromTokenAmountAtom(), {
          value: '1.25',
          isInput: true,
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });

      await act(async () => {
        await result.current.swapTypeSwitchAction(ESwapTabSwitchType.STOCK);
      });

      expect(store.get(swapFromTokenAmountAtom())).toEqual({
        value: '',
        isInput: false,
      });

      await act(async () => {
        await result.current.selectStockExecutionTokens({
          fromToken: usdcToken,
          toToken: appleStockToken,
          syncId: 1,
        });
      });
      store.set(swapFromTokenAmountAtom(), {
        value: '20',
        isInput: true,
      });

      await act(async () => {
        await result.current.swapTypeSwitchAction(ESwapTabSwitchType.SWAP);
      });

      expect(store.get(swapSelectFromTokenAtom())).toEqual(bnbToken);
      expect(store.get(swapSelectToTokenAtom())).toEqual(usdtToken);
      expect(store.get(swapFromTokenAmountAtom())).toEqual({
        value: '1.25',
        isInput: true,
      });

      await act(async () => {
        await result.current.swapTypeSwitchAction(ESwapTabSwitchType.STOCK);
      });

      expect(store.get(swapFromTokenAmountAtom())).toEqual({
        value: '',
        isInput: false,
      });

      await act(async () => {
        await result.current.selectStockExecutionTokens({
          fromToken: usdcToken,
          toToken: appleStockToken,
          syncId: 2,
        });
      });

      expect(store.get(swapFromTokenAmountAtom())).toEqual({
        value: '20',
        isInput: true,
      });
      expect(
        store.get(swapInputAmountDraftsAtom())[ESwapTabSwitchType.STOCK],
      ).toBeUndefined();
    },
  );

  it('does not restore a tab input draft for a different token pair', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '20',
        isInput: true,
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(ESwapTabSwitchType.SWAP);
      await result.current.swapTypeSwitchAction(ESwapTabSwitchType.STOCK);
      await result.current.selectStockExecutionTokens({
        fromToken: usdtToken,
        toToken: stockTokenA,
        syncId: 1,
      });
    });

    expect(store.get(swapFromTokenAmountAtom())).toEqual({
      value: '',
      isInput: false,
    });
    expect(
      store.get(swapInputAmountDraftsAtom())[ESwapTabSwitchType.STOCK],
    ).toBeUndefined();
  });

  it('keeps Swap and Limit input amounts isolated and restores each draft', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), usdtToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '1.25',
        isInput: true,
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        'evm--1',
      );
    });

    const limitFromToken = store.get(swapSelectFromTokenAtom());
    const limitToToken = store.get(swapSelectToTokenAtom());
    expect(store.get(swapFromTokenAmountAtom())).toEqual({
      value: '',
      isInput: false,
    });
    store.set(swapFromTokenAmountAtom(), {
      value: '100',
      isInput: true,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        'evm--56',
      );
    });

    expect(store.get(swapSelectFromTokenAtom())).toEqual(bnbToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(usdtToken);
    expect(store.get(swapFromTokenAmountAtom())).toEqual({
      value: '1.25',
      isInput: true,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        'evm--1',
      );
    });

    expect(store.get(swapSelectFromTokenAtom())).toEqual(limitFromToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(limitToToken);
    expect(store.get(swapFromTokenAmountAtom())).toEqual({
      value: '100',
      isInput: true,
    });
  });

  it('restores the native Swap amount after crossing the Limit owner boundary', async () => {
    platformEnv.isNative = true;
    swapProFeatureConfig.enabled = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), usdtToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '1.25',
        isInput: true,
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        'evm--1',
      );
    });

    expect(store.get(swapFromTokenAmountAtom())).toEqual({
      value: '',
      isInput: false,
    });
    store.set(swapFromTokenAmountAtom(), {
      value: '100',
      isInput: true,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        'evm--56',
      );
    });

    expect(store.get(swapSelectFromTokenAtom())).toEqual(bnbToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(usdtToken);
    expect(store.get(swapFromTokenAmountAtom())).toEqual({
      value: '1.25',
      isInput: true,
    });
    expect(
      store.get(swapInputAmountDraftsAtom())[ESwapTabSwitchType.LIMIT],
    ).toBeUndefined();
  });

  it('carries native BTC into Pro when Market support config omits it', async () => {
    platformEnv.isNative = true;
    swapProFeatureConfig.enabled = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), btcToken);
      storeInstance.set(swapProSelectTokenAtom(), usdcToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        bnbToken.networkId,
        {
          ...carryTargetTokenOptions,
          proSupportedNetworkIds: new Set(),
        },
      );
    });

    expect(store.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.LIMIT);
    expect(store.get(swapProSelectTokenAtom())).toEqual(btcToken);
    expect(mockSetSwapProSelectToken).toHaveBeenCalledWith(btcToken);
  });

  it('owns Pro user selection independently from metadata backfill', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
      storeInstance.set(swapProSelectTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.selectSwapProToken(bnbToken);
      await result.current.updateSwapProSelectTokenMetadata({
        ...bnbToken,
        isStock: false,
      });
    });

    expect(store.get(swapProSelectTokenAtom())).toEqual({
      ...bnbToken,
      isStock: false,
    });
    expect(store.get(swapProUserSelectedTokenAtom())).toEqual(bnbToken);
  });

  it('clears stale carry intent for programmatic Pro initialization', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapProUserSelectedTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.initializeSwapProSelectToken(bnbToken);
    });

    expect(store.get(swapProSelectTokenAtom())).toEqual(bnbToken);
    expect(store.get(swapProUserSelectedTokenAtom())).toBeUndefined();
  });

  it('loads the shared Pro token without overriding a newer selection', async () => {
    const savedTokenRequest = createDeferred<ISwapToken | undefined>();
    mockGetSwapProSelectToken.mockReturnValue(savedTokenRequest.promise);
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapProSelectTokenAtom(), usdcToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    let initializePromise: Promise<void> | undefined;
    await act(async () => {
      initializePromise = result.current.initializeSwapProSelectToken();
      await result.current.selectSwapProToken(bnbToken);
      savedTokenRequest.resolve(uniToken);
      await initializePromise;
    });

    expect(store.get(swapProSelectTokenAtom())).toEqual(bnbToken);
  });

  it('carries Swap FromToken when ToToken is stable', async () => {
    platformEnv.isNative = true;
    swapProFeatureConfig.enabled = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), usdtToken);
      storeInstance.set(swapProSelectTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        bnbToken.networkId,
        {
          ...carryTargetTokenOptions,
          proSupportedNetworkIds: buildProSupportedNetworkIds(bnbToken),
          stableTokenKeys: buildStableTokenKeys(usdtToken),
        },
      );
    });

    expect(store.get(swapProSelectTokenAtom())).toEqual(bnbToken);
  });

  it('applies the stable-token fallback when entering Pro from Bridge', async () => {
    platformEnv.isNative = true;
    swapProFeatureConfig.enabled = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.BRIDGE);
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), usdcToken);
      storeInstance.set(swapProSelectTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        bnbToken.networkId,
        {
          ...carryTargetTokenOptions,
          proSupportedNetworkIds: buildProSupportedNetworkIds(bnbToken),
          stableTokenKeys: buildStableTokenKeys(usdcToken),
        },
      );
    });

    expect(store.get(swapProSelectTokenAtom())).toEqual(bnbToken);
  });

  it('keeps the Pro target when both Swap tokens are stable', async () => {
    platformEnv.isNative = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), usdtToken);
      storeInstance.set(swapProSelectTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        usdcToken.networkId,
        {
          ...carryTargetTokenOptions,
          proSupportedNetworkIds: buildProSupportedNetworkIds(usdcToken),
          stableTokenKeys: buildStableTokenKeys(usdcToken, usdtToken),
        },
      );
    });

    expect(store.get(swapProSelectTokenAtom())).toEqual(uniToken);
    expect(mockSetSwapProSelectToken).not.toHaveBeenCalled();
  });

  it('treats missing stable classification as non-stable', async () => {
    platformEnv.isNative = true;
    swapProFeatureConfig.enabled = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), usdtToken);
      storeInstance.set(swapProSelectTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        bnbToken.networkId,
        {
          ...carryTargetTokenOptions,
          proSupportedNetworkIds: buildProSupportedNetworkIds(usdtToken),
        },
      );
    });

    expect(store.get(swapProSelectTokenAtom())).toEqual(usdtToken);
  });

  it('does not carry Litecoin into an unsupported Pro network', async () => {
    platformEnv.isNative = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), ltcToken);
      storeInstance.set(swapProSelectTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        bnbToken.networkId,
        {
          ...carryTargetTokenOptions,
          proSupportedNetworkIds: new Set(),
        },
      );
    });

    expect(store.get(swapProSelectTokenAtom())).toEqual(uniToken);
  });

  it('carries a same-network Pro target into the restored Swap pair', async () => {
    platformEnv.isNative = true;
    swapProFeatureConfig.enabled = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
      storeInstance.set(swapSelectFromTokenAtom(), ethToken);
      storeInstance.set(swapSelectToTokenAtom(), uniToken);
      storeInstance.set(swapLastNonLimitSelectedTokensAtom(), {
        sourceSwapType: ESwapTabSwitchType.SWAP,
        fromToken: ethToken,
        toToken: usdcToken,
      });
      storeInstance.set(swapProSelectTokenAtom(), uniToken);
      storeInstance.set(swapProUserSelectedTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        ethToken.networkId,
        carryTargetTokenOptions,
      );
    });

    expect(store.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.SWAP);
    expect(store.get(swapSelectFromTokenAtom())).toEqual(ethToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(uniToken);
  });

  it('keeps a valid Swap pair when the Pro target matches the restored FromToken', async () => {
    platformEnv.isNative = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
      storeInstance.set(swapSelectFromTokenAtom(), uniToken);
      storeInstance.set(swapSelectToTokenAtom(), usdtToken);
      storeInstance.set(swapLastNonLimitSelectedTokensAtom(), {
        sourceSwapType: ESwapTabSwitchType.SWAP,
        fromToken: uniToken,
        toToken: usdtToken,
      });
      storeInstance.set(swapProSelectTokenAtom(), uniToken);
      storeInstance.set(swapProUserSelectedTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    let settledFromToken: ISwapToken | undefined;
    await act(async () => {
      settledFromToken = await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        usdtToken.networkId,
        carryTargetTokenOptions,
      );
    });

    expect(settledFromToken).toEqual(uniToken);
    expect(store.get(swapSelectFromTokenAtom())).toEqual(uniToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(usdtToken);
  });

  it('keeps the restored Swap pair when the Pro target is stable', async () => {
    platformEnv.isNative = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
      storeInstance.set(swapLastNonLimitSelectedTokensAtom(), {
        sourceSwapType: ESwapTabSwitchType.SWAP,
        fromToken: bnbToken,
        toToken: uniToken,
      });
      storeInstance.set(swapProSelectTokenAtom(), usdtToken);
      storeInstance.set(swapProUserSelectedTokenAtom(), usdtToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        bnbToken.networkId,
        {
          ...carryTargetTokenOptions,
          stableTokenKeys: buildStableTokenKeys(usdtToken),
        },
      );
    });

    expect(store.get(swapSelectFromTokenAtom())).toEqual(bnbToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(uniToken);
  });

  it('does not carry a Pro target into a network without single-swap support', async () => {
    platformEnv.isNative = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
      storeInstance.set(swapLastNonLimitSelectedTokensAtom(), {
        sourceSwapType: ESwapTabSwitchType.SWAP,
        fromToken: ethToken,
        toToken: uniToken,
      });
      storeInstance.set(swapProSelectTokenAtom(), bnbToken);
      storeInstance.set(swapProUserSelectedTokenAtom(), bnbToken);
      storeInstance.set(
        swapNetworks(),
        storeInstance.get(swapNetworks()).map((network) =>
          network.networkId === bnbToken.networkId
            ? {
                ...network,
                supportCrossChainSwap: true,
                supportSingleSwap: false,
              }
            : network,
        ),
      );
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        ethToken.networkId,
        carryTargetTokenOptions,
      );
    });

    expect(store.get(swapSelectFromTokenAtom())).toEqual(ethToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(uniToken);
  });

  it('uses the target network native token for a cross-network Pro target', async () => {
    platformEnv.isNative = true;
    swapProFeatureConfig.enabled = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), usdtToken);
      storeInstance.set(swapLastNonLimitSelectedTokensAtom(), {
        sourceSwapType: ESwapTabSwitchType.SWAP,
        fromToken: bnbToken,
        toToken: usdtToken,
      });
      storeInstance.set(swapProSelectTokenAtom(), uniToken);
      storeInstance.set(swapProUserSelectedTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    let settledFromToken: ISwapToken | undefined;
    await act(async () => {
      settledFromToken = await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        uniToken.networkId,
        carryTargetTokenOptions,
      );
    });

    expect(settledFromToken).toMatchObject(ethToken);
    expect(store.get(swapSelectFromTokenAtom())).toMatchObject(ethToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(uniToken);
  });

  it('does not carry targets during programmatic tab initialization', async () => {
    platformEnv.isNative = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
      storeInstance.set(swapProSelectTokenAtom(), usdcToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        bnbToken.networkId,
      );
    });

    expect(store.get(swapProSelectTokenAtom())).toEqual(usdcToken);
    expect(mockSetSwapProSelectToken).not.toHaveBeenCalled();
  });

  it('restores Swap without carry when Pro had no user token selection', async () => {
    platformEnv.isNative = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
      storeInstance.set(swapLastNonLimitSelectedTokensAtom(), {
        sourceSwapType: ESwapTabSwitchType.SWAP,
        fromToken: bnbToken,
        toToken: usdtToken,
      });
      storeInstance.set(swapProSelectTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        bnbToken.networkId,
        carryTargetTokenOptions,
      );
    });

    expect(store.get(swapSelectFromTokenAtom())).toEqual(bnbToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(usdtToken);
  });

  it('restores the Bridge pair through its visible Swap category', async () => {
    platformEnv.isNative = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.BRIDGE);
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        bnbToken.networkId,
        carryTargetTokenOptions,
      );
    });

    expect(store.get(swapLastNonLimitSelectedTokensAtom())).toEqual({
      sourceSwapType: ESwapTabSwitchType.SWAP,
      fromToken: bnbToken,
      toToken: uniToken,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        bnbToken.networkId,
        carryTargetTokenOptions,
      );
    });

    expect(store.get(swapSelectFromTokenAtom())).toEqual(bnbToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(uniToken);
  });

  it('restores the native Stock amount after crossing the Limit owner boundary', async () => {
    platformEnv.isNative = true;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '20',
        isInput: true,
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        'evm--1',
      );
    });

    expect(store.get(swapFromTokenAmountAtom())).toEqual({
      value: '',
      isInput: false,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(ESwapTabSwitchType.STOCK);
      await result.current.selectStockExecutionTokens({
        fromToken: usdcToken,
        toToken: appleStockToken,
        syncId: 1,
      });
    });

    expect(store.get(swapFromTokenAmountAtom())).toEqual({
      value: '20',
      isInput: true,
    });
    expect(
      store.get(swapInputAmountDraftsAtom())[ESwapTabSwitchType.LIMIT],
    ).toBeUndefined();
  });

  it('blocks Stock quote before Stock execution tokens own the selected pair', async () => {
    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;

        return {
          actions,
        };
      },
      {
        wrapper: createWrapper((store) => {
          store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
          store.set(swapSelectFromTokenAtom(), ethToken);
          store.set(swapSelectToTokenAtom(), usdcToken);
          store.set(swapFromTokenAmountAtom(), { value: '1', isInput: true });
        }),
      },
    );

    await act(async () => {
      await result.current.actions.quoteAction(
        { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
        '0xabc',
        evmAccount.id,
        undefined,
        undefined,
        ESwapQuoteKind.SELL,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
  });

  it('runs Stock quote events after Stock execution tokens own the selected pair', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), stockTokenA);
      storeInstance.set(swapStockExecutionTokenSyncIdAtom(), 1);
      storeInstance.set(swapStockExecutionTokensAtom(), {
        syncId: 1,
        fromToken: usdcToken,
        toToken: stockTokenA,
      });
      storeInstance.set(swapStockSelectedTokenAtom(), stockTokenA);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '1',
        isInput: true,
      });
    });
    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;

        return {
          actions,
        };
      },
      {
        wrapper: Wrapper,
      },
    );

    expect(store.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.STOCK);
    expect(store.get(swapSelectFromTokenAtom())).toBe(usdcToken);
    expect(store.get(swapSelectToTokenAtom())).toBe(stockTokenA);
    expect(store.get(swapStockExecutionTokenSyncIdAtom())).toBe(1);
    expect(store.get(swapStockExecutionTokensAtom())).toEqual({
      syncId: 1,
      fromToken: usdcToken,
      toToken: stockTokenA,
    });
    expect(store.get(swapStockSelectedTokenAtom())).toBe(stockTokenA);
    expect(store.get(swapFromTokenAmountAtom())).toEqual({
      value: '1',
      isInput: true,
    });

    await act(async () => {
      await result.current.actions.quoteAction(
        { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
        '0xabc',
        evmAccount.id,
        undefined,
        undefined,
        ESwapQuoteKind.SELL,
      );
    });

    expect(store.get(swapQuoteActionLockAtom())).toEqual(
      expect.objectContaining({
        accountId: evmAccount.id,
        actionLock: true,
        address: '0xabc',
        fromToken: usdcToken,
        fromTokenAmount: '1',
        kind: ESwapQuoteKind.SELL,
        quoteRequestId: expect.any(String),
        toToken: stockTokenA,
        toTokenAmount: '',
        type: ESwapTabSwitchType.STOCK,
      }),
    );
    const quoteRequestId = store.get(swapQuoteActionLockAtom()).quoteRequestId;

    await waitFor(() =>
      expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: evmAccount.id,
          autoSlippage: true,
          fromToken: usdcToken,
          fromTokenAmount: '1',
          incognito: false,
          protocol: ESwapTabSwitchType.STOCK,
          quoteRequestId,
          slippagePercentage: 0.5,
          toToken: stockTokenA,
          userAddress: '0xabc',
        }),
      ),
    );
  });

  it('lets a new automatic quote request take over an unfinished session', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapSelectFromTokenAtom(), ethToken);
      storeInstance.set(swapSelectToTokenAtom(), bnbToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '1',
        isInput: true,
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.quoteAction(
        { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
        '0xabc',
        evmAccount.id,
        undefined,
        true,
        ESwapQuoteKind.SELL,
      );
    });
    await waitFor(() => expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1));
    const firstQuoteRequestId = store.get(
      swapQuoteActionLockAtom(),
    ).quoteRequestId;

    await act(async () => {
      await result.current.quoteAction(
        { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
        '0xabc',
        evmAccount.id,
        undefined,
        true,
        ESwapQuoteKind.SELL,
      );
    });
    await waitFor(() => expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(2));

    expect(firstQuoteRequestId).toEqual(expect.any(String));
    expect(store.get(swapQuoteActionLockAtom()).quoteRequestId).not.toBe(
      firstQuoteRequestId,
    );
    expect(mockCancelFetchQuoteEvents).toHaveBeenCalledWith(
      firstQuoteRequestId,
    );
  });

  it('rearms automatic quote refresh and preserves its Market source', async () => {
    jest.useFakeTimers();
    try {
      const approvedBlockNumber = 123_456;
      const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
        storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        storeInstance.set(swapSelectFromTokenAtom(), ethToken);
        storeInstance.set(swapSelectToTokenAtom(), bnbToken);
        storeInstance.set(swapFromTokenAmountAtom(), {
          value: '1',
          isInput: true,
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const quoteParams: IFetchQuotesParams = {
        source: ESwapQuoteSource.MARKET,
        autoSlippage: true,
        blockNumber: approvedBlockNumber,
        fromNetworkId: ethToken.networkId,
        fromTokenAddress: ethToken.contractAddress,
        fromTokenAmount: '1',
        protocol: EProtocolOfExchange.SWAP,
        slippagePercentage: 0.5,
        toNetworkId: bnbToken.networkId,
        toTokenAddress: bnbToken.contractAddress,
      };

      await act(async () => {
        await result.current.quoteAction(
          { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
          '0xabc',
          evmAccount.id,
          approvedBlockNumber,
          undefined,
          ESwapQuoteKind.SELL,
          undefined,
          undefined,
          undefined,
          {
            fromToken: ethToken,
            toToken: bnbToken,
            fromTokenAmount: '1',
            type: ESwapTabSwitchType.SWAP,
            source: ESwapQuoteSource.MARKET,
            manualRefresh: true,
          },
        );
        await Promise.resolve();
      });
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
      expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
        expect.objectContaining({
          blockNumber: approvedBlockNumber,
          source: ESwapQuoteSource.MARKET,
        }),
      );
      expect(store.get(swapQuoteActionLockAtom()).manualRefresh).toBe(true);

      const publishQuoteEvent = (
        type: 'done' | 'message',
        quoteEvent: ISwapQuoteEvent,
      ) => {
        const quoteRequestId = store.get(
          swapQuoteActionLockAtom(),
        ).quoteRequestId;
        result.current.quoteEventHandler({
          event: quoteEvent,
          type,
          accountId: evmAccount.id,
          params: {
            ...quoteParams,
            userAddress: '0xabc',
          },
          quoteRequestId: quoteRequestId ?? '',
          tokenPairs: {
            fromToken: ethToken,
            toToken: bnbToken,
          },
        });
      };
      const publishActionableQuote = (
        round: number,
        provider = 'refresh-provider',
      ) => {
        publishQuoteEvent('message', {
          data: JSON.stringify({
            data: [
              {
                eventId: `refresh-event-${round}`,
                fromAmount: '1',
                fromTokenInfo: ethToken,
                info: {
                  provider,
                  providerName: provider,
                },
                kind: ESwapQuoteKind.SELL,
                protocol: EProtocolOfExchange.SWAP,
                quoteId: `${provider}-quote-${round}`,
                toAmount: `${round + 1}`,
                toTokenInfo: bnbToken,
              },
            ],
          }),
        } as ISwapQuoteEvent);
      };

      for (let round = 0; round < swapQuoteIntervalMaxCount; round += 1) {
        act(() => {
          publishActionableQuote(round);
        });
        expect(store.get(swapQuoteFetchingAtom())).toBe(false);

        await act(async () => {
          await jest.advanceTimersByTimeAsync(swapRefreshInterval);
        });

        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(round + 2);
        expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
          expect.objectContaining({
            blockNumber: undefined,
            source: ESwapQuoteSource.MARKET,
          }),
        );
        expect(store.get(swapQuoteIntervalCountAtom())).toBe(round + 1);
        expect(store.get(swapShouldRefreshQuoteAtom())).toBe(false);
        expect(store.get(swapQuoteActionLockAtom()).manualRefresh).toBe(false);
      }

      const cancelCallCountBeforeFinalQuote =
        mockCancelFetchQuoteEvents.mock.calls.length;

      act(() => {
        publishActionableQuote(swapQuoteIntervalMaxCount);
      });

      expect(store.get(swapShouldRefreshQuoteAtom())).toBe(false);
      expect(mockCancelFetchQuoteEvents).toHaveBeenCalledTimes(
        cancelCallCountBeforeFinalQuote,
      );

      act(() => {
        publishActionableQuote(
          swapQuoteIntervalMaxCount,
          'second-refresh-provider',
        );
      });

      expect(
        store
          .get(swapQuoteListAtom())
          .some((quote) => quote.info.provider === 'second-refresh-provider'),
      ).toBe(true);
      expect(mockCancelFetchQuoteEvents).toHaveBeenCalledTimes(
        cancelCallCountBeforeFinalQuote,
      );

      act(() => {
        publishQuoteEvent('done', {} as ISwapQuoteEvent);
      });

      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(
        swapQuoteIntervalMaxCount + 1,
      );
      expect(store.get(swapQuoteIntervalCountAtom())).toBe(
        swapQuoteIntervalMaxCount,
      );
      expect(store.get(swapShouldRefreshQuoteAtom())).toBe(true);
      expect(store.get(swapQuoteActionLockAtom()).actionLock).toBe(false);
      expect(store.get(swapQuoteAutoRefreshTimerAtom())).toBeUndefined();
    } finally {
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  it.each([
    {
      scenario: 'Swap',
      errorData: {
        errorMessage: 'Provider is temporarily unavailable',
        eventId: 'swap-business-error',
      },
      fromToken: ethToken,
      manualRefreshRequired: true,
      protocol: ESwapTabSwitchType.SWAP,
      quoteProtocol: EProtocolOfExchange.SWAP,
      toToken: bnbToken,
    },
    {
      scenario: 'Stock provider',
      errorData: {
        errorMessage: 'Stock provider is temporarily unavailable',
        eventId: 'stock-business-error',
        isStock: true,
      },
      fromToken: usdcToken,
      manualRefreshRequired: true,
      protocol: ESwapTabSwitchType.STOCK,
      quoteProtocol: EProtocolOfExchange.STOCK,
      toToken: stockTokenA,
    },
    {
      scenario: 'Stock market-closed',
      errorData: {
        errorMessage: 'Market is closed',
        eventId: 'stock-market-closed',
        isMarketOpen: false,
        isStock: true,
      },
      fromToken: usdcToken,
      manualRefreshRequired: false,
      protocol: ESwapTabSwitchType.STOCK,
      quoteProtocol: EProtocolOfExchange.STOCK,
      toToken: stockTokenA,
    },
    {
      scenario: 'Swap stock market-closed',
      errorData: {
        errorMessage: 'Market is closed',
        eventId: 'swap-stock-market-closed',
        isMarketOpen: false,
        isStock: true,
      },
      fromToken: usdcToken,
      manualRefreshRequired: false,
      protocol: ESwapTabSwitchType.SWAP,
      quoteProtocol: EProtocolOfExchange.SWAP,
      toToken: stockTokenA,
    },
    {
      scenario: 'Limit',
      errorData: {
        errorMessage: 'Limit price is invalid',
        eventId: 'limit-business-error',
      },
      fromToken: usdcToken,
      manualRefreshRequired: false,
      protocol: ESwapTabSwitchType.LIMIT,
      quoteProtocol: EProtocolOfExchange.LIMIT,
      toToken: usdtToken,
    },
  ])(
    'terminalizes $scenario business errors without automatic retry',
    async ({
      errorData,
      fromToken,
      manualRefreshRequired,
      protocol,
      quoteProtocol,
      toToken,
    }) => {
      jest.useFakeTimers();
      try {
        const quoteRequestId = `${protocol}-business-error-request`;
        const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
          storeInstance.set(swapTypeSwitchAtom(), protocol);
          storeInstance.set(swapSelectFromTokenAtom(), fromToken);
          storeInstance.set(swapSelectToTokenAtom(), toToken);
          storeInstance.set(swapFromTokenAmountAtom(), {
            value: '1',
            isInput: true,
          });
          storeInstance.set(swapQuoteFetchingAtom(), true);
          storeInstance.set(swapQuoteActionLockAtom(), {
            actionLock: true,
            fromToken,
            fromTokenAmount: '1',
            kind: ESwapQuoteKind.SELL,
            quoteRequestId,
            toToken,
            toTokenAmount: '',
            type: protocol,
          });
        });
        const { result } = renderHook(() => useSwapActions().current, {
          wrapper: Wrapper,
        });
        const quoteParams: IFetchQuotesParams = {
          autoSlippage: true,
          fromNetworkId: fromToken.networkId,
          fromTokenAddress: fromToken.contractAddress,
          fromTokenAmount: '1',
          protocol: quoteProtocol,
          slippagePercentage: 0.5,
          toNetworkId: toToken.networkId,
          toTokenAddress: toToken.contractAddress,
        };

        act(() => {
          result.current.quoteEventHandler({
            event: {
              data: JSON.stringify(errorData),
            } as ISwapQuoteEvent,
            type: 'message',
            params: quoteParams,
            quoteRequestId,
            tokenPairs: {
              fromToken,
              toToken,
            },
          });
        });

        expect(store.get(swapQuoteFetchingAtom())).toBe(false);
        expect(store.get(swapQuoteActionLockAtom()).actionLock).toBe(false);
        expect(store.get(swapQuoteAutoRefreshTimerAtom())).toBeUndefined();
        expect(store.get(swapShouldRefreshQuoteAtom())).toBe(
          manualRefreshRequired,
        );

        await act(async () => {
          await jest.advanceTimersByTimeAsync(
            swapRefreshInterval * (swapQuoteIntervalMaxCount + 1),
          );
        });

        expect(store.get(swapQuoteIntervalCountAtom())).toBe(0);
        expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
      } finally {
        jest.clearAllTimers();
        jest.useRealTimers();
      }
    },
  );

  it.each([
    {
      fromToken: ethToken,
      protocol: ESwapTabSwitchType.SWAP,
      quoteProtocol: EProtocolOfExchange.SWAP,
      supportsAutoRefresh: true,
      toToken: bnbToken,
    },
    {
      fromToken: usdcToken,
      protocol: ESwapTabSwitchType.STOCK,
      quoteProtocol: EProtocolOfExchange.STOCK,
      supportsAutoRefresh: true,
      toToken: stockTokenA,
    },
    {
      fromToken: usdcToken,
      protocol: ESwapTabSwitchType.LIMIT,
      quoteProtocol: EProtocolOfExchange.LIMIT,
      supportsAutoRefresh: false,
      toToken: usdtToken,
    },
    {
      fromToken: ethToken,
      protocol: ESwapTabSwitchType.PRIVATE_SEND,
      quoteProtocol: EProtocolOfExchange.PRIVATE_SEND,
      supportsAutoRefresh: false,
      toToken: bnbToken,
    },
  ])(
    'applies the quote-event refresh policy for $protocol quotes',
    async ({
      fromToken,
      protocol,
      quoteProtocol,
      supportsAutoRefresh,
      toToken,
    }) => {
      jest.useFakeTimers();
      try {
        const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
          storeInstance.set(swapTypeSwitchAtom(), protocol);
          storeInstance.set(swapSelectFromTokenAtom(), fromToken);
          storeInstance.set(swapSelectToTokenAtom(), toToken);
          storeInstance.set(swapFromTokenAmountAtom(), {
            value: '1',
            isInput: true,
          });
          if (protocol === ESwapTabSwitchType.STOCK) {
            storeInstance.set(swapStockExecutionTokenSyncIdAtom(), 1);
            storeInstance.set(swapStockExecutionTokensAtom(), {
              syncId: 1,
              fromToken,
              toToken,
            });
          }
        });
        const { result } = renderHook(() => useSwapActions().current, {
          wrapper: Wrapper,
        });

        await act(async () => {
          await result.current.quoteAction(
            { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
            '0xabc',
            evmAccount.id,
            undefined,
            undefined,
            ESwapQuoteKind.SELL,
          );
          await Promise.resolve();
        });
        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
        expect(store.get(swapQuoteFetchingAtom())).toBe(true);

        const quoteRequestId = store.get(
          swapQuoteActionLockAtom(),
        ).quoteRequestId;
        const eventParams: IFetchQuotesParams = {
          autoSlippage: true,
          fromNetworkId: fromToken.networkId,
          fromTokenAddress: fromToken.contractAddress,
          fromTokenAmount: '1',
          protocol: quoteProtocol,
          slippagePercentage: 0.5,
          toNetworkId: toToken.networkId,
          toTokenAddress: toToken.contractAddress,
          userAddress: '0xabc',
        };
        act(() => {
          result.current.quoteEventHandler({
            event: {
              data: JSON.stringify({
                eventId: `${protocol}-event`,
                totalQuoteCount: 1,
              }),
            } as ISwapQuoteEvent,
            type: 'message',
            accountId: evmAccount.id,
            params: eventParams,
            quoteRequestId: quoteRequestId ?? '',
            tokenPairs: {
              fromToken,
              toToken,
            },
          });
        });
        act(() => {
          result.current.quoteEventHandler({
            event: {
              data: JSON.stringify({
                data: [
                  {
                    eventId: `${protocol}-event`,
                    fromAmount: '1',
                    fromTokenInfo: fromToken,
                    info: {
                      provider: `${protocol}-provider`,
                      providerName: `${protocol} Provider`,
                    },
                    kind: ESwapQuoteKind.SELL,
                    protocol: quoteProtocol,
                    quoteId: `${protocol}-quote`,
                    toAmount: '2',
                    toTokenInfo: toToken,
                  },
                ],
              }),
            } as ISwapQuoteEvent,
            type: 'message',
            accountId: evmAccount.id,
            params: eventParams,
            quoteRequestId: quoteRequestId ?? '',
            tokenPairs: {
              fromToken,
              toToken,
            },
          });
        });
        expect(store.get(swapQuoteListAtom())).toHaveLength(1);
        expect(store.get(swapQuoteFetchingAtom())).toBe(false);
        if (supportsAutoRefresh) {
          expect(store.get(swapQuoteAutoRefreshTimerAtom())).toBeDefined();
        } else {
          expect(store.get(swapQuoteAutoRefreshTimerAtom())).toBeUndefined();
        }

        await act(async () => {
          await jest.advanceTimersByTimeAsync(swapRefreshInterval);
        });

        expect(store.get(swapQuoteIntervalCountAtom())).toBe(
          supportsAutoRefresh ? 1 : 0,
        );
        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(
          supportsAutoRefresh ? 2 : 1,
        );
        if (supportsAutoRefresh) {
          expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
            expect.objectContaining({
              fromToken,
              protocol,
              toToken,
            }),
          );
        }
      } finally {
        jest.clearAllTimers();
        jest.useRealTimers();
      }
    },
  );

  it('keeps automatic refresh timers isolated between Swap context stores', async () => {
    jest.useFakeTimers();
    try {
      const setupStore = (
        storeInstance: ReturnType<typeof createStore>,
        quoteRequestId: string,
      ) => {
        storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        storeInstance.set(swapSelectFromTokenAtom(), ethToken);
        storeInstance.set(swapSelectToTokenAtom(), bnbToken);
        storeInstance.set(swapFromTokenAmountAtom(), {
          value: '1',
          isInput: true,
        });
        storeInstance.set(swapQuoteFetchingAtom(), true);
        storeInstance.set(swapQuoteActionLockAtom(), {
          actionLock: true,
          fromToken: ethToken,
          fromTokenAmount: '1',
          kind: ESwapQuoteKind.SELL,
          quoteRequestId,
          toToken: bnbToken,
          toTokenAmount: '',
          type: ESwapTabSwitchType.SWAP,
        });
      };
      const first = createWrapperWithStore((storeInstance) =>
        setupStore(storeInstance, 'first-store-request'),
      );
      const second = createWrapperWithStore((storeInstance) =>
        setupStore(storeInstance, 'second-store-request'),
      );
      const firstHook = renderHook(() => useSwapActions().current, {
        wrapper: first.Wrapper,
      });
      const secondHook = renderHook(() => useSwapActions().current, {
        wrapper: second.Wrapper,
      });
      const params: IFetchQuotesParams = {
        autoSlippage: true,
        fromNetworkId: ethToken.networkId,
        fromTokenAddress: ethToken.contractAddress,
        fromTokenAmount: '1',
        protocol: EProtocolOfExchange.SWAP,
        slippagePercentage: 0.5,
        toNetworkId: bnbToken.networkId,
        toTokenAddress: bnbToken.contractAddress,
      };
      const publishQuote = (
        quoteRequestId: string,
        eventId: string,
        quoteEventHandler: ReturnType<
          typeof useSwapActions
        >['current']['quoteEventHandler'],
      ) => {
        quoteEventHandler({
          event: {
            data: JSON.stringify({
              data: [
                {
                  eventId,
                  fromAmount: '1',
                  fromTokenInfo: ethToken,
                  info: {
                    provider: 'store-provider',
                    providerName: 'Store Provider',
                  },
                  kind: ESwapQuoteKind.SELL,
                  protocol: EProtocolOfExchange.SWAP,
                  quoteId: `${eventId}-quote`,
                  toAmount: '2',
                  toTokenInfo: bnbToken,
                },
              ],
            }),
          } as ISwapQuoteEvent,
          type: 'message',
          params,
          quoteRequestId,
          tokenPairs: {
            fromToken: ethToken,
            toToken: bnbToken,
          },
        });
      };

      act(() => {
        publishQuote(
          'first-store-request',
          'first-store-event',
          firstHook.result.current.quoteEventHandler,
        );
        publishQuote(
          'second-store-request',
          'second-store-event',
          secondHook.result.current.quoteEventHandler,
        );
      });
      expect(first.store.get(swapQuoteAutoRefreshTimerAtom())).toBeDefined();
      expect(second.store.get(swapQuoteAutoRefreshTimerAtom())).toBeDefined();

      act(() => {
        secondHook.result.current.cleanQuoteInterval();
      });
      expect(first.store.get(swapQuoteAutoRefreshTimerAtom())).toBeDefined();
      expect(second.store.get(swapQuoteAutoRefreshTimerAtom())).toBeUndefined();

      await act(async () => {
        await jest.advanceTimersByTimeAsync(swapRefreshInterval);
      });
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
    } finally {
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  it('does not clear a newer quote timer when older settings resolve late', async () => {
    const settings = await settingsAtom.get();
    let resolveOlderSettings: ((value: typeof settings) => void) | undefined;
    jest.mocked(settingsAtom.get).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOlderSettings = resolve;
        }),
    );
    const { store, Wrapper } = createWrapperWithStore((currentStore) => {
      currentStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      currentStore.set(swapSelectToTokenAtom(), bnbToken);
      currentStore.set(swapFromTokenAmountAtom(), {
        value: '1',
        isInput: true,
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const startQuote = () =>
      result.current.quoteAction(
        { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
        '0xabc',
        evmAccount.id,
        undefined,
        undefined,
        ESwapQuoteKind.SELL,
      );
    await act(async () => {
      await startQuote();
    });
    await act(async () => {
      await startQuote();
    });
    const timer = setTimeout(() => {}, swapRefreshInterval);
    try {
      store.set(swapQuoteAutoRefreshTimerAtom(), timer);
      await act(async () => {
        resolveOlderSettings?.(settings);
        await Promise.resolve();
      });
      expect(store.get(swapQuoteAutoRefreshTimerAtom())).toBe(timer);
    } finally {
      clearTimeout(timer);
    }
  });

  it('does not let delayed work from a replaced quote session start events', async () => {
    let resolveFirstCloseApproving: (() => void) | undefined;
    mockCloseApproving
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveFirstCloseApproving = resolve;
          }),
      )
      .mockResolvedValueOnce(undefined);
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapSelectFromTokenAtom(), ethToken);
      storeInstance.set(swapSelectToTokenAtom(), bnbToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '1',
        isInput: true,
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.quoteAction(
        { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
        '0xabc',
        evmAccount.id,
        undefined,
        true,
        ESwapQuoteKind.SELL,
      );
    });
    await waitFor(() => expect(mockCloseApproving).toHaveBeenCalledTimes(1));
    expect(
      store.get(swapQuoteActionLockAtom()).streamStartedAt,
    ).toBeUndefined();
    const firstQuoteRequestId = store.get(
      swapQuoteActionLockAtom(),
    ).quoteRequestId;

    await act(async () => {
      await result.current.quoteAction(
        { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
        '0xabc',
        evmAccount.id,
        undefined,
        true,
        ESwapQuoteKind.SELL,
      );
    });
    await waitFor(() => expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1));
    const currentQuoteRequestId = store.get(
      swapQuoteActionLockAtom(),
    ).quoteRequestId;
    const streamStartedAt = store.get(
      swapQuoteActionLockAtom(),
    ).streamStartedAt;
    expect(streamStartedAt).toEqual(expect.any(Number));

    await act(async () => {
      resolveFirstCloseApproving?.();
      await Promise.resolve();
    });

    expect(currentQuoteRequestId).not.toBe(firstQuoteRequestId);
    expect(store.get(swapQuoteActionLockAtom()).streamStartedAt).toBe(
      streamStartedAt,
    );
    expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
    expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
      expect.objectContaining({
        quoteRequestId: currentQuoteRequestId,
      }),
    );
  });

  it('terminalizes the active quote session when manual refresh is required', async () => {
    const quoteRequestId = 'manual-refresh-request';
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapQuoteActionLockAtom(), {
        actionLock: true,
        quoteRequestId,
      });
      storeInstance.set(swapQuoteFetchingAtom(), true);
      storeInstance.set(swapQuoteEventCompletedAtom(), false);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    act(() => {
      result.current.requireManualQuoteRefresh();
    });

    expect(mockCancelFetchQuoteEvents).toHaveBeenCalledWith(quoteRequestId);
    expect(store.get(swapQuoteActionLockAtom()).actionLock).toBe(false);
    expect(store.get(swapQuoteFetchingAtom())).toBe(false);
    expect(store.get(swapQuoteEventCompletedAtom())).toBe(true);
    expect(store.get(swapShouldRefreshQuoteAtom())).toBe(true);
  });

  it('exposes manual refresh when a quote event session fails to start', async () => {
    mockFetchQuotesEvents.mockRejectedValueOnce(
      new Error('quote event failed to start'),
    );
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapSelectFromTokenAtom(), ethToken);
      storeInstance.set(swapSelectToTokenAtom(), bnbToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '1',
        isInput: true,
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.quoteAction(
        { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
        '0xabc',
        evmAccount.id,
        undefined,
        undefined,
        ESwapQuoteKind.SELL,
      );
    });

    await waitFor(() =>
      expect(store.get(swapShouldRefreshQuoteAtom())).toBe(true),
    );
    const quoteRequestId = store.get(swapQuoteActionLockAtom()).quoteRequestId;
    expect(mockCancelFetchQuoteEvents).toHaveBeenCalledWith(quoteRequestId);
    expect(store.get(swapQuoteActionLockAtom()).actionLock).toBe(false);
    expect(store.get(swapQuoteFetchingAtom())).toBe(false);
    expect(store.get(swapQuoteEventCompletedAtom())).toBe(true);
  });

  it('preserves the locked BUY kind when retrying an exact-buy quote', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
      storeInstance.set(swapSelectFromTokenAtom(), ethToken);
      storeInstance.set(swapSelectToTokenAtom(), bnbToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '5',
        isInput: false,
      });
      storeInstance.set(swapToTokenAmountAtom(), {
        value: '21',
        isInput: true,
      });
      storeInstance.set(swapQuoteActionLockAtom(), {
        actionLock: false,
        type: ESwapTabSwitchType.LIMIT,
        fromToken: ethToken,
        toToken: bnbToken,
        fromTokenAmount: '5',
        toTokenAmount: '21',
        kind: ESwapQuoteKind.BUY,
        quoteRequestId: 'failed-buy-request',
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.quoteAction(
        { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
        '0xabc',
        evmAccount.id,
        undefined,
        undefined,
        ESwapQuoteKind.SELL,
        true,
      );
    });

    await waitFor(() => expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1));
    expect(store.get(swapQuoteActionLockAtom())).toEqual(
      expect.objectContaining({ kind: ESwapQuoteKind.BUY }),
    );
    expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
      expect.objectContaining({
        fromTokenAmount: '5',
        kind: ESwapQuoteKind.BUY,
        toTokenAmount: '21',
      }),
    );
  });

  it('normalizes quote event results with the dispatch-time input amount', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), stockTokenA);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '1',
        isInput: true,
      });
      storeInstance.set(swapQuoteEventTotalCountAtom(), {
        eventId: 'event-1',
        count: 1,
      });
      storeInstance.set(swapQuoteActionLockAtom(), {
        actionLock: true,
        quoteRequestId: 'event-1-request',
      });
    });
    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;

        return {
          actions,
        };
      },
      {
        wrapper: Wrapper,
      },
    );

    const quoteEvent = {
      data: JSON.stringify({
        data: [
          {
            eventId: 'event-1',
            info: {
              provider: 'stock',
              providerName: 'Stock',
            },
            fromTokenInfo: usdcToken,
            toAmount: '10',
            toTokenInfo: stockTokenA,
            protocol: EProtocolOfExchange.STOCK,
          },
        ],
      }),
    } as ISwapQuoteEvent;
    const quoteParams: IFetchQuotesParams = {
      fromNetworkId: usdcToken.networkId,
      fromTokenAddress: usdcToken.contractAddress,
      fromTokenAmount: '1',
      protocol: EProtocolOfExchange.STOCK,
      slippagePercentage: 0.5,
      toNetworkId: stockTokenA.networkId,
      toTokenAddress: stockTokenA.contractAddress,
    };

    await act(async () => {
      result.current.actions.quoteEventHandler({
        event: quoteEvent,
        type: 'message',
        params: quoteParams,
        quoteRequestId: 'event-1-request',
        tokenPairs: {
          fromToken: usdcToken,
          toToken: stockTokenA,
        },
      });
    });

    expect(store.get(swapQuoteListAtom())[0]).toEqual(
      expect.objectContaining({
        fromAmount: '1',
      }),
    );
  });

  it.each([
    [
      'Stock with currency',
      ESwapTabSwitchType.STOCK,
      EProtocolOfExchange.STOCK,
      'usd',
    ],
    [
      'Stock without currency',
      ESwapTabSwitchType.STOCK,
      EProtocolOfExchange.STOCK,
      undefined,
    ],
    [
      'Swap with currency',
      ESwapTabSwitchType.SWAP,
      EProtocolOfExchange.SWAP,
      'usd',
    ],
  ])(
    'preserves quote currency semantics: %s',
    async (_name, swapType, protocol, quoteCurrency) => {
      const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
        storeInstance.set(swapTypeSwitchAtom(), swapType);
        storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
        storeInstance.set(swapSelectToTokenAtom(), stockTokenA);
        storeInstance.set(swapFromTokenAmountAtom(), {
          value: '1',
          isInput: true,
        });
        storeInstance.set(swapQuoteEventTotalCountAtom(), {
          eventId: 'currency-event',
          count: 3,
        });
        storeInstance.set(swapQuoteActionLockAtom(), {
          actionLock: true,
          quoteRequestId: 'currency-request',
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const quoteParams: IFetchQuotesParams = {
        fromNetworkId: usdcToken.networkId,
        fromTokenAddress: usdcToken.contractAddress,
        fromTokenAmount: '1',
        protocol,
        slippagePercentage: 0.5,
        toNetworkId: stockTokenA.networkId,
        toTokenAddress: stockTokenA.contractAddress,
      };
      const quote = (
        provider: string,
        from: Partial<ISwapToken>,
        to: Partial<ISwapToken>,
      ) => ({
        eventId: 'currency-event',
        info: { provider, providerName: provider },
        fromTokenInfo: { ...usdcToken, ...from },
        toTokenInfo: { ...stockTokenA, ...to },
        fromAmount: '1',
        toAmount: '10',
        protocol,
      });
      const quoteEvent = {
        data: JSON.stringify({
          data: [
            quote('request', { price: '0.98' }, { price: '100' }),
            quote(
              'explicit',
              { price: '0.99', currency: 'cny' },
              { price: '12', currency: 'eur' },
            ),
            quote('unpriced', {}, {}),
          ],
        }),
      } as ISwapQuoteEvent;

      await act(async () => {
        result.current.quoteEventHandler({
          event: quoteEvent,
          type: 'message',
          params: quoteParams,
          quoteCurrency,
          quoteRequestId: 'currency-request',
          tokenPairs: { fromToken: usdcToken, toToken: stockTokenA },
        });
      });
      const quoteList = store.get(swapQuoteListAtom());
      const requestQuote = quoteList.find(
        (item) => item.info.provider === 'request',
      );
      expect(requestQuote).toMatchObject({
        fromTokenInfo: { price: '0.98' },
        toTokenInfo: { price: '100' },
      });
      if (swapType === ESwapTabSwitchType.STOCK && quoteCurrency) {
        expect(requestQuote?.fromTokenInfo.currency).toBe('usd');
        expect(requestQuote?.toTokenInfo.currency).toBe('usd');
      } else {
        expect(requestQuote?.fromTokenInfo).not.toHaveProperty('currency');
        expect(requestQuote?.toTokenInfo).not.toHaveProperty('currency');
      }
      expect(
        quoteList.find((item) => item.info.provider === 'explicit'),
      ).toMatchObject({
        fromTokenInfo: { price: '0.99', currency: 'cny' },
        toTokenInfo: { price: '12', currency: 'eur' },
      });
      expect(
        quoteList.find((item) => item.info.provider === 'unpriced')
          ?.fromTokenInfo,
      ).not.toHaveProperty('currency');
      expect(
        quoteList.find((item) => item.info.provider === 'unpriced')
          ?.toTokenInfo,
      ).not.toHaveProperty('currency');
    },
  );

  it('accepts the current Swap quote before total and ignores stale request events', async () => {
    const staleQuote = {
      quoteId: 'stale-swap-quote',
      eventId: 'stale-swap-event',
      info: {
        provider: 'stale-provider',
        providerName: 'Stale Provider',
      },
      fromAmount: '2',
      fromTokenInfo: usdcToken,
      toAmount: '1',
      toTokenInfo: usdtToken,
      protocol: EProtocolOfExchange.SWAP,
      kind: ESwapQuoteKind.SELL,
    } as IFetchQuoteResult;
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), usdtToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '21',
        isInput: true,
      });
      storeInstance.set(swapQuoteListAtom(), [staleQuote]);
      storeInstance.set(swapQuoteEventTotalCountAtom(), { count: 0 });
      storeInstance.set(swapQuoteFetchingAtom(), true);
      storeInstance.set(swapQuoteActionLockAtom(), {
        actionLock: true,
        type: ESwapTabSwitchType.SWAP,
        fromToken: usdcToken,
        toToken: usdtToken,
        fromTokenAmount: '21',
        toTokenAmount: '',
        kind: ESwapQuoteKind.SELL,
        quoteRequestId: 'current-swap-request',
      });
    });
    const { result } = renderHook(
      () => ({ actions: useSwapActions().current }),
      { wrapper: Wrapper },
    );
    const staleParams: IFetchQuotesParams = {
      fromNetworkId: usdcToken.networkId,
      fromTokenAddress: usdcToken.contractAddress,
      fromTokenAmount: '21',
      protocol: EProtocolOfExchange.SWAP,
      slippagePercentage: 0.5,
      toNetworkId: usdtToken.networkId,
      toTokenAddress: usdtToken.contractAddress,
    };

    await act(async () => {
      result.current.actions.quoteEventHandler({
        event: {} as ISwapQuoteEvent,
        type: 'done',
        params: staleParams,
        quoteRequestId: 'stale-swap-request',
        tokenPairs: { fromToken: usdcToken, toToken: usdtToken },
      });
    });

    expect(store.get(swapQuoteEventCompletedAtom())).toBe(false);
    expect(store.get(swapQuoteFetchingAtom())).toBe(true);
    expect(store.get(swapQuoteActionLockAtom()).actionLock).toBe(true);
    expect(mockCancelFetchQuoteEvents).not.toHaveBeenCalled();

    const currentQuoteEvent = {
      data: JSON.stringify({
        data: [
          {
            quoteId: 'current-swap-quote',
            eventId: 'current-swap-event',
            info: {
              provider: 'current-provider',
              providerName: 'Current Provider',
            },
            fromAmount: '21',
            fromTokenInfo: usdcToken,
            toAmount: '10',
            toTokenInfo: usdtToken,
            protocol: EProtocolOfExchange.SWAP,
            kind: ESwapQuoteKind.SELL,
          },
        ],
      }),
    } as ISwapQuoteEvent;
    const currentParams: IFetchQuotesParams = staleParams;

    await act(async () => {
      result.current.actions.quoteEventHandler({
        event: currentQuoteEvent,
        type: 'message',
        params: currentParams,
        quoteRequestId: 'current-swap-request',
        tokenPairs: { fromToken: usdcToken, toToken: usdtToken },
      });
    });

    expect(store.get(swapQuoteEventTotalCountAtom())).toEqual({
      eventId: 'current-swap-event',
      count: 1,
      totalQuoteCountReceived: false,
    });
    expect(store.get(swapQuoteCurrentEventProviderKeysAtom())).toEqual([
      'current-provider-Current Provider',
    ]);
    expect(store.get(swapQuoteCurrentEventReceivedCountAtom())).toBe(1);
    expect(store.get(swapQuoteCurrentSelectAtom())).toEqual(
      expect.objectContaining({
        eventId: 'current-swap-event',
        fromAmount: '21',
        quoteId: 'current-swap-quote',
      }),
    );
    expect(store.get(swapQuoteFetchingAtom())).toBe(false);
    expect(store.get(swapQuoteEventCompletedAtom())).toBe(false);
  });

  it.each([
    {
      caseName: 'Limit rejects a Swap completion',
      currentSwapType: ESwapTabSwitchType.LIMIT,
      eventProtocol: EProtocolOfExchange.SWAP,
      fromToken: usdcToken,
      toToken: usdtToken,
      inputKind: ESwapQuoteKind.BUY,
      currentFromAmount: '5',
      currentToAmount: '21',
      requestFromAmount: '5',
      requestToAmount: '21',
      shouldAccept: false,
    },
    {
      caseName: 'Swap rejects a Limit completion',
      currentSwapType: ESwapTabSwitchType.SWAP,
      eventProtocol: EProtocolOfExchange.LIMIT,
      fromToken: usdcToken,
      toToken: usdtToken,
      inputKind: ESwapQuoteKind.SELL,
      currentFromAmount: '21',
      currentToAmount: '5',
      requestFromAmount: '21',
      requestToAmount: '5',
      shouldAccept: false,
    },
    {
      caseName: 'Bridge rejects a stale input completion',
      currentSwapType: ESwapTabSwitchType.BRIDGE,
      eventProtocol: EProtocolOfExchange.SWAP,
      fromToken: ethToken,
      toToken: bnbToken,
      inputKind: ESwapQuoteKind.SELL,
      currentFromAmount: '21',
      currentToAmount: '5',
      requestFromAmount: '2',
      requestToAmount: '5',
      shouldAccept: false,
    },
    {
      caseName: 'Limit accepts the current BUY input completion',
      currentSwapType: ESwapTabSwitchType.LIMIT,
      eventProtocol: EProtocolOfExchange.LIMIT,
      fromToken: usdcToken,
      toToken: usdtToken,
      inputKind: ESwapQuoteKind.BUY,
      currentFromAmount: '999',
      currentToAmount: '21',
      requestFromAmount: '5',
      requestToAmount: '21',
      shouldAccept: true,
    },
  ])(
    '$caseName',
    async ({
      currentSwapType,
      eventProtocol,
      fromToken,
      toToken,
      inputKind,
      currentFromAmount,
      currentToAmount,
      requestFromAmount,
      requestToAmount,
      shouldAccept,
    }) => {
      const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
        storeInstance.set(swapTypeSwitchAtom(), currentSwapType);
        storeInstance.set(swapSelectFromTokenAtom(), fromToken);
        storeInstance.set(swapSelectToTokenAtom(), toToken);
        storeInstance.set(swapFromTokenAmountAtom(), {
          value: currentFromAmount,
          isInput: inputKind === ESwapQuoteKind.SELL,
        });
        storeInstance.set(swapToTokenAmountAtom(), {
          value: currentToAmount,
          isInput: inputKind === ESwapQuoteKind.BUY,
        });
        storeInstance.set(swapQuoteEventCompletedAtom(), false);
        storeInstance.set(swapQuoteFetchingAtom(), true);
        storeInstance.set(swapQuoteActionLockAtom(), {
          actionLock: true,
          quoteRequestId: 'completion-request',
        });
      });
      const { result } = renderHook(
        () => ({ actions: useSwapActions().current }),
        { wrapper: Wrapper },
      );
      const params: IFetchQuotesParams = {
        fromNetworkId: fromToken.networkId,
        fromTokenAddress: fromToken.contractAddress,
        fromTokenAmount: requestFromAmount,
        protocol: eventProtocol,
        slippagePercentage: 0.5,
        toNetworkId: toToken.networkId,
        toTokenAddress: toToken.contractAddress,
        toTokenAmount: requestToAmount,
        kind: inputKind,
      };

      await act(async () => {
        result.current.actions.quoteEventHandler({
          event: {} as ISwapQuoteEvent,
          type: 'done',
          params,
          quoteRequestId: 'completion-request',
          tokenPairs: { fromToken, toToken },
        });
      });

      expect(store.get(swapQuoteEventCompletedAtom())).toBe(shouldAccept);
      expect(store.get(swapQuoteFetchingAtom())).toBe(!shouldAccept);
    },
  );

  it('accepts native Pro LIMIT events using the dispatched request tokens', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
      storeInstance.set(swapSelectFromTokenAtom(), ethToken);
      storeInstance.set(swapSelectToTokenAtom(), bnbToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '999',
        isInput: false,
      });
      storeInstance.set(swapToTokenAmountAtom(), {
        value: '999',
        isInput: false,
      });
      storeInstance.set(swapQuoteEventCompletedAtom(), false);
      storeInstance.set(swapQuoteFetchingAtom(), true);
      storeInstance.set(swapQuoteActionLockAtom(), {
        actionLock: true,
        quoteRequestId: 'pro-limit-request',
        type: ESwapTabSwitchType.LIMIT,
        fromToken: usdcToken,
        toToken: usdtToken,
        fromTokenAmount: '5',
        toTokenAmount: '21',
        kind: ESwapQuoteKind.BUY,
      });
    });
    const { result } = renderHook(
      () => ({ actions: useSwapActions().current }),
      { wrapper: Wrapper },
    );

    await act(async () => {
      result.current.actions.quoteEventHandler({
        event: {} as ISwapQuoteEvent,
        type: 'done',
        params: {
          fromNetworkId: usdcToken.networkId,
          fromTokenAddress: usdcToken.contractAddress,
          fromTokenAmount: '5',
          protocol: EProtocolOfExchange.LIMIT,
          slippagePercentage: 0.5,
          toNetworkId: usdtToken.networkId,
          toTokenAddress: usdtToken.contractAddress,
          toTokenAmount: '21',
          kind: ESwapQuoteKind.BUY,
        },
        quoteRequestId: 'pro-limit-request',
        tokenPairs: { fromToken: usdcToken, toToken: usdtToken },
      });
    });

    expect(store.get(swapQuoteEventCompletedAtom())).toBe(true);
    expect(store.get(swapQuoteFetchingAtom())).toBe(false);
  });

  it('accepts Stock quote event results before the total count event arrives', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), stockTokenA);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '21',
        isInput: true,
      });
      storeInstance.set(swapQuoteActionLockAtom(), {
        actionLock: true,
        quoteRequestId: 'early-stock-request',
      });
    });
    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;

        return {
          actions,
        };
      },
      {
        wrapper: Wrapper,
      },
    );
    const quoteEvent = {
      data: JSON.stringify({
        data: [
          {
            quoteId: 'early-stock-quote',
            eventId: 'early-stock-event',
            info: {
              provider: 'stock',
              providerName: 'Stock',
            },
            fromTokenInfo: usdcToken,
            toAmount: '0.0683',
            toTokenInfo: stockTokenA,
            protocol: EProtocolOfExchange.STOCK,
          },
        ],
      }),
    } as ISwapQuoteEvent;
    const quoteParams: IFetchQuotesParams = {
      fromNetworkId: usdcToken.networkId,
      fromTokenAddress: usdcToken.contractAddress,
      fromTokenAmount: '21',
      protocol: EProtocolOfExchange.STOCK,
      slippagePercentage: 0.5,
      toNetworkId: stockTokenA.networkId,
      toTokenAddress: stockTokenA.contractAddress,
      toTokenAmount: '',
    };

    await act(async () => {
      result.current.actions.quoteEventHandler({
        event: quoteEvent,
        type: 'message',
        params: quoteParams,
        quoteRequestId: 'early-stock-request',
        tokenPairs: {
          fromToken: usdcToken,
          toToken: stockTokenA,
        },
      });
    });

    expect(store.get(swapQuoteEventTotalCountAtom())).toEqual({
      eventId: 'early-stock-event',
      count: 1,
      totalQuoteCountReceived: false,
    });
    expect(store.get(swapQuoteCurrentEventReceivedCountAtom())).toBe(1);
    expect(store.get(swapQuoteListAtom())[0]).toEqual(
      expect.objectContaining({
        fromAmount: '21',
        quoteId: 'early-stock-quote',
      }),
    );
    expect(store.get(swapQuoteCurrentSelectAtom())?.quoteId).toBe(
      'early-stock-quote',
    );

    store.set(swapToTokenAmountAtom(), {
      value: '0.0683',
      isInput: false,
    });

    const totalCountEvent = {
      data: JSON.stringify({
        eventId: 'early-stock-event',
        totalQuoteCount: 3,
      }),
    } as ISwapQuoteEvent;
    await act(async () => {
      result.current.actions.quoteEventHandler({
        event: totalCountEvent,
        type: 'message',
        params: quoteParams,
        quoteRequestId: 'early-stock-request',
        tokenPairs: {
          fromToken: usdcToken,
          toToken: stockTokenA,
        },
      });
    });

    expect(store.get(swapQuoteEventTotalCountAtom())).toEqual({
      eventId: 'early-stock-event',
      count: 3,
      totalQuoteCountReceived: true,
    });
    expect(store.get(swapQuoteCurrentEventReceivedCountAtom())).toBe(1);
    expect(store.get(swapQuoteCurrentSelectAtom())?.quoteId).toBe(
      'early-stock-quote',
    );

    const secondProviderQuoteEvent = {
      data: JSON.stringify({
        data: [
          {
            quoteId: 'second-stock-quote',
            eventId: 'early-stock-event',
            info: {
              provider: 'stock-second',
              providerName: 'Stock Second',
            },
            fromTokenInfo: usdcToken,
            toAmount: '0.069',
            toTokenInfo: stockTokenA,
            protocol: EProtocolOfExchange.STOCK,
          },
        ],
      }),
    } as ISwapQuoteEvent;
    await act(async () => {
      result.current.actions.quoteEventHandler({
        event: secondProviderQuoteEvent,
        type: 'message',
        params: quoteParams,
        quoteRequestId: 'early-stock-request',
        tokenPairs: {
          fromToken: usdcToken,
          toToken: stockTokenA,
        },
      });
    });

    expect(store.get(swapQuoteListAtom())).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ quoteId: 'early-stock-quote' }),
        expect.objectContaining({ quoteId: 'second-stock-quote' }),
      ]),
    );
    expect(store.get(swapQuoteCurrentEventReceivedCountAtom())).toBe(2);
  });

  it('ignores stale Stock quote event results after the input amount changes', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), stockTokenA);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '21',
        isInput: true,
      });
      storeInstance.set(swapQuoteEventTotalCountAtom(), {
        eventId: 'stale-event',
        count: 1,
      });
      storeInstance.set(swapQuoteActionLockAtom(), {
        actionLock: true,
        quoteRequestId: 'stale-stock-result-request',
      });
    });
    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;

        return {
          actions,
        };
      },
      {
        wrapper: Wrapper,
      },
    );
    const quoteEvent = {
      data: JSON.stringify({
        data: [
          {
            eventId: 'stale-event',
            info: {
              provider: 'stock',
              providerName: 'Stock',
            },
            fromTokenInfo: usdcToken,
            toAmount: '1',
            toTokenInfo: stockTokenA,
            protocol: EProtocolOfExchange.STOCK,
          },
        ],
      }),
    } as ISwapQuoteEvent;
    const quoteParams: IFetchQuotesParams = {
      fromNetworkId: usdcToken.networkId,
      fromTokenAddress: usdcToken.contractAddress,
      fromTokenAmount: '2',
      protocol: EProtocolOfExchange.STOCK,
      slippagePercentage: 0.5,
      toNetworkId: stockTokenA.networkId,
      toTokenAddress: stockTokenA.contractAddress,
    };

    await act(async () => {
      result.current.actions.quoteEventHandler({
        event: quoteEvent,
        type: 'message',
        params: quoteParams,
        quoteRequestId: 'stale-stock-result-request',
        tokenPairs: {
          fromToken: usdcToken,
          toToken: stockTokenA,
        },
      });
    });

    expect(store.get(swapQuoteListAtom())).toEqual([]);
  });

  it('ignores stale Stock quote event errors after the input amount changes', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), stockTokenA);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '21',
        isInput: true,
      });
      storeInstance.set(swapQuoteActionLockAtom(), {
        actionLock: true,
        quoteRequestId: 'stale-stock-error-request',
      });
    });
    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;

        return {
          actions,
        };
      },
      {
        wrapper: Wrapper,
      },
    );
    const quoteEvent = {
      data: JSON.stringify({
        errorMessage: 'Min amount/request 10 USDC',
        eventId: 'stale-error-event',
      }),
    } as ISwapQuoteEvent;
    const quoteParams: IFetchQuotesParams = {
      fromNetworkId: usdcToken.networkId,
      fromTokenAddress: usdcToken.contractAddress,
      fromTokenAmount: '2',
      protocol: EProtocolOfExchange.STOCK,
      slippagePercentage: 0.5,
      toNetworkId: stockTokenA.networkId,
      toTokenAddress: stockTokenA.contractAddress,
    };

    await act(async () => {
      result.current.actions.quoteEventHandler({
        event: quoteEvent,
        type: 'message',
        params: quoteParams,
        quoteRequestId: 'stale-stock-error-request',
        tokenPairs: {
          fromToken: usdcToken,
          toToken: stockTokenA,
        },
      });
    });

    expect(store.get(swapAlertsAtom())).toEqual({
      quoteId: '',
      states: [],
    });
    expect(store.get(swapQuoteEventErrorAtom())).toBeUndefined();
  });

  it('keeps current Stock quote event errors out of generic red swap alerts', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), stockTokenA);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '21',
        isInput: true,
      });
      storeInstance.set(swapQuoteActionLockAtom(), {
        actionLock: true,
        quoteRequestId: 'current-stock-error-request',
      });
    });
    const { result } = renderHook(
      () => {
        const actions = useSwapActions().current;

        return {
          actions,
        };
      },
      {
        wrapper: Wrapper,
      },
    );
    const quoteEvent = {
      data: JSON.stringify({
        errorMessage: 'Market is closed',
        eventId: 'current-market-closed-event',
        isMarketOpen: false,
      }),
    } as ISwapQuoteEvent;
    const quoteParams: IFetchQuotesParams = {
      fromNetworkId: usdcToken.networkId,
      fromTokenAddress: usdcToken.contractAddress,
      fromTokenAmount: '21',
      protocol: EProtocolOfExchange.STOCK,
      slippagePercentage: 0.5,
      toNetworkId: stockTokenA.networkId,
      toTokenAddress: stockTokenA.contractAddress,
    };

    await act(async () => {
      result.current.actions.quoteEventHandler({
        event: quoteEvent,
        type: 'message',
        params: quoteParams,
        quoteRequestId: 'current-stock-error-request',
        tokenPairs: {
          fromToken: usdcToken,
          toToken: stockTokenA,
        },
      });
    });

    expect(store.get(swapQuoteEventErrorAtom())).toEqual(
      expect.objectContaining({
        message: 'Market is closed',
        fromToken: usdcToken,
        toToken: stockTokenA,
        fromTokenAmount: '21',
        isStock: true,
        isMarketOpen: false,
        eventId: 'current-market-closed-event',
      }),
    );
    expect(store.get(swapAlertsAtom())).toEqual({
      quoteId: '',
      states: [],
    });
    expect(mockCancelFetchQuoteEvents).toHaveBeenCalledWith(
      'current-stock-error-request',
    );
  });

  it('keeps a current Stock account-network alert when quote events fail', async () => {
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdcToken);
      storeInstance.set(swapSelectToTokenAtom(), stockTokenA);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: '21',
        isInput: true,
      });
      storeInstance.set(swapAlertsAtom(), {
        quoteId: '',
        states: [
          {
            message: 'Account does not support this network',
            alertLevel: ESwapAlertLevel.ERROR,
            isAccountNetworkUnsupported: true,
            accountNetworkUnsupportedContext: {
              accountId: activeAccountInfo.account?.id,
              walletId: externalWallet.id,
              networkId: usdcToken.networkId,
            },
          },
        ],
      });
      storeInstance.set(swapQuoteActionLockAtom(), {
        actionLock: true,
        quoteRequestId: 'current-stock-error-with-account-alert',
      });
    });
    const { result } = renderHook(
      () => ({ actions: useSwapActions().current }),
      { wrapper: Wrapper },
    );
    const quoteParams: IFetchQuotesParams = {
      fromNetworkId: usdcToken.networkId,
      fromTokenAddress: usdcToken.contractAddress,
      fromTokenAmount: '21',
      protocol: EProtocolOfExchange.STOCK,
      slippagePercentage: 0.5,
      toNetworkId: stockTokenA.networkId,
      toTokenAddress: stockTokenA.contractAddress,
    };

    await act(async () => {
      result.current.actions.quoteEventHandler({
        event: {
          data: JSON.stringify({
            errorMessage: 'Provider error',
            eventId: 'current-stock-error-with-account-alert-event',
            isStock: true,
          }),
        } as ISwapQuoteEvent,
        type: 'message',
        params: quoteParams,
        quoteRequestId: 'current-stock-error-with-account-alert',
        tokenPairs: {
          fromToken: usdcToken,
          toToken: stockTokenA,
        },
      });
    });

    expect(store.get(swapAlertsAtom()).states).toEqual([
      expect.objectContaining({
        isAccountNetworkUnsupported: true,
      }),
    ]);
  });

  it('does not emit or check unsupported-account alerts while addresses are resolving', async () => {
    mockCheckAccountNetworkNotSupported.mockResolvedValue(true);
    const resolvingAddressInfo = createExternalAddressInfo({
      address: undefined,
      isAddressInfoReady: false,
    });
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdtToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          resolvingAddressInfo,
          resolvingAddressInfo,
          { allowNoConnectWallet: true },
        );
      });
    });

    expect(mockCheckAccountNetworkNotSupported).not.toHaveBeenCalled();
    expect(store.get(swapAlertsAtom())).toEqual({
      quoteId: '',
      states: [],
    });
  });

  it('creates a missing recipient address with the resolved target identity', async () => {
    const hdWallet: IDBWallet = {
      id: 'hd-1',
      name: 'HD Wallet 1',
      type: WALLET_TYPE_HD,
      backuped: true,
      accounts: [],
      nextIds: {},
      walletNo: 1,
    };
    const ethActiveAccountInfo: IAccountSelectorActiveAccountInfo = {
      ...activeAccountInfo,
      deriveType: 'default',
      wallet: hdWallet,
      indexedAccount: {
        id: 'hd-1--0',
        name: 'Account 1',
        walletId: hdWallet.id,
        index: 0,
        idHash: 'indexed-account-hash',
      },
      network: { id: ethToken.networkId } as NonNullable<
        IAccountSelectorActiveAccountInfo['network']
      >,
    };
    const ethAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      deriveType: ethActiveAccountInfo.deriveType,
      accountInfo: ethActiveAccountInfo,
      activeAccount: ethActiveAccountInfo,
    };
    const missingLtcAddressInfo: ISwapAddressInfo = {
      ...ethAddressInfo,
      address: undefined,
      networkId: ltcToken.networkId,
      deriveType: 'BIP84',
    };
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapNetworks(), [evmSwapNetwork, ltcSwapNetwork]);
      storeInstance.set(swapSelectToTokenAtom(), ltcToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          ethAddressInfo,
          missingLtcAddressInfo,
        );
      });
    });

    expect(store.get(swapAlertsAtom()).states).toEqual([
      expect.objectContaining({
        action: expect.objectContaining({
          directionType: ESwapDirectionType.TO,
          actionData: expect.objectContaining({
            account: expect.objectContaining({
              networkId: ltcToken.networkId,
              deriveType: 'BIP84',
            }),
          }),
        }),
      }),
    ]);
  });

  it('does not offer to create the recipient address the user enters by hand', async () => {
    const hdWallet: IDBWallet = {
      id: 'hd-1',
      name: 'HD Wallet 1',
      type: WALLET_TYPE_HD,
      backuped: true,
      accounts: [],
      nextIds: {},
      walletNo: 1,
    };
    const ethActiveAccountInfo: IAccountSelectorActiveAccountInfo = {
      ...activeAccountInfo,
      deriveType: 'default',
      wallet: hdWallet,
      indexedAccount: {
        id: 'hd-1--0',
        name: 'Account 1',
        walletId: hdWallet.id,
        index: 0,
        idHash: 'indexed-account-hash',
      },
      network: { id: ethToken.networkId } as NonNullable<
        IAccountSelectorActiveAccountInfo['network']
      >,
    };
    const ethAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      deriveType: ethActiveAccountInfo.deriveType,
      accountInfo: ethActiveAccountInfo,
      activeAccount: ethActiveAccountInfo,
    };
    const missingLtcAddressInfo: ISwapAddressInfo = {
      ...ethAddressInfo,
      address: undefined,
      networkId: ltcToken.networkId,
      deriveType: 'BIP84',
      // "Send to another address" is on and no recipient is entered yet.
      usesCustomRecipient: true,
    };
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapNetworks(), [evmSwapNetwork, ltcSwapNetwork]);
      storeInstance.set(swapSelectToTokenAtom(), ltcToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          ethAddressInfo,
          missingLtcAddressInfo,
        );
      });
    });

    expect(store.get(swapAlertsAtom()).states).toEqual([]);
  });

  it('does not report an unsupported source account when only the cross-chain recipient is missing', async () => {
    const importedWallet: IDBWallet = {
      id: WALLET_TYPE_IMPORTED,
      name: 'Imported',
      type: WALLET_TYPE_IMPORTED,
      backuped: true,
      accounts: [],
      nextIds: {},
      walletNo: WALLET_NO_IMPORTED,
    };
    const importedAccountInfo: IAccountSelectorActiveAccountInfo = {
      ...activeAccountInfo,
      wallet: importedWallet,
      network: { id: bnbToken.networkId } as NonNullable<
        IAccountSelectorActiveAccountInfo['network']
      >,
    };
    const importedFromAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      networkId: bnbToken.networkId,
      accountInfo: importedAccountInfo,
      activeAccount: importedAccountInfo,
    };
    const missingRecipientAddressInfo: ISwapAddressInfo = {
      ...importedFromAddressInfo,
      address: undefined,
      networkId: trxToken.networkId,
    };
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), trxToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    mockCheckAccountNetworkNotSupported.mockResolvedValue(true);

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          importedFromAddressInfo,
          missingRecipientAddressInfo,
        );
      });
    });

    expect(mockCheckAccountNetworkNotSupported).not.toHaveBeenCalled();
    expect(store.get(swapAlertsAtom()).states).toEqual([]);
  });

  it('reports an unsupported target account when the provider cannot accept a recipient', async () => {
    const externalAccountInfo: IAccountSelectorActiveAccountInfo = {
      ...activeAccountInfo,
      wallet: externalWallet,
      network: { id: bnbToken.networkId } as NonNullable<
        IAccountSelectorActiveAccountInfo['network']
      >,
    };
    const externalFromAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      networkId: bnbToken.networkId,
      accountInfo: externalAccountInfo,
      activeAccount: externalAccountInfo,
    };
    const externalToAccountInfo: IAccountSelectorActiveAccountInfo = {
      ...externalAccountInfo,
      account: undefined,
      network: { id: trxToken.networkId } as NonNullable<
        IAccountSelectorActiveAccountInfo['network']
      >,
    };
    const missingRecipientAddressInfo: ISwapAddressInfo = {
      ...externalFromAddressInfo,
      address: undefined,
      networkId: trxToken.networkId,
      accountInfo: externalToAccountInfo,
      activeAccount: externalToAccountInfo,
    };
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapNetworks(), [evmSwapNetwork, trxSwapNetwork]);
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), trxToken);
      storeInstance.set(swapQuoteListAtom(), [
        buildRecipientUnsupportedQuote({
          fromToken: bnbToken,
          toToken: trxToken,
        }),
      ]);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    mockCheckAccountNetworkNotSupported.mockResolvedValue(true);

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          externalFromAddressInfo,
          missingRecipientAddressInfo,
        );
      });
    });

    expect(mockCheckAccountNetworkNotSupported).toHaveBeenCalledWith({
      accountId: undefined,
      activeNetworkId: trxToken.networkId,
      walletId: externalWallet.id,
    });
    expect(store.get(swapAlertsAtom()).states).toEqual([
      expect.objectContaining({
        alertLevel: ESwapAlertLevel.ERROR,
      }),
    ]);
    expect(store.get(swapAlertsAtom()).states[0]?.action).toBeUndefined();
  });

  it('ignores a stale target-network check after the token pair changes', async () => {
    const externalAccountInfo: IAccountSelectorActiveAccountInfo = {
      ...activeAccountInfo,
      wallet: externalWallet,
      network: { id: bnbToken.networkId } as NonNullable<
        IAccountSelectorActiveAccountInfo['network']
      >,
    };
    const externalFromAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      networkId: bnbToken.networkId,
      accountInfo: externalAccountInfo,
      activeAccount: externalAccountInfo,
    };
    const externalToAccountInfo: IAccountSelectorActiveAccountInfo = {
      ...externalAccountInfo,
      account: undefined,
      network: { id: trxToken.networkId } as NonNullable<
        IAccountSelectorActiveAccountInfo['network']
      >,
    };
    const missingRecipientAddressInfo: ISwapAddressInfo = {
      ...externalFromAddressInfo,
      address: undefined,
      networkId: trxToken.networkId,
      accountInfo: externalToAccountInfo,
      activeAccount: externalToAccountInfo,
    };
    const targetNetworkCheck = createDeferred<boolean>();
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapNetworks(), [evmSwapNetwork, trxSwapNetwork]);
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), trxToken);
      storeInstance.set(swapQuoteListAtom(), [
        buildRecipientUnsupportedQuote({
          fromToken: bnbToken,
          toToken: trxToken,
        }),
      ]);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    mockCheckAccountNetworkNotSupported.mockReturnValueOnce(
      targetNetworkCheck.promise,
    );

    await withMutedConsoleError(async () => {
      const warningPromise = result.current.checkSwapWarning(
        externalFromAddressInfo,
        missingRecipientAddressInfo,
      );
      await waitFor(() => {
        expect(mockCheckAccountNetworkNotSupported).toHaveBeenCalledTimes(1);
      });

      store.set(swapSelectToTokenAtom(), ethToken);
      targetNetworkCheck.resolve(true);
      await act(async () => {
        await warningPromise;
      });
    });

    expect(store.get(swapAlertsAtom()).states).toEqual([]);
  });

  it('ignores a stale target-network check after the account context changes', async () => {
    const externalAccountInfo: IAccountSelectorActiveAccountInfo = {
      ...activeAccountInfo,
      wallet: externalWallet,
      network: { id: bnbToken.networkId } as NonNullable<
        IAccountSelectorActiveAccountInfo['network']
      >,
    };
    const externalFromAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      networkId: bnbToken.networkId,
      accountInfo: externalAccountInfo,
      activeAccount: externalAccountInfo,
    };
    const missingRecipientAddressInfo: ISwapAddressInfo = {
      ...externalFromAddressInfo,
      address: undefined,
      networkId: trxToken.networkId,
      accountInfo: {
        ...externalAccountInfo,
        account: undefined,
        network: { id: trxToken.networkId } as NonNullable<
          IAccountSelectorActiveAccountInfo['network']
        >,
      },
    };
    const targetNetworkCheck = createDeferred<boolean>();
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapNetworks(), [evmSwapNetwork, trxSwapNetwork]);
      storeInstance.set(swapSelectFromTokenAtom(), bnbToken);
      storeInstance.set(swapSelectToTokenAtom(), trxToken);
      storeInstance.set(swapQuoteListAtom(), [
        buildRecipientUnsupportedQuote({
          fromToken: bnbToken,
          toToken: trxToken,
        }),
      ]);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    mockCheckAccountNetworkNotSupported.mockReturnValueOnce(
      targetNetworkCheck.promise,
    );

    await withMutedConsoleError(async () => {
      const warningPromise = result.current.checkSwapWarning(
        externalFromAddressInfo,
        missingRecipientAddressInfo,
      );
      await waitFor(() => {
        expect(mockCheckAccountNetworkNotSupported).toHaveBeenCalledTimes(1);
      });

      act(() => {
        result.current.invalidateSwapWarningCheck();
      });
      targetNetworkCheck.resolve(true);
      await act(async () => {
        await warningPromise;
      });
    });

    expect(store.get(swapAlertsAtom()).states).toEqual([]);
  });

  it('does not offer address creation when hardware cannot use the target network', async () => {
    const hardwareWallet: IDBWallet = {
      id: 'hw-1',
      name: 'Hardware Wallet 1',
      type: WALLET_TYPE_HW,
      backuped: true,
      accounts: [],
      nextIds: {},
      walletNo: 1,
    };
    const btcAccount: INetworkAccount = {
      ...evmAccount,
      id: "hw-1--m/84'/0'/0'/0/0",
      impl: 'btc',
      address: 'bc1qtest',
      addressDetail: {
        ...evmAccount.addressDetail,
        networkId: btcToken.networkId,
        address: 'bc1qtest',
        baseAddress: 'bc1qtest',
        normalizedAddress: 'bc1qtest',
        displayAddress: 'bc1qtest',
      },
    };
    const hardwareAccountInfo: IAccountSelectorActiveAccountInfo = {
      ...activeAccountInfo,
      account: btcAccount,
      wallet: hardwareWallet,
      network: { id: btcToken.networkId } as NonNullable<
        IAccountSelectorActiveAccountInfo['network']
      >,
    };
    const hardwareFromAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      address: btcAccount.address,
      networkId: btcToken.networkId,
      accountInfo: hardwareAccountInfo,
      activeAccount: hardwareAccountInfo,
    };
    const hardwareToAddressInfo: ISwapAddressInfo = {
      ...hardwareFromAddressInfo,
      address: undefined,
      networkId: ethToken.networkId,
    };
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapNetworks(), [btcSwapNetwork, evmSwapNetwork]);
      storeInstance.set(swapSelectFromTokenAtom(), btcToken);
      storeInstance.set(swapSelectToTokenAtom(), ethToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    mockCheckAccountNetworkNotSupported.mockImplementation(
      async ({ activeNetworkId }) => activeNetworkId === ethToken.networkId,
    );

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          hardwareFromAddressInfo,
          hardwareToAddressInfo,
        );
      });
    });

    expect(mockCheckAccountNetworkNotSupported).toHaveBeenNthCalledWith(1, {
      accountId: btcAccount.id,
      activeNetworkId: btcToken.networkId,
      walletId: hardwareWallet.id,
    });
    expect(mockCheckAccountNetworkNotSupported).toHaveBeenNthCalledWith(2, {
      accountId: btcAccount.id,
      activeNetworkId: ethToken.networkId,
      walletId: hardwareWallet.id,
    });
    expect(store.get(swapAlertsAtom()).states).toEqual([
      expect.objectContaining({
        alertLevel: ESwapAlertLevel.ERROR,
      }),
    ]);
    expect(store.get(swapAlertsAtom()).states[0]?.action).toBeUndefined();
  });

  it('keeps the unsupported-account alert after address resolution completes', async () => {
    const unsupportedAddressInfo = createExternalAddressInfo({
      address: undefined,
      isAddressInfoReady: true,
    });
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdtToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          unsupportedAddressInfo,
          unsupportedAddressInfo,
          { allowNoConnectWallet: true },
        );
      });
    });

    expect(store.get(swapAlertsAtom()).states).toHaveLength(1);
  });

  it.each([
    { impl: 'sol', ready: true, stale: false, expected: true },
    { impl: 'evm', ready: true, stale: false, expected: false },
    { impl: 'sol', ready: false, stale: false, expected: false },
    { impl: 'sol', ready: true, stale: true, expected: false },
  ])(
    'checks a watching account against the source network: $impl, ready=$ready, stale=$stale',
    async ({ impl, ready, stale, expected }) => {
      const watchingAccount = {
        ...evmAccount,
        id: 'watching--501--test',
        impl,
      };
      const watchingAccountInfo: IAccountSelectorActiveAccountInfo = {
        ...activeAccountInfo,
        account: undefined,
        dbAccount: watchingAccount,
        wallet: {
          ...externalWallet,
          id: WALLET_TYPE_WATCHING,
          type: WALLET_TYPE_WATCHING,
        },
      };
      const watchingAddressInfo: ISwapAddressInfo = {
        ...fromAddressInfo,
        address: undefined,
        networkId: usdtToken.networkId,
        accountInfo: watchingAccountInfo,
        activeAccount: stale
          ? {
              ...watchingAccountInfo,
              account: { ...evmAccount, id: 'watching--other' },
            }
          : watchingAccountInfo,
        isAddressInfoReady: ready,
      };
      const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
        storeInstance.set(swapNetworks(), [evmSwapNetwork]);
        storeInstance.set(swapSelectFromTokenAtom(), usdtToken);
        storeInstance.set(swapSelectToTokenAtom(), ethToken);
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });

      await withMutedConsoleError(async () => {
        await act(async () => {
          await result.current.checkSwapWarning(
            watchingAddressInfo,
            watchingAddressInfo,
            { allowNoConnectWallet: false },
          );
        });
      });

      expect(
        store
          .get(swapAlertsAtom())
          .states.some((item) => Boolean(item.isAccountNetworkUnsupported)),
      ).toBe(expected);
      if (expected) {
        expect(store.get(swapAlertsAtom()).states).toContainEqual(
          expect.objectContaining({
            alertLevel: ESwapAlertLevel.ERROR,
            accountNetworkUnsupportedContext: {
              accountId: undefined,
              walletId: WALLET_TYPE_WATCHING,
              networkId: usdtToken.networkId,
              directionType: ESwapDirectionType.FROM,
            },
          }),
        );
      }
    },
  );

  it('keeps the unsupported-account alert with an identity-only source account', async () => {
    const identityOnlyAccountInfo = {
      ...activeAccountInfo,
      account: undefined,
      wallet: externalWallet,
    };
    const identityOnlyAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      address: undefined,
      networkId: usdtToken.networkId,
      accountInfo: identityOnlyAccountInfo,
      activeAccount: identityOnlyAccountInfo,
    };
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdtToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    mockCheckAccountNetworkNotSupported.mockResolvedValue(true);

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          identityOnlyAddressInfo,
          identityOnlyAddressInfo,
          { allowNoConnectWallet: false },
        );
      });
    });

    expect(mockCheckAccountNetworkNotSupported).toHaveBeenCalledWith({
      accountId: undefined,
      activeNetworkId: usdtToken.networkId,
      walletId: externalWallet.id,
    });
    expect(store.get(swapAlertsAtom()).states).toEqual([
      expect.objectContaining({
        isAccountNetworkUnsupported: true,
      }),
    ]);
  });

  it('retains the missing-target-account warning while waiting and removes stale contexts', async () => {
    const missingTargetAddressInfo: ISwapAddressInfo = {
      ...fromAddressInfo,
      address: undefined,
      networkId: usdtToken.networkId,
      accountInfo: {
        ...activeAccountInfo,
        account: undefined,
        wallet: externalWallet,
      },
      activeAccount: {
        ...activeAccountInfo,
        wallet: externalWallet,
      },
    };
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), usdtToken);
      storeInstance.set(swapSelectToTokenAtom(), appleStockToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    mockCheckAccountNetworkNotSupported.mockResolvedValue(true);

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          missingTargetAddressInfo,
          missingTargetAddressInfo,
          { allowNoConnectWallet: false },
        );
      });
    });

    expect(mockCheckAccountNetworkNotSupported).toHaveBeenCalledWith({
      accountId: undefined,
      activeNetworkId: usdtToken.networkId,
      walletId: externalWallet.id,
    });
    const generatedAlerts = store.get(swapAlertsAtom());
    expect(generatedAlerts.states).toEqual([
      expect.objectContaining({
        isAccountNetworkUnsupported: true,
        accountNetworkUnsupportedContext: {
          accountId: undefined,
          walletId: externalWallet.id,
          networkId: usdtToken.networkId,
          directionType: ESwapDirectionType.FROM,
        },
      }),
    ]);
    const currentWarning = generatedAlerts.states[0];
    store.set(swapAlertsAtom(), {
      ...generatedAlerts,
      states: [
        currentWarning,
        ...[
          { accountId: activeAccountInfo.account?.id },
          { walletId: 'previous-wallet' },
          { networkId: 'evm--1' },
          { directionType: ESwapDirectionType.TO },
        ].map((staleContext) => ({
          ...currentWarning,
          accountNetworkUnsupportedContext: {
            ...currentWarning.accountNetworkUnsupportedContext,
            ...staleContext,
          },
        })),
        { noConnectWallet: true },
      ],
    });
    store.set(swapQuoteFetchingAtom(), true);
    const serviceCallCount =
      mockCheckAccountNetworkNotSupported.mock.calls.length;

    await act(async () => {
      await result.current.checkSwapWarning(
        missingTargetAddressInfo,
        missingTargetAddressInfo,
        { allowNoConnectWallet: false },
      );
    });

    expect(store.get(swapAlertsAtom())).toEqual(generatedAlerts);
    expect(mockCheckAccountNetworkNotSupported).toHaveBeenCalledTimes(
      serviceCallCount,
    );
  });

  it('keeps the unsupported-account alert while Stock rebuilds the quote pair', async () => {
    const unsupportedAddressInfo = createExternalAddressInfo({
      address: undefined,
      isAddressInfoReady: true,
    });
    const staleQuote = buildRecipientUnsupportedQuote({
      fromToken: usdtToken,
      toToken: appleStockToken,
    });
    const staleQuoteId = staleQuote.quoteId ?? 'stale-quote';
    const staleFromAmount = staleQuote.fromAmount ?? '1';
    const staleToAmount = staleQuote.toAmount ?? '1';
    const { store, Wrapper } = createWrapperWithStore((storeInstance) => {
      storeInstance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      storeInstance.set(swapSelectFromTokenAtom(), appleStockToken);
      storeInstance.set(swapSelectToTokenAtom(), usdtToken);
      storeInstance.set(swapFromTokenAmountAtom(), {
        value: staleFromAmount,
        isInput: true,
      });
      storeInstance.set(swapToTokenAmountAtom(), {
        value: staleToAmount,
        isInput: false,
      });
      storeInstance.set(swapQuoteListAtom(), [staleQuote]);
      storeInstance.set(swapQuoteEventCompletedAtom(), true);
      storeInstance.set(swapAlertsAtom(), {
        states: [
          {
            message: 'Account does not support this network',
            alertLevel: ESwapAlertLevel.ERROR,
            isAccountNetworkUnsupported: true,
            accountNetworkUnsupportedContext: {
              accountId: unsupportedAddressInfo.accountInfo?.account?.id,
              walletId: unsupportedAddressInfo.accountInfo?.wallet?.id,
              networkId: appleStockToken.networkId,
            },
          },
          {
            message: 'Previous quote error',
            alertLevel: ESwapAlertLevel.ERROR,
          },
        ],
        quoteId: staleQuoteId,
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await withMutedConsoleError(async () => {
      await act(async () => {
        await result.current.checkSwapWarning(
          unsupportedAddressInfo,
          unsupportedAddressInfo,
          { allowNoConnectWallet: true },
        );
      });
    });

    expect(store.get(swapAlertsAtom()).states).toEqual([
      expect.objectContaining({
        isAccountNetworkUnsupported: true,
      }),
    ]);
  });

  it('does not keep noConnectWallet warning when native wallet readiness is not proven', async () => {
    const { store, Wrapper } = createWrapperWithStore();
    store.set(swapNetworks(), [evmSwapNetwork]);
    store.set(swapAlertsAtom(), {
      states: [{ message: 'keep me' }, { noConnectWallet: true }],
      quoteId: 'old-quote',
    });

    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.checkSwapWarning(fromAddressInfo, fromAddressInfo, {
        allowNoConnectWallet: false,
      });
    });

    expect(store.get(swapAlertsAtom()).states).toEqual([
      { message: 'keep me' },
    ]);
  });

  it('keeps noConnectWallet warning when the caller proves a real no-wallet state', async () => {
    const { store, Wrapper } = createWrapperWithStore();
    store.set(swapNetworks(), [evmSwapNetwork]);

    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.checkSwapWarning(fromAddressInfo, fromAddressInfo, {
        allowNoConnectWallet: true,
      });
    });

    expect(store.get(swapAlertsAtom()).states).toEqual([
      { noConnectWallet: true },
    ]);
  });

  it('shows noConnectWallet when a disconnected web wallet leaves stale wallet info', async () => {
    const { store, Wrapper } = createWrapperWithStore();
    store.set(swapNetworks(), [evmSwapNetwork]);
    const disconnectedAddressInfo: ISwapAddressInfo = {
      address: undefined,
      networkId: 'evm--1',
      accountInfo: {
        ...activeAccountInfo,
        account: undefined,
        wallet: externalWallet,
      },
      activeAccount: {
        ...activeAccountInfo,
        account: undefined,
        wallet: externalWallet,
      },
      isAddressInfoReady: true,
      isRecipientValidationReady: true,
      usesCustomRecipient: false,
      validationScopeKey: 'disconnected|evm--1',
    };

    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.checkSwapWarning(
        disconnectedAddressInfo,
        disconnectedAddressInfo,
        {
          allowNoConnectWallet: true,
        },
      );
    });

    expect(store.get(swapAlertsAtom()).states).toEqual([
      { noConnectWallet: true },
    ]);
  });

  it('updates position balances only for an initialized owner and keeps its cache coherent', async () => {
    const ownerA = 'account-a__evm--1__usd';
    const ownerB = 'account-b__evm--56__usd';
    const updatedAt = 123;
    const { store, Wrapper } = createWrapperWithStore();
    store.set(swapProPositionsRuntimeDataAtom(), {
      [ownerA]: {
        status: 'success',
        tokens: [{ ...ethToken, balanceParsed: '1' }],
        updatedAt,
      },
    });
    store.set(swapProPositionsCacheAtom(), {
      version: SWAP_PRO_POSITIONS_CACHE_VERSION,
      byOwner: {
        [ownerA]: {
          ownerKey: ownerA,
          networkIdsKey: 'evm--1',
          currencyId: 'usd',
          tokens: [{ ...ethToken, balanceParsed: '1' }],
          updatedAt,
        },
      },
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    act(() => {
      result.current.updateSwapProPositionTokenBalances({
        positionOwnerKey: ownerA,
        tokens: [{ ...ethToken, balanceParsed: '2' }],
      });
    });

    expect(
      store.get(swapProPositionsRuntimeDataAtom())[ownerA]?.tokens[0]
        ?.balanceParsed,
    ).toBe('2');
    expect(
      store.get(swapProPositionsCacheAtom()).byOwner[ownerA]?.tokens[0]
        ?.balanceParsed,
    ).toBe('2');
    expect(
      store.get(swapProPositionsCacheAtom()).byOwner[ownerA]?.updatedAt,
    ).toBe(updatedAt);

    act(() => {
      result.current.updateSwapProPositionTokenBalances({
        positionOwnerKey: ownerB,
        tokens: [{ ...ethToken, balanceParsed: '3' }],
      });
    });

    expect(
      store.get(swapProPositionsRuntimeDataAtom())[ownerB],
    ).toBeUndefined();
    expect(
      store.get(swapProPositionsCacheAtom()).byOwner[ownerA]?.tokens[0]
        ?.balanceParsed,
    ).toBe('2');
  });

  it('orders token balance requests and loading across hook instances in the same Swap store', () => {
    const { store, Wrapper } = createWrapperWithStore();
    const firstInstance = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const secondInstance = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    const firstRequestId =
      firstInstance.result.current.beginSwapProTokenBalanceRequest();
    const secondRequestId =
      secondInstance.result.current.beginSwapProTokenBalanceRequest();

    expect(store.get(swapProTokenBalanceLoadingAtom())).toBe(true);
    expect(
      firstInstance.result.current.isSwapProTokenBalanceRequestLatest(
        firstRequestId,
      ),
    ).toBe(false);
    expect(
      secondInstance.result.current.isSwapProTokenBalanceRequestLatest(
        secondRequestId,
      ),
    ).toBe(true);

    firstInstance.result.current.invalidateSwapProTokenBalanceRequest(
      firstRequestId,
    );
    firstInstance.result.current.finishSwapProTokenBalanceRequest(
      firstRequestId,
    );
    expect(store.get(swapProTokenBalanceLoadingAtom())).toBe(true);
    expect(
      secondInstance.result.current.isSwapProTokenBalanceRequestLatest(
        secondRequestId,
      ),
    ).toBe(true);

    secondInstance.result.current.finishSwapProTokenBalanceRequest(
      secondRequestId,
    );
    expect(store.get(swapProTokenBalanceLoadingAtom())).toBe(false);
    expect(
      secondInstance.result.current.isSwapProTokenBalanceRequestLatest(
        secondRequestId,
      ),
    ).toBe(true);

    secondInstance.result.current.invalidateSwapProTokenBalanceRequest(
      secondRequestId,
    );
    expect(
      secondInstance.result.current.isSwapProTokenBalanceRequestLatest(
        secondRequestId,
      ),
    ).toBe(false);
  });

  it('publishes each network position as soon as that network request succeeds', async () => {
    const ownerKey = 'indexed-account__evm--1,evm--56__usd';
    const cachedEthToken = {
      ...ethToken,
      balanceParsed: '1',
      fiatValue: '100',
    };
    const cachedBnbToken = {
      ...bnbToken,
      balanceParsed: '2',
      fiatValue: '50',
    };
    const updatedEthToken = {
      ...cachedEthToken,
      balanceParsed: '3',
      fiatValue: '300',
    };
    const updatedBnbToken = {
      ...cachedBnbToken,
      balanceParsed: '4',
      fiatValue: '200',
    };
    const ethRequest = createDeferred<ISwapToken[]>();
    const bnbRequest = createDeferred<ISwapToken[]>();
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [
        {
          apiAddress: '0xaccount',
          networkId: 'evm--1',
          accountId: 'eth-account',
        },
        {
          apiAddress: '0xaccount',
          networkId: 'evm--56',
          accountId: 'bnb-account',
        },
      ],
    });
    mockFetchSwapTokens.mockImplementation((params) => {
      const { networkId } = params as { networkId: string };
      return networkId === 'evm--1' ? ethRequest.promise : bnbRequest.promise;
    });
    const { store, Wrapper } = createWrapperWithStore();
    store.set(swapProPositionsCacheAtom(), {
      version: SWAP_PRO_POSITIONS_CACHE_VERSION,
      byOwner: {
        [ownerKey]: {
          ownerKey,
          networkIdsKey: 'evm--1,evm--56',
          currencyId: 'usd',
          tokens: [cachedEthToken, cachedBnbToken],
          updatedAt: Date.now(),
        },
      },
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    let loadPromise: Promise<void> | undefined;
    act(() => {
      loadPromise = result.current.swapProLoadSupportNetworksTokenList(
        [
          { networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' },
          { networkId: 'evm--56', name: 'BNB Smart Chain', symbol: 'BNB' },
        ],
        'indexed-account',
        undefined,
        'usd',
        { positionLoader: loadSwapProPositions },
      );
    });
    await waitFor(() => {
      expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2);
    });

    await act(async () => {
      ethRequest.resolve([updatedEthToken]);
      await Promise.resolve();
    });

    const partiallyLoadedTokens = store.get(swapProPositionsRuntimeDataAtom())[
      ownerKey
    ].tokens;
    expect(partiallyLoadedTokens.map((token) => token.balanceParsed)).toEqual([
      '3',
    ]);
    expect(
      store.get(swapProPositionsRuntimeDataAtom())[ownerKey].resolvedNetworkIds,
    ).toEqual(['evm--1']);
    expect(store.get(swapProPositionsRuntimeDataAtom())[ownerKey].status).toBe(
      'loading',
    );
    expect(
      store
        .get(swapProPositionsCacheAtom())
        .byOwner[ownerKey].tokens.find((token) => token.networkId === 'evm--1')
        ?.balanceParsed,
    ).toBe('1');
    expect(
      store
        .get(swapProPositionsCacheAtom())
        .byOwner[ownerKey].tokens.find((token) => token.networkId === 'evm--56')
        ?.balanceParsed,
    ).toBe('2');

    await act(async () => {
      bnbRequest.resolve([updatedBnbToken]);
      await loadPromise;
    });

    expect(
      store.get(swapProPositionsRuntimeDataAtom())[ownerKey],
    ).toMatchObject({
      status: 'success',
      tokens: [updatedEthToken, updatedBnbToken],
      resolvedNetworkIds: ['evm--1', 'evm--56'],
    });
    expect(
      store
        .get(swapProPositionsCacheAtom())
        .byOwner[ownerKey].tokens.find((token) => token.networkId === 'evm--1')
        ?.balanceParsed,
    ).toBe('3');
    expect(
      store
        .get(swapProPositionsCacheAtom())
        .byOwner[ownerKey].tokens.find((token) => token.networkId === 'evm--56')
        ?.balanceParsed,
    ).toBe('4');
  });

  it('keeps the last successful positions visible during a background refresh', async () => {
    const ownerKey = 'indexed-account__evm--1,evm--56__usd';
    const previousEthToken = {
      ...ethToken,
      balanceParsed: '1',
      fiatValue: '100',
    };
    const previousBnbToken = {
      ...bnbToken,
      balanceParsed: '2',
      fiatValue: '50',
    };
    const updatedEthToken = {
      ...previousEthToken,
      balanceParsed: '3',
      fiatValue: '300',
    };
    const updatedBnbToken = {
      ...previousBnbToken,
      balanceParsed: '4',
      fiatValue: '200',
    };
    const ethRequest = createDeferred<ISwapToken[]>();
    const bnbRequest = createDeferred<ISwapToken[]>();
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [
        {
          apiAddress: '0xaccount',
          networkId: 'evm--1',
          accountId: 'eth-account',
        },
        {
          apiAddress: '0xaccount',
          networkId: 'evm--56',
          accountId: 'bnb-account',
        },
      ],
    });
    mockFetchSwapTokens.mockImplementation((params) => {
      const { networkId } = params as { networkId: string };
      return networkId === 'evm--1' ? ethRequest.promise : bnbRequest.promise;
    });
    const { store, Wrapper } = createWrapperWithStore();
    store.set(swapProPositionsRuntimeDataAtom(), {
      [ownerKey]: {
        status: 'success',
        tokens: [previousEthToken, previousBnbToken],
        updatedAt: 0,
      },
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    let loadPromise: Promise<void> | undefined;
    act(() => {
      loadPromise = result.current.swapProLoadSupportNetworksTokenList(
        [
          { networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' },
          { networkId: 'evm--56', name: 'BNB Smart Chain', symbol: 'BNB' },
        ],
        'indexed-account',
        undefined,
        'usd',
        { positionLoader: loadSwapProPositions },
      );
    });
    await waitFor(() => {
      expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2);
    });

    expect(
      store.get(swapProPositionsRuntimeDataAtom())[ownerKey],
    ).toMatchObject({
      status: 'refreshing',
      tokens: [previousEthToken, previousBnbToken],
    });

    await act(async () => {
      ethRequest.resolve([updatedEthToken]);
      await Promise.resolve();
    });

    expect(
      store.get(swapProPositionsRuntimeDataAtom())[ownerKey],
    ).toMatchObject({
      status: 'refreshing',
      tokens: [updatedEthToken, previousBnbToken],
    });

    await act(async () => {
      bnbRequest.resolve([updatedBnbToken]);
      await loadPromise;
    });

    expect(
      store.get(swapProPositionsRuntimeDataAtom())[ownerKey],
    ).toMatchObject({
      status: 'success',
      tokens: [updatedEthToken, updatedBnbToken],
    });
  });

  it.each([
    { stockOnly: false, alternateAddress: false },
    { stockOnly: true, alternateAddress: false },
    { stockOnly: true, alternateAddress: true },
  ])(
    'reuses positions only while effective accounts match (Stock: $stockOnly, alternate: $alternateAddress)',
    async ({ stockOnly, alternateAddress }) => {
      const networks = [
        { networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' },
        { networkId: 'evm--56', name: 'BNB Chain', symbol: 'BNB' },
      ];
      const accounts = networks.map(({ networkId }) => ({
        networkId,
        accountId: networkId,
        apiAddress: 'same-owner-address',
      }));
      mockGetSupportSwapAllAccounts.mockResolvedValue({
        supportAccountsFetchFailed: false,
        swapSupportAccounts: accounts,
      });
      mockFetchSwapTokens.mockImplementation(async (params) => [
        {
          ...stockTokenA,
          networkId:
            (params as IFetchTokensParams).networkId ?? stockTokenA.networkId,
          accountAddress:
            (params as IFetchTokensParams).accountAddress ??
            'same-owner-address',
          balanceParsed: '2',
          fiatValue: '200',
        },
      ]);
      mockFetchMarketTokenListBatch.mockResolvedValue({
        list: [{ stock: { stockId: 'AAPL', subtitle: '', sourceLogoUri: '' } }],
      });
      const { store, Wrapper } = createWrapperWithStore();
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const load = (networkAccount: (typeof accounts)[number]) =>
        result.current.swapProLoadSupportNetworksTokenList(
          networks,
          'indexed-account',
          undefined,
          'usd',
          {
            positionLoader: loadSwapProPositions,
            stockOnly,
            accountScope: 'indexed-account',
            networkAccount,
          },
        );
      await act(async () =>
        load(
          alternateAddress
            ? {
                ...accounts[0],
                accountId: 'derived-account',
                apiAddress: 'derived-address',
              }
            : accounts[0],
        ),
      );
      const ownerKey = `indexed-account__evm--1,evm--56__usd${stockOnly ? '__stock' : ''}`;
      const warm = store.get(swapProPositionsRuntimeDataAtom())[ownerKey];
      expect(warm.tokens).toHaveLength(2);
      let next: Promise<void> | undefined;
      act(() => {
        next = load(accounts[1]);
      });
      if (alternateAddress) {
        expect(
          store.get(swapProPositionsRuntimeDataAtom())[ownerKey].tokens,
        ).toEqual([]);
      } else {
        expect(store.get(swapProPositionsRuntimeDataAtom())[ownerKey]).toBe(
          warm,
        );
      }
      await act(async () => next);
      expect(mockFetchSwapTokens).toHaveBeenCalledTimes(
        alternateAddress ? 4 : 2,
      );
      expect(mockGetSupportSwapAllAccounts).toHaveBeenCalledTimes(
        alternateAddress ? 2 : 1,
      );
      const finalTokens = store.get(swapProPositionsRuntimeDataAtom())[ownerKey]
        .tokens;
      expect(
        finalTokens.every(
          (token) => token.accountAddress === 'same-owner-address',
        ),
      ).toBe(true);
    },
  );

  it('invalidates a warm position scope and uses the precise selected network address', async () => {
    const ownerKey = 'indexed-account__evm--1__usd__stock';
    const token = {
      ...stockTokenA,
      networkId: 'evm--1',
      balanceParsed: '2',
      fiatValue: '200',
      accountAddress: 'address-b',
    };
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [
        {
          networkId: 'evm--1',
          accountId: 'default-account',
          apiAddress: 'address-a',
        },
      ],
    });
    mockFetchSwapTokens.mockResolvedValue([token]);
    mockFetchMarketTokenListBatch.mockResolvedValue({
      list: [{ stock: { stockId: 'AAPL', subtitle: '', sourceLogoUri: '' } }],
    });
    const { store, Wrapper } = createWrapperWithStore();
    store.set(swapProPositionsRuntimeDataAtom(), {
      [ownerKey]: {
        status: 'success',
        accountScope: 'same-owner',
        networkAccounts: {
          'evm--1': { accountId: 'default-account', apiAddress: 'address-a' },
        },
        tokens: [{ ...token, accountAddress: 'address-a' }],
        updatedAt: Date.now(),
      },
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    let loading: Promise<void> | undefined;
    act(() => {
      loading = result.current.swapProLoadSupportNetworksTokenList(
        [{ networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' }],
        'indexed-account',
        undefined,
        'usd',
        {
          positionLoader: loadSwapProPositions,
          stockOnly: true,
          accountScope: 'same-owner',
          networkAccount: {
            networkId: 'evm--1',
            accountId: 'ledger-live-account',
            apiAddress: 'address-b',
          },
        },
      );
    });
    expect(
      store.get(swapProPositionsRuntimeDataAtom())[ownerKey],
    ).toMatchObject({
      accountScope: 'same-owner',
      tokens: [],
      status: 'loading',
    });
    await act(async () => {
      await loading;
    });
    expect(mockFetchSwapTokens).toHaveBeenCalledWith(
      expect.objectContaining({
        accountAddress: 'address-b',
        accountId: 'ledger-live-account',
      }),
    );
    expect(
      store.get(swapProPositionsRuntimeDataAtom())[ownerKey],
    ).toMatchObject({
      accountScope: 'same-owner',
      status: 'success',
      tokens: [expect.objectContaining({ accountAddress: 'address-b' })],
    });
  });

  it('rejects a late response after the same indexed account changes its address scope', async () => {
    const ownerKey = 'indexed-account__evm--1__usd__stock';
    const old = createDeferred<ISwapToken[]>();
    const fresh = createDeferred<ISwapToken[]>();
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [
        {
          networkId: 'evm--1',
          accountId: 'default-account',
          apiAddress: 'address-a',
        },
      ],
    });
    mockFetchSwapTokens.mockImplementation((params) =>
      (params as IFetchTokensParams).accountAddress === 'address-b'
        ? fresh.promise
        : old.promise,
    );
    mockFetchMarketTokenListBatch.mockResolvedValue({
      list: [{ stock: { stockId: 'AAPL', subtitle: '', sourceLogoUri: '' } }],
    });
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const load = (address: string) =>
      result.current.swapProLoadSupportNetworksTokenList(
        [{ networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' }],
        'indexed-account',
        undefined,
        'usd',
        {
          positionLoader: loadSwapProPositions,
          stockOnly: true,
          accountScope: 'same-owner',
          networkAccount: {
            networkId: 'evm--1',
            accountId: address,
            apiAddress: address,
          },
        },
      );
    let first: Promise<void> | undefined;
    let second: Promise<void> | undefined;
    act(() => {
      first = load('address-a');
    });
    await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1));
    act(() => {
      second = load('address-b');
    });
    await waitFor(() => expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2));
    await act(async () => {
      fresh.resolve([
        {
          ...stockTokenA,
          networkId: 'evm--1',
          accountAddress: 'address-b',
          balanceParsed: '2',
        },
      ]);
      await second;
    });
    await act(async () => {
      old.resolve([
        {
          ...stockTokenA,
          networkId: 'evm--1',
          accountAddress: 'address-a',
          balanceParsed: '1',
        },
      ]);
      await first;
    });
    expect(
      store.get(swapProPositionsRuntimeDataAtom())[ownerKey],
    ).toMatchObject({
      accountScope: 'same-owner',
      tokens: [
        expect.objectContaining({
          accountAddress: 'address-b',
          balanceParsed: '2',
        }),
      ],
    });
  });

  describe('Stock and Swap position account isolation', () => {
    const networkList: ISwapNetwork[] = [
      {
        networkId: 'evm--56',
        name: 'BNB Chain',
        symbol: 'BNB',
        supportSingleSwap: true,
        supportStock: true,
      },
    ];
    const swapAddress = 'swap-default-address';
    const swapAccountId = 'swap-default-account';
    const stockAddress = 'stock-derived-address';
    const stockAccountId = 'stock-derived-account';
    const swapOwner = 'indexed-account__evm--56__usd';
    const stockOwner = 'indexed-account__evm--56__usd__stock';
    const stockPosition = {
      ...stockTokenA,
      accountAddress: stockAddress,
      balanceParsed: '9',
      fiatValue: '900',
    };
    const swapPosition = {
      ...stockTokenA,
      accountAddress: swapAddress,
      balanceParsed: '1',
      fiatValue: '100',
    };

    function setup({
      sameAccount = false,
      swap = true,
      stock = true,
    }: { sameAccount?: boolean; swap?: boolean; stock?: boolean } = {}) {
      platformEnv.isNative = true;
      mockGetSupportSwapAllAccounts.mockResolvedValue({
        supportAccountsFetchFailed: false,
        swapSupportAccounts: [
          {
            networkId: 'evm--56',
            accountId: swapAccountId,
            apiAddress: swapAddress,
          },
        ],
      });
      mockFetchSwapTokens.mockImplementation(async (params) =>
        (params as IFetchTokensParams).accountAddress === swapAddress
          ? [swapPosition]
          : [stockPosition],
      );
      mockFetchMarketTokenListBatch.mockResolvedValue({
        list: [{ stock: { stockId: 'AAPL', subtitle: '', sourceLogoUri: '' } }],
      });
      const [primary, ...additional] = buildSwapPositionPrefetchScopes({
        swapNetworksReady: true,
        proNetworksReady: false,
        swapNetworkList: swap ? networkList : [],
        stockNetworkList: stock ? networkList : [],
        proNetworkList: [],
      });
      const { store, Wrapper } = createWrapperWithStore();
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const load = (pendingAccountNetworkId?: string) =>
        result.current.swapProLoadSupportNetworksTokenList(
          primary.networkList.map((network) => ({
            networkId: network.networkId,
            name: network.name,
            symbol: network.name,
          })),
          'indexed-account',
          undefined,
          'usd',
          {
            positionLoader: loadSwapProPositions,
            stockOnly: primary.stockOnly,
            accountScope: 'active-stock-scope',
            pendingAccountNetworkId,
            networkAccount: {
              networkId: 'evm--56',
              accountId: sameAccount ? swapAccountId : stockAccountId,
              apiAddress: sameAccount ? swapAddress : stockAddress,
            },
            additionalSupportNetworkScopes: additional.map((scope) => ({
              stockOnly: scope.stockOnly,
              supportNetworks: scope.networkList.map((network) => ({
                networkId: network.networkId,
                name: network.name,
                symbol: network.name,
              })),
            })),
          },
        );
      return { store, load };
    }

    it.each([
      { pendingNetwork: 'evm--56', stockLoads: false },
      { pendingNetwork: 'btc--0', stockLoads: true },
    ])(
      'defers only Stock scopes containing unresolved $pendingNetwork accounts',
      async ({ pendingNetwork, stockLoads }) => {
        const { store, load } = setup();
        await act(async () => load(pendingNetwork));
        expect(
          store.get(swapProPositionsRuntimeDataAtom())[swapOwner].tokens,
        ).toEqual([swapPosition]);
        expect(
          Boolean(store.get(swapProPositionsRuntimeDataAtom())[stockOwner]),
        ).toBe(stockLoads);
        expect(mockFetchSwapTokens).toHaveBeenCalledTimes(stockLoads ? 2 : 1);
      },
    );

    it('keeps requests, runtime positions and cached balances assigned to each account', async () => {
      const { store, load } = setup();
      await act(async () => {
        await load();
      });
      expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2);
      for (const [accountAddress, accountId] of [
        [swapAddress, swapAccountId],
        [stockAddress, stockAccountId],
      ]) {
        expect(mockFetchSwapTokens).toHaveBeenCalledWith(
          expect.objectContaining({ accountAddress, accountId }),
        );
      }
      expect(
        store.get(swapProPositionsRuntimeDataAtom())[swapOwner],
      ).toMatchObject({
        status: 'success',
        tokens: [swapPosition],
      });
      expect(
        store.get(swapProPositionsRuntimeDataAtom())[stockOwner],
      ).toMatchObject({
        status: 'success',
        tokens: [stockPosition],
      });
      expect(
        store.get(swapProPositionsCacheAtom()).byOwner[swapOwner].tokens[0]
          .balanceParsed,
      ).toBe('1');
      expect(
        store.get(swapProPositionsCacheAtom()).byOwner[stockOwner].tokens[0]
          .balanceParsed,
      ).toBe('9');
    });

    it('keeps a Stock account-resolution error visible to the current owner', async () => {
      const { store, load } = setup({ swap: false });
      mockGetSupportSwapAllAccounts.mockResolvedValue({
        supportAccountsFetchFailed: true,
        swapSupportAccounts: [],
      });
      await act(async () => load());
      const entry = store.get(swapProPositionsRuntimeDataAtom())[stockOwner];
      expect(entry).toMatchObject({ status: 'error', tokens: [] });
      expect(
        isSwapProPositionsAccountMatch({
          entry,
          accountScope: 'active-stock-scope',
          networkAccount: {
            networkId: 'evm--56',
            accountId: stockAccountId,
            apiAddress: stockAddress,
          },
        }),
      ).toBe(true);
    });

    it('shares one request when both scopes resolve to the same account', async () => {
      const { store, load } = setup({ sameAccount: true });
      await act(async () => {
        await load();
      });
      expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1);
      expect(mockFetchMarketTokenListBatch).toHaveBeenCalledTimes(1);
      for (const owner of [swapOwner, stockOwner]) {
        expect(
          store.get(swapProPositionsRuntimeDataAtom())[owner],
        ).toMatchObject({
          status: 'success',
          tokens: [swapPosition],
        });
      }
    });

    it.each([
      { swap: true, stock: false, owner: swapOwner, position: swapPosition },
      { swap: false, stock: true, owner: stockOwner, position: stockPosition },
    ])(
      'preserves the account for a single scope $owner',
      async ({ swap, stock, owner, position }) => {
        const { store, load } = setup({ swap, stock });
        await act(async () => {
          await load();
        });
        expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1);
        expect(
          store.get(swapProPositionsRuntimeDataAtom())[owner],
        ).toMatchObject({
          status: 'success',
          tokens: [position],
        });
      },
    );

    it.each([
      {
        failedAddress: stockAddress,
        failedOwner: stockOwner,
        healthyOwner: swapOwner,
        healthyPosition: swapPosition,
      },
      {
        failedAddress: swapAddress,
        failedOwner: swapOwner,
        healthyOwner: stockOwner,
        healthyPosition: stockPosition,
      },
    ])(
      'isolates a failed request for $failedOwner',
      async ({ failedAddress, failedOwner, healthyOwner, healthyPosition }) => {
        const { store, load } = setup();
        mockFetchSwapTokens.mockImplementation(async (params) => {
          if ((params as IFetchTokensParams).accountAddress === failedAddress) {
            throw new OneKeyLocalError('Account token request failed');
          }
          return [healthyPosition];
        });
        await act(async () => {
          await load();
        });
        expect(
          store.get(swapProPositionsRuntimeDataAtom())[healthyOwner],
        ).toMatchObject({
          status: 'success',
          tokens: [healthyPosition],
        });
        expect(
          store.get(swapProPositionsRuntimeDataAtom())[failedOwner],
        ).toMatchObject({
          status: 'error',
          tokens: [],
        });
        expect(
          store.get(swapProPositionsCacheAtom()).byOwner[healthyOwner].tokens[0]
            .balanceParsed,
        ).toBe(healthyPosition.balanceParsed);
        expect(
          store.get(swapProPositionsCacheAtom()).byOwner[failedOwner],
        ).toBeUndefined();
      },
    );

    it('publishes Swap independently while the same network Stock account is pending', async () => {
      const { store, load } = setup();
      const pendingStock = createDeferred<ISwapToken[]>();
      mockFetchSwapTokens.mockImplementation(async (params) =>
        (params as IFetchTokensParams).accountAddress === stockAddress
          ? pendingStock.promise
          : [swapPosition],
      );
      let loading: Promise<void> | undefined;
      act(() => {
        loading = load();
      });
      try {
        await waitFor(() => {
          expect(
            store.get(swapProPositionsRuntimeDataAtom())[swapOwner].tokens,
          ).toEqual([swapPosition]);
        });
        expect(
          store.get(swapProPositionsRuntimeDataAtom())[stockOwner].tokens,
        ).toEqual([]);
      } finally {
        await act(async () => {
          pendingStock.resolve([stockPosition]);
          await loading;
        });
      }
      expect(
        store.get(swapProPositionsRuntimeDataAtom())[swapOwner].tokens,
      ).toEqual([swapPosition]);
      expect(
        store.get(swapProPositionsRuntimeDataAtom())[stockOwner].tokens,
      ).toEqual([expect.objectContaining(stockPosition)]);
    });
  });

  it('keeps tiny Stock holdings and removes non-stock tokens on forced refresh', async () => {
    const swapOwnerKey = 'indexed-account__evm--1,evm--56__usd';
    const stockOwnerKey = 'indexed-account__evm--56__usd__stock';
    const stockPositionToken = {
      ...stockTokenA,
      balanceParsed: '0.00000001',
      fiatValue: '0',
    };
    const stablePositionToken = {
      ...usdcToken,
      balanceParsed: '5',
      fiatValue: '5',
    };
    const zeroPositionToken = {
      ...stockTokenA,
      contractAddress: '0xzero',
      balanceParsed: '0',
      fiatValue: '10',
    };
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [
        {
          apiAddress: '0xaccount',
          networkId: 'evm--1',
          accountId: 'eth-account',
        },
        {
          apiAddress: '0xaccount',
          networkId: 'evm--56',
          accountId: 'bnb-account',
        },
      ],
    });
    mockFetchSwapTokens.mockImplementation(async (params) => {
      const { networkId } = params as { networkId: string };
      return networkId === 'evm--1'
        ? [ethToken]
        : [stockPositionToken, stablePositionToken, zeroPositionToken];
    });
    const stock = {} as NonNullable<ISwapToken['stock']>;
    mockFetchMarketTokenListBatch.mockResolvedValue({
      list: [{ stock }, {}],
    });
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapProLoadSupportNetworksTokenList(
        [
          { networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' },
          { networkId: 'evm--56', name: 'BNB Smart Chain', symbol: 'BNB' },
        ],
        'indexed-account',
        undefined,
        'usd',
        {
          positionLoader: loadSwapProPositions,
          additionalSupportNetworkScopes: [
            {
              stockOnly: true,
              supportNetworks: [
                {
                  networkId: 'evm--56',
                  name: 'BNB Smart Chain',
                  symbol: 'BNB',
                },
              ],
            },
          ],
        },
      );
    });

    expect(mockFetchSwapTokens).toHaveBeenCalledTimes(2);
    expect(mockFetchMarketTokenListBatch).toHaveBeenCalledTimes(1);
    expect(mockFetchMarketTokenListBatch).toHaveBeenCalledWith({
      requestLocale: 'en-US',
      tokenAddressList: [stockPositionToken, stablePositionToken].map(
        (token) => ({
          contractAddress: token.contractAddress,
          chainId: token.networkId,
          isNative: false,
        }),
      ),
    });
    expect(
      store.get(swapProPositionsRuntimeDataAtom())[swapOwnerKey],
    ).toMatchObject({
      status: 'success',
      tokens: expect.arrayContaining([
        ethToken,
        stockPositionToken,
        stablePositionToken,
      ]),
    });
    expect(
      store.get(swapProPositionsRuntimeDataAtom())[stockOwnerKey],
    ).toMatchObject({
      status: 'success',
      tokens: [{ ...stockPositionToken, isStock: true, stock }],
    });

    act(() => {
      result.current.updateSwapProPositionTokenBalances({
        positionOwnerKey: stockOwnerKey,
        tokens: [stablePositionToken],
      });
    });
    expect(
      store.get(swapProPositionsRuntimeDataAtom())[stockOwnerKey]?.tokens,
    ).toHaveLength(2);

    await act(async () => {
      await result.current.swapProLoadSupportNetworksTokenList(
        [{ networkId: 'evm--56', name: 'BNB Smart Chain', symbol: 'BNB' }],
        'indexed-account',
        undefined,
        'usd',
        {
          forceRefresh: true,
          positionLoader: loadSwapProPositions,
          stockOnly: true,
        },
      );
    });

    expect(
      store.get(swapProPositionsRuntimeDataAtom())[stockOwnerKey]?.tokens,
    ).toEqual([{ ...stockPositionToken, isStock: true, stock }]);
    expect(
      store
        .get(swapProPositionsCacheAtom())
        .byOwner[stockOwnerKey]?.tokens.map((token) => token.symbol),
    ).toEqual([stockPositionToken.symbol]);
  });

  it('keeps successful network positions when another network fails', async () => {
    const ownerKey = 'indexed-account__evm--1,evm--56__usd';
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [
        {
          apiAddress: '0xaccount',
          networkId: 'evm--1',
          accountId: 'eth-account',
        },
        {
          apiAddress: '0xaccount',
          networkId: 'evm--56',
          accountId: 'bnb-account',
        },
      ],
    });
    mockFetchSwapTokens.mockImplementation(async (params) => {
      const { networkId } = params as { networkId: string };
      if (networkId === 'evm--56') {
        throw new OneKeyLocalError('BNB request failed');
      }
      return [{ ...ethToken, fiatValue: '100' }];
    });
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    const load = (retryMode?: ESwapTabSwitchType) =>
      result.current.swapProLoadSupportNetworksTokenList(
        [
          { networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' },
          { networkId: 'evm--56', name: 'BNB Smart Chain', symbol: 'BNB' },
        ],
        'indexed-account',
        undefined,
        'usd',
        {
          positionLoader: loadSwapProPositions,
          forceRefresh: !!retryMode,
          retryMode,
        },
      );
    await act(async () => load());

    expect(
      store.get(swapProPositionsRuntimeDataAtom())[ownerKey],
    ).toMatchObject({
      status: 'error',
      failedNetworkIds: ['evm--56'],
      tokens: [{ ...ethToken, fiatValue: '100' }],
    });
    expect(
      store.get(swapProPositionsCacheAtom()).byOwner[ownerKey],
    ).toBeUndefined();

    const retry = createDeferred<ISwapToken[]>();
    mockFetchSwapTokens.mockImplementation(() => retry.promise);
    let pending: Promise<void> | undefined;
    act(() => {
      pending = load(ESwapTabSwitchType.LIMIT);
    });
    expect(
      store.get(swapProPositionsRuntimeDataAtom())[ownerKey],
    ).toMatchObject({
      status: 'refreshing',
      retryMode: ESwapTabSwitchType.LIMIT,
      tokens: [{ ...ethToken, fiatValue: '100' }],
    });
    await act(async () => {
      retry.resolve([]);
      await pending;
    });
    const settled = store.get(swapProPositionsRuntimeDataAtom())[ownerKey];
    expect(settled.status).toBe('success');
    expect(settled.retryMode).toBeUndefined();
  });

  it('keeps the full runtime list while bounding the persisted last-good snapshot', async () => {
    const ownerKey = 'indexed-account__evm--1__usd';
    const liveTokens = Array.from(
      { length: SWAP_PRO_POSITIONS_CACHE_MAX_TOKENS_PER_OWNER + 5 },
      (_, index): ISwapToken => ({
        networkId: 'evm--1',
        contractAddress: `0x${index.toString(16).padStart(40, '0')}`,
        symbol: `TOKEN-${index}`,
        decimals: 18,
        balanceParsed: `${index}`,
        fiatValue: `${index}`,
      }),
    );
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [
        {
          apiAddress: '0xaccount',
          networkId: 'evm--1',
          accountId: 'network-account',
        },
      ],
    });
    mockFetchSwapTokens.mockResolvedValue(liveTokens);
    const { store, Wrapper } = createWrapperWithStore();
    store.set(swapProPositionsCacheAtom(), {
      version: SWAP_PRO_POSITIONS_CACHE_VERSION,
      byOwner: {
        [ownerKey]: {
          ownerKey,
          networkIdsKey: 'evm--1',
          currencyId: 'usd',
          tokens: liveTokens.slice(
            0,
            SWAP_PRO_POSITIONS_CACHE_MAX_TOKENS_PER_OWNER,
          ),
          updatedAt: Date.now(),
        },
      },
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapProLoadSupportNetworksTokenList(
        [{ networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' }],
        'indexed-account',
        undefined,
        'usd',
        { positionLoader: loadSwapProPositions },
      );
    });

    expect(mockFetchSwapTokens).toHaveBeenCalledTimes(1);
    expect(
      store.get(swapProPositionsRuntimeDataAtom())[ownerKey].tokens,
    ).toHaveLength(SWAP_PRO_POSITIONS_CACHE_MAX_TOKENS_PER_OWNER + 5);
    expect(
      store.get(swapProPositionsCacheAtom()).byOwner[ownerKey].tokens,
    ).toHaveLength(SWAP_PRO_POSITIONS_CACHE_MAX_TOKENS_PER_OWNER);
  });

  it('does not publish a persisted positions snapshot when the live refresh fails', async () => {
    const ownerKey = 'indexed-account__evm--1__usd';
    mockGetSupportSwapAllAccounts.mockResolvedValue({
      supportAccountsFetchFailed: true,
      swapSupportAccounts: [],
    });
    const { store, Wrapper } = createWrapperWithStore();
    store.set(swapProPositionsCacheAtom(), {
      version: SWAP_PRO_POSITIONS_CACHE_VERSION,
      byOwner: {
        [ownerKey]: {
          ownerKey,
          networkIdsKey: 'evm--1',
          currencyId: 'usd',
          tokens: [ethToken],
          updatedAt: Date.now(),
        },
      },
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapProLoadSupportNetworksTokenList(
        [{ networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' }],
        'indexed-account',
        undefined,
        'usd',
        { positionLoader: loadSwapProPositions },
      );
    });

    expect(
      store.get(swapProPositionsRuntimeDataAtom())[ownerKey],
    ).toMatchObject({
      status: 'error',
      tokens: [],
    });
    expect(
      store.get(swapProPositionsCacheAtom()).byOwner[ownerKey].tokens,
    ).toEqual([ethToken]);
  });
});

describe('Swap tab prefill draft ownership', () => {
  const approvedProviderIntent = {
    type: 'manual-provider',
    info: { provider: 'approval-provider', providerName: 'Approval Provider' },
  } as const;

  it.each([
    {
      fromToken: usdcToken,
      toToken: usdtToken,
      fromBalance: '',
      toBalance: '',
    },
    {
      fromToken: ethToken,
      toToken: usdtToken,
      fromBalance: '1',
      toBalance: '',
    },
    {
      fromToken: usdtToken,
      toToken: usdcToken,
      fromBalance: '',
      toBalance: '2',
    },
  ])(
    'publishes only $fromToken.symbol → $toToken.symbol and keeps live data on unchanged sides',
    ({ fromToken, toToken, fromBalance, toBalance }) => {
      const liveEth = { ...ethToken, price: '3200', currency: 'usd' };
      const liveUsdc = { ...usdcToken, price: '1', networkLogoURI: 'bsc.png' };
      const { store, Wrapper } = createWrapperWithStore((s) => {
        s.set(swapSelectFromTokenAtom(), liveEth);
        s.set(swapSelectToTokenAtom(), liveUsdc);
        s.set(swapSelectedFromTokenBalanceAtom(), '1');
        s.set(swapSelectedToTokenBalanceAtom(), '2');
        s.set(swapQuoteListAtom(), [
          buildRecipientUnsupportedQuote({
            fromToken: ethToken,
            toToken: usdcToken,
          }),
        ]);
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const readPair = () => [
        store.get(swapSelectFromTokenAtom()),
        store.get(swapSelectToTokenAtom()),
      ];
      const changes: ReturnType<typeof readPair>[] = [];
      const record = () => changes.push(readPair());
      const stopFrom = store.sub(swapSelectFromTokenAtom(), record);
      const stopTo = store.sub(swapSelectToTokenAtom(), record);
      act(() => {
        result.current.applySwapTabPrefill({
          fromToken,
          toToken,
          tradeAgainFromHistory: true,
        });
      });
      stopFrom();
      stopTo();
      expect(changes.length).toBeGreaterThan(0);
      for (const pair of changes) {
        expect(pair).toEqual([
          fromToken === ethToken ? liveEth : fromToken,
          toToken === usdcToken ? liveUsdc : toToken,
        ]);
      }
      expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe(fromBalance);
      expect(store.get(swapSelectedToTokenBalanceAtom())).toBe(toBalance);
      expect(store.get(swapQuoteListAtom())).toEqual([]);
    },
  );

  it('advances on user input, token selection and a committed prefill', async () => {
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const initialRevision = store.get(swapTabPrefillEditRevisionAtom());
    const amount = { value: '1.25', isInput: true };
    await act(async () => {
      result.current.setSwapUserInputAmount(ESwapDirectionType.TO, amount);
      await result.current.selectFromToken(ethToken);
    });
    expect(store.get(swapToTokenAmountAtom())).toEqual(amount);
    expect(store.get(swapTabPrefillEditRevisionAtom())).toBe(
      initialRevision + 2,
    );

    act(() => {
      result.current.applySwapTabPrefill({
        fromToken: usdcToken,
        toToken: usdtToken,
      });
    });
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
    expect(store.get(swapToTokenAmountAtom()).value).toBe('');
    expect(store.get(swapTabPrefillEditRevisionAtom())).toBe(
      initialRevision + 3,
    );
  });

  it.each([ESwapDirectionType.FROM, ESwapDirectionType.TO])(
    'restores the approved %s input before sorting and never writes it again after a prefill',
    async (direction) => {
      const { store, Wrapper } = createWrapperWithStore();
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      let resolveSort: () => void = () => undefined;
      mockSetSwapNetworksSortRawData.mockReturnValueOnce(
        new Promise<void>((resolve) => {
          resolveSort = resolve;
        }),
      );
      act(() => {
        const editRevision = result.current.advanceSwapTabPrefillEditRevision();
        result.current.restoreApprovedSwapDraft({
          editRevision,
          providerIntent: approvedProviderIntent,
          fromToken: usdcToken,
          toToken: usdtToken,
          direction,
          amount: '7',
        });
      });

      expect(mockSetSwapNetworksSortRawData).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.any(Array) }),
      );
      expect(store.get(swapSelectFromTokenAtom())).toEqual(usdcToken);
      expect(store.get(swapSelectToTokenAtom())).toEqual(usdtToken);
      expect(store.get(swapManualSelectQuoteProvidersAtom())).toEqual(
        approvedProviderIntent,
      );
      expect(store.get(swapFromTokenAmountAtom()).value).toBe(
        direction === ESwapDirectionType.FROM ? '7' : '',
      );
      expect(store.get(swapToTokenAmountAtom()).value).toBe(
        direction === ESwapDirectionType.TO ? '7' : '',
      );

      act(() => {
        result.current.applySwapTabPrefill({
          fromToken: ethToken,
          toToken: usdcToken,
        });
      });
      await act(async () => resolveSort());

      expect(store.get(swapSelectFromTokenAtom())).toEqual(ethToken);
      expect(store.get(swapSelectToTokenAtom())).toEqual(usdcToken);
      expect(store.get(swapManualSelectQuoteProvidersAtom())).toBeUndefined();
      expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
      expect(store.get(swapToTokenAmountAtom()).value).toBe('');
    },
  );

  it('rejects an approval restore after another user edit claims the draft', () => {
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const userAmount = { value: '4', isInput: true };
    const currentProviderIntent = {
      type: 'manual-provider',
      info: { provider: 'current-provider', providerName: 'Current Provider' },
    } as const;
    act(() => {
      store.set(swapManualSelectQuoteProvidersAtom(), currentProviderIntent);
      const editRevision = result.current.advanceSwapTabPrefillEditRevision();
      result.current.setSwapUserInputAmount(
        ESwapDirectionType.FROM,
        userAmount,
      );
      result.current.restoreApprovedSwapDraft({
        editRevision,
        providerIntent: approvedProviderIntent,
        fromToken: usdcToken,
        toToken: usdtToken,
        direction: ESwapDirectionType.FROM,
        amount: '7',
      });
    });

    expect(store.get(swapSelectFromTokenAtom())).toEqual(ethToken);
    expect(store.get(swapFromTokenAmountAtom())).toEqual(userAmount);
    expect(store.get(swapManualSelectQuoteProvidersAtom())).toEqual(
      currentProviderIntent,
    );
  });

  it('rejects an approval restore after a newer prefill commits', () => {
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    act(() => {
      const editRevision = result.current.advanceSwapTabPrefillEditRevision();
      result.current.applySwapTabPrefill({
        fromToken: ethToken,
        toToken: usdcToken,
      });
      result.current.restoreApprovedSwapDraft({
        editRevision,
        providerIntent: approvedProviderIntent,
        fromToken: usdcToken,
        toToken: usdtToken,
        direction: ESwapDirectionType.FROM,
        amount: '7',
      });
    });

    expect(store.get(swapSelectFromTokenAtom())).toEqual(ethToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(usdcToken);
    expect(store.get(swapManualSelectQuoteProvidersAtom())).toBeUndefined();
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
  });
});

describe('Recent trades attribution', () => {
  function renderActions() {
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    return { store, actions: result.current };
  }

  it.each(['from', 'to'] as const)(
    'allows selecting a token with a balance multiplier as %s',
    async (side) => {
      const { store, actions } = renderActions();
      const token = { ...usdcToken, balanceMultiplier: '1.5' };

      await act(async () => {
        await (side === 'from'
          ? actions.selectFromToken(token)
          : actions.selectToToken(token));
      });

      expect(
        store.get(
          side === 'from' ? swapSelectFromTokenAtom() : swapSelectToTokenAtom(),
        ),
      ).toEqual(token);
    },
  );

  it('records the picked pair after applying it', async () => {
    const { store, actions } = renderActions();
    await act(async () => {
      await actions.selectRecentTokenPair({
        fromToken: usdcToken,
        toToken: usdtToken,
      });
    });
    expect(store.get(swapSelectFromTokenAtom())).toEqual(usdcToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(usdtToken);
    expect(store.get(swapRecentTokenPairSelectionAtom())).toEqual({
      fromToken: usdcToken,
      toToken: usdtToken,
    });
  });

  it.each([
    ['re-picking the same from token', 'from', usdcToken],
    ['picking another to token', 'to', bnbToken],
  ] as const)('ends the attribution on %s', async (_label, side, token) => {
    const { store, actions } = renderActions();
    await act(async () => {
      await actions.selectRecentTokenPair({
        fromToken: usdcToken,
        toToken: usdtToken,
      });
    });
    await act(async () => {
      await (side === 'from'
        ? actions.selectFromToken(token)
        : actions.selectToToken(token));
    });
    expect(store.get(swapRecentTokenPairSelectionAtom())).toBeUndefined();
  });

  it('clears only the pick an order was attributed to', async () => {
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(
      () => ({
        actions: useSwapActions().current,
        attribution: useSwapRecentTokenPairAttribution().current,
      }),
      { wrapper: Wrapper },
    );
    const { actions, attribution } = result.current;
    const pickedOrder = { fromToken: usdcToken, toToken: usdtToken };
    await act(async () => {
      await actions.selectRecentTokenPair(pickedOrder);
    });
    expect(
      attribution.getRecentTokenPairSelectionFor({
        fromToken: ethToken,
        toToken: uniToken,
      }),
    ).toBeUndefined();
    const olderPick = attribution.getRecentTokenPairSelectionFor(pickedOrder);
    expect(olderPick).toEqual(pickedOrder);

    await act(async () => {
      await actions.selectRecentTokenPair(pickedOrder);
    });
    act(() => {
      attribution.clearRecentTokenPairSelection(olderPick!);
    });
    expect(store.get(swapRecentTokenPairSelectionAtom())).toEqual(pickedOrder);

    const newerPick = attribution.getRecentTokenPairSelectionFor(pickedOrder);
    act(() => {
      attribution.clearRecentTokenPairSelection(newerPick!);
    });
    expect(store.get(swapRecentTokenPairSelectionAtom())).toBeUndefined();
  });

  it('ends the attribution when the pair is reversed', async () => {
    const { store, actions } = renderActions();
    await act(async () => {
      await actions.selectRecentTokenPair({
        fromToken: usdcToken,
        toToken: usdtToken,
      });
    });
    act(() => {
      actions.alternationToken();
    });
    expect(store.get(swapRecentTokenPairSelectionAtom())).toBeUndefined();
  });

  it('records a Stock pick unless a user pick superseded it', () => {
    const { store, actions } = renderActions();
    act(() => {
      store.set(swapSelectFromTokenAtom(), usdcToken);
      store.set(swapSelectToTokenAtom(), usdtToken);
    });

    let generation = 0;
    act(() => {
      generation = actions.beginStockRecentTokenPairPick();
      // An automatic sync landing meanwhile does not supersede the pick.
      store.set(swapStockExecutionTokenSyncIdAtom(), 99);
      actions.markRecentTokenPairSelection({ generation });
    });
    expect(store.get(swapRecentTokenPairSelectionAtom())).toEqual({
      fromToken: usdcToken,
      toToken: usdtToken,
    });

    act(() => {
      generation = actions.beginStockRecentTokenPairPick();
      actions.endRecentTokenPairAttribution();
      actions.markRecentTokenPairSelection({ generation });
    });
    expect(store.get(swapRecentTokenPairSelectionAtom())).toBeUndefined();
  });

  it('ends the attribution when switching tabs away and back', async () => {
    const { store, Wrapper } = createWrapperWithStore((instance) => {
      instance.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    });
    const { result } = renderHook(
      () => ({
        actions: useSwapActions().current,
        attribution: useSwapRecentTokenPairAttribution().current,
      }),
      { wrapper: Wrapper },
    );
    const pickedPair = { fromToken: usdcToken, toToken: usdtToken };
    await act(async () => {
      await result.current.actions.selectRecentTokenPair(pickedPair);
    });
    await act(async () => {
      await result.current.actions.swapTypeSwitchAction(
        ESwapTabSwitchType.LIMIT,
        'evm--56',
      );
    });
    await act(async () => {
      await result.current.actions.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        'evm--56',
      );
    });
    expect(store.get(swapRecentTokenPairSelectionAtom())).toBeUndefined();
    expect(
      result.current.attribution.getRecentTokenPairSelectionFor(pickedPair),
    ).toBeUndefined();
  });
  it('drops a pending Stock pick when the tab changes before it syncs', async () => {
    const { store, actions } = renderActions();
    act(() => {
      store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      store.set(swapSelectFromTokenAtom(), usdcToken);
      store.set(swapSelectToTokenAtom(), usdtToken);
    });
    let generation = 0;
    act(() => {
      generation = actions.beginStockRecentTokenPairPick();
    });
    await act(async () => {
      await actions.swapTypeSwitchAction(ESwapTabSwitchType.LIMIT, 'evm--56');
    });
    act(() => {
      actions.markRecentTokenPairSelection({ generation });
    });
    expect(store.get(swapRecentTokenPairSelectionAtom())).toBeUndefined();
  });
  it('ends the previous pick as soon as a new Stock pick starts', () => {
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(
      () => ({
        actions: useSwapActions().current,
        attribution: useSwapRecentTokenPairAttribution().current,
      }),
      { wrapper: Wrapper },
    );
    const pairA = { fromToken: usdcToken, toToken: usdtToken };
    act(() => {
      store.set(swapRecentTokenPairSelectionAtom(), pairA);
      result.current.actions.beginStockRecentTokenPairPick();
    });
    expect(
      result.current.attribution.getRecentTokenPairSelectionFor(pairA),
    ).toBeUndefined();
  });

  it('requests shared balances for merged Native Limit when Swap Pro is disabled', () => {
    platformEnv.isNative = true;
    swapProFeatureConfig.enabled = false;
    try {
      const { store, Wrapper } = createWrapperWithStore((currentStore) => {
        currentStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
        currentStore.set(swapSelectToTokenAtom(), usdcToken);
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      act(() => {
        result.current.requestSelectedTokenBalanceRefresh();
      });
      expect(store.get(swapSelectedTokenBalanceRefreshRequestedAtom())).toEqual(
        {
          from: true,
          to: true,
        },
      );
    } finally {
      platformEnv.isNative = false;
    }
  });
});

describe('TWAP tab transitions', () => {
  function renderTabActions(
    setup: Parameters<typeof createWrapperWithStore>[0],
  ) {
    const { store, Wrapper } = createWrapperWithStore(setup);
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    return { store, actions: result.current };
  }

  it.each([
    ['unsupported', usdcToken, usdtToken],
    ['cross-network', uniToken, usdtToken],
  ] as const)(
    'uses Limit defaults for a recalled %s pair',
    async (_, fromToken, toToken) => {
      const { store, actions } = renderTabActions((s) => {
        s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      });
      await act(async () => {
        await actions.swapTypeSwitchAction(
          ESwapTabSwitchType.LIMIT,
          ethToken.networkId,
          {
            recalledLimitPair: { fromToken, toToken },
          },
        );
      });
      expect(store.get(swapSelectFromTokenAtom())?.symbol).toBe('WETH');
      expect(store.get(swapSelectToTokenAtom())).toMatchObject({
        networkId: ethToken.networkId,
        symbol: 'USDC',
      });
    },
  );

  it('keeps an existing Limit amount draft ahead of a recalled pair', async () => {
    const { SWAP, STOCK, LIMIT } = ESwapTabSwitchType;
    const { store, actions } = renderTabActions((s) => {
      s.set(swapTypeSwitchAtom(), SWAP);
      s.set(swapSelectToTokenAtom(), uniToken);
    });
    await act(async () => {
      await actions.swapTypeSwitchAction(LIMIT, ethToken.networkId);
      store.set(swapFromTokenAmountAtom(), { value: '2', isInput: true });
      await actions.swapTypeSwitchAction(STOCK, ethToken.networkId);
      await actions.swapTypeSwitchAction(LIMIT, ethToken.networkId, {
        recalledLimitPair: {
          fromToken: uniToken,
          toToken: { ...usdtToken, networkId: ethToken.networkId },
        },
      });
    });
    expect(store.get(swapSelectFromTokenAtom())?.symbol).toBe('WETH');
    expect(store.get(swapSelectToTokenAtom())).toEqual(uniToken);
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('2');
  });

  it.each([ESwapTabSwitchType.STOCK, ESwapTabSwitchType.TWAP])(
    'recalls the selected Limit pair after %s even without an amount draft',
    async (via) => {
      const { SWAP, LIMIT } = ESwapTabSwitchType;
      const { store, actions } = renderTabActions((s) => {
        s.set(swapTypeSwitchAtom(), SWAP);
        s.set(swapSelectToTokenAtom(), uniToken);
      });
      const { swapTypeSwitchAction } = actions;
      await act(async () => {
        await swapTypeSwitchAction(LIMIT, ethToken.networkId);
        const fromToken = store.get(swapSelectFromTokenAtom());
        expect(fromToken?.symbol).toBe('WETH');
        expect(store.get(swapSelectToTokenAtom())).toEqual(uniToken);
        if (!fromToken) throw new OneKeyLocalError('Missing Limit input');
        await swapTypeSwitchAction(via, ethToken.networkId);
        expect(store.get(swapInputAmountDraftsAtom())[LIMIT]).toBeUndefined();
        if (via === ESwapTabSwitchType.TWAP) {
          store.set(swapSelectToTokenAtom(), {
            ...usdcToken,
            networkId: ethToken.networkId,
          });
        }
        await swapTypeSwitchAction(LIMIT, ethToken.networkId, {
          recalledLimitPair: { fromToken, toToken: uniToken },
        });
      });
      expect(store.get(swapSelectFromTokenAtom())?.symbol).toBe('WETH');
      expect(store.get(swapSelectToTokenAtom())).toEqual(uniToken);
      expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
      expect(store.get(swapToTokenAmountAtom()).value).toBe('');
    },
  );

  it.each([
    [ESwapTabSwitchType.TWAP, ESwapTabSwitchType.SWAP],
    [ESwapTabSwitchType.TWAP, ESwapTabSwitchType.STOCK],
    [ESwapTabSwitchType.LIMIT, ESwapTabSwitchType.SWAP],
  ])(
    'restores the reversed %s pair and only its input after visiting %s',
    async (tab, via) => {
      const usd = { ...usdcToken, networkId: ethToken.networkId };
      const { store, Wrapper } = createWrapperWithStore((s) => {
        s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        s.set(swapSelectToTokenAtom(), usd);
        s.set(swapFromTokenAmountAtom(), { value: '1.25', isInput: true });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      const switchTab = (type: ESwapTabSwitchType) =>
        result.current.swapTypeSwitchAction(type, ethToken.networkId);
      await act(async () => {
        await switchTab(tab);
        const weth = store.get(swapSelectFromTokenAtom());
        expect(weth?.symbol).toBe('WETH');
        store.set(swapSelectFromTokenAtom(), { ...usd, balanceParsed: '25' });
        store.set(swapSelectToTokenAtom(), weth);
        store.set(swapFromTokenAmountAtom(), { value: '2', isInput: true });
        store.set(swapToTokenAmountAtom(), {
          value: '0.001312',
          isInput: false,
        });
        await switchTab(via);
        expect(store.get(swapFromTokenAmountAtom()).value).toBe(
          via === ESwapTabSwitchType.SWAP ? '1.25' : '',
        );
        await switchTab(tab);
      });
      expect(store.get(swapSelectFromTokenAtom())).toMatchObject(usd);
      expect(
        store.get(swapSelectFromTokenAtom())?.balanceParsed,
      ).toBeUndefined();
      expect(store.get(swapSelectToTokenAtom())?.symbol).toBe('WETH');
      expect(store.get(swapFromTokenAmountAtom())).toEqual({
        value: '2',
        isInput: true,
      });
      expect(store.get(swapToTokenAmountAtom()).value).toBe('');
      expect(store.get(swapInputAmountDraftsAtom())[tab]).toBeUndefined();
    },
  );

  it('keeps distinct TWAP and Limit drafts when switching directly', async () => {
    const { store, Wrapper } = createWrapperWithStore();
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    const switchTab = (type: ESwapTabSwitchType) =>
      result.current.swapTypeSwitchAction(type, ethToken.networkId);
    await act(async () => {
      await switchTab(ESwapTabSwitchType.TWAP);
      store.set(swapFromTokenAmountAtom(), { value: '2', isInput: true });
      await switchTab(ESwapTabSwitchType.LIMIT);
      store.set(swapSelectToTokenAtom(), uniToken);
      store.set(swapToTokenAmountAtom(), { value: '3', isInput: true });
      await switchTab(ESwapTabSwitchType.TWAP);
      expect(store.get(swapFromTokenAmountAtom()).value).toBe('2');
      expect(store.get(swapToTokenAmountAtom()).value).toBe('');
      await switchTab(ESwapTabSwitchType.LIMIT);
    });
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
    expect(store.get(swapToTokenAmountAtom())).toEqual({
      value: '3',
      isInput: true,
    });
    expect(store.get(swapSelectToTokenAtom())).toMatchObject(uniToken);
  });

  it('drops a TWAP draft when its network no longer supports TWAP', async () => {
    const { store, Wrapper } = createWrapperWithStore((s) => {
      s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      s.set(swapSelectToTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.TWAP,
        ethToken.networkId,
      );
      store.set(swapSelectFromTokenAtom(), usdcToken);
      store.set(swapSelectToTokenAtom(), usdtToken);
      store.set(swapFromTokenAmountAtom(), { value: '2', isInput: true });
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        usdcToken.networkId,
      );
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.TWAP,
        ethToken.networkId,
      );
    });
    expect(store.get(swapSelectFromTokenAtom())?.networkId).toBe(
      ethToken.networkId,
    );
    expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
  });

  it.each([
    { balance: '0', viaStock: false },
    { balance: '0.02468', viaStock: false },
    { balance: '0.02468', viaStock: true },
  ])(
    'discards WETH balance $balance before ETH Max can read it (via Stock: $viaStock)',
    async ({ balance, viaStock }) => {
      const accountAddress = '0x1111111111111111111111111111111111111111';
      const toMeta = {
        ...buildSwapBalanceOwner({ token: uniToken, accountAddress }),
        unverified: false,
      };
      const { store, Wrapper } = createWrapperWithStore((s) => {
        // Keep ETH supported on Stock so its network filter cannot clear
        // the WETH balance before we exercise the return to Swap.
        s.set(swapNetworks(), (networks) =>
          networks.map((network) =>
            network.networkId === ethToken.networkId
              ? { ...network, supportStock: true }
              : network,
          ),
        );
        s.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        s.set(swapSelectToTokenAtom(), uniToken);
        s.set(swapSelectedFromTokenBalanceAtom(), '0.05447');
        s.set(swapSelectedToTokenBalanceAtom(), '12');
        s.set(swapSelectedTokenBalanceMetaAtom(), {
          from: {
            ...buildSwapBalanceOwner({ token: ethToken, accountAddress }),
            unverified: false,
          },
          to: toMeta,
        });
      });
      const { result } = renderHook(() => useSwapActions().current, {
        wrapper: Wrapper,
      });
      await act(async () => {
        await result.current.swapTypeSwitchAction(
          ESwapTabSwitchType.TWAP,
          ethToken.networkId,
        );
      });
      const token = store.get(swapSelectFromTokenAtom());
      expect(token?.symbol).toBe('WETH');
      expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('');
      expect(store.get(swapSelectedTokenBalanceMetaAtom()).from).toEqual(
        EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META,
      );
      expect(store.get(swapSelectedToTokenBalanceAtom())).toBe('12');
      await act(async () => {
        store.set(swapSelectedFromTokenBalanceAtom(), balance);
        store.set(swapSelectedTokenBalanceMetaAtom(), {
          from: {
            ...buildSwapBalanceOwner({ token, accountAddress }),
            unverified: false,
          },
          to: toMeta,
        });
        if (viaStock) {
          await result.current.swapTypeSwitchAction(ESwapTabSwitchType.STOCK);
          expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe(balance);
        }
        await result.current.swapTypeSwitchAction(
          ESwapTabSwitchType.SWAP,
          ethToken.networkId,
        );
      });
      expect(store.get(swapSelectFromTokenAtom())).toEqual(ethToken);
      expect(store.get(swapSelectedFromTokenBalanceAtom())).toBe('');
      expect(store.get(swapSelectedToTokenBalanceAtom())).toBe('12');
      expect(store.get(swapSelectedTokenBalanceMetaAtom())).toEqual({
        from: EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META,
        to: toMeta,
      });
    },
  );

  it('isolates TWAP from SSE quotes and restores the original network and amount on return', async () => {
    const { store, Wrapper } = createWrapperWithStore((currentStore) => {
      currentStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      currentStore.set(swapSelectFromTokenAtom(), bnbToken);
      currentStore.set(swapSelectToTokenAtom(), usdtToken);
      currentStore.set(swapFromTokenAmountAtom(), {
        value: '25',
        isInput: true,
      });
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.TWAP,
        'evm--56',
      );
    });

    expect(store.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.TWAP);
    expect(store.get(swapSelectFromTokenAtom())?.networkId).toBe('evm--1');
    expect(store.get(swapFromTokenAmountAtom())).toEqual({
      value: '',
      isInput: false,
    });

    await act(async () => {
      store.set(swapFromTokenAmountAtom(), { value: '1', isInput: true });
      await result.current.quoteAction(
        { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
        '0x1111111111111111111111111111111111111111',
        'account-1',
        undefined,
        undefined,
        ESwapQuoteKind.SELL,
      );
    });
    expect(mockFetchQuotesEvents).not.toHaveBeenCalled();

    await act(async () => {
      store.set(swapSelectedToTokenBalanceAtom(), '42');
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        'evm--1',
      );
    });
    expect(store.get(swapSelectFromTokenAtom())).toEqual(bnbToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(usdtToken);
    expect(store.get(swapSelectedToTokenBalanceAtom())).toBe('');
    expect(store.get(swapFromTokenAmountAtom())).toEqual({
      value: '25',
      isInput: true,
    });
  });

  it('populates default WETH/USDC pair when switching into TWAP with empty tokens or native ETH fromToken', async () => {
    const { store, Wrapper } = createWrapperWithStore((currentStore) => {
      currentStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      currentStore.set(swapSelectFromTokenAtom(), undefined);
      currentStore.set(swapSelectToTokenAtom(), undefined);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.TWAP,
        'evm--1',
      );
    });

    expect(store.get(swapSelectFromTokenAtom())).toEqual(
      expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'WETH',
        isNative: false,
      }),
    );
    expect(store.get(swapSelectToTokenAtom())).toEqual(
      expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'USDC',
      }),
    );

    act(() => {
      store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      store.set(swapSelectFromTokenAtom(), ethToken);
      store.set(swapSelectToTokenAtom(), uniToken);
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.TWAP,
        'evm--1',
      );
    });

    expect(store.get(swapSelectFromTokenAtom())).toEqual(
      expect.objectContaining({
        networkId: 'evm--1',
        symbol: 'WETH',
        isNative: false,
      }),
    );
    expect(store.get(swapSelectToTokenAtom())).toEqual(uniToken);

    await act(async () => {
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        ethToken.networkId,
      );
    });
    expect(store.get(swapSelectFromTokenAtom())).toEqual(ethToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(uniToken);
  });

  it.each([
    { first: ESwapTabSwitchType.TWAP, next: ESwapTabSwitchType.STOCK },
    { first: ESwapTabSwitchType.TWAP, next: ESwapTabSwitchType.LIMIT },
    { first: ESwapTabSwitchType.LIMIT, next: ESwapTabSwitchType.TWAP },
    { first: ESwapTabSwitchType.STOCK, next: ESwapTabSwitchType.TWAP },
  ])('keeps the market pair across $first → $next', async ({ first, next }) => {
    const { store, Wrapper } = createWrapperWithStore((currentStore) => {
      currentStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      currentStore.set(swapSelectFromTokenAtom(), ethToken);
      currentStore.set(swapSelectToTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });

    await act(async () => {
      await result.current.swapTypeSwitchAction(first, ethToken.networkId);
      await result.current.swapTypeSwitchAction(next, ethToken.networkId);
      await result.current.swapTypeSwitchAction(
        ESwapTabSwitchType.SWAP,
        ethToken.networkId,
      );
    });
    expect(store.get(swapSelectFromTokenAtom())).toEqual(ethToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(uniToken);
  });
});

describe('Market pair on a link without tokens', () => {
  const { SWAP, STOCK, TWAP, LIMIT } = ESwapTabSwitchType;
  const defaultPair = {
    fromToken: ethToken,
    toToken: { ...usdcToken, networkId: ethToken.networkId },
  };
  const chosenPair = { fromToken: ethToken, toToken: uniToken };

  function renderMarketForm(
    pair: { fromToken?: ISwapToken; toToken?: ISwapToken },
    networks?: ISwapNetwork[],
  ) {
    const { store, Wrapper } = createWrapperWithStore((currentStore) => {
      currentStore.set(swapTypeSwitchAtom(), SWAP);
      currentStore.set(swapSelectFromTokenAtom(), pair.fromToken);
      currentStore.set(swapSelectToTokenAtom(), pair.toToken);
      if (networks) {
        currentStore.set(swapNetworks(), networks);
      }
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    return {
      store,
      getPair: () => ({
        fromToken: store.get(swapSelectFromTokenAtom()),
        toToken: store.get(swapSelectToTokenAtom()),
      }),
      pressTab: (type: ESwapTabSwitchType) =>
        act(async () => {
          await result.current.swapTypeSwitchAction(type, ethToken.networkId, {
            initializeSwapDefaultsFromHome: true,
          });
        }),
      // The page a link opens leaves the previous tab first, then sets the
      // tokens it was given. The header switches to the linked tab once more.
      openMarketLink: (tokens?: {
        fromToken: ISwapToken;
        toToken: ISwapToken;
      }) =>
        act(async () => {
          await result.current.swapTypeSwitchAction(SWAP);
          if (tokens) {
            result.current.applySwapTabPrefill(tokens);
          }
          await result.current.swapTypeSwitchAction(SWAP);
        }),
    };
  }

  describe.each([
    { list: 'loaded', networks: undefined },
    { list: 'still loading or failed', networks: [] },
    { list: 'cached without capabilities', networks: [evmSwapNetwork] },
  ])('while the network list is $list', ({ networks }) => {
    it.each([
      { name: 'the default pair', pair: defaultPair, tabs: [LIMIT] },
      { name: 'a chosen pair', pair: chosenPair, tabs: [LIMIT] },
      { name: 'a chosen pair', pair: chosenPair, tabs: [STOCK] },
      {
        name: 'the default pair',
        pair: defaultPair,
        tabs: [STOCK, SWAP, TWAP, SWAP, LIMIT],
      },
      {
        name: 'a chosen pair',
        pair: chosenPair,
        tabs: [STOCK, SWAP, TWAP, SWAP, LIMIT],
      },
    ])('keeps $name after $tabs', async ({ pair, tabs }) => {
      const { getPair, openMarketLink, pressTab } = renderMarketForm(
        pair,
        networks,
      );
      for (const tab of tabs) {
        await pressTab(tab);
        if (tab === SWAP) {
          expect(getPair()).toEqual(pair);
        }
      }
      await openMarketLink();
      expect(getPair()).toEqual(pair);
    });

    it('puts the tokens given with the link before the saved pair', async () => {
      const givenPair = { fromToken: bnbToken, toToken: usdtToken };
      const { getPair, openMarketLink, pressTab } = renderMarketForm(
        chosenPair,
        networks,
      );
      await pressTab(LIMIT);
      await openMarketLink(givenPair);
      expect(getPair()).toEqual(givenPair);
    });

    it('does not bring back a pair that was emptied on Market', async () => {
      const { store, getPair, openMarketLink, pressTab } = renderMarketForm(
        chosenPair,
        networks,
      );
      await pressTab(LIMIT);
      await openMarketLink();
      act(() => {
        store.set(swapSelectFromTokenAtom(), undefined);
        store.set(swapSelectToTokenAtom(), undefined);
      });
      await pressTab(LIMIT);
      await openMarketLink();
      expect(getPair()).not.toMatchObject(chosenPair);
    });
  });

  it.each([LIMIT, STOCK])(
    'drops a pair the loaded list no longer supports on the way back from %s',
    async (tab) => {
      const { store, getPair, openMarketLink, pressTab } =
        renderMarketForm(chosenPair);
      await pressTab(tab);
      act(() => {
        store.set(swapNetworks(), (networks) =>
          networks.filter(({ networkId }) => networkId !== ethToken.networkId),
        );
      });
      await openMarketLink();
      expect(getPair()).not.toMatchObject(chosenPair);
    },
  );
});

describe('TWAP form tokens', () => {
  const daiToken: ISwapToken = {
    ...uniToken,
    contractAddress: '0xdai',
    symbol: 'DAI',
  };
  const setupTwap = () => {
    const { store, Wrapper } = createWrapperWithStore((currentStore) => {
      currentStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.TWAP);
      currentStore.set(swapSelectFromTokenAtom(), ethToken);
      currentStore.set(swapSelectToTokenAtom(), uniToken);
    });
    const { result } = renderHook(() => useSwapActions().current, {
      wrapper: Wrapper,
    });
    return { store, result };
  };

  it.each([
    { token: bnbToken, network: 'a network Swap lists without TWAP' },
    { token: btcToken, network: 'a network missing from the Swap list' },
  ])(
    'keeps the pair when asked to sell a token on $network',
    async ({ token }) => {
      const { store, result } = setupTwap();
      await act(async () => {
        await result.current.selectFromToken(token);
      });
      expect(store.get(swapSelectFromTokenAtom())).toEqual(ethToken);
      expect(store.get(swapSelectToTokenAtom())).toEqual(uniToken);
    },
  );

  it.each([
    { source: 'an empty list', networks: [] },
    { source: 'a cache without TWAP flags', networks: [evmSwapNetwork] },
    {
      source: 'a supported network',
      networks: [{ ...evmSwapNetwork, supportTwap: true }],
    },
  ])('accepts a sell token with $source', async ({ networks }) => {
    const { store, result } = setupTwap();
    await act(async () => {
      store.set(swapNetworks(), networks);
      await result.current.selectFromToken(daiToken);
    });
    expect(store.get(swapSelectFromTokenAtom())).toEqual(daiToken);
    expect(store.get(swapSelectToTokenAtom())).toEqual(uniToken);
  });
});
