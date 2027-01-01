/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { createStore } from 'jotai';
import { IntlProvider } from 'react-intl';

import type { IAccountSelectorSelectedAccount } from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityAccountSelector';
import {
  EJotaiContextStoreNames,
  settingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { writeContextAtomColdStartCacheValues } from '@onekeyhq/kit-bg/src/states/jotai/utils';
import { CONTEXT_ATOM_COLD_START_CACHE_KEYS } from '@onekeyhq/shared/src/consts/jotaiConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import { markSwapTabPrefillRetired } from '@onekeyhq/shared/src/utils/swapEntryUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { swapDefaultSetTokens } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  EProtocolOfExchange,
  ESwapDirectionType,
  ESwapQuoteKind,
  ESwapSlippageSegmentKey,
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type {
  ISwapInitParams,
  ISwapNetwork,
  ISwapQuoteEvent,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { getAccountSelectorActions } from '../../../states/jotai/contexts/accountSelector/actions';
import {
  accountSelectorContextDataAtom,
  selectedAccountsAtom,
} from '../../../states/jotai/contexts/accountSelector/atoms';
import { ESelectionUpdateOutcome } from '../../../states/jotai/contexts/accountSelector/outcomes';
import {
  getSwapTypeSwitchActionAtom,
  useSwapActions,
} from '../../../states/jotai/contexts/swap/actions';
import {
  ProviderJotaiContextSwap,
  swapDefaultConfigStatusAtom,
  swapFromTokenAmountAtom,
  swapInitialSelectedTokensSyncedAtom,
  swapMarketPairBlockedAtom,
  swapNetworkConfigStatusAtom,
  swapNetworks,
  swapQuoteActionLockAtom,
  swapQuoteCurrentSelectAtom,
  swapQuoteListAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapSelectedTokensColdStartContextAtom,
  swapTabPrefillEditRevisionAtom,
  swapToTokenAmountAtom,
  swapTypeSwitchAtom,
  useSwapMarketReviewGuard,
} from '../../../states/jotai/contexts/swap/atoms';
import { useMarketTradeActions } from '../../Market/components/tradeHook';
import { buildSwapDefaultSelectedTokensFromHomeAccount } from '../utils/swapColdStartTokenCacheUtils';
import {
  getHomeSelectedAccountInfoFromContextStore,
  getLatestHomeSelectedAccountInfo,
} from '../utils/swapHomeSelectedAccountUtils';
import {
  adoptSwapSharedPairBeforeLink,
  linkSwapStoreToSharedPair,
  resetSwapSharedPair,
} from '../utils/swapSharedPairUtils';

import { useSwapInit } from './useSwapGlobal';

type ISwapStore = ReturnType<typeof createStore>;
const mockReplace = jest.fn<void, [EModalSwapRoutes, ISwapInitParams]>();
const mockFetchQuotes = jest.fn<Promise<void>, [unknown]>();
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ replace: mockReplace }),
}));
jest.mock('../../Earn/earnUtils', () => ({
  useCanOpenEarnOffersPanel: () => false,
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('../../FiatCrypto/utils/openFiatCryptoOrHeadless', () => ({}));
const mockCompatibleNetworks = jest.fn<
  Promise<{ mainnetItems: { id: string }[]; testnetItems: { id: string }[] }>,
  [{ walletId?: string; accountId?: string; networkIds?: string[] }]
>();
const mockFetchNetworks = jest.fn<Promise<ISwapNetwork[]>, []>();
const mockGetNetworkCache = jest.fn<Promise<{ data: ISwapNetwork[] }>, []>();
const mockFetchSwapTokenDetails = jest.fn<
  Promise<ISwapToken[] | undefined>,
  [{ networkId: string; contractAddress: string }]
>();
const mockGetNativeTokenAddress = jest.fn<
  Promise<string>,
  [{ networkId: string }]
>();
const mockCheckRiskToken = jest.fn<Promise<boolean>, [ISwapToken]>();
type IHomeSyncUpdate = {
  eventUpdatedAt?: number | null;
  expectedPartialSelection?: Partial<IAccountSelectorSelectedAccount>;
  shouldCommit?: () => boolean;
  builder: (
    selection: IAccountSelectorSelectedAccount,
  ) => IAccountSelectorSelectedAccount;
};
const mockGetSelectedAccount = jest.fn<
  IAccountSelectorSelectedAccount | undefined,
  [{ num: number }]
>();
const mockUpdateSelectedAccount = jest.fn<
  Promise<{ outcome: string }> | undefined,
  [IHomeSyncUpdate]
>();
let mockStore: ISwapStore;
let mockIsFocused = true;
type INetworkChange = {
  num: number;
  networkId: string;
  reason?: string;
  shouldCommit?: () => boolean;
};
const mockUpdateSelectedAccountNetwork = jest.fn<void, [INetworkChange]>();
const mockSwapActions = {
  current: {
    applySwapTabPrefill: jest.fn(
      ({
        fromToken,
        toToken,
      }: {
        fromToken: ISwapToken;
        toToken: ISwapToken;
      }) => {
        mockStore.set(swapSelectFromTokenAtom(), fromToken);
        mockStore.set(swapSelectToTokenAtom(), toToken);
        mockStore.set(swapFromTokenAmountAtom(), { value: '', isInput: false });
        mockStore.set(swapToTokenAmountAtom(), { value: '', isInput: false });
      },
    ),
    syncNetworksSort: jest.fn(),
    needChangeToken: jest.fn(),
    selectToToken: jest.fn(),
    selectFromToken: jest.fn(),
    resetSwapTokenData: (direction: ESwapDirectionType) => {
      mockStore.set(
        direction === ESwapDirectionType.FROM
          ? swapSelectFromTokenAtom()
          : swapSelectToTokenAtom(),
        undefined,
      );
    },
    swapTypeSwitchAction: (type: ESwapTabSwitchType) => {
      mockStore.set(swapTypeSwitchAtom(), type);
    },
  },
};

jest.mock('@onekeyhq/components', () => ({
  useIsOverlayPage: () => false,
  useIsWebHorizontalLayout: () => false,
}));
jest.mock('../../../hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockIsFocused,
}));
jest.mock('../../../hooks/useListenTabFocusState', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => {
  const activeAccount = { ready: true };
  const selectedAccount = {};
  return {
    useActiveAccount: () => ({ activeAccount }),
    useSelectedAccount: () => ({ selectedAccount }),
  };
});
jest.mock('../../../states/jotai/contexts/accountSelector/actions', () => {
  const actions = {
    current: {
      getSelectedAccount: (options: { num: number }) =>
        mockGetSelectedAccount(options),
      updateSelectedAccountNetwork: (options: INetworkChange) =>
        mockUpdateSelectedAccountNetwork(options),
      updateSelectedAccount: (options: IHomeSyncUpdate) =>
        mockUpdateSelectedAccount(options),
    },
  };
  return {
    ...jest.requireActual<
      typeof import('../../../states/jotai/contexts/accountSelector/actions')
    >('../../../states/jotai/contexts/accountSelector/actions'),
    useAccountSelectorActions: () => actions,
  };
});
jest.mock('../../../states/jotai/contexts/swap', () => ({
  ...jest.requireActual<
    typeof import('../../../states/jotai/contexts/swap/atoms')
  >('../../../states/jotai/contexts/swap/atoms'),
  useSwapActions: () => mockSwapActions,
}));
jest.mock('./useSwapAccount', () => {
  const addressInfo = {
    networkId: 'evm--1',
    accountInfo: { ready: true },
  };
  return { useSwapAddressInfo: () => addressInfo };
});
jest.mock('./useSwapPro', () => ({
  useSwapProInputToken: () => undefined,
}));
jest.mock('./useSwapTokenRiskCheck', () => ({
  useSwapTokenRiskCheck: () => mockCheckRiskToken,
}));
jest.mock('../utils/swapHomeSelectedAccountUtils', () => ({
  getLatestHomeSelectedAccountInfo: jest.fn().mockResolvedValue({}),
  getHomeSelectedAccountInfoFromContextStore: jest.fn(),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getChainSelectorNetworksCompatibleWithAccountId: (
        options: Parameters<typeof mockCompatibleNetworks>[0],
      ) => mockCompatibleNetworks(options),
    },
    serviceAccountSelector: {
      getGlobalDeriveType: async () => 'default',
      shouldUseGlobalDeriveType: async () => true,
      fixOthersWalletAccountNetworkPair: jest.fn(
        async (params: { selectedAccount: IAccountSelectorSelectedAccount }) =>
          params.selectedAccount,
      ),
    },
    serviceToken: {
      getNativeTokenAddress: (params: { networkId: string }) =>
        mockGetNativeTokenAddress(params),
    },
    simpleDb: {
      swapNetworksSort: {
        getRawData: () => mockGetNetworkCache(),
        setRawData: jest.fn().mockResolvedValue(undefined),
      },
      swapConfigs: {
        getSwapUserCloseTips: jest.fn().mockResolvedValue([]),
        getSwapProviderManager: jest.fn().mockResolvedValue([]),
        getBridgeProviderManager: jest.fn().mockResolvedValue([]),
      },
    },
    serviceSwap: {
      closeApproving: jest.fn().mockResolvedValue(undefined),
      cancelFetchQuoteEvents: jest.fn().mockResolvedValue(undefined),
      fetchQuotesEvents: (params: unknown) => mockFetchQuotes(params),
      fetchSwapNetworks: () => mockFetchNetworks(),
      fetchSwapTokenDetails: (params: {
        networkId: string;
        contractAddress: string;
      }) => mockFetchSwapTokenDetails(params),
      fetchSwapConfigs: jest.fn().mockResolvedValue(undefined),
      fetchSwapTips: jest.fn().mockResolvedValue(undefined),
      swapRecentTokenSync: jest.fn().mockResolvedValue(undefined),
      getSwapProviderManager: jest.fn().mockResolvedValue([]),
      fetchSwapNativeTokenConfig: jest.fn().mockResolvedValue({
        networkId: 'evm--1',
        reserveGas: '0',
      }),
    },
  },
}));

const marketToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xmarket',
  symbol: 'MARKET',
  decimals: 18,
};
const cachedNetwork: ISwapNetwork = {
  networkId: 'evm--1',
  name: 'Ethereum',
  symbol: 'ETH',
  supportSingleSwap: false,
  supportCrossChainSwap: false,
  supportLimit: false,
  supportStock: false,
  backendIndex: true,
  isDeFiEnabled: true,
};
const freshNetwork: ISwapNetwork = {
  ...cachedNetwork,
  supportSingleSwap: true,
  supportCrossChainSwap: true,
};
const bnb: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '',
  symbol: 'BNB',
  decimals: 18,
  isNative: true,
};
const cachedBsc: ISwapNetwork = {
  ...cachedNetwork,
  networkId: bnb.networkId,
  supportCrossChainSwap: true,
};
const marketParams: ISwapInitParams = {
  swapSource: ESwapSource.MARKET,
  swapTabSwitchType: ESwapTabSwitchType.SWAP,
  marketSwapDirection: 'to',
  importToToken: marketToken,
  importFromToken: swapDefaultSetTokens['evm--1'].toToken,
};
const emptyHomeAccountInfo = {
  selectedAccount: undefined,
  selectedAccountUpdatedAt: undefined,
  sourceRuntimeId: undefined,
};

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: Error) => void = () => {};
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function renderMarket(
  params = marketParams,
  coldStartScopeKey?: string,
  pendingDraft?: Parameters<typeof useSwapInit>[1],
  homeNetworkId?: string,
) {
  if (coldStartScopeKey) {
    Object.assign(mockStore, {
      __ONEKEY_JOTAI_COLD_START_SCOPE_KEY__: coldStartScopeKey,
    });
  }
  function Wrapper({ children }: PropsWithChildren) {
    return (
      <ProviderJotaiContextSwap store={mockStore}>
        {children}
      </ProviderJotaiContextSwap>
    );
  }
  return renderHook(
    (input) => useSwapInit(input, pendingDraft, homeNetworkId),
    {
      initialProps: params,
      wrapper: Wrapper,
    },
  );
}

function expectEmptyPair() {
  expect(mockStore.get(swapSelectFromTokenAtom())).toBeUndefined();
  expect(mockStore.get(swapSelectToTokenAtom())).toBeUndefined();
}

function expectMarketPair(token = marketToken) {
  expect(mockStore.get(swapSelectFromTokenAtom())?.symbol).toBe('USDC');
  expect(mockStore.get(swapSelectToTokenAtom())).toEqual(token);
}

describe('Trade tab prefills from page navigation', () => {
  const from: ISwapToken = {
    networkId: 'evm--1',
    contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    symbol: 'USDC',
    decimals: 6,
  };
  const to = marketToken;
  const previousTo = {
    ...marketToken,
    contractAddress: '0xprevious',
    symbol: 'PREVIOUS',
  };
  const fromInput = { value: '3.5', isInput: true };
  const oldQuoteAmount = { value: '2', isInput: false };
  const firstRequestId = 'first-tap';
  const secondRequestId = 'second-tap';

  function editSwapForm(edit: () => void) {
    act(() => {
      mockStore.set(
        swapTabPrefillEditRevisionAtom(),
        (revision) => revision + 1,
      );
      edit();
    });
  }

  function prefill(requestId: string, toToken = to): ISwapInitParams {
    return {
      swapTabSwitchType: ESwapTabSwitchType.SWAP,
      swapTabPrefill: {
        requestId,
        fromToken: {
          networkId: from.networkId,
          contractAddress: from.contractAddress,
        },
        toToken: {
          networkId: toToken.networkId,
          contractAddress: toToken.contractAddress,
        },
      },
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetNativeTokenAddress.mockReset().mockResolvedValue('');
    mockCheckRiskToken.mockReset().mockResolvedValue(false);
    mockFetchNetworks.mockReset().mockResolvedValue([freshNetwork]);
    mockGetNetworkCache.mockReset().mockResolvedValue({ data: [freshNetwork] });
    mockFetchSwapTokenDetails
      .mockReset()
      .mockImplementation(async ({ contractAddress }) =>
        [from, to, previousTo].filter(
          (token) => token.contractAddress === contractAddress,
        ),
      );
    mockGetSelectedAccount.mockReset();
    mockUpdateSelectedAccount.mockReset();
    mockSwapActions.current.syncNetworksSort.mockReset();
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockReset()
      .mockResolvedValue(emptyHomeAccountInfo);
    mockStore = createStore();
    mockIsFocused = true;
    mockStore.set(swapSelectFromTokenAtom(), from);
    mockStore.set(swapSelectToTokenAtom(), previousTo);
    mockStore.set(swapFromTokenAmountAtom(), fromInput);
    mockStore.set(swapToTokenAmountAtom(), oldQuoteAmount);
    mockStore.set(swapInitialSelectedTokensSyncedAtom(), true);
  });

  it('applies each tap once and clears the draft on a repeated link', async () => {
    const initial = prefill(firstRequestId);
    const view = renderMarket(initial);
    const apply = mockSwapActions.current.applySwapTabPrefill;

    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
    expect(apply).toHaveBeenLastCalledWith({ fromToken: from, toToken: to });
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');
    expect(mockStore.get(swapToTokenAmountAtom()).value).toBe('');

    act(() => {
      mockStore.set(swapSelectToTokenAtom(), previousTo);
      mockStore.set(swapFromTokenAmountAtom(), fromInput);
    });
    view.rerender(prefill(firstRequestId));
    expect(apply).toHaveBeenCalledTimes(1);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(previousTo);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(fromInput);

    view.rerender(prefill(secondRequestId));
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(2));
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(to);
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');
  });

  it('preserves manual edits when the form remounts on the same route', async () => {
    let route = prefill(firstRequestId);
    const onSwapTabPrefillHandled = jest.fn((requestId: string) => {
      if (route.swapTabPrefill?.requestId === requestId) {
        route = { swapTabSwitchType: ESwapTabSwitchType.SWAP };
      }
    });
    route.onSwapTabPrefillHandled = onSwapTabPrefillHandled;
    const view = renderMarket(route, 'store:swap');
    const apply = mockSwapActions.current.applySwapTabPrefill;
    await waitFor(() => {
      expect(apply).toHaveBeenCalledTimes(1);
    });
    act(() => {
      mockStore.set(swapSelectToTokenAtom(), previousTo);
      mockStore.set(swapFromTokenAmountAtom(), fromInput);
    });
    view.unmount();
    renderMarket(route, 'store:swap');
    await act(async () => {});

    expect(apply).toHaveBeenCalledTimes(1);
    expect(onSwapTabPrefillHandled).toHaveBeenCalledWith(firstRequestId);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(previousTo);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(fromInput);
  });

  it('retains manual edit ownership when a pending prefill moves to another pane', async () => {
    const toLookup = deferred<ISwapToken[]>();
    mockFetchSwapTokenDetails.mockImplementation(async ({ contractAddress }) =>
      contractAddress === from.contractAddress ? [from] : toLookup.promise,
    );
    const pending = prefill(firstRequestId);
    const landscape = renderMarket(pending, 'store:swap');
    await waitFor(() =>
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2),
    );
    landscape.unmount();

    const manualInput = { value: '6', isInput: true };
    editSwapForm(() => mockStore.set(swapFromTokenAmountAtom(), manualInput));
    const onSwapTabPrefillHandled = jest.fn();
    renderMarket({ ...pending, onSwapTabPrefillHandled }, 'store:swap');
    await act(async () => toLookup.resolve([to]));

    expect(onSwapTabPrefillHandled).toHaveBeenCalledWith(firstRequestId);
    expect(mockSwapActions.current.applySwapTabPrefill).not.toHaveBeenCalled();
    expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(previousTo);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(manualInput);
  });

  it('cannot apply a retired prefill in the outgoing form or after remount', async () => {
    const lookup = deferred<ISwapToken[]>();
    mockFetchSwapTokenDetails.mockImplementation(async ({ contractAddress }) =>
      contractAddress === from.contractAddress ? [from] : lookup.promise,
    );
    const handled = jest.fn();
    const params = prefill(firstRequestId);
    const request = params.swapTabPrefill;
    if (!request) throw new OneKeyLocalError('Expected a Swap prefill request');
    const pending = { ...params, onSwapTabPrefillHandled: handled };
    const landscape = renderMarket(pending, 'store:swap');
    await waitFor(() =>
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2),
    );

    markSwapTabPrefillRetired(request);
    await act(async () => lookup.resolve([to]));
    landscape.unmount();
    renderMarket(pending, 'store:swap');
    await waitFor(() => expect(handled).toHaveBeenCalledWith(firstRequestId));

    expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2);
    expect(mockSwapActions.current.applySwapTabPrefill).not.toHaveBeenCalled();
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(previousTo);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(fromInput);
  });

  it('does not reapply a completed request retained by another pane', async () => {
    const route = prefill(firstRequestId);
    const view = renderMarket(route, 'store:swap');
    const apply = mockSwapActions.current.applySwapTabPrefill;
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
    view.unmount();

    editSwapForm(() => mockStore.set(swapFromTokenAmountAtom(), fromInput));
    const onSwapTabPrefillHandled = jest.fn();
    renderMarket({ ...route, onSwapTabPrefillHandled }, 'store:swap');
    await waitFor(() =>
      expect(onSwapTabPrefillHandled).toHaveBeenCalledWith(firstRequestId),
    );

    expect(apply).toHaveBeenCalledTimes(1);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(fromInput);
  });

  it('carries an accepted Home account update across a pane handoff', async () => {
    const swapAccount: IAccountSelectorSelectedAccount = {
      walletId: 'hd-1',
      indexedAccountId: 'hd-1--0',
      othersWalletAccountId: undefined,
      focusedWallet: undefined,
      deriveType: 'default',
      networkId: from.networkId,
    };
    const homeAccount = { ...swapAccount, indexedAccountId: 'hd-1--1' };
    let currentAccount = swapAccount;
    mockGetSelectedAccount.mockImplementation(() => currentAccount);
    jest.mocked(getLatestHomeSelectedAccountInfo).mockResolvedValue({
      selectedAccount: homeAccount,
      selectedAccountUpdatedAt: 100,
      sourceRuntimeId: 'home',
    });
    const accountUpdate = deferred<{ outcome: ESelectionUpdateOutcome }>();
    mockUpdateSelectedAccount.mockImplementation(({ builder }) => {
      currentAccount = builder(currentAccount);
      return accountUpdate.promise;
    });

    const pending = prefill(firstRequestId);
    const landscape = renderMarket(pending, 'store:swap');
    await waitFor(() => expect(currentAccount).toEqual(homeAccount));
    landscape.unmount();
    const onSwapTabPrefillHandled = jest.fn();
    renderMarket({ ...pending, onSwapTabPrefillHandled }, 'store:swap');
    await act(async () =>
      accountUpdate.resolve({ outcome: ESelectionUpdateOutcome.Commit }),
    );

    expect(mockUpdateSelectedAccount).toHaveBeenCalledTimes(1);
    expect(onSwapTabPrefillHandled).toHaveBeenCalledWith(firstRequestId);
    expect(mockSwapActions.current.applySwapTabPrefill).toHaveBeenCalledWith({
      fromToken: from,
      toToken: to,
    });
    expect(currentAccount).toEqual(homeAccount);
  });

  it('prefills after Stock restores the previous Swap pair on exit', async () => {
    mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
    const view = renderMarket(
      { swapTabSwitchType: ESwapTabSwitchType.STOCK },
      'store:swap',
    );
    await waitFor(() => {
      expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success');
    });
    const switchMode = jest
      .spyOn(mockSwapActions.current, 'swapTypeSwitchAction')
      .mockImplementation((type) => {
        mockStore.set(swapTypeSwitchAtom(), type);
        mockStore.set(swapSelectFromTokenAtom(), from);
        mockStore.set(swapSelectToTokenAtom(), previousTo);
      });
    try {
      act(() => mockStore.set(swapSelectToTokenAtom(), bnb));
      view.rerender(prefill(firstRequestId));
      await waitFor(() => {
        expect(
          mockSwapActions.current.applySwapTabPrefill,
        ).toHaveBeenCalledWith({
          fromToken: from,
          toToken: to,
        });
      });
    } finally {
      switchMode.mockRestore();
    }
  });

  it('keeps the current pair and draft when one returned token does not match', async () => {
    const toLookup = deferred<ISwapToken[]>();
    mockFetchSwapTokenDetails.mockImplementation(async ({ contractAddress }) =>
      contractAddress === from.contractAddress ? [from] : toLookup.promise,
    );
    renderMarket(prefill(firstRequestId));
    await waitFor(() =>
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2),
    );

    await act(async () => toLookup.resolve([previousTo]));
    expect(mockSwapActions.current.applySwapTabPrefill).not.toHaveBeenCalled();
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(from);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(previousTo);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(fromInput);
    expect(mockStore.get(swapToTokenAmountAtom())).toEqual(oldQuoteAmount);
  });

  it('keeps a manual selection and amount changed while a lookup is pending', async () => {
    const toLookup = deferred<ISwapToken[]>();
    mockFetchSwapTokenDetails.mockImplementation(async ({ contractAddress }) =>
      contractAddress === from.contractAddress ? [from] : toLookup.promise,
    );
    renderMarket(prefill(firstRequestId));
    await waitFor(() =>
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2),
    );

    const manualInput = { value: '6', isInput: true };
    editSwapForm(() => {
      mockStore.set(swapSelectToTokenAtom(), bnb);
      mockStore.set(swapFromTokenAmountAtom(), manualInput);
    });
    await act(async () => toLookup.resolve([to]));
    expect(mockSwapActions.current.applySwapTabPrefill).not.toHaveBeenCalled();
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(bnb);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(manualInput);
  });

  it.each([undefined, from.networkId])(
    'applies the prefill when an empty account initializes during lookup (network: %s)',
    async (networkId) => {
      const selection = {
        walletId: undefined,
        indexedAccountId: undefined,
        othersWalletAccountId: undefined,
        focusedWallet: undefined,
        deriveType: undefined,
        networkId,
      };
      mockGetSelectedAccount.mockReturnValue(selection);
      const lookup = deferred<ISwapToken[]>();
      mockFetchSwapTokenDetails.mockImplementation(
        async ({ contractAddress }) =>
          contractAddress === from.contractAddress ? [from] : lookup.promise,
      );
      const handled = jest.fn();
      renderMarket({
        ...prefill(firstRequestId),
        onSwapTabPrefillHandled: handled,
      });
      await waitFor(() =>
        expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2),
      );

      mockGetSelectedAccount.mockReturnValue({
        ...selection,
        walletId: 'hd-1',
        indexedAccountId: 'hd-1--0',
        deriveType: 'default',
        networkId: from.networkId,
      });
      await act(async () => lookup.resolve([to]));

      expect(handled).toHaveBeenCalledWith(firstRequestId);
      expect(mockSwapActions.current.applySwapTabPrefill).toHaveBeenCalledWith({
        fromToken: from,
        toToken: to,
      });
      expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');
    },
  );

  it('preserves an amount edited while reading the Home account for a prefill', async () => {
    const homeLookup = deferred<typeof emptyHomeAccountInfo>();
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockReturnValue(homeLookup.promise);
    const handled = jest.fn();
    renderMarket({
      ...prefill(firstRequestId),
      onSwapTabPrefillHandled: handled,
    });
    await waitFor(() =>
      expect(getLatestHomeSelectedAccountInfo).toHaveBeenCalled(),
    );

    const manualInput = { value: '6', isInput: true };
    editSwapForm(() => mockStore.set(swapFromTokenAmountAtom(), manualInput));
    await act(async () => homeLookup.resolve(emptyHomeAccountInfo));

    expect(handled).toHaveBeenCalledWith(firstRequestId);
    expect(mockSwapActions.current.applySwapTabPrefill).not.toHaveBeenCalled();
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(manualInput);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(previousTo);
  });

  it('prefills under the current Swap account when Home has an older revision', async () => {
    const swapAccount: IAccountSelectorSelectedAccount = {
      walletId: 'hd-1',
      indexedAccountId: 'hd-1--0',
      othersWalletAccountId: undefined,
      focusedWallet: undefined,
      deriveType: 'default',
      networkId: from.networkId,
    };
    let currentAccount = swapAccount;
    mockGetSelectedAccount.mockImplementation(() => currentAccount);
    jest.mocked(getLatestHomeSelectedAccountInfo).mockResolvedValue({
      selectedAccount: { ...swapAccount, indexedAccountId: 'hd-1--1' },
      selectedAccountUpdatedAt: 100,
      sourceRuntimeId: 'home',
    });
    mockUpdateSelectedAccount.mockImplementation(
      async ({ builder, eventUpdatedAt }) => {
        if (typeof eventUpdatedAt === 'number' && eventUpdatedAt < 200) {
          return { outcome: ESelectionUpdateOutcome.SkipOlderEvent };
        }
        currentAccount = builder(currentAccount);
        return { outcome: ESelectionUpdateOutcome.Commit };
      },
    );

    const handled = jest.fn();
    const view = renderMarket({
      ...prefill(firstRequestId),
      onSwapTabPrefillHandled: handled,
    });
    await waitFor(() => expect(handled).toHaveBeenCalledWith(firstRequestId));

    expect(mockUpdateSelectedAccount).toHaveBeenCalledWith(
      expect.objectContaining({ eventUpdatedAt: 100 }),
    );
    expect(currentAccount).toEqual(swapAccount);
    expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2);
    expect(mockSwapActions.current.applySwapTabPrefill).toHaveBeenCalledWith({
      fromToken: from,
      toToken: to,
    });
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');

    await act(async () => {
      view.rerender({ swapTabSwitchType: ESwapTabSwitchType.SWAP });
    });
    expect(mockUpdateSelectedAccount).toHaveBeenCalledTimes(1);
  });

  it('retries the Home read for a newer tap after the earlier read is canceled', async () => {
    const oldHomeLookup = deferred<typeof emptyHomeAccountInfo>();
    const newHomeLookup = deferred<typeof emptyHomeAccountInfo>();
    const readHome = jest.mocked(getLatestHomeSelectedAccountInfo);
    readHome
      .mockReturnValueOnce(oldHomeLookup.promise)
      .mockReturnValue(newHomeLookup.promise);
    const view = renderMarket(prefill(firstRequestId));
    await waitFor(() => expect(readHome).toHaveBeenCalledTimes(1));

    view.rerender(prefill(secondRequestId, previousTo));
    await act(async () => oldHomeLookup.resolve(emptyHomeAccountInfo));
    await waitFor(() => expect(readHome).toHaveBeenCalledTimes(2));
    expect(mockFetchSwapTokenDetails).not.toHaveBeenCalled();

    await act(async () => newHomeLookup.resolve(emptyHomeAccountInfo));
    expect(mockSwapActions.current.applySwapTabPrefill).toHaveBeenCalledTimes(
      1,
    );
    expect(mockSwapActions.current.applySwapTabPrefill).toHaveBeenCalledWith({
      fromToken: from,
      toToken: previousTo,
    });
  });

  it.each(['account', 'network', 'network without an account'])(
    'preserves a manual %s change while a prefill lookup is pending',
    async (selectionChange) => {
      const account: IAccountSelectorSelectedAccount = {
        walletId:
          selectionChange === 'network without an account' ? undefined : 'hd-1',
        indexedAccountId:
          selectionChange === 'network without an account'
            ? undefined
            : 'hd-1--0',
        othersWalletAccountId: undefined,
        deriveType: 'default',
        focusedWallet: undefined,
        networkId: from.networkId,
      };
      mockGetSelectedAccount.mockReturnValue(account);
      const tokenLookup = deferred<ISwapToken[]>();
      mockFetchSwapTokenDetails.mockImplementation(
        async ({ contractAddress }) =>
          contractAddress === from.contractAddress
            ? [from]
            : tokenLookup.promise,
      );
      const handled = jest.fn();
      renderMarket({
        ...prefill(firstRequestId),
        onSwapTabPrefillHandled: handled,
      });
      await waitFor(() =>
        expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2),
      );
      mockGetSelectedAccount.mockReturnValue(
        selectionChange === 'account'
          ? { ...account, indexedAccountId: 'hd-1--1' }
          : { ...account, networkId: bnb.networkId },
      );
      await act(async () => tokenLookup.resolve([to]));

      expect(handled).toHaveBeenCalledWith(firstRequestId);
      expect(
        mockSwapActions.current.applySwapTabPrefill,
      ).not.toHaveBeenCalled();
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(previousTo);
      expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(fromInput);
    },
  );

  it('preserves a token picked after a pending prefill lookup loses focus', async () => {
    const toLookup = deferred<ISwapToken[]>();
    mockFetchSwapTokenDetails.mockImplementation(async ({ contractAddress }) =>
      contractAddress === from.contractAddress ? [from] : toLookup.promise,
    );
    const handled = jest.fn();
    const params = {
      ...prefill(firstRequestId),
      onSwapTabPrefillHandled: handled,
    };
    const view = renderMarket(params);
    await waitFor(() =>
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2),
    );

    mockIsFocused = false;
    view.rerender(params);
    await act(async () => toLookup.resolve([to]));
    editSwapForm(() => mockStore.set(swapSelectToTokenAtom(), bnb));
    mockIsFocused = true;
    await act(async () => view.rerender(params));

    expect(handled).toHaveBeenCalledWith(firstRequestId);
    expect(mockSwapActions.current.applySwapTabPrefill).not.toHaveBeenCalled();
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(bnb);
  });

  it('preserves the draft if cached network support is revoked by a fresh response', async () => {
    const networkLookup = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(networkLookup.promise);
    const handled = jest.fn();
    renderMarket({
      ...prefill(firstRequestId),
      onSwapTabPrefillHandled: handled,
    });
    await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalled());
    await act(async () => {});

    expect(mockSwapActions.current.applySwapTabPrefill).not.toHaveBeenCalled();
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(fromInput);
    await act(async () => networkLookup.resolve([cachedNetwork]));
    expect(handled).toHaveBeenCalledWith(firstRequestId);
    expect(mockSwapActions.current.applySwapTabPrefill).not.toHaveBeenCalled();
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(fromInput);
  });

  it('ignores an earlier lookup that resolves after a new tap', async () => {
    const olderLookup = deferred<ISwapToken[]>();
    mockFetchSwapTokenDetails.mockImplementation(async ({ contractAddress }) =>
      contractAddress === to.contractAddress
        ? olderLookup.promise
        : [from, previousTo].filter(
            (token) => token.contractAddress === contractAddress,
          ),
    );
    const view = renderMarket(prefill(firstRequestId));
    await waitFor(() =>
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2),
    );

    view.rerender(prefill(secondRequestId, previousTo));
    const apply = mockSwapActions.current.applySwapTabPrefill;
    await waitFor(() =>
      expect(apply).toHaveBeenCalledWith({
        fromToken: from,
        toToken: previousTo,
      }),
    );
    await act(async () => olderLookup.resolve([to]));
    expect(apply).toHaveBeenCalledTimes(1);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(previousTo);
  });

  it('resolves an empty native token address before matching Aptos metadata', async () => {
    const networkId = 'aptos--1';
    const aptosCoin: ISwapToken = {
      networkId,
      contractAddress: '0x1::aptos_coin::AptosCoin',
      symbol: 'APT',
      decimals: 8,
      isNative: true,
    };
    const buyToken = { ...to, networkId };
    mockFetchNetworks.mockResolvedValue([{ ...freshNetwork, networkId }]);
    mockGetNativeTokenAddress.mockResolvedValue(aptosCoin.contractAddress);
    mockFetchSwapTokenDetails.mockImplementation(async ({ contractAddress }) =>
      [aptosCoin, buyToken].filter(
        (token) => token.contractAddress === contractAddress,
      ),
    );

    renderMarket({
      swapTabSwitchType: ESwapTabSwitchType.SWAP,
      swapTabPrefill: {
        requestId: firstRequestId,
        fromToken: { networkId, contractAddress: '', isNative: true },
        toToken: buyToken,
      },
    });

    await waitFor(() => {
      expect(mockSwapActions.current.applySwapTabPrefill).toHaveBeenCalledWith({
        fromToken: aptosCoin,
        toToken: buyToken,
      });
    });
    expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith({
      networkId,
      contractAddress: aptosCoin.contractAddress,
    });
  });

  it.each(['from', 'to'] as const)(
    'leaves the form intact when the %s token needs confirmation',
    async (direction) => {
      mockCheckRiskToken.mockImplementation(
        async (token) =>
          token.contractAddress ===
          (direction === 'from' ? from : to).contractAddress,
      );
      const onSwapTabPrefillHandled = jest.fn();
      renderMarket({ ...prefill(firstRequestId), onSwapTabPrefillHandled });

      await waitFor(() => {
        expect(onSwapTabPrefillHandled).toHaveBeenCalledWith(firstRequestId);
      });
      expect(mockCheckRiskToken).toHaveBeenCalledWith(from);
      expect(mockCheckRiskToken).toHaveBeenCalledWith(to);
      expect(
        mockSwapActions.current.applySwapTabPrefill,
      ).not.toHaveBeenCalled();
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(previousTo);
      expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(fromInput);
    },
  );
});

describe('Market pair restored before the network list arrives', () => {
  const { SWAP, BRIDGE, LIMIT, STOCK, TWAP } = ESwapTabSwitchType;
  const ethPair = swapDefaultSetTokens['evm--1'];
  const bnbPair = swapDefaultSetTokens[bnb.networkId];
  const polygonPair = swapDefaultSetTokens['evm--137'];
  const { fromToken, toToken } = ethPair;
  const nextAccount: IAccountSelectorSelectedAccount = {
    walletId: 'new-wallet',
    indexedAccountId: 'new-account',
    othersWalletAccountId: undefined,
    focusedWallet: undefined,
    deriveType: undefined,
    networkId: bnb.networkId,
  };

  afterEach(() => {
    jest.useRealTimers();
  });

  async function returnToMarket(
    tab: ESwapTabSwitchType,
    pair: { fromToken?: ISwapToken; toToken?: ISwapToken } = ethPair,
    amount?: { from: string } | { to: string },
    swapTabSwitchType = SWAP,
    account?: IAccountSelectorSelectedAccount,
  ) {
    await writeContextAtomColdStartCacheValues({
      entries: Object.values(CONTEXT_ATOM_COLD_START_CACHE_KEYS).map(
        (coldStartCacheKey) => ({
          coldStartScopeKey: 'store:swap',
          coldStartCacheKey,
          value: undefined,
        }),
      ),
      flushImmediately: true,
    });
    const request = deferred<ISwapNetwork[]>();
    mockIsFocused = true;
    mockGetSelectedAccount.mockReset().mockReturnValue(account);
    mockGetNetworkCache.mockReset().mockResolvedValue({ data: [] });
    mockFetchNetworks.mockReset().mockReturnValue(request.promise);
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockReset()
      .mockResolvedValue(emptyHomeAccountInfo);
    mockStore = createStore();
    mockStore.set(swapSelectFromTokenAtom(), pair.fromToken);
    mockStore.set(swapSelectToTokenAtom(), pair.toToken);
    if (amount) {
      mockStore.set(
        'from' in amount ? swapFromTokenAmountAtom() : swapToTokenAmountAtom(),
        { value: 'from' in amount ? amount.from : amount.to, isInput: true },
      );
    }
    mockStore.set(swapInitialSelectedTokensSyncedAtom(), true);
    await mockStore.set(getSwapTypeSwitchActionAtom(), tab);
    const { rerender } = renderMarket({ swapTabSwitchType }, 'store:swap');
    await act(async () => {
      await mockStore.set(getSwapTypeSwitchActionAtom(), swapTabSwitchType);
    });
    expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('pending');
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(pair.fromToken);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(pair.toToken);
    return { ...request, rerender };
  }

  function expectEmptyAmounts() {
    const empty = { value: '', isInput: false };
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(empty);
    expect(mockStore.get(swapToTokenAmountAtom())).toEqual(empty);
  }

  function renderFormActions() {
    return renderHook(() => useSwapActions().current, {
      wrapper: ({ children }: PropsWithChildren) => (
        <ProviderJotaiContextSwap store={mockStore}>
          {children}
        </ProviderJotaiContextSwap>
      ),
    }).result.current;
  }

  it.each([LIMIT, STOCK, TWAP])(
    'drops the pair restored from %s when only BNB Chain supports Swap',
    async (tab) => {
      const request = await returnToMarket(tab);
      await act(async () => request.resolve([cachedBsc]));
      expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success');
      expect(mockStore.get(swapTypeSwitchAtom())).toBe(SWAP);
      expectEmptyPair();
    },
  );

  it('does not reseed the rejected default pair on a second initialization', async () => {
    const request = await returnToMarket(LIMIT);
    await act(async () => request.resolve([cachedBsc]));
    expectEmptyPair();

    await act(async () => {
      mockStore.set(swapNetworks(), [{ ...cachedBsc }]);
    });
    expectEmptyPair();

    await act(async () => {
      mockStore.set(swapNetworkConfigStatusAtom(), 'pending');
      mockStore.set(swapNetworks(), []);
    });
    expectEmptyPair();

    await act(async () => {
      mockStore.set(swapNetworkConfigStatusAtom(), 'success');
      mockStore.set(swapNetworks(), [freshNetwork]);
    });
    expect(mockStore.get(swapSelectFromTokenAtom())?.symbol).toBe('ETH');
    expect(mockStore.get(swapSelectToTokenAtom())?.symbol).toBe('USDC');
  });

  it('initializes supported account defaults when both restored tokens are rejected', async () => {
    const request = await returnToMarket(LIMIT, bnbPair, { from: '5' });
    await act(async () => request.resolve([freshNetwork]));
    expect(mockStore.get(swapSelectFromTokenAtom())?.symbol).toBe('ETH');
    expect(mockStore.get(swapSelectToTokenAtom())?.symbol).toBe('USDC');
    expectEmptyAmounts();
  });

  it('loads cross-chain defaults in Market after a Bridge link restores an unsupported pair', async () => {
    const request = await returnToMarket(
      LIMIT,
      polygonPair,
      { from: '25' },
      BRIDGE,
    );
    await act(async () => request.resolve([freshNetwork, cachedBsc]));
    expect(mockStore.get(swapTypeSwitchAtom())).toBe(SWAP);
    expect(mockStore.get(swapSelectFromTokenAtom())).toMatchObject({
      networkId: 'evm--1',
      symbol: 'ETH',
    });
    expect(mockStore.get(swapSelectToTokenAtom())).toMatchObject(bnb);
    expectEmptyAmounts();
  });

  it.each(['source', 'destination'])(
    'skips Bridge defaults when the %s network only supports same-chain swaps',
    async (side) => {
      const request = await returnToMarket(
        LIMIT,
        polygonPair,
        undefined,
        BRIDGE,
      );
      await act(async () =>
        request.resolve([
          { ...freshNetwork, supportCrossChainSwap: side !== 'source' },
          {
            ...cachedBsc,
            supportSingleSwap: true,
            supportCrossChainSwap: side !== 'destination',
          },
        ]),
      );
      expect(mockStore.get(swapTypeSwitchAtom())).toBe(SWAP);
      expectEmptyPair();
    },
  );

  it('does not seed same-chain defaults on a bridge-only network', async () => {
    const request = await returnToMarket(LIMIT, bnbPair);
    await act(async () =>
      request.resolve([{ ...freshNetwork, supportSingleSwap: false }]),
    );
    expectEmptyPair();
  });

  it('does not fill a missing side when the only restored token is rejected', async () => {
    const request = await returnToMarket(LIMIT, { fromToken: bnb });
    await act(async () => request.resolve([freshNetwork]));
    await act(async () => {
      mockStore.set(swapNetworks(), [{ ...freshNetwork }]);
    });
    expectEmptyPair();
  });

  it('initializes the next account without copying the rejected amount', async () => {
    const bsc = { ...cachedBsc, supportSingleSwap: true };
    const request = await returnToMarket(
      LIMIT,
      { fromToken: toToken, toToken: fromToken },
      { from: '25' },
    );
    expect(mockStore.get(swapSelectFromTokenAtom())?.symbol).toBe('USDC');
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual({
      value: '25',
      isInput: true,
    });
    await act(async () => request.resolve([bsc]));
    expectEmptyPair();
    expectEmptyAmounts();

    const addressMock = jest.requireMock<{
      useSwapAddressInfo: () => {
        networkId: string;
        accountInfo: { ready: boolean };
      };
    }>('./useSwapAccount');
    const address = jest.spyOn(addressMock, 'useSwapAddressInfo');
    try {
      mockGetSelectedAccount.mockReturnValue(nextAccount);
      address.mockReturnValue({
        networkId: bnb.networkId,
        accountInfo: { ready: true },
      });
      await act(async () => {
        mockStore.set(swapNetworks(), [{ ...bsc }]);
      });
      expect(mockStore.get(swapSelectFromTokenAtom())?.networkId).toBe(
        bnb.networkId,
      );
      expect(mockStore.get(swapSelectFromTokenAtom())?.symbol).toBe('BNB');
      expect(mockStore.get(swapSelectToTokenAtom())?.networkId).toBe(
        bnb.networkId,
      );
      expectEmptyAmounts();
    } finally {
      address.mockRestore();
    }
  });

  it('keeps the supported receive token through a second initialization', async () => {
    const request = await returnToMarket(
      LIMIT,
      { fromToken, toToken: bnb },
      { to: '5' },
    );
    expect(mockStore.get(swapToTokenAmountAtom()).value).toBe('5');
    await act(async () => request.resolve([cachedBsc]));
    await act(async () => {
      mockStore.set(swapNetworks(), [{ ...cachedBsc }]);
    });
    expect(mockStore.get(swapSelectFromTokenAtom())).toBeUndefined();
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(bnb);
    expectEmptyAmounts();
  });

  it('checks the receive chain independently and keeps the supported pay token', async () => {
    const request = await returnToMarket(
      LIMIT,
      { fromToken, toToken: bnb },
      { from: '3' },
    );
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('3');
    await act(async () => request.resolve([freshNetwork]));
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
    expect(mockStore.get(swapSelectToTokenAtom())).toBeUndefined();
    expectEmptyAmounts();
  });

  it.each([
    { status: 'supports Ethereum', list: [freshNetwork] },
    { status: 'has no usable Swap network', list: [cachedNetwork] },
  ])('keeps a chosen pair when the response $status', async ({ list }) => {
    const request = await returnToMarket(
      LIMIT,
      { fromToken, toToken: marketToken },
      { from: '2' },
    );
    await act(async () => request.resolve(list));
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken);
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('2');
  });

  it('keeps the pair through a failed request and checks the first successful retry', async () => {
    jest.useFakeTimers();
    const request = await returnToMarket(LIMIT, ethPair, { from: '3' });
    await act(async () => request.reject(new Error('offline')));
    expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('failed');
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(toToken);
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('3');
    mockFetchNetworks.mockResolvedValue([cachedBsc]);
    await act(async () => jest.advanceTimersByTime(30_000));
    expectEmptyPair();
    expectEmptyAmounts();
  });

  it('preserves an amount edited while the network list was pending', async () => {
    const request = await returnToMarket(LIMIT, ethPair, { from: '3' });
    const actions = renderFormActions();
    const edit = { value: '7', isInput: true };
    act(() => actions.setSwapUserInputAmount(ESwapDirectionType.FROM, edit));
    await act(async () => request.resolve([cachedBsc]));
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(toToken);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(edit);
  });

  describe('restored Market route', () => {
    const bridge = { fromToken, toToken: bnb };
    const singleOnly = { ...freshNetwork, supportCrossChainSwap: false };

    beforeEach(() => {
      mockFetchQuotes.mockReset().mockResolvedValue(undefined);
      jest.spyOn(settingsAtom, 'get').mockResolvedValue({
        swapIncognitoMode: false,
        swapEnableRecipientAddress: false,
        swapSlippagePercentageCustomValue: 0,
        swapSlippagePercentageMode: ESwapSlippageSegmentKey.AUTO,
        swapToAnotherAccountSwitchOn: false,
      });
    });
    afterEach(() => {
      mockUpdateSelectedAccountNetwork.mockReset();
      jest.restoreAllMocks();
    });

    async function quote(actions: ReturnType<typeof renderFormActions>) {
      await act(async () => {
        await actions.quoteAction(
          { key: ESwapSlippageSegmentKey.AUTO, value: 0.5 },
          'source',
          'account',
          undefined,
          undefined,
          ESwapQuoteKind.SELL,
        );
      });
    }

    it.each([SWAP, BRIDGE])(
      'waits through a 503 on %s and quotes only the latest amount after retry',
      async (tab) => {
        jest.useFakeTimers();
        const request = await returnToMarket(
          LIMIT,
          bridge,
          { from: '25' },
          tab,
        );
        const actions = renderFormActions();
        await quote(actions);
        expect(mockFetchQuotes).not.toHaveBeenCalled();
        await act(async () => request.reject(new Error('503')));
        expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('failed');
        act(() =>
          actions.setSwapUserInputAmount(ESwapDirectionType.FROM, {
            value: '7',
            isInput: true,
          }),
        );
        await quote(actions);
        expect(mockFetchQuotes).not.toHaveBeenCalled();
        mockFetchNetworks.mockResolvedValue([freshNetwork, cachedBsc]);
        await act(async () => jest.advanceTimersByTime(30_000));
        await quote(actions);
        expect(mockFetchQuotes).toHaveBeenCalledTimes(1);
        expect(mockFetchQuotes).toHaveBeenCalledWith(
          expect.objectContaining({ fromTokenAmount: '7', toToken: bnb }),
        );
      },
    );

    it.each([
      {
        side: 'source',
        list: [singleOnly, cachedBsc],
        pay: undefined,
        receive: bnb,
      },
      {
        side: 'destination',
        list: [
          freshNetwork,
          {
            ...cachedBsc,
            supportSingleSwap: true,
            supportCrossChainSwap: false,
          },
        ],
        pay: fromToken,
        receive: undefined,
      },
    ])(
      'drops the same-chain-only $side and both amounts',
      async ({ list, pay, receive }) => {
        const request = await returnToMarket(
          LIMIT,
          bridge,
          { from: '25' },
          BRIDGE,
        );
        await act(async () => request.resolve(list));
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(pay);
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(receive);
        expectEmptyAmounts();
      },
    );

    it('rejects both sides of a same-chain draft on a bridge-only network', async () => {
      const request = await returnToMarket(LIMIT, ethPair, { from: '25' });
      await act(async () =>
        request.resolve([{ ...freshNetwork, supportSingleSwap: false }]),
      );
      expectEmptyPair();
      expectEmptyAmounts();
    });

    it('protects the edit without authorizing a quote on the rejected pair', async () => {
      const request = await returnToMarket(LIMIT, ethPair, { from: '25' });
      const actions = renderFormActions();
      const edit = { value: '7', isInput: true };
      act(() => actions.setSwapUserInputAmount(ESwapDirectionType.FROM, edit));
      await act(async () => request.resolve([cachedBsc]));
      expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(edit);
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(toToken);
      await quote(actions);
      expect(mockFetchQuotes).not.toHaveBeenCalled();
      expect(mockStore.get(swapQuoteActionLockAtom()).actionLock).toBe(false);
      act(() => mockStore.set(swapNetworks(), [freshNetwork]));
      await quote(actions);
      expect(mockFetchQuotes).toHaveBeenCalledWith(
        expect.objectContaining({ fromTokenAmount: '7' }),
      );
    });

    function matchingQuote(fromAmount: string) {
      if (!fromToken || !toToken) throw new OneKeyLocalError('Missing pair');
      return {
        quoteId: 'old',
        fromTokenInfo: fromToken,
        toTokenInfo: toToken,
        protocol: EProtocolOfExchange.SWAP,
        kind: ESwapQuoteKind.SELL,
        info: { provider: 'test', providerName: 'Test' },
        fromAmount,
        toAmount: '10',
      };
    }

    async function expectFreshQuoteOnly(
      actions: ReturnType<typeof renderFormActions>,
      amount: string,
    ) {
      expect(mockStore.get(swapQuoteCurrentSelectAtom())).toBeUndefined();
      await quote(actions);
      expect(mockFetchQuotes).toHaveBeenCalledTimes(1);
      expect(mockFetchQuotes).toHaveBeenCalledWith(
        expect.objectContaining({ fromTokenAmount: amount }),
      );
      const oldQuote = matchingQuote(amount);
      const { fromTokenInfo: pay, toTokenInfo: receive } = oldQuote;
      const respond = (quoteRequestId: string) => {
        const data = [
          { ...oldQuote, quoteId: quoteRequestId, eventId: 'result' },
        ];
        act(() =>
          actions.quoteEventHandler({
            quoteRequestId,
            type: 'message',
            tokenPairs: { fromToken: pay, toToken: receive },
            event: { data: JSON.stringify({ data }) } as ISwapQuoteEvent,
            params: {
              fromNetworkId: pay.networkId,
              toNetworkId: receive.networkId,
              fromTokenAddress: pay.contractAddress,
              toTokenAddress: receive.contractAddress,
              fromTokenAmount: amount,
              protocol: EProtocolOfExchange.SWAP,
              slippagePercentage: 0.5,
            },
          }),
        );
      };
      const { quoteRequestId } = mockStore.get(swapQuoteActionLockAtom());
      if (!quoteRequestId) throw new OneKeyLocalError('Missing request');
      respond('previous-request');
      expect(mockStore.get(swapQuoteCurrentSelectAtom())).toBeUndefined();
      respond(quoteRequestId);
      expect(mockStore.get(swapQuoteCurrentSelectAtom())?.quoteId).toBe(
        quoteRequestId,
      );
    }

    it('accepts only a fresh request for the same pair and amount after validation', async () => {
      const request = await returnToMarket(LIMIT, ethPair, { from: '25' });
      const actions = renderFormActions();
      const oldQuote = matchingQuote('25');
      act(() => mockStore.set(swapQuoteListAtom(), [oldQuote]));
      expect(mockStore.get(swapQuoteCurrentSelectAtom())).toBeUndefined();
      await act(async () => request.resolve([freshNetwork]));
      await expectFreshQuoteOnly(actions, '25');
    });

    async function startPayNetworkSync() {
      jest.useFakeTimers();
      const { useSwapFromAccountNetworkSync } =
        jest.requireActual<typeof import('./useSwapAccount')>(
          './useSwapAccount',
        );
      const addressMock = jest.requireMock<{
        useSwapAddressInfo: () => {
          networkId: string;
          accountInfo: { ready: boolean };
        };
      }>('./useSwapAccount');
      const address = jest.spyOn(addressMock, 'useSwapAddressInfo');
      address.mockReturnValue({
        networkId: bnb.networkId,
        accountInfo: { ready: true },
      });
      const initial = { ...nextAccount, deriveType: 'default' as const };
      const request = await returnToMarket(
        LIMIT,
        ethPair,
        { from: '25' },
        SWAP,
        initial,
      );
      const selections = createStore();
      selections.set(accountSelectorContextDataAtom(), {
        sceneName: EAccountSelectorSceneName.swap,
      });
      selections.set(selectedAccountsAtom(), { 0: initial });
      const getSelection = () => selections.get(selectedAccountsAtom())[0];
      const selector = getAccountSelectorActions();
      const commit = (options: INetworkChange) =>
        selections.set(selector.updateSelectedAccountNetwork.atom(), options);
      mockGetSelectedAccount.mockImplementation(getSelection);
      mockUpdateSelectedAccountNetwork.mockImplementation(commit);
      const actions = renderFormActions();
      const closeReview = jest.fn();
      const review = renderHook(
        () => {
          useSwapFromAccountNetworkSync();
          return useSwapMarketReviewGuard(closeReview);
        },
        {
          wrapper: ({ children }: PropsWithChildren) => (
            <ProviderJotaiContextSwap store={mockStore}>
              {children}
            </ProviderJotaiContextSwap>
          ),
        },
      );
      expect(review.result.current()).toBe(true);
      await act(async () => jest.advanceTimersByTimeAsync(99));
      expect(mockUpdateSelectedAccountNetwork).not.toHaveBeenCalled();
      const follow = async (fromAmount?: string) => {
        await act(async () => jest.advanceTimersByTimeAsync(1));
        expect(mockUpdateSelectedAccountNetwork).toHaveBeenCalledWith(
          expect.objectContaining({
            num: 0,
            reason: 'swapFromTokenNetworkSync',
            networkId: freshNetwork.networkId,
          }),
        );
        expect(getSelection()?.networkId).toBe(freshNetwork.networkId);
        address.mockReturnValue({
          networkId: freshNetwork.networkId,
          accountInfo: { ready: true },
        });
        request.rerender({ swapTabSwitchType: SWAP, fromAmount });
      };
      const switchAccount = () =>
        selections.set(selector.updateSelectedAccount.atom(), {
          num: 0,
          reason: 'manual',
          builder: (account) => ({
            ...account,
            indexedAccountId: 'other-account',
          }),
        });
      return {
        request,
        actions,
        commit,
        follow,
        getSelection,
        switchAccount,
        isBlocked: review.result.current,
      };
    }

    it('keeps the mounted pair guarded on amount-only navigation until support is confirmed', async () => {
      const request = await returnToMarket(LIMIT, ethPair, { from: '25' });
      const actions = renderFormActions();
      request.rerender({ swapTabSwitchType: SWAP, fromAmount: '7' });
      expect(mockStore.get(swapFromTokenAmountAtom())).toEqual({
        value: '7',
        isInput: true,
      });
      await quote(actions);
      expect(mockFetchQuotes).not.toHaveBeenCalled();
      expect(mockStore.get(swapMarketPairBlockedAtom())).toBe(true);
      await act(async () => request.resolve([cachedBsc]));
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(toToken);
      expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('7');
      act(() => mockStore.set(swapQuoteListAtom(), [matchingQuote('7')]));
      await quote(actions);
      expect(mockFetchQuotes).not.toHaveBeenCalled();
      expect(mockStore.get(swapMarketPairBlockedAtom())).toBe(true);
      expect(mockStore.get(swapQuoteCurrentSelectAtom())).toBeUndefined();
      act(() => mockStore.set(swapNetworks(), [freshNetwork]));
      await expectFreshQuoteOnly(actions, '7');
    });

    it.each(['before', 'after'])(
      'guards amount-only navigation %s automatic pay chain sync through a failed request and retry',
      async (timing) => {
        const { request, actions, follow, isBlocked } =
          await startPayNetworkSync();
        const updateAmount = () =>
          request.rerender({ swapTabSwitchType: SWAP, fromAmount: '7' });
        if (timing === 'before') updateAmount();
        await follow(timing === 'before' ? '7' : undefined);
        if (timing === 'after') updateAmount();
        await quote(actions);
        expect(mockFetchQuotes).not.toHaveBeenCalled();
        expect(isBlocked()).toBe(true);
        await act(async () => request.reject(new Error('503')));
        expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('failed');
        act(() => mockStore.set(swapQuoteListAtom(), [matchingQuote('7')]));
        await quote(actions);
        expect(mockFetchQuotes).not.toHaveBeenCalled();
        expect(mockStore.get(swapQuoteCurrentSelectAtom())).toBeUndefined();
        expect(isBlocked()).toBe(true);
        mockFetchNetworks.mockResolvedValue([freshNetwork]);
        await act(async () => jest.advanceTimersByTimeAsync(30_000));
        expect(isBlocked()).toBe(false);
        await expectFreshQuoteOnly(actions, '7');
      },
    );

    it.each(['swapFromTokenNetworkSync', 'swapTypeNetworkSync'])(
      'keeps Review and quotes blocked when the form automatically follows the restored pay chain via %s',
      async (reason) => {
        const { request, actions, commit, follow, isBlocked } =
          await startPayNetworkSync();
        if (reason === 'swapTypeNetworkSync') {
          await commit({ num: 0, reason, networkId: freshNetwork.networkId });
        }
        await follow();
        await quote(actions);
        expect(mockFetchQuotes).not.toHaveBeenCalled();
        expect(isBlocked()).toBe(true);
        act(() => mockStore.set(swapQuoteListAtom(), [matchingQuote('25')]));
        expect(mockStore.get(swapQuoteCurrentSelectAtom())).toBeUndefined();
        await act(async () => request.resolve([cachedBsc]));
        expectEmptyPair();
        expectEmptyAmounts();
      },
    );

    it('keeps the synced draft blocked through failure and rejection until a fresh quote for the edit', async () => {
      const { request, actions, follow, isBlocked } =
        await startPayNetworkSync();
      await follow();
      await act(async () => request.reject(new Error('503')));
      act(() =>
        actions.setSwapUserInputAmount(ESwapDirectionType.FROM, {
          value: '7',
          isInput: true,
        }),
      );
      await quote(actions);
      expect(mockFetchQuotes).not.toHaveBeenCalled();
      expect(isBlocked()).toBe(true);
      mockFetchNetworks.mockResolvedValue([cachedBsc]);
      await act(async () => jest.advanceTimersByTimeAsync(30_000));
      expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success');
      act(() => mockStore.set(swapQuoteListAtom(), [matchingQuote('7')]));
      await quote(actions);
      expect(mockFetchQuotes).not.toHaveBeenCalled();
      expect(isBlocked()).toBe(true);
      expect(mockStore.get(swapQuoteCurrentSelectAtom())).toBeUndefined();
      act(() => mockStore.set(swapNetworks(), [freshNetwork]));
      expect(isBlocked()).toBe(false);
      await expectFreshQuoteOnly(actions, '7');
    });

    it.each(['token change', 'explicit prefill'])(
      'does not reclaim a later %s when the pay chain follows',
      async (change) => {
        const { request, actions, follow, isBlocked } =
          await startPayNetworkSync();
        if (!fromToken || !toToken) throw new OneKeyLocalError('Missing pair');
        if (change === 'explicit prefill') {
          act(() => actions.applySwapTabPrefill({ fromToken, toToken }));
        } else {
          act(() => mockStore.set(swapSelectToTokenAtom(), marketToken));
          // Changing the pair restarts the network sync debounce.
          await act(async () => jest.advanceTimersByTimeAsync(99));
          expect(mockUpdateSelectedAccountNetwork).not.toHaveBeenCalled();
        }
        await follow();
        expect(isBlocked()).toBe(false);
        await act(async () => request.resolve([cachedBsc]));
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(
          change === 'explicit prefill' ? toToken : marketToken,
        );
      },
    );

    it.each(['same chain', 'another account', 'intervening chain'])(
      'does not let a late network sync claim a manual choice of %s',
      async (change) => {
        const {
          request,
          follow,
          commit,
          getSelection,
          switchAccount,
          isBlocked,
        } = await startPayNetworkSync();
        if (change === 'another account') {
          await switchAccount();
        } else {
          await commit({
            num: 0,
            reason: 'manual',
            networkId:
              change === 'same chain' ? freshNetwork.networkId : 'evm--137',
          });
        }
        await follow();
        expect(getSelection()?.indexedAccountId).toBe(
          change === 'another account'
            ? 'other-account'
            : nextAccount.indexedAccountId,
        );
        expect(isBlocked()).toBe(false);
        await act(async () => request.resolve([cachedBsc]));
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(toToken);
        expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('25');
      },
    );

    it('keeps the guard through initial account hydration', async () => {
      const request = await returnToMarket(LIMIT, ethPair, { from: '25' });
      mockGetSelectedAccount.mockReturnValue({
        ...nextAccount,
        networkId: freshNetwork.networkId,
      });
      await act(async () => request.resolve([cachedBsc]));
      expectEmptyPair();
      expectEmptyAmounts();
    });

    it('retires the pending lookup when an account changes on the same chain', async () => {
      const current = {
        ...nextAccount,
        networkId: freshNetwork.networkId,
      };
      const request = await returnToMarket(
        LIMIT,
        ethPair,
        { from: '25' },
        SWAP,
        current,
      );
      mockGetSelectedAccount.mockReturnValue({
        ...current,
        indexedAccountId: 'other-account',
      });
      await act(async () => request.resolve([cachedBsc]));
      expect(mockStore.get(swapMarketPairBlockedAtom())).toBe(false);
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(toToken);
    });
  });

  async function startDefaultLookup() {
    const request = await returnToMarket(LIMIT, bnbPair);
    const read =
      deferred<Awaited<ReturnType<typeof getLatestHomeSelectedAccountInfo>>>();
    const lookup = jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockClear()
      .mockReturnValueOnce(read.promise);
    await act(async () => request.resolve([freshNetwork]));
    expect(lookup).toHaveBeenCalled();
    expectEmptyPair();
    return { ...read, rerender: request.rerender };
  }

  it.each(['importFromToken', 'importToToken'] as const)(
    'applies a new %s while the rejected pair is waiting for Home',
    async (param) => {
      const read = await startDefaultLookup();
      await act(async () =>
        read.rerender({ swapTabSwitchType: SWAP, [param]: marketToken }),
      );
      await act(async () => read.resolve(emptyHomeAccountInfo));
      const atom =
        param === 'importFromToken'
          ? swapSelectFromTokenAtom()
          : swapSelectToTokenAtom();
      expect(mockStore.get(atom)).toEqual(marketToken);
    },
  );

  it('shares the import lookup even after the cancelled Home read finishes', async () => {
    const read = await startDefaultLookup();
    const next = deferred<typeof emptyHomeAccountInfo>();
    const lookup = jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockReturnValueOnce(next.promise);
    const params = { swapTabSwitchType: SWAP, importFromToken: marketToken };
    await act(async () => read.rerender(params));
    expect(lookup).toHaveBeenCalledTimes(2);
    await act(async () => read.resolve(emptyHomeAccountInfo));
    await act(async () =>
      read.rerender({ ...params, importFromToken: { ...marketToken } }),
    );
    expect(lookup).toHaveBeenCalledTimes(2);
    expectEmptyPair();
    await act(async () => next.resolve(emptyHomeAccountInfo));
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(marketToken);
  });

  it('ignores a stale Home account after an import and a new edit', async () => {
    const read = await startDefaultLookup();
    await act(async () =>
      read.rerender({ swapTabSwitchType: SWAP, importFromToken: marketToken }),
    );
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(marketToken);
    const actions = renderFormActions();
    const edit = { value: '8', isInput: true };
    act(() => actions.setSwapUserInputAmount(ESwapDirectionType.FROM, edit));
    mockGetSelectedAccount.mockReturnValue({
      ...nextAccount,
      networkId: marketToken.networkId,
    });
    mockUpdateSelectedAccount.mockClear();
    await act(async () =>
      read.resolve({
        ...emptyHomeAccountInfo,
        selectedAccount: nextAccount,
        selectedAccountUpdatedAt: 1,
      }),
    );
    expect(mockUpdateSelectedAccount).not.toHaveBeenCalled();
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(marketToken);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(edit);
  });

  it('does not bind a new amount to defaults after a delayed Home read', async () => {
    const read = await startDefaultLookup();
    const actions = renderFormActions();
    const edit = { value: '8', isInput: true };
    act(() => actions.setSwapUserInputAmount(ESwapDirectionType.FROM, edit));
    await act(async () => read.resolve(emptyHomeAccountInfo));
    expectEmptyPair();
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual(edit);
  });

  it('discards a default lookup owned by the previous account', async () => {
    const read = await startDefaultLookup();
    mockGetSelectedAccount.mockReturnValue({
      ...nextAccount,
      networkId: freshNetwork.networkId,
    });
    await act(async () => read.resolve(emptyHomeAccountInfo));
    expectEmptyPair();
    await act(async () => {
      mockStore.set(swapNetworks(), [{ ...freshNetwork }]);
    });
    expect(mockStore.get(swapSelectFromTokenAtom())?.symbol).toBe('ETH');
    expect(mockStore.get(swapSelectToTokenAtom())?.symbol).toBe('USDC');
  });

  it('keeps a token picked during the default account lookup', async () => {
    const read = await startDefaultLookup();
    const actions = renderFormActions();
    await act(async () => actions.selectToToken(marketToken));
    await act(async () => read.resolve(emptyHomeAccountInfo));
    expect(mockStore.get(swapSelectFromTokenAtom())).toBeUndefined();
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken);
  });

  it('keeps a prefill committed during the default account lookup', async () => {
    const read = await startDefaultLookup();
    const actions = renderFormActions();
    act(() =>
      actions.applySwapTabPrefill({ fromToken: marketToken, toToken: bnb }),
    );
    await act(async () => read.resolve(emptyHomeAccountInfo));
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(marketToken);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(bnb);
  });

  it('does not clear a pair replaced while the list was pending', async () => {
    const request = await returnToMarket(LIMIT);
    act(() => mockStore.set(swapSelectToTokenAtom(), marketToken));
    await act(async () => request.resolve([cachedBsc]));
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken);
  });

  it('respects a later explicit prefill even if the header repeats the Market switch', async () => {
    const request = await returnToMarket(LIMIT);
    if (!fromToken || !toToken) {
      throw new OneKeyLocalError('Ethereum default pair unavailable');
    }
    const actions = renderFormActions();
    await act(async () => {
      actions.applySwapTabPrefill({ fromToken, toToken });
      await actions.swapTypeSwitchAction(SWAP);
    });
    expect(mockStore.get(swapMarketPairBlockedAtom())).toBe(false);
    await act(async () => request.resolve([cachedBsc]));
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(toToken);
  });
});

describe('Market import with cached network capabilities', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFetchNetworks.mockReset();
    mockGetNetworkCache.mockResolvedValue({ data: [cachedNetwork] });
    mockSwapActions.current.syncNetworksSort.mockReset();
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockReset()
      .mockResolvedValue(emptyHomeAccountInfo);
    mockStore = createStore();
    mockIsFocused = true;
    // The embedded panel seeds its pair before useSwapInit validates capabilities.
    mockStore.set(swapSelectToTokenAtom(), marketToken);
    mockStore.set(swapInitialSelectedTokensSyncedAtom(), true);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('keeps the saved Swap pair when Market opens Trade without a known network', async () => {
    const { result } = renderHook(() => useMarketTradeActions(null), {
      wrapper: ({ children }) => (
        <IntlProvider locale="en">
          <div>{children}</div>
        </IntlProvider>
      ),
    });
    await result.current.onSwap('modal');

    mockGetNetworkCache.mockResolvedValue({ data: [freshNetwork] });
    mockFetchNetworks.mockResolvedValue([freshNetwork]);
    mockStore.set(
      swapSelectFromTokenAtom(),
      swapDefaultSetTokens['evm--1'].toToken,
    );
    renderMarket(mockReplace.mock.calls[0][1]);
    await waitFor(() =>
      expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success'),
    );
    expectMarketPair();
  });

  it('keeps the entry-selected stablecoin while network capabilities refresh', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockGetNetworkCache.mockResolvedValue({ data: [cachedBsc, freshNetwork] });
    mockFetchNetworks.mockReturnValue(request.promise);
    // The real sorting action writes a new array even if order is unchanged.
    mockSwapActions.current.syncNetworksSort.mockImplementationOnce(() => {
      mockStore.set(swapNetworks(), [...mockStore.get(swapNetworks())]);
    });
    renderMarket({ ...marketParams, importToToken: bnb });
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())?.networkId).toBe(
        'evm--1',
      ),
    );
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(bnb);
    expect(mockSwapActions.current.syncNetworksSort).toHaveBeenCalledTimes(1);

    await act(async () =>
      request.resolve([
        { ...cachedBsc, supportSingleSwap: true },
        freshNetwork,
      ]),
    );

    expect(mockStore.get(swapSelectFromTokenAtom())?.networkId).toBe('evm--1');
    expectMarketPair(bnb);
    expect(mockFetchNetworks).toHaveBeenCalledTimes(1);
    expect(mockSwapActions.current.syncNetworksSort).toHaveBeenCalledTimes(2);
  });

  it('fills a cached single-sided pair when fresh capabilities provide a counterpart', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockGetNetworkCache.mockResolvedValue({ data: [cachedBsc] });
    mockFetchNetworks.mockReturnValue(request.promise);
    renderMarket({ ...marketParams, importToToken: bnb });
    await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalledTimes(1));
    expect(mockStore.get(swapSelectFromTokenAtom())).toBeUndefined();
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(bnb);

    await act(async () => request.resolve([cachedBsc, freshNetwork]));

    expectMarketPair(bnb);
    expect(mockStore.get(swapSelectFromTokenAtom())?.networkId).toBe('evm--1');
  });

  it('keeps a stock funding source empty when network defaults arrive', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(request.promise);
    mockStore.set(swapSelectToTokenAtom(), bnb);
    renderMarket({
      ...marketParams,
      importToToken: bnb,
      stockFunding: {
        accountKey: 'wallet|account|default',
        indexedAccountId: 'account',
      },
    });
    await act(async () => request.resolve([cachedBsc, freshNetwork]));
    expect(mockStore.get(swapSelectFromTokenAtom())).toBeUndefined();
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(bnb);
  });

  it.each(['from', 'to'] as const)(
    'preserves a user %s amount on the provisional complete pair',
    async (side) => {
      const request = deferred<ISwapNetwork[]>();
      mockGetNetworkCache.mockResolvedValue({
        data: [cachedBsc, freshNetwork],
      });
      mockFetchNetworks.mockReturnValue(request.promise);
      renderMarket({ ...marketParams, importToToken: bnb });
      await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalledTimes(1));
      const amountAtom =
        side === 'from' ? swapFromTokenAmountAtom() : swapToTokenAmountAtom();
      act(() => mockStore.set(amountAtom, { value: '7', isInput: true }));

      await act(async () =>
        request.resolve([
          { ...cachedBsc, supportSingleSwap: true },
          freshNetwork,
        ]),
      );

      expectMarketPair(bnb);
      expect(mockStore.get(swapSelectFromTokenAtom())?.networkId).toBe(
        'evm--1',
      );
      expect(mockStore.get(amountAtom)).toEqual({ value: '7', isInput: true });
    },
  );

  it('preserves a manual token change on the provisional complete pair', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockGetNetworkCache.mockResolvedValue({ data: [cachedBsc, freshNetwork] });
    mockFetchNetworks.mockReturnValue(request.promise);
    renderMarket({ ...marketParams, importToToken: bnb });
    await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalledTimes(1));
    act(() => mockStore.set(swapSelectFromTokenAtom(), marketToken));

    await act(async () =>
      request.resolve([
        { ...cachedBsc, supportSingleSwap: true },
        freshNetwork,
      ]),
    );

    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(marketToken);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(bnb);
  });

  it('reconciles metadata updates and quote amounts without treating them as manual input', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockGetNetworkCache.mockResolvedValue({ data: [cachedBsc, freshNetwork] });
    mockFetchNetworks.mockReturnValue(request.promise);
    renderMarket({ ...marketParams, importToToken: bnb });
    await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalledTimes(1));
    act(() => {
      mockStore.set(swapSelectToTokenAtom(), { ...bnb, price: '600' });
      mockStore.set(swapToTokenAmountAtom(), { value: '7', isInput: false });
    });

    await act(async () =>
      request.resolve([
        { ...cachedBsc, supportSingleSwap: true },
        freshNetwork,
      ]),
    );

    expectMarketPair(bnb);
    expect(mockStore.get(swapSelectFromTokenAtom())?.networkId).toBe('evm--1');
    expect(mockStore.get(swapToTokenAmountAtom()).value).toBe('7');
  });

  it('does not restore an older Market intent after Stock takes ownership during the Home await', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(request.promise);
    const { rerender } = renderMarket();
    await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalledTimes(1));
    const homeAccountRequest =
      deferred<Awaited<ReturnType<typeof getLatestHomeSelectedAccountInfo>>>();
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockReturnValueOnce(homeAccountRequest.promise);
    await act(async () => request.resolve([freshNetwork]));
    rerender({ ...marketParams, swapTabSwitchType: ESwapTabSwitchType.STOCK });
    await act(async () => {});

    await act(async () => homeAccountRequest.resolve(emptyHomeAccountInfo));

    expectEmptyPair();
  });

  it.each([false, true])(
    'restores the Market pair after refreshing cached unsupported flags (warm store=%s)',
    async (warmStore) => {
      const request = deferred<ISwapNetwork[]>();
      mockFetchNetworks.mockReturnValue(request.promise);
      if (warmStore) {
        mockStore.set(swapNetworks(), [cachedNetwork]);
        mockStore.set(swapDefaultConfigStatusAtom(), 'success');
      }
      renderMarket();
      await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalledTimes(1));
      expectEmptyPair();

      await act(async () => request.resolve([freshNetwork]));

      expectMarketPair();
    },
  );

  it('restores the Market pair after a failed refresh succeeds on the existing retry', async () => {
    jest.useFakeTimers();
    mockFetchNetworks
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue([freshNetwork]);
    renderMarket();
    await act(async () => {});
    expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('failed');
    expectEmptyPair();

    await act(async () => jest.advanceTimersByTime(30_000));

    expect(mockFetchNetworks).toHaveBeenCalledTimes(2);
    expectMarketPair();
  });

  it('keeps the token and amount the user chose while the capability refresh was pending', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(request.promise);
    renderMarket({ ...marketParams, fromAmount: '12' });
    await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalledTimes(1));
    expectEmptyPair();
    const manuallySelectedToken = {
      ...marketToken,
      contractAddress: '0xmanual',
      symbol: 'MANUAL',
    };
    act(() => {
      mockStore.set(swapSelectFromTokenAtom(), manuallySelectedToken);
      mockStore.set(swapFromTokenAmountAtom(), { value: '7', isInput: true });
    });

    await act(async () => request.resolve([freshNetwork]));

    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(
      manuallySelectedToken,
    );
    expect(mockStore.get(swapSelectToTokenAtom())).toBeUndefined();
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual({
      value: '7',
      isInput: true,
    });
  });

  it('keeps a genuinely unsupported fresh Market result empty without seeding Trade defaults', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(request.promise);
    renderMarket();
    await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalledTimes(1));

    await act(async () => request.resolve([{ ...cachedNetwork }]));

    expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('success');
    expectEmptyPair();
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');
    expect(mockStore.get(swapToTokenAmountAtom()).value).toBe('');
  });

  it('keeps a manual selection made while refreshed initialization is awaiting the Home account', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(request.promise);
    const { rerender } = renderMarket();
    await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalledTimes(1));
    expectEmptyPair();
    const homeAccountRequest =
      deferred<Awaited<ReturnType<typeof getLatestHomeSelectedAccountInfo>>>();
    const getHomeAccount = jest.mocked(getLatestHomeSelectedAccountInfo);
    const homeReadsBeforeRefresh = getHomeAccount.mock.calls.length;
    getHomeAccount.mockReturnValueOnce(homeAccountRequest.promise);

    await act(async () => request.resolve([freshNetwork]));
    expect(getHomeAccount).toHaveBeenCalledTimes(homeReadsBeforeRefresh + 1);
    expectEmptyPair();
    const manuallySelectedToken = {
      ...marketToken,
      contractAddress: '0xmanual',
      symbol: 'MANUAL',
    };
    act(() => {
      mockStore.set(swapSelectToTokenAtom(), manuallySelectedToken);
      mockStore.set(swapToTokenAmountAtom(), { value: '9', isInput: true });
    });
    mockIsFocused = false;
    rerender(marketParams);
    mockIsFocused = true;
    rerender(marketParams);

    await act(async () => homeAccountRequest.resolve(emptyHomeAccountInfo));

    expect(mockStore.get(swapSelectFromTokenAtom())).toBeUndefined();
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(
      manuallySelectedToken,
    );
    expect(mockStore.get(swapToTokenAmountAtom())).toEqual({
      value: '9',
      isInput: true,
    });
  });

  it('applies a newer Market intent instead of restoring the deferred token', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(request.promise);
    const { rerender } = renderMarket();
    await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalledTimes(1));
    expectEmptyPair();
    const nextMarketToken = {
      ...marketToken,
      contractAddress: '0xnext',
      symbol: 'NEXT',
    };
    rerender({ ...marketParams, importToToken: nextMarketToken });
    await act(async () => {});

    await act(async () => request.resolve([freshNetwork]));

    expectMarketPair(nextMarketToken);
  });
});

const sol: ISwapToken = {
  networkId: 'sol--101',
  contractAddress: '',
  symbol: 'SOL',
  decimals: 9,
  isNative: true,
};
const solUsdt: ISwapToken = {
  networkId: sol.networkId,
  contractAddress: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  symbol: 'USDT',
  decimals: 6,
  isNative: false,
};
const solNetwork: ISwapNetwork = {
  ...freshNetwork,
  networkId: sol.networkId,
  symbol: 'SOL',
  name: 'Solana',
  defaultSelectTokenDetail: { from: sol, to: solUsdt },
};

describe('Market pair while the Home copy is refused as older', () => {
  const nextToken: ISwapToken = {
    ...marketToken,
    contractAddress: '0xnext',
    symbol: 'NEXT',
  };
  const lastToken: ISwapToken = {
    ...marketToken,
    contractAddress: '0xlast',
    symbol: 'LAST',
  };
  const nextParams = { ...marketParams, importToToken: nextToken };
  const homeRevision = 100;
  const ownRevision = 200;
  const noWallet: IAccountSelectorSelectedAccount = {
    walletId: undefined,
    indexedAccountId: undefined,
    othersWalletAccountId: undefined,
    focusedWallet: undefined,
    deriveType: 'default',
    networkId: 'onekeyall--0',
  };
  const homeAccount: IAccountSelectorSelectedAccount = {
    ...noWallet,
    walletId: 'hd-1',
    indexedAccountId: 'hd-1--0',
    networkId: 'evm--1',
  };
  let selectedAccount = noWallet;

  function mockHome(
    account: IAccountSelectorSelectedAccount,
    selectedAccountUpdatedAt = homeRevision,
  ) {
    const info = {
      selectedAccount: account,
      selectedAccountUpdatedAt,
      sourceRuntimeId: 'home',
    };
    jest.mocked(getLatestHomeSelectedAccountInfo).mockResolvedValue(info);
    return info;
  }

  async function setFocus(
    view: ReturnType<typeof renderMarket>,
    params: ISwapInitParams,
    isFocused: boolean,
  ) {
    mockIsFocused = isFocused;
    await act(async () => view.rerender(params));
  }

  beforeEach(() => {
    jest.clearAllMocks();
    mockFetchNetworks.mockReset().mockResolvedValue([freshNetwork, solNetwork]);
    mockGetNetworkCache
      .mockReset()
      .mockResolvedValue({ data: [freshNetwork, solNetwork] });
    // The real action writes a new array even if the order is unchanged.
    mockSwapActions.current.syncNetworksSort
      .mockReset()
      .mockImplementation(() => {
        mockStore.set(swapNetworks(), [...mockStore.get(swapNetworks())]);
      });
    selectedAccount = { ...noWallet, networkId: 'evm--1' };
    mockGetSelectedAccount
      .mockReset()
      .mockImplementation(() => selectedAccount);
    mockUpdateSelectedAccount
      .mockReset()
      .mockImplementation(async ({ builder, eventUpdatedAt, shouldCommit }) => {
        if (shouldCommit?.() === false) {
          return { outcome: ESelectionUpdateOutcome.Stale };
        }
        if (
          typeof eventUpdatedAt === 'number' &&
          eventUpdatedAt < ownRevision
        ) {
          return { outcome: ESelectionUpdateOutcome.SkipOlderEvent };
        }
        selectedAccount = builder(selectedAccount);
        return { outcome: ESelectionUpdateOutcome.Commit };
      });
    jest.mocked(getLatestHomeSelectedAccountInfo).mockReset();
    mockHome(noWallet);
    mockIsFocused = true;
    mockStore = createStore();
    mockStore.set(swapSelectFromTokenAtom(), marketParams.importFromToken);
    mockStore.set(swapSelectToTokenAtom(), marketToken);
    mockStore.set(swapInitialSelectedTokensSyncedAtom(), true);
  });

  afterEach(() => {
    mockGetSelectedAccount.mockReset();
    mockUpdateSelectedAccount.mockReset();
    mockSwapActions.current.syncNetworksSort.mockReset();
  });

  async function openMarket(params = marketParams) {
    const view = renderMarket(params);
    await waitFor(() =>
      expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success'),
    );
    await act(async () => {});
    return view;
  }

  it('follows the page without a wallet and drops the amount of the old pair', async () => {
    const view = await openMarket();
    act(() =>
      mockStore.set(swapFromTokenAmountAtom(), { value: '100', isInput: true }),
    );

    await act(async () => view.rerender(nextParams));

    expectMarketPair(nextToken);
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');
    await act(async () => view.rerender(marketParams));
    expectMarketPair(marketToken);
  });

  it('keeps an account chosen later than the Home account and moves it to the network of the next token', async () => {
    const ownAccount = { ...homeAccount, indexedAccountId: 'hd-1--1' };
    const ownContext = {
      accountKey: 'hd-1|hd-1--1|default',
      networkId: 'evm--1',
      swapType: ESwapTabSwitchType.SWAP,
      updatedAt: 1,
    };
    selectedAccount = ownAccount;
    mockHome(homeAccount);
    mockStore.set(swapSelectedTokensColdStartContextAtom(), ownContext);
    const view = await openMarket();

    await act(async () =>
      view.rerender({
        ...marketParams,
        importFromToken: solUsdt,
        importNetworkId: sol.networkId,
        importToToken: sol,
      }),
    );

    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(solUsdt);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(sol);
    // The Home account was offered with its own revision only, and lost.
    expect(mockUpdateSelectedAccount).toHaveBeenCalled();
    mockUpdateSelectedAccount.mock.calls.forEach(([update]) =>
      expect(update.eventUpdatedAt).toBe(homeRevision),
    );
    expect(selectedAccount).toEqual(ownAccount);
    expect(mockStore.get(swapSelectedTokensColdStartContextAtom())).toEqual(
      ownContext,
    );
    expect(mockUpdateSelectedAccountNetwork).toHaveBeenCalledTimes(1);
    expect(mockUpdateSelectedAccountNetwork).toHaveBeenCalledWith(
      expect.objectContaining({ num: 0, networkId: sol.networkId }),
    );
  });

  it('shows only the last token after quick switches', async () => {
    const view = await openMarket();
    const homeRead =
      deferred<Awaited<ReturnType<typeof getLatestHomeSelectedAccountInfo>>>();
    const info = mockHome(noWallet);
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockReturnValue(homeRead.promise);
    const shown: (string | undefined)[] = [];
    const stop = mockStore.sub(swapSelectToTokenAtom(), () =>
      shown.push(mockStore.get(swapSelectToTokenAtom())?.symbol),
    );

    view.rerender(nextParams);
    view.rerender({ ...marketParams, importToToken: lastToken });
    await act(async () => homeRead.resolve(info));

    stop();
    expectMarketPair(lastToken);
    expect(shown).toEqual(['LAST']);
  });

  it('returns to the pair of the page from a stock', async () => {
    const stock = { ...bnb, contractAddress: '0xstock', isStock: true };
    const view = await openMarket();
    await act(async () =>
      view.rerender({
        swapSource: ESwapSource.MARKET,
        swapTabSwitchType: ESwapTabSwitchType.STOCK,
        importToToken: stock,
      }),
    );
    act(() => mockStore.set(swapSelectToTokenAtom(), stock));

    await act(async () => view.rerender(marketParams));

    expect(mockStore.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.SWAP);
    expectMarketPair(marketToken);
  });

  it.each(['done', 'provisional'])(
    'imports a token again on the way back to it (first import %s)',
    async (firstImport) => {
      const request = deferred<ISwapNetwork[]>();
      if (firstImport === 'provisional') {
        mockFetchNetworks.mockReturnValue(request.promise);
      }
      // A wallet was connected for the first token and is gone for the next.
      mockHome(homeAccount, ownRevision + 1);
      const view = renderMarket();
      await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalledTimes(1));
      await act(async () => {});
      expect(selectedAccount).toEqual(homeAccount);
      expectMarketPair(marketToken);
      mockHome(noWallet);

      await act(async () => view.rerender(nextParams));
      expectMarketPair(nextToken);
      await act(async () => request.resolve([freshNetwork, solNetwork]));
      await act(async () => view.rerender(marketParams));

      expectMarketPair(marketToken);
    },
  );

  it('sets the pair once and keeps a token picked afterwards', async () => {
    const view = await openMarket();
    mockSwapActions.current.syncNetworksSort.mockClear();
    await act(async () => view.rerender(nextParams));
    expect(mockSwapActions.current.syncNetworksSort).toHaveBeenCalledTimes(1);

    act(() => mockStore.set(swapSelectFromTokenAtom(), bnb));
    await setFocus(view, nextParams, false);
    await setFocus(view, nextParams, true);

    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(bnb);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(nextToken);
    expect(mockSwapActions.current.syncNetworksSort).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    'corrects a pair from cached network support only while it is unchanged (picked=%s)',
    async (picked) => {
      const request = deferred<ISwapNetwork[]>();
      mockGetNetworkCache.mockResolvedValue({ data: [cachedNetwork] });
      mockFetchNetworks.mockReturnValue(request.promise);
      renderMarket();
      await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalledTimes(1));
      expectEmptyPair();
      if (picked) {
        act(() => mockStore.set(swapSelectToTokenAtom(), nextToken));
      }

      await act(async () => request.resolve([freshNetwork]));

      if (picked) {
        expect(mockStore.get(swapSelectFromTokenAtom())).toBeUndefined();
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(nextToken);
      } else {
        expectMarketPair();
      }
    },
  );

  it('brings the pair back after a wallet connects', async () => {
    const view = await openMarket();
    await act(async () => view.rerender(nextParams));
    act(() =>
      mockStore.set(swapFromTokenAmountAtom(), { value: '100', isInput: true }),
    );

    // The connect dialog covers the page while Home gets its first account.
    await setFocus(view, nextParams, false);
    const connected = mockHome(homeAccount, ownRevision + 1);
    await act(async () => {
      appEventBus.emit(EAppEventBusNames.AccountSelectorSelectedAccountUpdate, {
        ...connected,
        sceneName: EAccountSelectorSceneName.home,
        num: 0,
      });
    });
    await setFocus(view, nextParams, true);

    expect(selectedAccount).toEqual(homeAccount);
    expectMarketPair(nextToken);
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');
  });

  it.each(['blur', 'unmount'])(
    'leaves the pair alone when the page is left during the copy (%s)',
    async (change) => {
      const view = await openMarket();
      const homeRead =
        deferred<
          Awaited<ReturnType<typeof getLatestHomeSelectedAccountInfo>>
        >();
      const info = mockHome(noWallet);
      jest
        .mocked(getLatestHomeSelectedAccountInfo)
        .mockReturnValue(homeRead.promise);
      view.rerender(nextParams);
      if (change === 'unmount') {
        view.unmount();
      } else {
        await setFocus(view, nextParams, false);
      }

      await act(async () => homeRead.resolve(info));

      expectMarketPair(marketToken);
      if (change === 'blur') {
        await setFocus(view, nextParams, true);
        expectMarketPair(nextToken);
      }
    },
  );

  it.each([
    ESelectionUpdateOutcome.Stale,
    ESelectionUpdateOutcome.SkipEmpty,
    ESelectionUpdateOutcome.SkipEqualEventConflict,
    ESelectionUpdateOutcome.SkipUnversionedEvent,
    // Accepted, but another selection has replaced it meanwhile.
    ESelectionUpdateOutcome.Commit,
  ])('ends the run on every other refusal (%s)', async (outcome) => {
    const view = await openMarket();
    mockHome(homeAccount);
    mockUpdateSelectedAccount.mockReset().mockResolvedValue({ outcome });

    await act(async () => view.rerender(nextParams));

    expect(mockUpdateSelectedAccount).toHaveBeenCalled();
    expectMarketPair(marketToken);
  });

  it.each<[string, Partial<ISwapInitParams>]>([
    ['a Market entry without a direction', { marketSwapDirection: undefined }],
    ['a stock', { importToToken: { ...nextToken, isStock: true } }],
    [
      'the token details',
      { swapSource: ESwapSource.TOKEN_DETAIL, marketSwapDirection: undefined },
    ],
    [
      'the token list of the wallet home',
      {
        swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
        marketSwapDirection: undefined,
      },
    ],
    [
      'an entry without a source',
      { swapSource: undefined, marketSwapDirection: undefined },
    ],
  ])('ends the run for %s', async (_entry, change) => {
    const view = await openMarket();

    await act(async () => view.rerender({ ...nextParams, ...change }));

    expect(mockUpdateSelectedAccount).toHaveBeenCalled();
    expectMarketPair(marketToken);
  });
});

describe('asset entry default counterpart ownership', () => {
  const btc: ISwapToken = {
    networkId: 'btc--0',
    contractAddress: '',
    symbol: 'BTC',
    decimals: 8,
    isNative: true,
  };
  const btcNetwork: ISwapNetwork = {
    ...freshNetwork,
    networkId: btc.networkId,
    symbol: 'BTC',
    name: 'Bitcoin',
    supportSingleSwap: false,
    defaultSelectTokenDetail: { from: btc, to: bnb },
  };
  const btcNetworks = [btcNetwork, cachedBsc, freshNetwork];

  beforeEach(() => {
    jest.clearAllMocks();
    mockStore = createStore();
    mockIsFocused = true;
    mockFetchNetworks.mockReset();
    mockGetNetworkCache.mockResolvedValue({ data: [] });
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockResolvedValue(emptyHomeAccountInfo);
  });

  afterEach(() => jest.useRealTimers());

  it('waits for the BTC asset entry API pair and preserves the entered amount', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(request.promise);
    renderMarket({
      importFromToken: btc,
      swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
    });
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(btc),
    );
    expect(mockStore.get(swapSelectToTokenAtom())).toBeUndefined();
    act(() =>
      mockStore.set(swapFromTokenAmountAtom(), {
        value: '0.25',
        isInput: true,
      }),
    );
    await act(async () => request.resolve(btcNetworks));
    await waitFor(() =>
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(bnb),
    );
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(btc);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual({
      value: '0.25',
      isInput: true,
    });
  });

  it.each([false, true])(
    'keeps the BTC fallback after timeout and a late response (cached=%s)',
    async (cached) => {
      jest.useFakeTimers();
      const request = deferred<ISwapNetwork[]>();
      mockFetchNetworks.mockReturnValue(request.promise);
      mockGetNetworkCache.mockResolvedValue({
        data: cached ? btcNetworks : [],
      });
      renderMarket({
        importFromToken: btc,
        swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
      });
      await act(async () => {});
      await act(async () => jest.advanceTimersByTime(2000));
      expect(mockStore.get(swapSelectToTokenAtom())?.symbol).toBe('ETH');
      await act(async () => request.resolve(btcNetworks));
      expect(mockStore.get(swapSelectToTokenAtom())?.symbol).toBe('ETH');
    },
  );

  it('falls back to ETH when the configured BTC target network is unsupported', async () => {
    mockFetchNetworks.mockResolvedValue([
      btcNetwork,
      { ...cachedBsc, supportCrossChainSwap: false },
      freshNetwork,
    ]);
    renderMarket({
      importFromToken: btc,
      swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
    });
    await waitFor(() =>
      expect(mockStore.get(swapSelectToTokenAtom())?.symbol).toBe('ETH'),
    );
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(btc);
  });

  it.each([false, true])(
    'falls back to ETH when BTC configuration fails (cached=%s)',
    async (cached) => {
      mockGetNetworkCache.mockResolvedValue({
        data: cached ? btcNetworks : [],
      });
      mockFetchNetworks.mockRejectedValue(new Error('offline'));
      renderMarket({
        importFromToken: btc,
        swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
      });
      await waitFor(() =>
        expect(mockStore.get(swapSelectToTokenAtom())?.symbol).toBe('ETH'),
      );
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(btc);
    },
  );

  it('does not overwrite a manual BTC counterpart when configuration arrives', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(request.promise);
    renderMarket({
      importFromToken: btc,
      swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
    });
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(btc),
    );
    const manualToken = { ...bnb, contractAddress: 'manual', isNative: false };
    act(() => mockStore.set(swapSelectToTokenAtom(), manualToken));
    await act(async () => request.resolve(btcNetworks));
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(manualToken);
  });

  it.each([ESwapSource.WALLET_HOME_TOKEN_LIST, ESwapSource.TOKEN_DETAIL])(
    'uses the API counterpart for %s while retaining the clicked SOL',
    async (swapSource) => {
      mockFetchNetworks.mockResolvedValue([solNetwork]);
      renderMarket({
        importFromToken: sol,
        importNetworkId: sol.networkId,
        swapSource,
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
      });
      await waitFor(() =>
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(solUsdt),
      );
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(sol);
    },
  );

  it('falls back locally when networks refresh fails', async () => {
    mockGetNetworkCache.mockResolvedValue({ data: [solNetwork] });
    mockFetchNetworks.mockRejectedValue(new Error('offline'));
    renderMarket({
      importFromToken: sol,
      swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
    });
    await waitFor(() =>
      expect(mockStore.get(swapSelectToTokenAtom())?.symbol).toBe('USDC'),
    );
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(sol);
  });

  it.each([ESwapSource.WALLET_HOME_TOKEN_LIST, ESwapSource.TOKEN_DETAIL])(
    'waits for the configured counterpart without clearing the entry or amount for %s',
    async (swapSource) => {
      const request = deferred<ISwapNetwork[]>();
      mockFetchNetworks.mockReturnValue(request.promise);
      renderMarket({
        importFromToken: sol,
        swapSource,
      });
      await waitFor(() =>
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(sol),
      );
      expect(mockStore.get(swapSelectToTokenAtom())).toBeUndefined();
      act(() =>
        mockStore.set(swapFromTokenAmountAtom(), {
          value: '0.25',
          isInput: true,
        }),
      );
      await act(async () => request.resolve([solNetwork]));
      await waitFor(() =>
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(solUsdt),
      );
      expect(mockStore.get(swapFromTokenAmountAtom())).toEqual({
        value: '0.25',
        isInput: true,
      });
    },
  );

  it('does not use a network-config cache as a selected-pair cache', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(request.promise);
    mockGetNetworkCache.mockResolvedValue({ data: [solNetwork] });
    renderMarket({
      importFromToken: sol,
      swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
    });
    await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalled());
    expect(mockStore.get(swapSelectToTokenAtom())).toBeUndefined();
    expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('pending');
    await act(async () => request.resolve([solNetwork]));
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(solUsdt);
  });

  it.each([
    { previousStatus: 'success', manualSelection: false },
    { previousStatus: 'failed', manualSelection: true },
  ] as const)(
    'refreshes a previous $previousStatus result, preserving manual selection=$manualSelection',
    async ({ previousStatus, manualSelection }) => {
      const request = deferred<ISwapNetwork[]>();
      const cached = {
        ...solNetwork,
        defaultSelectTokenDetail: {
          from: sol,
          to: swapDefaultSetTokens[sol.networkId].toToken,
        },
      };
      mockStore.set(swapNetworks(), [cached]);
      mockStore.set(swapDefaultConfigStatusAtom(), previousStatus);
      mockGetNetworkCache.mockResolvedValue({ data: [cached] });
      mockFetchNetworks.mockReturnValue(request.promise);
      renderMarket({
        importFromToken: sol,
        importNetworkId: sol.networkId,
        swapSource: ESwapSource.TOKEN_DETAIL,
      });
      await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalled());
      expect(mockStore.get(swapSelectToTokenAtom())).toBeUndefined();
      expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('pending');
      const manualToken = { ...solUsdt, contractAddress: 'manual-token' };
      if (manualSelection) {
        act(() => mockStore.set(swapSelectToTokenAtom(), manualToken));
      }
      await act(async () => request.resolve([solNetwork]));
      await waitFor(() =>
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(
          manualSelection ? manualToken : solUsdt,
        ),
      );
    },
  );

  it.each(['success', 'failed'] as const)(
    'settles the empty counterpart after %s when no default exists',
    async (status) => {
      const request = deferred<ISwapNetwork[]>();
      mockFetchNetworks.mockReturnValue(request.promise);
      const tokenWithoutDefaults = { ...sol, networkId: 'missing--1' };
      renderMarket({
        importFromToken: tokenWithoutDefaults,
        swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
      });
      await waitFor(() =>
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(
          tokenWithoutDefaults,
        ),
      );
      expect(mockStore.get(swapSelectToTokenAtom())).toBeUndefined();
      expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('pending');
      await act(async () => {
        if (status === 'failed') {
          request.reject(new OneKeyLocalError('offline'));
        } else {
          request.resolve([
            {
              ...solNetwork,
              networkId: tokenWithoutDefaults.networkId,
              defaultSelectTokenDetail: undefined,
            },
          ]);
        }
      });
      await waitFor(() =>
        expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true),
      );
      expect(mockStore.get(swapSelectToTokenAtom())).toBeUndefined();
    },
  );

  it('does not replace a manual selection made before an empty cache finishes loading', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(request.promise);
    renderMarket({
      importFromToken: sol,
      swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
    });
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(sol),
    );
    const manual = {
      ...solUsdt,
      contractAddress: 'manual-token',
      symbol: 'MANUAL',
    };
    act(() => mockStore.set(swapSelectToTokenAtom(), manual));
    await act(async () => request.resolve([solNetwork]));
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(manual);
  });

  it('keeps an explicitly imported pair even when the API default differs', async () => {
    mockFetchNetworks.mockResolvedValue([solNetwork]);
    const explicitTo = swapDefaultSetTokens[sol.networkId].toToken;
    renderMarket({
      importFromToken: sol,
      importToToken: explicitTo,
      swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
    });
    await waitFor(() =>
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(explicitTo),
    );
  });

  it.each([ESwapSource.WALLET_HOME_TOKEN_LIST, ESwapSource.TOKEN_DETAIL])(
    'keeps manual To when the first active %s init starts with settled config',
    async (swapSource) => {
      mockIsFocused = false;
      mockFetchNetworks.mockResolvedValue([solNetwork]);
      const params: ISwapInitParams = {
        importFromToken: sol,
        importNetworkId: sol.networkId,
        swapSource,
      };
      const { rerender } = renderMarket(params);
      await waitFor(() =>
        expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('success'),
      );
      const home =
        deferred<
          Awaited<ReturnType<typeof getLatestHomeSelectedAccountInfo>>
        >();
      jest
        .mocked(getLatestHomeSelectedAccountInfo)
        .mockReturnValue(home.promise);
      mockIsFocused = true;
      rerender(params);
      await waitFor(() =>
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(solUsdt),
      );
      const manualTo = { ...solUsdt, contractAddress: 'manual' };
      act(() => {
        mockStore.set(swapSelectToTokenAtom(), manualTo);
        mockStore.set(swapFromTokenAmountAtom(), {
          value: '0.25',
          isInput: true,
        });
      });
      await act(async () => home.resolve(emptyHomeAccountInfo));
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(sol);
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(manualTo);
      expect(mockStore.get(swapFromTokenAmountAtom())).toEqual({
        value: '0.25',
        isInput: true,
      });
    },
  );

  it('keeps a consumed Market pair and amount when the configured counterpart refreshes', async () => {
    mockFetchNetworks.mockResolvedValue([freshNetwork]);
    const { rerender } = renderMarket();
    await waitFor(() =>
      expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('success'),
    );
    await waitFor(() =>
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken),
    );
    const manualFrom = {
      ...marketParams.importFromToken!,
      contractAddress: 'manual',
      symbol: 'MANUAL',
    };
    act(() => {
      mockStore.set(swapSelectFromTokenAtom(), manualFrom);
      mockStore.set(swapFromTokenAmountAtom(), { value: '8', isInput: true });
    });
    rerender({
      ...marketParams,
      importFromToken: { ...manualFrom, contractAddress: 'new-config' },
    });
    await act(async () => {});
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(manualFrom);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual({
      value: '8',
      isInput: true,
    });
  });

  it('waits without a pair cache and displays the configured pair directly', async () => {
    mockStore.set(swapSelectToTokenAtom(), undefined);
    mockStore.set(swapInitialSelectedTokensSyncedAtom(), false);
    mockGetNetworkCache.mockResolvedValue({ data: [] });
    const request = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(request.promise);
    renderMarket({});
    await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalled());
    expectEmptyPair();
    expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('pending');
    const usdt: ISwapToken = {
      ...swapDefaultSetTokens['evm--1'].toToken!,
      symbol: 'USDT',
      contractAddress: 'usdt',
    };
    await act(async () =>
      request.resolve([
        {
          ...freshNetwork,
          defaultSelectTokenDetail: {
            from: swapDefaultSetTokens['evm--1'].fromToken,
            to: usdt,
          },
        },
      ]),
    );
    expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('success');
  });

  it('does not change account network or mode after an automatic Market intent was consumed', async () => {
    mockFetchNetworks.mockResolvedValue([freshNetwork]);
    const { rerender } = renderMarket();
    await waitFor(() =>
      expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('success'),
    );
    await waitFor(() =>
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken),
    );
    act(() => mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT));
    mockUpdateSelectedAccountNetwork.mockClear();
    rerender({
      ...marketParams,
      importFromToken: solUsdt,
      importNetworkId: solUsdt.networkId,
      swapTabSwitchType: ESwapTabSwitchType.BRIDGE,
    });
    await act(async () => {});
    expect(mockUpdateSelectedAccountNetwork).not.toHaveBeenCalled();
    expect(mockStore.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.LIMIT);
  });

  it('does not resume an asset import after the user changes mode during Home await', async () => {
    mockIsFocused = false;
    mockFetchNetworks.mockResolvedValue([solNetwork]);
    const params: ISwapInitParams = {
      importFromToken: sol,
      swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
    };
    const { rerender } = renderMarket(params);
    await waitFor(() =>
      expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('success'),
    );
    const home =
      deferred<Awaited<ReturnType<typeof getLatestHomeSelectedAccountInfo>>>();
    jest.mocked(getLatestHomeSelectedAccountInfo).mockReturnValue(home.promise);
    mockIsFocused = true;
    rerender(params);
    await waitFor(() =>
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(solUsdt),
    );
    act(() => {
      mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
      mockStore.set(swapToTokenAmountAtom(), { value: '7', isInput: true });
    });
    await act(async () => home.resolve(emptyHomeAccountInfo));
    expect(mockStore.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.LIMIT);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(solUsdt);
    expect(mockStore.get(swapToTokenAmountAtom())).toEqual({
      value: '7',
      isInput: true,
    });
  });

  it.each([
    ESwapTabSwitchType.SWAP,
    ESwapTabSwitchType.LIMIT,
    ESwapTabSwitchType.STOCK,
  ])(
    'preserves same-mode Details input without importing a previous %s draft',
    async (oldType) => {
      mockStore.set(swapSelectFromTokenAtom(), sol);
      mockStore.set(swapSelectToTokenAtom(), solUsdt);
      mockStore.set(swapFromTokenAmountAtom(), {
        value: '0.25',
        isInput: true,
      });
      mockStore.set(swapTypeSwitchAtom(), oldType);
      mockFetchNetworks.mockResolvedValue([solNetwork]);
      const switchMode = jest
        .spyOn(mockSwapActions.current, 'swapTypeSwitchAction')
        .mockImplementation((type) => {
          mockStore.set(swapTypeSwitchAtom(), type);
          // The actual action restores the destination mode's saved pair/amount.
          mockStore.set(swapFromTokenAmountAtom(), {
            value: '7',
            isInput: true,
          });
        });
      renderMarket({
        importFromToken: sol,
        importNetworkId: sol.networkId,
        swapSource: ESwapSource.TOKEN_DETAIL,
      });
      await waitFor(() =>
        expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('success'),
      );
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(sol);
      expect(mockStore.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.SWAP);
      expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe(
        oldType === ESwapTabSwitchType.SWAP ? '0.25' : '',
      );
      switchMode.mockRestore();
    },
  );

  it('cancels the old Home continuation when the automatic Market counterpart changes', async () => {
    mockIsFocused = false;
    mockFetchNetworks.mockResolvedValue([
      freshNetwork,
      { ...solNetwork, supportCrossChainSwap: true },
    ]);
    const { rerender } = renderMarket();
    await waitFor(() =>
      expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('success'),
    );
    const oldHome =
      deferred<Awaited<ReturnType<typeof getLatestHomeSelectedAccountInfo>>>();
    const newHome =
      deferred<Awaited<ReturnType<typeof getLatestHomeSelectedAccountInfo>>>();
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockReturnValue(oldHome.promise);
    mockIsFocused = true;
    rerender(marketParams);
    await act(async () => {});
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockReturnValue(newHome.promise);
    rerender({
      ...marketParams,
      importFromToken: solUsdt,
      importNetworkId: solUsdt.networkId,
      swapTabSwitchType: ESwapTabSwitchType.BRIDGE,
    });
    await act(async () => oldHome.resolve(emptyHomeAccountInfo));
    expect(mockStore.get(swapSelectFromTokenAtom())).not.toEqual(
      marketParams.importFromToken,
    );
    await act(async () => newHome.resolve(emptyHomeAccountInfo));
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(solUsdt),
    );
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken);
  });
});

describe('automatic default pair ownership', () => {
  const selectedAccount = {
    walletId: 'ok64946-wallet',
    indexedAccountId: 'ok64946-account',
    deriveType: 'default',
    networkId: 'sol--101',
  } as const;
  const activeAccount = {
    ready: true,
    wallet: { id: selectedAccount.walletId },
    indexedAccount: { id: selectedAccount.indexedAccountId },
    deriveType: selectedAccount.deriveType,
    network: { id: selectedAccount.networkId },
  };
  const accountSelectorMock = jest.requireMock<{
    useActiveAccount: () => { activeAccount: typeof activeAccount };
    useSelectedAccount: () => { selectedAccount: typeof selectedAccount };
  }>('../../../states/jotai/contexts/accountSelector');
  const configuredNetwork: ISwapNetwork = {
    ...solNetwork,
    defaultSelectTokenDetail: { from: solUsdt, to: sol },
  };
  const entries: { label: string; params: ISwapInitParams }[] = [
    { label: 'root Trade', params: {} },
    {
      label: 'Wallet Home network-only modal',
      params: {
        swapSource: ESwapSource.WALLET_HOME,
        importNetworkId: sol.networkId,
      },
    },
  ];
  async function startPendingEntry(
    params: ISwapInitParams,
    cachedPair: boolean | 'from-only' = true,
    pendingDraft?: Parameters<typeof useSwapInit>[1],
  ) {
    const defaults = buildSwapDefaultSelectedTokensFromHomeAccount({
      homeSelectedAccount: selectedAccount,
      swapType: ESwapTabSwitchType.SWAP,
      swapNetworks: [],
      defaultConfigStatus: 'failed',
    });
    if (!defaults?.fromToken || !defaults.toToken) {
      throw new OneKeyLocalError('SOL automatic default fixture unavailable');
    }
    const context =
      cachedPair === 'from-only'
        ? { ...defaults.context, defaultTokenSeed: undefined }
        : defaults.context;
    mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    mockStore.set(
      swapSelectFromTokenAtom(),
      cachedPair ? defaults.fromToken : undefined,
    );
    mockStore.set(
      swapSelectToTokenAtom(),
      cachedPair === true ? defaults.toToken : undefined,
    );
    mockStore.set(
      swapSelectedTokensColdStartContextAtom(),
      cachedPair ? context : undefined,
    );
    mockStore.set(swapInitialSelectedTokensSyncedAtom(), false);
    mockStore.set(swapDefaultConfigStatusAtom(), 'pending');
    mockStore.set(swapFromTokenAmountAtom(), { value: '', isInput: false });
    mockStore.set(swapToTokenAmountAtom(), { value: '', isInput: false });
    const request = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(request.promise);
    const view = renderMarket(params, undefined, pendingDraft);
    await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalledTimes(1));
    if (mockIsFocused) {
      await waitFor(() =>
        expect(getLatestHomeSelectedAccountInfo).toHaveBeenCalled(),
      );
    }
    await act(async () => {});
    return { defaults, request, view };
  }
  beforeEach(() => {
    jest.clearAllMocks();
    mockStore = createStore();
    mockIsFocused = true;
    mockFetchNetworks.mockReset();
    mockGetNetworkCache.mockResolvedValue({ data: [] });
    mockSwapActions.current.syncNetworksSort.mockReset();
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockReset()
      .mockResolvedValue(emptyHomeAccountInfo);
    jest
      .spyOn(accountSelectorMock, 'useActiveAccount')
      .mockReturnValue({ activeAccount });
    jest
      .spyOn(accountSelectorMock, 'useSelectedAccount')
      .mockReturnValue({ selectedAccount });
    const addressInfoMock = jest.requireMock<{
      useSwapAddressInfo: () => {
        networkId: string;
        accountInfo: { ready: boolean };
      };
    }>('./useSwapAccount');
    jest.spyOn(addressInfoMock, 'useSwapAddressInfo').mockReturnValue({
      networkId: sol.networkId,
      accountInfo: { ready: true },
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });
  async function finish(
    request: ReturnType<typeof deferred<ISwapNetwork[]>>,
    networks = [configuredNetwork],
  ) {
    await act(async () => request.resolve(networks));
    await waitFor(() =>
      expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('success'),
    );
    await act(async () => {});
  }
  it('keeps an imported counterpart loading until entry initialization has written the pair', async () => {
    const { request } = await startPendingEntry(
      {
        importFromToken: sol,
        swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
      },
      false,
    );
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(sol);
    expect(
      mockStore.get(swapSelectedTokensColdStartContextAtom()),
    ).toBeDefined();
    expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(false);

    const completedCounterparts: (ISwapToken | undefined)[] = [];
    const recordCompletedCounterpart = () => {
      if (
        mockStore.get(swapDefaultConfigStatusAtom()) !== 'pending' &&
        mockStore.get(swapInitialSelectedTokensSyncedAtom())
      ) {
        completedCounterparts.push(mockStore.get(swapSelectToTokenAtom()));
      }
    };
    const unsubscribe = [
      mockStore.sub(swapDefaultConfigStatusAtom(), recordCompletedCounterpart),
      mockStore.sub(
        swapInitialSelectedTokensSyncedAtom(),
        recordCompletedCounterpart,
      ),
      mockStore.sub(swapSelectToTokenAtom(), recordCompletedCounterpart),
    ];
    try {
      await finish(request);
      expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(solUsdt);
      expect(completedCounterparts.length).toBeGreaterThan(0);
      expect(completedCounterparts).not.toContain(undefined);
    } finally {
      unsubscribe.forEach((stop) => stop());
    }
  });
  it.each(entries)(
    '$label adopts fresh defaults for an untouched automatic pair',
    async ({ params }) => {
      const { defaults, request } = await startPendingEntry(params);
      const seedWhilePending = mockStore.get(
        swapSelectedTokensColdStartContextAtom(),
      )?.defaultTokenSeed;
      await finish(request);
      expect({
        seedWhilePending,
        from: mockStore.get(swapSelectFromTokenAtom()),
        to: mockStore.get(swapSelectToTokenAtom()),
      }).toEqual({
        seedWhilePending: defaults.context.defaultTokenSeed,
        from: solUsdt,
        to: sol,
      });
    },
  );
  it.each(['active', 'unmount', 'refocus'])(
    'waits for the Home owner before importing a network (%s)',
    async (lifecycle) => {
      const homeRead =
        deferred<
          Awaited<ReturnType<typeof getLatestHomeSelectedAccountInfo>>
        >();
      jest
        .mocked(getLatestHomeSelectedAccountInfo)
        .mockReturnValue(homeRead.promise);
      const addressInfoMock = jest.requireMock<{
        useSwapAddressInfo: () => {
          networkId: string;
          accountInfo: { ready: boolean };
        };
      }>('./useSwapAccount');
      jest.spyOn(addressInfoMock, 'useSwapAddressInfo').mockReturnValue({
        networkId: 'evm--1',
        accountInfo: { ready: true },
      });
      mockUpdateSelectedAccountNetwork.mockClear();
      const entryParams = {
        swapSource: ESwapSource.WALLET_HOME,
        importNetworkId: sol.networkId,
      };
      const { request, view } = await startPendingEntry(
        entryParams,
        lifecycle !== 'active',
      );
      expect(mockUpdateSelectedAccountNetwork).not.toHaveBeenCalled();
      if (lifecycle === 'unmount') view.unmount();
      if (lifecycle === 'refocus') {
        mockIsFocused = false;
        view.rerender(entryParams);
        mockIsFocused = true;
        view.rerender(entryParams);
      }
      await act(async () => homeRead.resolve(emptyHomeAccountInfo));
      if (lifecycle === 'unmount') {
        expect(mockUpdateSelectedAccountNetwork).not.toHaveBeenCalled();
      } else {
        expect(mockUpdateSelectedAccountNetwork).toHaveBeenCalledWith(
          expect.objectContaining({
            networkId: sol.networkId,
            reason: 'swapImportNetworkSync',
            shouldCommit: expect.any(Function),
          }),
        );
        view.unmount();
      }
      await act(async () => request.resolve([configuredNetwork]));
    },
  );
  it.each(
    entries.flatMap((entry) => [
      { ...entry, direction: ESwapDirectionType.FROM },
      { ...entry, direction: ESwapDirectionType.TO },
    ]),
  )(
    '$label preserves a manual $direction token after fresh defaults arrive',
    async ({ params, direction }) => {
      const { defaults, request } = await startPendingEntry(params);
      const tokenAtom =
        direction === ESwapDirectionType.FROM
          ? swapSelectFromTokenAtom()
          : swapSelectToTokenAtom();
      await act(async () => {
        mockStore.set(tokenAtom, solUsdt);
      });
      await finish(request);
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(
        direction === ESwapDirectionType.FROM ? solUsdt : defaults.fromToken,
      );
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(
        direction === ESwapDirectionType.TO ? solUsdt : defaults.toToken,
      );
    },
  );
  it.each(
    entries.flatMap((entry) => [
      { ...entry, direction: ESwapDirectionType.FROM },
      { ...entry, direction: ESwapDirectionType.TO },
    ]),
  )(
    '$label preserves a pair owned by a nonempty $direction amount',
    async ({ params, direction }) => {
      const amountAtom =
        direction === ESwapDirectionType.FROM
          ? swapFromTokenAmountAtom()
          : swapToTokenAmountAtom();
      const { defaults, request } = await startPendingEntry(params);
      await act(async () => {
        mockStore.set(amountAtom, { value: '0.25', isInput: true });
      });
      await finish(request);
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(
        defaults.fromToken,
      );
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(defaults.toToken);
      expect(mockStore.get(amountAtom)).toEqual({
        value: '0.25',
        isInput: true,
      });
    },
  );

  it('adopts settled defaults on the first focused Wallet Home initialization', async () => {
    mockIsFocused = false;
    const params: ISwapInitParams = {
      swapSource: ESwapSource.WALLET_HOME,
      importNetworkId: sol.networkId,
    };
    const { defaults, request, view } = await startPendingEntry(params);
    await finish(request);
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(
      defaults.fromToken,
    );
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(defaults.toToken);
    mockIsFocused = true;
    view.rerender(params);
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(solUsdt),
    );
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(sol);
  });

  it('preserves an explicitly imported pair when the configuration differs', async () => {
    const { request } = await startPendingEntry({
      swapSource: ESwapSource.WALLET_HOME,
      importNetworkId: sol.networkId,
      importFromToken: sol,
      importToToken: solUsdt,
    });
    await finish(request);
    await waitFor(() =>
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(solUsdt),
    );
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(sol);
    expect(
      mockStore.get(swapSelectedTokensColdStartContextAtom())?.defaultTokenSeed,
    ).toBeUndefined();
  });

  it('preserves the pair and amount supplied by a network-only entry', async () => {
    const { defaults, request } = await startPendingEntry({
      swapSource: ESwapSource.WALLET_HOME,
      importNetworkId: sol.networkId,
      fromAmount: '0.25',
    });
    await finish(request);
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(
      defaults.fromToken,
    );
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(defaults.toToken);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual({
      value: '0.25',
      isInput: true,
    });
    expect(
      mockStore.get(swapSelectedTokensColdStartContextAtom())?.defaultTokenSeed,
    ).toBeUndefined();
  });

  const editedAmount = { isInput: true, value: '7' };
  async function openMarketDraft(
    fromToken?: ISwapToken,
    toToken?: ISwapToken,
    importNetworkId = sol.networkId,
  ) {
    mockGetNetworkCache.mockResolvedValue({ data: [solNetwork, freshNetwork] });
    const draft = {
      current: {
        fromToken,
        toToken,
        fromTokenAmount: { isInput: true, value: '0.25' },
        toTokenAmount: { isInput: false, value: '' },
      },
    };
    const { request } = await startPendingEntry(
      { swapSource: ESwapSource.MARKET, importNetworkId },
      toToken ? true : 'from-only',
      draft,
    );
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');
    return { request, draft };
  }

  it.each([
    ['matching', sol, solUsdt, '0.25'],
    ['unsupported', sol, solUsdt, ''],
    ['reversed', solUsdt, sol, ''],
    ['edited', sol, solUsdt, '7'],
    ['one-sided', sol, undefined, '0.25'],
    ['replacement', sol, solUsdt, '7'],
  ] as const)(
    'settles a network-only Market draft against the final pair (%s)',
    async (scenario, from, to, expected) => {
      const { request, draft } = await openMarketDraft(from, to);
      const eth = swapDefaultSetTokens['evm--1'].fromToken;
      act(() => {
        if (scenario === 'replacement') {
          mockStore.set(swapSelectFromTokenAtom(), eth);
          mockStore.set(swapSelectToTokenAtom(), marketToken);
        }
        if (['replacement', 'edited', 'unsupported'].includes(scenario))
          mockStore.set(swapFromTokenAmountAtom(), editedAmount);
      });
      const supported =
        scenario !== 'unsupported' && scenario !== 'replacement';
      await finish(request, [
        {
          ...solNetwork,
          supportSingleSwap: supported,
          supportCrossChainSwap: supported,
        },
        freshNetwork,
      ]);
      if (scenario === 'unsupported') expectEmptyPair();
      if (scenario === 'replacement') {
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(eth);
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken);
      }
      expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe(expected);
      expect(draft.current).toBeUndefined();
    },
  );

  it.each([
    ['supported', solNetwork, [solNetwork], '0.25'],
    ['missing', solNetwork, [freshNetwork], ''],
    ['failed', solNetwork, undefined, ''],
    ['edited', freshNetwork, [solNetwork], '7'],
  ] as const)(
    'validates a parked Market draft after the defaults deadline (%s)',
    async (scenario, entry, response, expected) => {
      jest.useFakeTimers();
      const { fromToken, toToken } = swapDefaultSetTokens[sol.networkId];
      const { request, draft } = await openMarketDraft(
        fromToken,
        toToken,
        entry.networkId,
      );
      await act(async () => jest.advanceTimersByTimeAsync(2100));
      expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('failed');
      expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
      expect(draft.current).toBeDefined();
      expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');
      if (scenario === 'edited')
        act(() => mockStore.set(swapFromTokenAmountAtom(), editedAmount));
      await act(async () => {
        if (response) request.resolve([...response]);
        else request.reject(new OneKeyLocalError('offline'));
      });
      expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe(expected);
      expect(draft.current).toBeUndefined();
      if (scenario === 'missing') expectEmptyPair();
      if (scenario === 'edited') {
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(toToken);
      }
    },
  );

  it('clears the pair when the imported network does not support Swap', async () => {
    const { request } = await startPendingEntry({
      swapSource: ESwapSource.WALLET_HOME,
      importNetworkId: sol.networkId,
    });
    await finish(request, [
      {
        ...configuredNetwork,
        supportSingleSwap: false,
        supportCrossChainSwap: false,
      },
    ]);
    await waitFor(expectEmptyPair);
  });
});

describe('empty Swap bootstrap with a newer restored account revision', () => {
  const homeSelectedAccount: IAccountSelectorSelectedAccount = {
    walletId: 'bootstrap-wallet',
    indexedAccountId: 'bootstrap-account',
    othersWalletAccountId: undefined,
    focusedWallet: undefined,
    deriveType: 'default',
    networkId: 'onekeyall--0',
  };
  const homeInfo = {
    selectedAccount: homeSelectedAccount,
    selectedAccountUpdatedAt: 100,
    sourceRuntimeId: 'bootstrap-runtime',
  };
  const configuredTo: ISwapToken = { ...marketToken, symbol: 'CONFIGURED' };
  const configuredNetwork: ISwapNetwork = {
    ...freshNetwork,
    defaultSelectTokenDetail: {
      from: {
        networkId: 'evm--1',
        contractAddress: '',
        symbol: 'ETH',
        decimals: 18,
        isNative: true,
      },
      to: configuredTo,
    },
  };
  let selectedAccount: IAccountSelectorSelectedAccount;
  let revision: number;

  beforeEach(() => {
    jest.clearAllMocks();
    mockStore = createStore();
    mockIsFocused = true;
    selectedAccount = { ...homeSelectedAccount, networkId: 'evm--1' };
    revision = 200;
    mockGetNetworkCache.mockResolvedValue({ data: [] });
    mockFetchNetworks.mockReset();
    jest.mocked(getLatestHomeSelectedAccountInfo).mockResolvedValue(homeInfo);
    jest
      .mocked(getHomeSelectedAccountInfoFromContextStore)
      .mockReturnValue(homeInfo);
    mockGetSelectedAccount.mockImplementation(() => selectedAccount);
    mockUpdateSelectedAccount.mockImplementation(async (update) => {
      if (update.shouldCommit && !update.shouldCommit())
        return { outcome: 'stale' };
      if (
        update.eventUpdatedAt !== undefined &&
        update.eventUpdatedAt !== null &&
        update.eventUpdatedAt < revision
      )
        return { outcome: 'skip-older-event' };
      if (
        update.expectedPartialSelection &&
        Object.entries(update.expectedPartialSelection).some(
          ([key, value]) =>
            selectedAccount[key as keyof IAccountSelectorSelectedAccount] !==
            value,
        )
      )
        return { outcome: 'stale' };
      selectedAccount = update.builder(selectedAccount);
      revision += 1;
      return { outcome: 'commit' };
    });
    const accountMock = jest.requireMock<{
      useActiveAccount: () => { activeAccount: object };
      useSelectedAccount: () => {
        selectedAccount: IAccountSelectorSelectedAccount;
      };
    }>('../../../states/jotai/contexts/accountSelector');
    jest
      .spyOn(accountMock, 'useSelectedAccount')
      .mockImplementation(() => ({ selectedAccount }));
    jest.spyOn(accountMock, 'useActiveAccount').mockImplementation(() => ({
      activeAccount: {
        ready: true,
        wallet: { id: selectedAccount.walletId },
        indexedAccount: { id: selectedAccount.indexedAccountId },
        deriveType: selectedAccount.deriveType,
        network: { id: selectedAccount.networkId },
      },
    }));
    const addressMock = jest.requireMock<{
      useSwapAddressInfo: () => {
        networkId: string;
        accountInfo: { ready: boolean };
      };
    }>('./useSwapAccount');
    jest.spyOn(addressMock, 'useSwapAddressInfo').mockImplementation(() => ({
      networkId: selectedAccount.networkId ?? '',
      accountInfo: { ready: true },
    }));
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  describe('Home column on an unsupported network', () => {
    const networkId = 'algo--4160';
    const params = {
      swapSource: ESwapSource.WALLET_HOME_TRADE_PANEL,
      importAccountKey: 'bootstrap-wallet|bootstrap-account|default',
      swapTabSwitchType: ESwapTabSwitchType.SWAP,
    };
    function sharePair(toToken = solUsdt) {
      const trade = createStore();
      trade.set(swapSelectFromTokenAtom(), {
        ...sol,
        balanceParsed: '8',
        accountAddress: 'old',
      });
      trade.set(swapSelectToTokenAtom(), toToken);
      const unlink = linkSwapStoreToSharedPair({
        store: trade,
        storeName: EJotaiContextStoreNames.swap,
      });
      unlink();
    }
    beforeEach(() => {
      resetSwapSharedPair();
      const home = {
        ...homeInfo,
        selectedAccount: { ...homeSelectedAccount, networkId },
        selectedAccountUpdatedAt: 300,
      };
      jest.mocked(getLatestHomeSelectedAccountInfo).mockResolvedValue(home);
      jest
        .mocked(getHomeSelectedAccountInfoFromContextStore)
        .mockReturnValue(home);
      mockFetchNetworks.mockResolvedValue([freshNetwork, solNetwork]);
      mockCompatibleNetworks.mockResolvedValue({
        mainnetItems: [{ id: sol.networkId }],
        testnetItems: [],
      });
    });
    afterEach(resetSwapSharedPair);

    it('keeps the automatic pair in the outgoing Home form until the next network mounts', async () => {
      const ethereum = {
        ...homeInfo,
        selectedAccount,
        selectedAccountUpdatedAt: 300,
      };
      jest.mocked(getLatestHomeSelectedAccountInfo).mockResolvedValue(ethereum);
      jest
        .mocked(getHomeSelectedAccountInfoFromContextStore)
        .mockReturnValue(ethereum);
      mockFetchNetworks.mockResolvedValue([configuredNetwork, solNetwork]);
      renderMarket(params, undefined, undefined, 'evm--1');
      await waitFor(() =>
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(configuredTo),
      );
      expect(
        mockStore.get(swapSelectedTokensColdStartContextAtom())
          ?.defaultTokenSeed,
      ).toBeDefined();
      const fromToken = mockStore.get(swapSelectFromTokenAtom());
      const changes: (string | undefined)[] = [];
      const observe = () => {
        changes.push(
          mockStore.get(swapSelectFromTokenAtom())?.symbol,
          mockStore.get(swapSelectToTokenAtom())?.symbol,
        );
      };
      const stopFrom = mockStore.sub(swapSelectFromTokenAtom(), observe);
      const stopTo = mockStore.sub(swapSelectToTokenAtom(), observe);
      const nextHome = {
        ...homeInfo,
        selectedAccount: { ...homeSelectedAccount, networkId },
        selectedAccountUpdatedAt: 400,
      };
      jest.mocked(getLatestHomeSelectedAccountInfo).mockResolvedValue(nextHome);
      jest
        .mocked(getHomeSelectedAccountInfoFromContextStore)
        .mockReturnValue(nextHome);
      await act(async () => {
        appEventBus.emit(
          EAppEventBusNames.AccountSelectorSelectedAccountUpdate,
          {
            ...nextHome,
            sceneName: EAccountSelectorSceneName.home,
            num: 0,
          },
        );
      });
      stopFrom();
      stopTo();
      expect(selectedAccount.networkId).toBe(networkId);
      expect(changes).not.toContain(undefined);
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(configuredTo);
    });

    it.each([true, false])(
      'lets compatibility settle a shared automatic pair when Home sync finishes during lookup (compatible=%s)',
      async (compatible) => {
        sharePair();
        mockStore.set(swapSelectFromTokenAtom(), sol);
        mockStore.set(swapSelectToTokenAtom(), solUsdt);
        mockStore.set(swapSelectedTokensColdStartContextAtom(), {
          accountKey: params.importAccountKey,
          networkId: sol.networkId,
          swapType: ESwapTabSwitchType.SWAP,
          updatedAt: 1,
          defaultTokenSeed: { fromToken: sol, toToken: solUsdt },
        });
        selectedAccount = { ...homeSelectedAccount, networkId: sol.networkId };
        const read = deferred<typeof homeInfo>();
        jest
          .mocked(getLatestHomeSelectedAccountInfo)
          .mockReturnValue(read.promise);
        const lookup =
          deferred<Awaited<ReturnType<typeof mockCompatibleNetworks>>>();
        mockCompatibleNetworks.mockReturnValue(lookup.promise);
        const view = renderMarket(params, undefined, undefined, networkId);
        await waitFor(() => expect(mockCompatibleNetworks).toHaveBeenCalled());
        await act(async () =>
          read.resolve({
            ...homeInfo,
            selectedAccount: { ...homeSelectedAccount, networkId },
            selectedAccountUpdatedAt: 300,
          }),
        );
        expect(selectedAccount.networkId).toBe(networkId);
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(sol);
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(solUsdt);
        await act(async () =>
          lookup.resolve({
            mainnetItems: compatible ? [{ id: sol.networkId }] : [],
            testnetItems: [],
          }),
        );
        expect(view.result.current.showUnsupportedHomeNetwork).toBe(
          !compatible,
        );
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(
          compatible ? sol : undefined,
        );
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(
          compatible ? solUsdt : undefined,
        );
      },
    );

    it.each([false, true])(
      'preserves an amount entered during refresh without inheriting the previous pair (compatible=%s)',
      async (compatible) => {
        sharePair();
        mockStore.set(swapNetworks(), [freshNetwork, solNetwork]);
        const refresh = deferred<ISwapNetwork[]>();
        mockFetchNetworks.mockReturnValue(refresh.promise);
        mockCompatibleNetworks.mockResolvedValue({
          mainnetItems: [
            { id: compatible ? sol.networkId : freshNetwork.networkId },
          ],
          testnetItems: [],
        });
        const view = renderMarket(params, undefined, undefined, networkId);
        await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalled());
        expectEmptyPair();
        act(() => {
          mockStore.set(swapFromTokenAmountAtom(), {
            value: '25',
            isInput: true,
          });
        });
        await act(async () => refresh.resolve([freshNetwork, solNetwork]));
        await waitFor(() =>
          expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(
            true,
          ),
        );
        expect(mockCompatibleNetworks).toHaveBeenCalled();
        expect(view.result.current.showUnsupportedHomeNetwork).toBe(
          !compatible,
        );
        expectEmptyPair();
        expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('25');
      },
    );

    it('allows manual selection without seeding stale defaults if the first refresh fails', async () => {
      mockStore.set(swapNetworks(), [freshNetwork, solNetwork]);
      mockFetchNetworks.mockRejectedValue(new Error('offline'));
      const view = renderMarket(params, undefined, undefined, networkId);
      await waitFor(() =>
        expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true),
      );
      expectEmptyPair();
      expect(mockCompatibleNetworks).not.toHaveBeenCalled();
      expect(view.result.current.showUnsupportedHomeNetwork).toBe(false);
    });

    it.each([
      ['restored', sol, solUsdt],
      ['unsupported', undefined, undefined],
      ['edited', bnb, undefined],
    ] as const)(
      'rechecks a retained pair missing from the cached catalog on retry (%s)',
      async (scenario, expectedFrom, expectedTo) => {
        jest.useFakeTimers();
        sharePair();
        mockStore.set(swapNetworks(), [freshNetwork]);
        mockFetchNetworks
          .mockRejectedValueOnce(new Error('offline'))
          .mockResolvedValue(
            scenario === 'unsupported'
              ? [freshNetwork]
              : [freshNetwork, solNetwork],
          );
        const view = renderMarket(params, undefined, undefined, networkId);
        await waitFor(() =>
          expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(
            true,
          ),
        );
        expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('failed');
        expectEmptyPair();
        expect(mockCompatibleNetworks).not.toHaveBeenCalled();
        expect(view.result.current.showUnsupportedHomeNetwork).toBe(false);
        if (scenario === 'edited') {
          act(() => {
            mockStore.set(
              swapTabPrefillEditRevisionAtom(),
              (currentRevision) => currentRevision + 1,
            );
            mockStore.set(swapSelectFromTokenAtom(), bnb);
          });
        }
        await act(async () => jest.advanceTimersByTimeAsync(30_000));
        expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success');
        expect(view.result.current.showUnsupportedHomeNetwork).toBe(
          scenario === 'unsupported',
        );
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(expectedFrom);
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(expectedTo);
      },
    );

    it.each([true, false])(
      'keeps a receive-only draft when Home remounts after rejecting a bridge (new store=%s)',
      async (newStore) => {
        sharePair(marketToken);
        const storeName = EJotaiContextStoreNames.swapHomeTradePanel;
        const unlink = linkSwapStoreToSharedPair({
          store: mockStore,
          storeName,
        });
        const view = renderMarket(params, undefined, undefined, networkId);
        await waitFor(() =>
          expect(view.result.current.showUnsupportedHomeNetwork).toBe(true),
        );
        expectEmptyPair();
        await act(async () => {
          mockStore.set(swapTabPrefillEditRevisionAtom(), (value) => value + 1);
          mockStore.set(swapSelectToTokenAtom(), solUsdt);
        });
        view.unmount();
        unlink();

        if (newStore) mockStore = createStore();
        adoptSwapSharedPairBeforeLink({
          store: mockStore,
          storeName,
          ownerKey: params.importAccountKey,
        });
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(solUsdt);
        mockCompatibleNetworks.mockClear();
        const next = renderMarket(params, undefined, undefined, networkId);
        await waitFor(() => {
          expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success');
          expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(
            true,
          );
        });
        expect(mockStore.get(swapSelectFromTokenAtom())).toBeUndefined();
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(solUsdt);
        expect(next.result.current.showUnsupportedHomeNetwork).toBe(false);
        expect(mockCompatibleNetworks).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['removed', undefined, undefined],
      ['kept', sol, marketToken],
      ['edited', sol, marketToken],
      ['amount', sol, marketToken],
      ['replaced', sol, solUsdt],
    ] as const)(
      'revalidates a cached bridge when the catalog recovers (%s)',
      async (scenario, expectedFrom, expectedTo) => {
        jest.useFakeTimers();
        sharePair(marketToken);
        mockStore.set(swapNetworks(), [freshNetwork, solNetwork]);
        mockCompatibleNetworks.mockResolvedValue({
          mainnetItems: [{ id: sol.networkId }, { id: marketToken.networkId }],
          testnetItems: [],
        });
        mockFetchNetworks
          .mockRejectedValueOnce(new Error('offline'))
          .mockResolvedValue([
            { ...freshNetwork, supportCrossChainSwap: scenario === 'kept' },
            solNetwork,
          ]);
        const view = renderMarket(params, undefined, undefined, networkId);
        await waitFor(() =>
          expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken),
        );
        expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('failed');
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(sol);
        act(() => {
          if (scenario === 'edited') {
            mockStore.set(
              swapTabPrefillEditRevisionAtom(),
              (value) => value + 1,
            );
          }
          if (scenario === 'amount') {
            mockStore.set(swapFromTokenAmountAtom(), {
              value: '25',
              isInput: true,
            });
          }
          if (scenario === 'replaced') {
            mockStore.set(swapSelectToTokenAtom(), solUsdt);
          }
        });
        await act(async () => jest.advanceTimersByTimeAsync(30_000));
        expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success');
        expect(mockCompatibleNetworks).toHaveBeenCalledTimes(1);
        expect(view.result.current.showUnsupportedHomeNetwork).toBe(
          scenario === 'removed',
        );
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(expectedFrom);
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(expectedTo);
        expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe(
          scenario === 'amount' ? '25' : '',
        );
      },
    );

    it('checks both chains against the cached catalog after refresh fails', async () => {
      sharePair(marketToken);
      mockStore.set(swapNetworks(), [freshNetwork, solNetwork]);
      mockFetchNetworks.mockRejectedValue(new Error('offline'));
      const view = renderMarket(params, undefined, undefined, networkId);
      await waitFor(() =>
        expect(view.result.current.showUnsupportedHomeNetwork).toBe(true),
      );
      expect(mockCompatibleNetworks).toHaveBeenCalledWith(
        expect.objectContaining({
          networkIds: [sol.networkId, marketToken.networkId],
        }),
      );
      expectEmptyPair();
    });

    it('retries compatibility after refocus without treating an RPC failure as unsupported', async () => {
      sharePair();
      mockCompatibleNetworks.mockRejectedValueOnce(new Error('unavailable'));
      const view = renderMarket(params, undefined, undefined, networkId);
      await waitFor(() =>
        expect(mockCompatibleNetworks).toHaveBeenCalledTimes(1),
      );
      expect(mockCompatibleNetworks).toHaveBeenCalledWith({
        walletId: homeSelectedAccount.walletId,
        accountId: undefined,
        networkIds: [sol.networkId],
      });
      expect(view.result.current.showUnsupportedHomeNetwork).toBe(false);
      expectEmptyPair();
      mockIsFocused = false;
      view.rerender(params);
      mockIsFocused = true;
      view.rerender(params);
      await waitFor(() =>
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(solUsdt),
      );
      expect(mockCompatibleNetworks).toHaveBeenCalledTimes(2);
      expect(view.result.current.showUnsupportedHomeNetwork).toBe(false);
    });

    it('retains the shared pair without the previous balance, address or automatic seed', async () => {
      sharePair();
      const view = renderMarket(params, undefined, undefined, networkId);
      await waitFor(() =>
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(sol),
      );
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(solUsdt);
      expect(
        mockStore.get(swapSelectedTokensColdStartContextAtom()),
      ).toMatchObject({
        accountKey: params.importAccountKey,
        networkId: sol.networkId,
      });
      expect(
        mockStore.get(swapSelectedTokensColdStartContextAtom())
          ?.defaultTokenSeed,
      ).toBeUndefined();
      expect(view.result.current.showUnsupportedHomeNetwork).toBe(false);
    });
    it('uses the first compatible default on first open', async () => {
      renderMarket(params, undefined, undefined, networkId);
      await waitFor(() =>
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(sol),
      );
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(solUsdt);
    });
    it('restores the bridge context when both chains are compatible', async () => {
      sharePair(marketToken);
      mockCompatibleNetworks.mockResolvedValue({
        mainnetItems: [{ id: sol.networkId }, { id: marketToken.networkId }],
        testnetItems: [],
      });
      const view = renderMarket(params, undefined, undefined, networkId);
      await waitFor(() =>
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken),
      );
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(sol);
      expect(
        mockStore.get(swapSelectedTokensColdStartContextAtom()),
      ).toMatchObject({
        networkId: sol.networkId,
        swapType: ESwapTabSwitchType.BRIDGE,
      });
      expect(view.result.current.showUnsupportedHomeNetwork).toBe(false);
    });

    it('explains an incompatible receive chain until a token is picked', async () => {
      sharePair(marketToken);
      const view = renderMarket(params, undefined, undefined, networkId);
      await waitFor(() =>
        expect(view.result.current.showUnsupportedHomeNetwork).toBe(true),
      );
      expect(mockStore.get(swapSelectFromTokenAtom())).toBeUndefined();
      expect(mockStore.get(swapSelectToTokenAtom())).toBeUndefined();
      await act(async () => {
        mockStore.set(swapSelectFromTokenAtom(), sol);
      });
      expect(view.result.current.showUnsupportedHomeNetwork).toBe(false);
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(sol);
    });
    it('still clears an incompatible pair after a token metadata refresh', async () => {
      sharePair();
      mockStore.set(swapSelectFromTokenAtom(), sol);
      mockStore.set(swapSelectToTokenAtom(), solUsdt);
      const pending =
        deferred<Awaited<ReturnType<typeof mockCompatibleNetworks>>>();
      mockCompatibleNetworks.mockReturnValue(pending.promise);
      const view = renderMarket(params, undefined, undefined, networkId);
      await waitFor(() => expect(mockCompatibleNetworks).toHaveBeenCalled());
      act(() => {
        mockStore.set(swapSelectFromTokenAtom(), {
          ...sol,
          logoURI: 'https://example.com/sol.png',
        });
      });
      await act(async () =>
        pending.resolve({ mainnetItems: [], testnetItems: [] }),
      );
      expect(view.result.current.showUnsupportedHomeNetwork).toBe(true);
      expect(mockStore.get(swapSelectFromTokenAtom())).toBeUndefined();
      expect(mockStore.get(swapSelectToTokenAtom())).toBeUndefined();
    });

    it('does not overwrite a manual edit during the compatibility check', async () => {
      const pending =
        deferred<Awaited<ReturnType<typeof mockCompatibleNetworks>>>();
      mockCompatibleNetworks.mockReturnValue(pending.promise);
      const view = renderMarket(params, undefined, undefined, networkId);
      await waitFor(() => expect(mockCompatibleNetworks).toHaveBeenCalled());
      act(() => {
        mockStore.set(swapSelectFromTokenAtom(), bnb);
      });
      await act(async () =>
        pending.resolve({
          mainnetItems: [{ id: sol.networkId }],
          testnetItems: [],
        }),
      );
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(bnb);
      expect(view.result.current.showUnsupportedHomeNetwork).toBe(false);
    });
    it('ignores a compatibility result for an account that has left Home', async () => {
      const pending =
        deferred<Awaited<ReturnType<typeof mockCompatibleNetworks>>>();
      mockCompatibleNetworks.mockReturnValue(pending.promise);
      const view = renderMarket(params, undefined, undefined, networkId);
      await waitFor(() => expect(mockCompatibleNetworks).toHaveBeenCalled());
      jest
        .mocked(getHomeSelectedAccountInfoFromContextStore)
        .mockReturnValue(homeInfo);
      await act(async () =>
        pending.resolve({
          mainnetItems: [{ id: sol.networkId }],
          testnetItems: [],
        }),
      );
      expect(mockStore.get(swapSelectFromTokenAtom())).toBeUndefined();
      expect(view.result.current.showUnsupportedHomeNetwork).toBe(false);
    });

    it('does not interpret a failed catalog request as unsupported', async () => {
      mockFetchNetworks.mockResolvedValue([]);
      const view = renderMarket(params, undefined, undefined, networkId);
      await waitFor(() =>
        expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('failed'),
      );
      expect(view.result.current.showUnsupportedHomeNetwork).toBe(false);
      expect(mockCompatibleNetworks).not.toHaveBeenCalled();
    });
  });

  describe('Home moves to another account', () => {
    const ownerKey = 'bootstrap-wallet|bootstrap-account|default';
    const chosenFrom: ISwapToken = {
      ...marketToken,
      contractAddress: '0xchosen',
      symbol: 'CHOSEN',
    };
    const defaultPair = configuredNetwork.defaultSelectTokenDetail;
    async function switchHomeAccount({
      automatic,
      networkId,
    }: {
      automatic: boolean;
      networkId: string;
    }) {
      const fromToken = automatic ? defaultPair?.from : chosenFrom;
      const toToken = automatic ? defaultPair?.to : marketToken;
      mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      mockStore.set(swapSelectFromTokenAtom(), fromToken);
      mockStore.set(swapSelectToTokenAtom(), toToken);
      mockStore.set(swapSelectedTokensColdStartContextAtom(), {
        accountKey: ownerKey,
        networkId: 'evm--1',
        swapType: ESwapTabSwitchType.SWAP,
        updatedAt: 1,
        defaultTokenSeed:
          automatic && fromToken && toToken
            ? {
                fromToken: {
                  networkId: fromToken.networkId,
                  contractAddress: fromToken.contractAddress,
                },
                toToken: {
                  networkId: toToken.networkId,
                  contractAddress: toToken.contractAddress,
                },
              }
            : undefined,
      });
      mockStore.set(swapInitialSelectedTokensSyncedAtom(), true);
      const anotherHome = {
        ...homeInfo,
        selectedAccount: {
          ...homeSelectedAccount,
          indexedAccountId: 'another-account',
          networkId,
        },
        selectedAccountUpdatedAt: 300,
      };
      jest
        .mocked(getLatestHomeSelectedAccountInfo)
        .mockResolvedValue(anotherHome);
      jest
        .mocked(getHomeSelectedAccountInfoFromContextStore)
        .mockReturnValue(anotherHome);
      mockFetchNetworks.mockResolvedValue([configuredNetwork]);
      const view = renderMarket({});
      await waitFor(() =>
        expect(selectedAccount.indexedAccountId).toBe('another-account'),
      );
      await waitFor(() =>
        expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success'),
      );
      // The Swap account has followed Home; let every later pass settle.
      view.rerender({});
      await act(async () => {});
      return { fromToken, toToken };
    }

    it.each([
      { label: 'the pair the user chose', automatic: false },
      { label: 'an automatic default pair', automatic: true },
    ])('keeps $label on the same network', async ({ automatic }) => {
      const { fromToken, toToken } = await switchHomeAccount({
        automatic,
        networkId: 'evm--1',
      });
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(toToken);
      const context = mockStore.get(swapSelectedTokensColdStartContextAtom());
      expect(context?.accountKey).toBe(
        'bootstrap-wallet|another-account|default',
      );
      expect(Boolean(context?.defaultTokenSeed)).toBe(automatic);
      expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
    });

    it('keeps the pair the user chose on another network', async () => {
      const { fromToken, toToken } = await switchHomeAccount({
        automatic: false,
        networkId: sol.networkId,
      });
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(toToken);
    });

    it('moves an automatic default pair to the new account network', async () => {
      await switchHomeAccount({ automatic: true, networkId: sol.networkId });
      expect(mockStore.get(swapSelectFromTokenAtom())?.networkId).toBe(
        sol.networkId,
      );
      expect(
        mockStore.get(swapSelectedTokensColdStartContextAtom())?.accountKey,
      ).toBe('bootstrap-wallet|another-account|default');
    });

    it('leaves a pair that was replaced while its Home sync was pending', async () => {
      mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      mockStore.set(swapSelectFromTokenAtom(), chosenFrom);
      mockStore.set(swapSelectToTokenAtom(), marketToken);
      mockStore.set(swapSelectedTokensColdStartContextAtom(), {
        accountKey: ownerKey,
        networkId: 'evm--1',
        swapType: ESwapTabSwitchType.SWAP,
        updatedAt: 1,
      });
      mockStore.set(swapInitialSelectedTokensSyncedAtom(), true);
      const anotherHome = {
        ...homeInfo,
        selectedAccount: {
          ...homeSelectedAccount,
          indexedAccountId: 'another-account',
          networkId: sol.networkId,
        },
        selectedAccountUpdatedAt: 300,
      };
      jest
        .mocked(getLatestHomeSelectedAccountInfo)
        .mockResolvedValue(anotherHome);
      jest
        .mocked(getHomeSelectedAccountInfoFromContextStore)
        .mockReturnValue(anotherHome);
      mockFetchNetworks.mockResolvedValue([configuredNetwork]);
      const updateGate = deferred<void>();
      mockUpdateSelectedAccount.mockImplementationOnce(async (update) => {
        await updateGate.promise;
        selectedAccount = update.builder(selectedAccount);
        return { outcome: 'commit' };
      });
      const view = renderMarket({});
      await waitFor(() => expect(mockUpdateSelectedAccount).toHaveBeenCalled());
      // The form that started the sync is replaced by one that loads another
      // pair, as the Home trade column does for another Home network.
      view.unmount();
      const replacementContext = {
        accountKey: 'bootstrap-wallet|another-account|default',
        networkId: sol.networkId,
        swapType: ESwapTabSwitchType.SWAP,
        updatedAt: 2,
      };
      act(() => {
        mockStore.set(swapSelectFromTokenAtom(), marketToken);
        mockStore.set(swapSelectToTokenAtom(), chosenFrom);
        mockStore.set(
          swapSelectedTokensColdStartContextAtom(),
          replacementContext,
        );
      });
      await act(async () => updateGate.resolve());
      await act(async () => {});
      expect(mockStore.get(swapSelectedTokensColdStartContextAtom())).toBe(
        replacementContext,
      );
    });
  });

  it('retries one cancelled Home sync for an untouched empty entry', async () => {
    const firstUpdate = deferred<{ outcome: string }>();
    mockUpdateSelectedAccount.mockImplementationOnce(() => firstUpdate.promise);
    mockFetchNetworks.mockResolvedValue([configuredNetwork]);
    renderMarket({});
    await waitFor(() => expect(mockUpdateSelectedAccount).toHaveBeenCalled());
    await waitFor(() =>
      expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success'),
    );
    await act(async () => firstUpdate.resolve({ outcome: 'stale' }));
    await waitFor(() =>
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(configuredTo),
    );
    expect(mockUpdateSelectedAccount).toHaveBeenCalledTimes(2);
    expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
  });

  it('does not retry a cancelled Home sync after the user selects a token', async () => {
    const firstUpdate = deferred<{ outcome: string }>();
    mockUpdateSelectedAccount.mockImplementationOnce(() => firstUpdate.promise);
    mockFetchNetworks.mockResolvedValue([configuredNetwork]);
    renderMarket({});
    await waitFor(() => expect(mockUpdateSelectedAccount).toHaveBeenCalled());
    await waitFor(() =>
      expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success'),
    );
    act(() => {
      mockStore.set(swapSelectFromTokenAtom(), marketToken);
      mockStore.set(swapFromTokenAmountAtom(), { value: '7', isInput: true });
    });
    await act(async () => firstUpdate.resolve({ outcome: 'stale' }));
    expect(mockUpdateSelectedAccount).toHaveBeenCalledTimes(1);
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(marketToken);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual({
      value: '7',
      isInput: true,
    });
  });

  it('preserves user selection made while the Home retry is pending', async () => {
    const firstUpdate = deferred<{ outcome: string }>();
    const retryGate = deferred<void>();
    mockUpdateSelectedAccount
      .mockImplementationOnce(() => firstUpdate.promise)
      .mockImplementationOnce(async (update) => {
        await retryGate.promise;
        selectedAccount = update.builder(selectedAccount);
        return { outcome: 'commit' };
      });
    mockFetchNetworks.mockResolvedValue([configuredNetwork]);
    renderMarket({});
    await waitFor(() => expect(mockUpdateSelectedAccount).toHaveBeenCalled());
    await waitFor(() =>
      expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success'),
    );
    await act(async () => firstUpdate.resolve({ outcome: 'stale' }));
    await waitFor(() =>
      expect(mockUpdateSelectedAccount).toHaveBeenCalledTimes(2),
    );
    act(() => {
      mockStore.set(swapSelectFromTokenAtom(), marketToken);
      mockStore.set(swapFromTokenAmountAtom(), { value: '7', isInput: true });
    });
    await act(async () => retryGate.resolve());
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(marketToken);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual({
      value: '7',
      isInput: true,
    });
  });

  it('keeps a manually selected token when an unready account becomes ready', async () => {
    let accountReady = false;
    const accountMock = jest.requireMock<{
      useActiveAccount: () => { activeAccount: object };
    }>('../../../states/jotai/contexts/accountSelector');
    jest.spyOn(accountMock, 'useActiveAccount').mockImplementation(() => ({
      activeAccount: {
        ready: accountReady,
        wallet: { id: selectedAccount.walletId },
        indexedAccount: { id: selectedAccount.indexedAccountId },
        deriveType: selectedAccount.deriveType,
        network: { id: selectedAccount.networkId },
      },
    }));
    const addressMock = jest.requireMock<{
      useSwapAddressInfo: () => {
        networkId: string;
        accountInfo: { ready: boolean };
      };
    }>('./useSwapAccount');
    jest.spyOn(addressMock, 'useSwapAddressInfo').mockImplementation(() => ({
      networkId: selectedAccount.networkId ?? '',
      accountInfo: { ready: accountReady },
    }));
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockResolvedValue(emptyHomeAccountInfo);
    mockFetchNetworks.mockResolvedValue([configuredNetwork]);
    const view = renderMarket({});
    await waitFor(() =>
      expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success'),
    );
    expectEmptyPair();
    act(() => mockStore.set(swapSelectFromTokenAtom(), marketToken));
    accountReady = true;
    view.rerender({});
    await act(async () => {});
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(marketToken);
  });

  it('rechecks Home once when an empty account becomes available without an event', async () => {
    jest.useFakeTimers();
    selectedAccount = { ...selectedAccount, networkId: undefined };
    const addressMock = jest.requireMock<{
      useSwapAddressInfo: () => {
        networkId: string;
        accountInfo: { ready: boolean };
      };
    }>('./useSwapAccount');
    jest.spyOn(addressMock, 'useSwapAddressInfo').mockImplementation(() => ({
      networkId: '',
      accountInfo: { ready: false },
    }));
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockResolvedValue(emptyHomeAccountInfo);
    mockFetchNetworks.mockResolvedValue([configuredNetwork]);
    renderMarket({});
    await act(async () => {});
    expectEmptyPair();
    jest.mocked(getLatestHomeSelectedAccountInfo).mockResolvedValue(homeInfo);
    await act(async () => jest.advanceTimersByTime(2000));
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(configuredTo);
    expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
  });

  it.each(['selection', 'blur', 'account'] as const)(
    'does not retry an empty account after %s',
    async (change) => {
      jest.useFakeTimers();
      selectedAccount = { ...selectedAccount, networkId: undefined };
      const addressMock = jest.requireMock<{
        useSwapAddressInfo: () => {
          networkId: string;
          accountInfo: { ready: boolean };
        };
      }>('./useSwapAccount');
      jest.spyOn(addressMock, 'useSwapAddressInfo').mockImplementation(() => ({
        networkId: '',
        accountInfo: { ready: false },
      }));
      jest
        .mocked(getLatestHomeSelectedAccountInfo)
        .mockResolvedValue(emptyHomeAccountInfo);
      mockFetchNetworks.mockResolvedValue([configuredNetwork]);
      const view = renderMarket({});
      await act(async () => {});
      if (change === 'selection') {
        act(() => mockStore.set(swapSelectFromTokenAtom(), marketToken));
      } else if (change === 'blur') {
        mockIsFocused = false;
        view.rerender({});
      } else {
        selectedAccount = {
          ...selectedAccount,
          indexedAccountId: 'new-account',
        };
      }
      const readsBeforeTimer = jest.mocked(getLatestHomeSelectedAccountInfo)
        .mock.calls.length;
      await act(async () => jest.advanceTimersByTime(2000));
      expect(getLatestHomeSelectedAccountInfo).toHaveBeenCalledTimes(
        readsBeforeTimer,
      );
      if (change === 'selection') {
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(marketToken);
      }
      if (change === 'account') {
        expect(selectedAccount.indexedAccountId).toBe('new-account');
      }
    },
  );

  it('allows a later account its own bounded empty-account retry', async () => {
    jest.useFakeTimers();
    selectedAccount = { ...selectedAccount, networkId: undefined };
    const addressMock = jest.requireMock<{
      useSwapAddressInfo: () => {
        networkId: string;
        accountInfo: { ready: boolean };
      };
    }>('./useSwapAccount');
    jest.spyOn(addressMock, 'useSwapAddressInfo').mockImplementation(() => ({
      networkId: '',
      accountInfo: { ready: false },
    }));
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockResolvedValue(emptyHomeAccountInfo);
    mockFetchNetworks.mockResolvedValue([configuredNetwork]);
    const view = renderMarket({});
    await act(async () => {});
    await act(async () => jest.advanceTimersByTime(2000));
    selectedAccount = { ...selectedAccount, indexedAccountId: 'new-account' };
    view.rerender({});
    await act(async () => {});
    const readsBeforeTimer = jest.mocked(getLatestHomeSelectedAccountInfo).mock
      .calls.length;
    await act(async () => jest.advanceTimersByTime(2000));
    expect(
      jest.mocked(getLatestHomeSelectedAccountInfo).mock.calls.length,
    ).toBeGreaterThan(readsBeforeTimer);
    expectEmptyPair();
  });

  it.each([
    { label: 'Tab', params: {} },
    { label: 'Home More', params: { swapSource: ESwapSource.WALLET_HOME } },
    {
      label: 'Home trade column',
      params: { swapSource: ESwapSource.WALLET_HOME_TRADE_PANEL },
    },
  ])(
    'initializes $label from the current Home selection after API configuration settles',
    async ({ params }) => {
      const request = deferred<ISwapNetwork[]>();
      mockFetchNetworks.mockReturnValue(request.promise);
      renderMarket(params);
      await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalled());
      expectEmptyPair();
      await act(async () => request.resolve([configuredNetwork]));
      await waitFor(() =>
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(configuredTo),
      );
      expect(selectedAccount.networkId).toBe(homeSelectedAccount.networkId);
      expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
      expect(
        mockStore.get(swapSelectedTokensColdStartContextAtom())?.networkId,
      ).toBe(homeSelectedAccount.networkId);
    },
  );

  it.each([false, true])(
    'uses the configured cross-chain XMR pair after loading (Wallet More: %s)',
    async (walletMore) => {
      await writeContextAtomColdStartCacheValues({
        entries: Object.values(CONTEXT_ATOM_COLD_START_CACHE_KEYS).map(
          (coldStartCacheKey) => ({
            coldStartScopeKey: walletMore ? 'store:swapHomeMore' : 'store:swap',
            coldStartCacheKey,
            value: undefined,
          }),
        ),
        flushImmediately: true,
      });
      const xmr: ISwapToken = {
        networkId: 'xmr--0',
        symbol: 'XMR',
        contractAddress: '',
        decimals: 12,
        isNative: true,
      };
      selectedAccount = { ...homeSelectedAccount, networkId: xmr.networkId };
      const xmrHomeInfo = { ...homeInfo, selectedAccount };
      jest
        .mocked(getLatestHomeSelectedAccountInfo)
        .mockResolvedValue(xmrHomeInfo);
      jest
        .mocked(getHomeSelectedAccountInfoFromContextStore)
        .mockReturnValue(xmrHomeInfo);
      const request = deferred<ISwapNetwork[]>();
      mockFetchNetworks.mockReturnValue(request.promise);
      renderMarket(
        walletMore
          ? {
              swapSource: ESwapSource.WALLET_HOME,
              importNetworkId: xmr.networkId,
            }
          : {},
        walletMore ? 'store:swapHomeMore' : 'store:swap',
      );
      await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalled());
      expectEmptyPair();
      await act(async () =>
        request.resolve([
          { ...configuredNetwork, supportCrossChainSwap: true },
          {
            networkId: xmr.networkId,
            name: 'Monero',
            symbol: 'XMR',
            supportCrossChainSwap: true,
            supportSingleSwap: false,
            defaultSelectTokenDetail: {
              from: { ...xmr, symbol: 'xmr', balanceMultiplier: '2' },
              to: configuredTo,
            },
          },
        ]),
      );
      await waitFor(() =>
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(configuredTo),
      );
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(xmr);
      expect(
        mockStore.get(swapSelectFromTokenAtom())?.balanceMultiplier,
      ).toBeUndefined();
      expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
    },
  );

  it.each([
    { walletMore: false, mode: 'missing' },
    { walletMore: true, mode: 'missing' },
    { walletMore: false, mode: 'configured' },
    { walletMore: true, mode: 'configured' },
    { walletMore: false, mode: 'home-sync' },
    { walletMore: false, mode: 'manual' },
    { walletMore: true, mode: 'manual' },
    { walletMore: true, mode: 'retry' },
    { walletMore: true, mode: 'stale-cache' },
  ])(
    'settles late XMR defaults (Wallet More=$walletMore, mode=$mode)',
    async ({ walletMore, mode }) => {
      jest.useFakeTimers();
      const hasConfiguredPair = mode === 'configured' || mode === 'home-sync';
      const scope = walletMore ? 'store:swapHomeMore' : 'store:swap';
      await writeContextAtomColdStartCacheValues({
        entries: Object.values(CONTEXT_ATOM_COLD_START_CACHE_KEYS).map(
          (coldStartCacheKey) => ({
            coldStartScopeKey: scope,
            coldStartCacheKey,
            value: undefined,
          }),
        ),
        flushImmediately: true,
      });
      const xmr: ISwapToken = {
        networkId: 'xmr--0',
        symbol: 'XMR',
        contractAddress: '',
        decimals: 12,
        isNative: true,
      };
      selectedAccount = { ...homeSelectedAccount, networkId: xmr.networkId };
      const xmrHomeInfo = { ...homeInfo, selectedAccount };
      jest
        .mocked(getLatestHomeSelectedAccountInfo)
        .mockResolvedValue(xmrHomeInfo);
      jest
        .mocked(getHomeSelectedAccountInfoFromContextStore)
        .mockReturnValue(xmrHomeInfo);
      const xmrNetwork: ISwapNetwork = {
        networkId: xmr.networkId,
        name: 'Monero',
        symbol: 'XMR',
        supportCrossChainSwap: true,
        supportSingleSwap: false,
      };
      const configuredXmrNetwork = {
        ...xmrNetwork,
        defaultSelectTokenDetail: { from: xmr, to: configuredTo },
      };
      const networks = [
        { ...freshNetwork, networkId: 'evm--1', supportCrossChainSwap: true },
        { ...configuredNetwork, supportCrossChainSwap: true },
        hasConfiguredPair ? configuredXmrNetwork : xmrNetwork,
      ];
      const cached = mode === 'stale-cache' ? [configuredXmrNetwork] : [];
      mockGetNetworkCache.mockResolvedValue({
        data:
          mode === 'retry' ? [] : [freshNetwork, configuredNetwork, ...cached],
      });
      const request = deferred<ISwapNetwork[]>();
      mockFetchNetworks
        .mockReturnValueOnce(request.promise)
        .mockResolvedValue(networks);
      renderMarket(
        walletMore
          ? {
              swapSource: ESwapSource.WALLET_HOME,
              importNetworkId: xmr.networkId,
            }
          : {},
        scope,
      );
      await act(async () => {});
      await act(async () => jest.advanceTimersByTime(5000));
      expectEmptyPair();

      const homeAfterTimeout = {
        ...xmrHomeInfo,
        selectedAccount: {
          ...xmrHomeInfo.selectedAccount,
          indexedAccountId: 'late-xmr-home-account',
        },
        selectedAccountUpdatedAt: revision + 1,
      };
      if (mode === 'home-sync') {
        expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('failed');
        jest
          .mocked(getLatestHomeSelectedAccountInfo)
          .mockResolvedValue(homeAfterTimeout);
        jest
          .mocked(getHomeSelectedAccountInfoFromContextStore)
          .mockReturnValue(homeAfterTimeout);
      }

      if (mode === 'manual') {
        act(() => {
          mockStore.set(
            swapTabPrefillEditRevisionAtom(),
            (currentRevision) => currentRevision + 1,
          );
          mockStore.set(swapSelectToTokenAtom(), configuredTo);
        });
      }

      if (mode === 'retry') {
        await act(async () => request.reject(new Error('offline')));
        expectEmptyPair();
        expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
        await act(async () => jest.advanceTimersByTime(30_000));
      } else {
        await act(async () => request.resolve(networks));
      }

      if (mode === 'manual') {
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(configuredTo);
        return;
      }
      expect(mockStore.get(swapSelectFromTokenAtom())).toMatchObject(xmr);
      expect(mockStore.get(swapSelectToTokenAtom())).toMatchObject(
        hasConfiguredPair
          ? configuredTo
          : { networkId: 'evm--1', symbol: 'ETH' },
      );
      if (mode === 'home-sync') {
        expect(selectedAccount).toMatchObject(homeAfterTimeout.selectedAccount);
        expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success');
        expect(
          mockStore.get(swapSelectedTokensColdStartContextAtom()),
        ).toMatchObject({
          accountKey: 'bootstrap-wallet|late-xmr-home-account|default',
          networkId: xmr.networkId,
          swapType: ESwapTabSwitchType.BRIDGE,
          defaultTokenSeed: {
            fromToken: { networkId: xmr.networkId, contractAddress: '' },
            toToken: {
              networkId: configuredTo.networkId,
              contractAddress: configuredTo.contractAddress,
            },
          },
        });
      }
    },
  );

  it.each([false, true])(
    'initializes a cold Stock exit from Home config (recovered after timeout: %s)',
    async (afterTimeout) => {
      await writeContextAtomColdStartCacheValues({
        entries: Object.values(CONTEXT_ATOM_COLD_START_CACHE_KEYS).map(
          (coldStartCacheKey) => ({
            coldStartScopeKey: 'store:swap',
            coldStartCacheKey,
            value: undefined,
          }),
        ),
        flushImmediately: true,
      });
      if (afterTimeout) jest.useFakeTimers();
      const arbHomeInfo = {
        ...homeInfo,
        selectedAccount: { ...homeSelectedAccount, networkId: 'evm--42161' },
      };
      selectedAccount = { ...arbHomeInfo.selectedAccount };
      const arbFrom = {
        ...marketToken,
        networkId: 'evm--42161',
        symbol: 'AAVE',
      };
      const arbTo = {
        ...configuredTo,
        networkId: 'evm--42161',
        contractAddress: '0xusdt',
        symbol: 'USDT',
      };
      const networks = [
        { ...cachedBsc, supportStock: true },
        {
          ...freshNetwork,
          networkId: 'evm--42161',
          defaultSelectTokenDetail: { from: arbFrom, to: arbTo },
        },
      ];
      const request = deferred<ISwapNetwork[]>();
      mockFetchNetworks.mockReturnValue(request.promise);
      jest
        .mocked(getLatestHomeSelectedAccountInfo)
        .mockResolvedValue(arbHomeInfo);
      jest
        .mocked(getHomeSelectedAccountInfoFromContextStore)
        .mockReturnValue(arbHomeInfo);
      mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
      mockStore.set(swapSelectFromTokenAtom(), bnb);
      mockStore.set(swapSelectToTokenAtom(), {
        ...bnb,
        contractAddress: '0xstock',
        symbol: 'STOCK',
        isStock: true,
      });
      mockStore.set(swapSelectedTokensColdStartContextAtom(), {
        accountKey: 'bootstrap-account',
        networkId: bnb.networkId,
        swapType: ESwapTabSwitchType.STOCK,
        updatedAt: 1,
      });
      mockStore.set(swapInitialSelectedTokensSyncedAtom(), true);
      const view = renderMarket({}, 'store:swap');
      await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalled());
      if (afterTimeout) {
        await act(async () => jest.advanceTimersByTime(2001));
        expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('failed');
      }
      await act(async () => request.resolve(networks));
      await waitFor(() =>
        expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success'),
      );
      await waitFor(() => expect(selectedAccount.networkId).toBe('evm--42161'));

      act(() => {
        mockStore.set(swapSelectFromTokenAtom(), undefined);
        mockStore.set(swapSelectToTokenAtom(), undefined);
        mockStore.set(swapSelectedTokensColdStartContextAtom(), undefined);
        mockStore.set(swapInitialSelectedTokensSyncedAtom(), false);
        mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        view.rerender({ swapTabSwitchType: ESwapTabSwitchType.SWAP });
      });

      await waitFor(() =>
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(arbFrom),
      );
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(arbTo);
      expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
      expect(selectedAccount.networkId).toBe('evm--42161');
      expect(mockFetchNetworks).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps an explicit Stock modal exit outside the Home defaults owner', async () => {
    const stock = { ...marketToken, isStock: true };
    mockFetchNetworks.mockResolvedValue([
      { ...freshNetwork, supportStock: true },
    ]);
    mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
    mockStore.set(
      swapSelectFromTokenAtom(),
      swapDefaultSetTokens['evm--1'].fromToken,
    );
    mockStore.set(swapSelectToTokenAtom(), stock);
    mockStore.set(swapInitialSelectedTokensSyncedAtom(), true);
    renderMarket(
      { swapTabSwitchType: ESwapTabSwitchType.STOCK },
      'store:swapModal',
    );
    await waitFor(() =>
      expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('success'),
    );
    const pair = swapDefaultSetTokens['evm--1'];
    act(() => {
      mockStore.set(swapSelectFromTokenAtom(), pair.fromToken);
      mockStore.set(swapSelectToTokenAtom(), pair.toToken);
      mockStore.set(swapSelectedTokensColdStartContextAtom(), undefined);
      mockStore.set(swapInitialSelectedTokensSyncedAtom(), false);
      mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    });
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(pair.fromToken);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(pair.toToken);
  });

  it('preserves both token selections after leaving a Stock modal', async () => {
    const stock = { ...marketToken, isStock: true };
    const selectedToken = { ...marketToken, contractAddress: '0xselected' };
    const stockParams: ISwapInitParams = {
      swapSource: ESwapSource.MARKET,
      swapTabSwitchType: ESwapTabSwitchType.STOCK,
      importToToken: stock,
      importFromToken: swapDefaultSetTokens['evm--1'].fromToken,
    };
    mockFetchNetworks.mockResolvedValue([
      { ...freshNetwork, supportStock: true },
    ]);
    mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
    mockStore.set(swapSelectToTokenAtom(), stock);
    const view = renderMarket(stockParams, 'store:swapModal');
    await waitFor(() =>
      expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true),
    );
    await waitFor(() =>
      expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success'),
    );
    act(() => mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK));
    view.rerender(stockParams);
    const pair = swapDefaultSetTokens['evm--1'];
    act(() => {
      mockStore.set(swapSelectFromTokenAtom(), pair.fromToken);
      mockStore.set(swapSelectToTokenAtom(), pair.toToken);
      mockStore.set(swapSelectedTokensColdStartContextAtom(), undefined);
      mockStore.set(swapInitialSelectedTokensSyncedAtom(), false);
      mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    });
    mockIsFocused = false;
    view.rerender(stockParams);
    act(() => mockStore.set(swapSelectFromTokenAtom(), selectedToken));
    mockIsFocused = true;
    view.rerender(stockParams);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(selectedToken);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(pair.toToken);

    const selectedToToken = { ...selectedToken, contractAddress: '0xother' };
    mockIsFocused = false;
    view.rerender(stockParams);
    const homeRead = deferred<typeof homeInfo>();
    jest.mocked(getLatestHomeSelectedAccountInfo).mockClear();
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockReturnValueOnce(homeRead.promise);
    act(() => mockStore.set(swapInitialSelectedTokensSyncedAtom(), false));
    mockIsFocused = true;
    view.rerender(stockParams);
    await waitFor(() =>
      expect(getLatestHomeSelectedAccountInfo).toHaveBeenCalled(),
    );
    act(() => mockStore.set(swapSelectToTokenAtom(), selectedToToken));
    await act(async () =>
      homeRead.resolve({
        ...homeInfo,
        selectedAccount: { ...selectedAccount },
        selectedAccountUpdatedAt: revision + 1,
      }),
    );
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(selectedToken);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(selectedToToken);
    expect(mockStore.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.SWAP);
  });

  it('does not restore Stock when a tab-only Stock route returns to Swap', async () => {
    const params: ISwapInitParams = {
      swapTabSwitchType: ESwapTabSwitchType.STOCK,
    };
    mockFetchNetworks.mockResolvedValue([
      { ...freshNetwork, supportStock: true },
    ]);
    const view = renderMarket(params, 'store:swapModal');
    await waitFor(() =>
      expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success'),
    );
    act(() => mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK));
    view.rerender(params);
    const pair = swapDefaultSetTokens['evm--1'];
    act(() => {
      mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      mockStore.set(swapSelectFromTokenAtom(), pair.fromToken);
      mockStore.set(swapSelectToTokenAtom(), pair.toToken);
      mockStore.set(swapSelectedTokensColdStartContextAtom(), undefined);
      mockStore.set(swapInitialSelectedTokensSyncedAtom(), false);
    });
    mockIsFocused = false;
    view.rerender(params);
    mockIsFocused = true;
    view.rerender(params);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockStore.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.SWAP);
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(pair.fromToken);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(pair.toToken);

    mockIsFocused = false;
    view.rerender(params);
    const previousAccountToken = {
      ...marketToken,
      contractAddress: '0xpreviousaccount',
    };
    act(() => mockStore.set(swapSelectFromTokenAtom(), previousAccountToken));
    jest.mocked(getLatestHomeSelectedAccountInfo).mockResolvedValueOnce({
      ...homeInfo,
      selectedAccount: {
        ...selectedAccount,
        walletId: 'new-wallet',
        indexedAccountId: 'new-account',
      },
      selectedAccountUpdatedAt: revision + 1,
    });
    act(() => mockStore.set(swapInitialSelectedTokensSyncedAtom(), false));
    mockIsFocused = true;
    view.rerender(params);
    await waitFor(() => expect(selectedAccount.walletId).toBe('new-wallet'));
    expect(mockStore.get(swapTypeSwitchAtom())).toBe(ESwapTabSwitchType.SWAP);
    expect(mockStore.get(swapSelectFromTokenAtom())).not.toEqual(
      previousAccountToken,
    );
  });

  it.each(['tokens', 'account', 'home', 'blur', 'unmount'])(
    'rejects the bootstrap when %s changes while reading Home',
    async (change) => {
      const homeRead = deferred<typeof homeInfo>();
      jest
        .mocked(getLatestHomeSelectedAccountInfo)
        .mockReturnValue(homeRead.promise);
      mockFetchNetworks.mockResolvedValue([configuredNetwork]);
      const view = renderMarket({});
      await waitFor(() =>
        expect(getLatestHomeSelectedAccountInfo).toHaveBeenCalled(),
      );
      act(() => {
        if (change === 'tokens')
          mockStore.set(swapSelectFromTokenAtom(), marketToken);
        if (change === 'account')
          selectedAccount = {
            ...selectedAccount,
            indexedAccountId: 'manual-account',
          };
        if (change === 'home')
          jest
            .mocked(getHomeSelectedAccountInfoFromContextStore)
            .mockReturnValue({ ...homeInfo, selectedAccountUpdatedAt: 101 });
        if (change === 'blur') mockIsFocused = false;
      });
      if (change === 'unmount') view.unmount();
      else view.rerender({});
      await act(async () => homeRead.resolve(homeInfo));
      expect(selectedAccount.networkId).toBe('evm--1');
      if (change === 'tokens')
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(marketToken);
    },
  );

  it('preserves an amount entered before the default pair is initialized', async () => {
    const homeRead = deferred<typeof homeInfo>();
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockReturnValue(homeRead.promise);
    mockFetchNetworks.mockResolvedValue([configuredNetwork]);
    renderMarket({});
    await waitFor(() =>
      expect(getLatestHomeSelectedAccountInfo).toHaveBeenCalled(),
    );
    act(() =>
      mockStore.set(swapFromTokenAmountAtom(), { value: '1', isInput: true }),
    );
    await act(async () => homeRead.resolve(homeInfo));
    await waitFor(() =>
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(configuredTo),
    );
    expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
    expect(mockStore.get(swapFromTokenAmountAtom())).toEqual({
      value: '1',
      isInput: true,
    });
  });

  it.each([
    { label: 'Tab', networkId: 'onekeyall--0', params: {} },
    {
      label: 'More',
      networkId: 'evm--42161',
      params: {
        swapSource: ESwapSource.WALLET_HOME,
        importNetworkId: 'evm--42161',
      },
    },
    {
      label: 'inline asset',
      networkId: sol.networkId,
      params: {
        swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
        importFromToken: sol,
        importNetworkId: sol.networkId,
      },
    },
  ])(
    'finishes $label with local defaults at two seconds without a network cache',
    async ({ networkId, params }) => {
      jest.useFakeTimers();
      const home = { ...homeSelectedAccount, networkId };
      const info = { ...homeInfo, selectedAccount: home };
      selectedAccount = home;
      jest.mocked(getLatestHomeSelectedAccountInfo).mockResolvedValue(info);
      jest
        .mocked(getHomeSelectedAccountInfoFromContextStore)
        .mockReturnValue(info);
      const request = deferred<ISwapNetwork[]>();
      mockFetchNetworks.mockReturnValue(request.promise);
      const local = swapDefaultSetTokens[networkId];
      renderMarket(params);
      await act(async () => {});
      await act(async () => jest.advanceTimersByTime(1999));
      expect(mockStore.get(swapSelectToTokenAtom())).toBeUndefined();
      await act(async () => jest.advanceTimersByTime(1));
      expect(mockStore.get(swapSelectFromTokenAtom())).toMatchObject({
        networkId: local.fromToken?.networkId,
        contractAddress: local.fromToken?.contractAddress,
      });
      expect(mockStore.get(swapSelectToTokenAtom())).toMatchObject({
        networkId: local.toToken?.networkId,
        contractAddress: local.toToken?.contractAddress,
      });
      expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
      const from = mockStore.get(swapSelectFromTokenAtom());
      const to = mockStore.get(swapSelectToTokenAtom());
      await act(async () =>
        request.resolve([
          {
            ...configuredNetwork,
            networkId: local.fromToken?.networkId ?? networkId,
            defaultSelectTokenDetail: {
              from: local.fromToken,
              to: {
                ...configuredTo,
                networkId: local.toToken?.networkId ?? networkId,
              },
            },
          },
        ]),
      );
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(from);
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(to);
      expect(mockStore.get(swapDefaultConfigStatusAtom())).toBe('failed');
      expect(mockStore.get(swapNetworkConfigStatusAtom())).toBe('success');
    },
  );

  it('uses recovered configuration for a new route intent without changing the timed-out entry or refetching', async () => {
    jest.useFakeTimers();
    const home = { ...homeSelectedAccount, networkId: 'evm--1' };
    const info = { ...homeInfo, selectedAccount: home };
    jest.mocked(getLatestHomeSelectedAccountInfo).mockResolvedValue(info);
    jest
      .mocked(getHomeSelectedAccountInfoFromContextStore)
      .mockReturnValue(info);
    const request = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(request.promise);
    const view = renderMarket({
      swapSource: ESwapSource.WALLET_HOME,
      importNetworkId: 'evm--1',
    });
    await act(async () => {});
    await act(async () => jest.advanceTimersByTime(2000));
    const fallbackFrom = mockStore.get(swapSelectFromTokenAtom());
    const fallbackTo = mockStore.get(swapSelectToTokenAtom());
    const arbFrom = {
      ...configuredTo,
      networkId: 'evm--42161',
      contractAddress: '0xaave',
      symbol: 'AAVE',
    };
    const arbTo = {
      ...configuredTo,
      networkId: 'evm--42161',
      contractAddress: '0xusdt',
      symbol: 'USDT',
    };
    await act(async () =>
      request.resolve([
        configuredNetwork,
        {
          ...freshNetwork,
          networkId: 'evm--42161',
          defaultSelectTokenDetail: { from: arbFrom, to: arbTo },
        },
      ]),
    );
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fallbackFrom);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(fallbackTo);
    selectedAccount = { ...home, networkId: 'evm--42161' };
    const arbInfo = {
      ...info,
      selectedAccount,
      selectedAccountUpdatedAt: 1000,
    };
    jest.mocked(getLatestHomeSelectedAccountInfo).mockResolvedValue(arbInfo);
    jest
      .mocked(getHomeSelectedAccountInfoFromContextStore)
      .mockReturnValue(arbInfo);
    view.rerender({
      swapSource: ESwapSource.WALLET_HOME,
      importNetworkId: 'evm--42161',
    });
    await act(async () => {});
    expect(mockStore.get(swapSelectFromTokenAtom())).toMatchObject(arbFrom);
    expect(mockStore.get(swapSelectToTokenAtom())).toMatchObject(arbTo);
    expect(mockFetchNetworks).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('preserves manual selection made before an asset default times out', async () => {
    jest.useFakeTimers();
    const request = deferred<ISwapNetwork[]>();
    mockFetchNetworks.mockReturnValue(request.promise);
    renderMarket({
      swapSource: ESwapSource.WALLET_HOME_TOKEN_LIST,
      importFromToken: sol,
    });
    await act(async () => {});
    const manualToken = {
      ...solUsdt,
      contractAddress: 'manual-selected-token',
    };
    act(() => mockStore.set(swapSelectToTokenAtom(), manualToken));
    await act(async () => jest.advanceTimersByTime(2000));
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(manualToken);
    await act(async () => request.resolve([solNetwork]));
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(manualToken);
  });

  it('completes a Home read started before the empty Swap entry gains focus', async () => {
    const homeRead = deferred<typeof homeInfo>();
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockReturnValue(homeRead.promise);
    mockFetchNetworks.mockResolvedValue([configuredNetwork]);
    mockIsFocused = false;
    const view = renderMarket({});
    await waitFor(() =>
      expect(getLatestHomeSelectedAccountInfo).toHaveBeenCalled(),
    );
    mockIsFocused = true;
    view.rerender({});
    await act(async () => homeRead.resolve(homeInfo));
    await waitFor(() =>
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(configuredTo),
    );
    expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
  });

  it.each(['evm--1', 'onekeyall--0', 'evm--56'])(
    'populates TWAP default WETH/USDC pair after refreshing a stale cache lacking supportTwap (home=%s)',
    async (homeNetworkId) => {
      await writeContextAtomColdStartCacheValues({
        entries: Object.values(CONTEXT_ATOM_COLD_START_CACHE_KEYS).map(
          (coldStartCacheKey) => ({
            coldStartScopeKey: 'store:swap',
            coldStartCacheKey,
            value: undefined,
          }),
        ),
        flushImmediately: true,
      });
      const request = deferred<ISwapNetwork[]>();
      mockGetNetworkCache.mockResolvedValue({
        data: [freshNetwork, cachedBsc],
      });
      mockFetchNetworks.mockReturnValue(request.promise);
      const nextHomeInfo = {
        ...homeInfo,
        selectedAccount: {
          ...homeSelectedAccount,
          networkId: homeNetworkId,
        },
      };
      selectedAccount = { ...nextHomeInfo.selectedAccount };
      jest
        .mocked(getLatestHomeSelectedAccountInfo)
        .mockResolvedValue(nextHomeInfo);
      jest
        .mocked(getHomeSelectedAccountInfoFromContextStore)
        .mockReturnValue(nextHomeInfo);
      mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.TWAP);

      renderMarket(
        { swapTabSwitchType: ESwapTabSwitchType.TWAP },
        'store:swap',
      );
      await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalledTimes(1));

      await act(async () =>
        request.resolve([
          { ...freshNetwork, supportLimit: true, supportTwap: true },
          { ...cachedBsc, supportTwap: false },
        ]),
      );

      await waitFor(() =>
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(
          expect.objectContaining({
            networkId: 'evm--1',
            symbol: 'WETH',
            isNative: false,
          }),
        ),
      );
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(
        expect.objectContaining({
          networkId: 'evm--1',
          symbol: 'USDC',
        }),
      );
      expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true);
    },
  );
});

describe('Trade Again history initialization', () => {
  const currentSwapAccount: IAccountSelectorSelectedAccount = {
    walletId: 'current-swap-wallet',
    indexedAccountId: 'current-swap-account',
    othersWalletAccountId: undefined,
    focusedWallet: undefined,
    deriveType: 'default',
    networkId: 'evm--1',
  };
  const otherHomeAccount: IAccountSelectorSelectedAccount = {
    walletId: 'different-home-wallet',
    indexedAccountId: 'different-home-account',
    othersWalletAccountId: undefined,
    focusedWallet: undefined,
    deriveType: 'default',
    networkId: 'evm--1',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockStore = createStore();
    mockIsFocused = true;
    mockSwapActions.current.syncNetworksSort.mockReset();
    mockGetNetworkCache.mockResolvedValue({ data: [freshNetwork, cachedBsc] });
    mockFetchNetworks.mockResolvedValue([freshNetwork, cachedBsc]);
    mockGetSelectedAccount.mockReturnValue(currentSwapAccount);
    mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
    mockUpdateSelectedAccount.mockImplementation(async () => ({
      outcome: 'commit',
    }));
    jest.mocked(getLatestHomeSelectedAccountInfo).mockResolvedValue({
      selectedAccount: otherHomeAccount,
      selectedAccountUpdatedAt: 500,
      sourceRuntimeId: 'home-runtime',
    });
  });

  it.each([
    { type: ESwapTabSwitchType.SWAP, to: marketToken },
    { type: ESwapTabSwitchType.BRIDGE, to: bnb },
  ])(
    'preserves the current Swap account and imports the $type pair without the amount',
    async ({ type, to }) => {
      const from = swapDefaultSetTokens['evm--1'].toToken;
      renderMarket({
        tradeAgainFromHistory: true,
        importFromToken: from,
        importToToken: to,
        fromAmount: '12.345',
        swapTabSwitchType: type,
      });

      await waitFor(() => {
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(from);
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(to);
        expect(mockStore.get(swapFromTokenAmountAtom())).toEqual({
          value: '',
          isInput: false,
        });
        expect(mockStore.get(swapTypeSwitchAtom())).toBe(
          ESwapTabSwitchType.SWAP,
        );
      });
      expect(mockUpdateSelectedAccount).not.toHaveBeenCalled();
      expect(getLatestHomeSelectedAccountInfo).not.toHaveBeenCalled();
    },
  );

  it.each([
    { type: ESwapTabSwitchType.SWAP, to: marketToken },
    { type: ESwapTabSwitchType.BRIDGE, to: bnb },
  ])(
    'replaces a populated pair without empty selectors on $type Trade Again',
    async ({ type, to }) => {
      const { fromToken, toToken } = swapDefaultSetTokens['evm--1'];
      mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      mockStore.set(swapNetworks(), [freshNetwork, cachedBsc]);
      mockStore.set(swapInitialSelectedTokensSyncedAtom(), true);
      mockStore.set(swapSelectFromTokenAtom(), fromToken);
      mockStore.set(swapSelectToTokenAtom(), toToken);
      const view = renderMarket(
        {},
        `store:${EJotaiContextStoreNames.swapHomeTradePanel}`,
      );
      await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalled());
      const emptySides: string[] = [];
      const unsubscribe = [
        swapSelectFromTokenAtom(),
        swapSelectToTokenAtom(),
      ].map((token, index) =>
        mockStore.sub(token, () => {
          if (!mockStore.get(token))
            emptySides.push(index === 0 ? 'from' : 'to');
        }),
      );
      view.rerender({
        tradeAgainFromHistory: true,
        swapTabSwitchType: type,
        importFromToken: toToken,
        importToToken: to,
      });
      await waitFor(() => {
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(toToken);
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(to);
      });
      unsubscribe.forEach((stop) => stop());
      expect(emptySides).toEqual([]);
    },
  );

  it('does not wait for or apply an earlier pending Home account read', async () => {
    const homeRead = deferred<{
      selectedAccount: IAccountSelectorSelectedAccount;
      selectedAccountUpdatedAt: number;
      sourceRuntimeId: string;
    }>();
    jest
      .mocked(getLatestHomeSelectedAccountInfo)
      .mockReturnValue(homeRead.promise);
    const view = renderMarket({});
    await waitFor(() =>
      expect(getLatestHomeSelectedAccountInfo).toHaveBeenCalled(),
    );
    const from = swapDefaultSetTokens['evm--1'].toToken;
    view.rerender({
      tradeAgainFromHistory: true,
      importFromToken: from,
      importToToken: marketToken,
      fromAmount: '4.2',
      swapTabSwitchType: ESwapTabSwitchType.SWAP,
    });
    await waitFor(() => {
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(from);
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken);
      expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');
    });
    await act(async () =>
      homeRead.resolve({
        selectedAccount: otherHomeAccount,
        selectedAccountUpdatedAt: 500,
        sourceRuntimeId: 'home-runtime',
      }),
    );
    expect(mockUpdateSelectedAccount).not.toHaveBeenCalled();
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(from);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken);
  });

  it('clears an edited amount when the same history order is selected again', async () => {
    const params = {
      tradeAgainFromHistory: true,
      tradeAgainRequestId: 1,
      importFromToken: swapDefaultSetTokens['evm--1'].toToken,
      importToToken: marketToken,
      fromAmount: '4.2',
      swapTabSwitchType: ESwapTabSwitchType.SWAP,
    };
    const view = renderMarket(params);
    await waitFor(() =>
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken),
    );
    act(() =>
      mockStore.set(swapFromTokenAmountAtom(), { value: '1', isInput: true }),
    );
    // Quote reset clears input when it observes an incomplete pair.
    const unsubscribe = mockStore.sub(swapFromTokenAmountAtom(), () => {
      if (
        !mockStore.get(swapSelectFromTokenAtom()) &&
        mockStore.get(swapFromTokenAmountAtom()).value
      ) {
        mockStore.set(swapFromTokenAmountAtom(), {
          value: '',
          isInput: false,
        });
      }
    });
    view.rerender({ ...params, tradeAgainRequestId: 2 });
    await waitFor(() =>
      expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe(''),
    );
    unsubscribe();
  });

  it('rejects a Home account update already waiting to commit when history opens', async () => {
    const updateStarted = deferred<void>();
    const releaseUpdate = deferred<void>();
    let selectedAccount = currentSwapAccount;
    mockUpdateSelectedAccount.mockImplementation(async (update) => {
      updateStarted.resolve();
      await releaseUpdate.promise;
      if (update.shouldCommit && !update.shouldCommit()) {
        return { outcome: 'stale' };
      }
      selectedAccount = update.builder(selectedAccount);
      return { outcome: 'commit' };
    });
    const view = renderMarket({});
    await act(async () => updateStarted.promise);
    const from = swapDefaultSetTokens['evm--1'].toToken;
    view.rerender({
      tradeAgainFromHistory: true,
      importFromToken: from,
      importToToken: marketToken,
      fromAmount: '4.2',
      swapTabSwitchType: ESwapTabSwitchType.SWAP,
    });
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(from),
    );
    await act(async () => releaseUpdate.resolve());
    expect(selectedAccount).toEqual(currentSwapAccount);
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(from);
    expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken);
  });

  it('does not bypass the existing network capability gate for a history pair', async () => {
    mockGetNetworkCache.mockResolvedValue({ data: [freshNetwork] });
    mockFetchNetworks.mockResolvedValue([freshNetwork]);
    const from = swapDefaultSetTokens['evm--1'].toToken;
    mockStore.set(swapSelectFromTokenAtom(), from);
    mockStore.set(swapSelectToTokenAtom(), marketToken);
    renderMarket({
      tradeAgainFromHistory: true,
      importFromToken: from,
      importToToken: bnb,
      fromAmount: '4.2',
      swapTabSwitchType: ESwapTabSwitchType.BRIDGE,
    });
    await waitFor(() =>
      expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true),
    );
    expectEmptyPair();
  });

  it('waits for fresh network capabilities before rejecting a history pair', async () => {
    const request = deferred<ISwapNetwork[]>();
    mockGetNetworkCache.mockResolvedValue({ data: [freshNetwork] });
    mockFetchNetworks.mockReturnValue(request.promise);
    const from = swapDefaultSetTokens['evm--1'].toToken;
    renderMarket({
      tradeAgainFromHistory: true,
      importFromToken: from,
      importToToken: bnb,
      fromAmount: '4.2',
      swapTabSwitchType: ESwapTabSwitchType.BRIDGE,
    });
    await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalled());
    expectEmptyPair();
    await act(async () => request.resolve([freshNetwork, cachedBsc]));
    await waitFor(() => {
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(from);
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(bnb);
      expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');
    });
  });

  it.each(['none', 'change', 'reselect'])(
    'keeps the old pair during a cache miss and respects a later edit (%s)',
    async (edit) => {
      const request = deferred<ISwapNetwork[]>();
      mockGetNetworkCache.mockResolvedValue({ data: [freshNetwork] });
      mockFetchNetworks.mockReturnValue(request.promise);
      const { fromToken, toToken } = swapDefaultSetTokens['evm--1'];
      mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      mockStore.set(swapSelectFromTokenAtom(), fromToken);
      mockStore.set(swapSelectToTokenAtom(), toToken);
      renderMarket({
        tradeAgainFromHistory: true,
        importFromToken: toToken,
        importToToken: bnb,
        swapTabSwitchType: ESwapTabSwitchType.BRIDGE,
      });
      await waitFor(() => expect(mockFetchNetworks).toHaveBeenCalled());
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(toToken);
      if (edit === 'change') {
        act(() => mockStore.set(swapSelectToTokenAtom(), marketToken));
      } else if (edit === 'reselect') {
        // Selecting the displayed pair again only changes the edit revision.
        act(() =>
          mockStore.set(swapTabPrefillEditRevisionAtom(), (n) => n + 1),
        );
      }
      await act(async () => request.resolve([freshNetwork, cachedBsc]));
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(
        edit === 'none' ? toToken : fromToken,
      );
      const expectedTo = edit === 'change' ? marketToken : toToken;
      expect(mockStore.get(swapSelectToTokenAtom())).toEqual(
        edit === 'none' ? bnb : expectedTo,
      );
    },
  );

  it('does not replace two unsupported history networks with a default pair', async () => {
    const from = {
      ...marketToken,
      networkId: 'evm--unsupported-from',
    };
    const to = { ...bnb, networkId: 'evm--unsupported-to' };
    mockStore.set(swapSelectFromTokenAtom(), marketToken);
    mockStore.set(
      swapSelectToTokenAtom(),
      swapDefaultSetTokens['evm--1'].toToken,
    );
    renderMarket({
      tradeAgainFromHistory: true,
      importFromToken: from,
      importToToken: to,
      fromAmount: '4.2',
      swapTabSwitchType: ESwapTabSwitchType.BRIDGE,
    });
    await waitFor(() =>
      expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true),
    );
    expectEmptyPair();
  });

  it('clears the pair when a listed history network lacks the required capability', async () => {
    const unsupportedBsc = { ...cachedBsc, supportCrossChainSwap: false };
    mockGetNetworkCache.mockResolvedValue({
      data: [freshNetwork, unsupportedBsc],
    });
    mockFetchNetworks.mockResolvedValue([freshNetwork, unsupportedBsc]);
    renderMarket({
      tradeAgainFromHistory: true,
      importFromToken: swapDefaultSetTokens['evm--1'].toToken,
      importToToken: bnb,
      fromAmount: '4.2',
      swapTabSwitchType: ESwapTabSwitchType.BRIDGE,
    });
    await waitFor(() =>
      expect(mockStore.get(swapInitialSelectedTokensSyncedAtom())).toBe(true),
    );
    expectEmptyPair();
  });

  it.each([undefined, ''])(
    'clears the previous amounts when a later history entry has no amount (%s)',
    async (fromAmount) => {
      const from = swapDefaultSetTokens['evm--1'].toToken;
      const view = renderMarket({
        tradeAgainFromHistory: true,
        importFromToken: from,
        importToToken: marketToken,
        fromAmount: '4.2',
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
      });
      await waitFor(() =>
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken),
      );
      act(() => {
        mockStore.set(swapFromTokenAmountAtom(), {
          value: '4.2',
          isInput: true,
        });
        mockStore.set(swapToTokenAmountAtom(), {
          value: '9.9',
          isInput: false,
        });
      });
      view.unmount();
      renderMarket({
        tradeAgainFromHistory: true,
        importFromToken: from,
        importToToken: marketToken,
        fromAmount,
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
      });
      await waitFor(() => {
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(from);
        expect(mockStore.get(swapSelectToTokenAtom())).toEqual(marketToken);
        expect(mockStore.get(swapFromTokenAmountAtom())).toEqual({
          value: '',
          isInput: false,
        });
        expect(mockStore.get(swapToTokenAmountAtom())).toEqual({
          value: '',
          isInput: false,
        });
      });
    },
  );
});
