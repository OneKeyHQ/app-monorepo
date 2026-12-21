/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IEarnPayWithToken } from '@onekeyhq/shared/src/routes';
import { EModalRoutes } from '@onekeyhq/shared/src/routes/modal';
import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import {
  ESwapSource,
  ESwapTabSwitchType,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { useEarnFunding } from '../EarnRouter/earnFundingRegistry';
import { fetchEarnSwapQuote } from '../EarnRouter/earnRouterSwap';

import { useLoanPayWith } from './useLoanPayWith';
import { getLoanNetworkAccountId } from './useLoanRouterFacts';

import type { ILoanRoute } from './loanRouter.utils';
import type { IEarnDesktopMarketReserves } from '../../components/desktopHome/earnDesktopHome.utils';
import type { IEarnRouterPayToken } from '../EarnRouter/earnRouter.utils';

const sourceNetworkId = 'evm--8453';
const oldPick: IEarnRouterPayToken = {
  key: 'earn-pay-picked|evm--8453|0xusdc',
  networkId: sourceNetworkId,
  accountId: 'source-a',
  token: {
    $key: 'earn-pay-picked|evm--8453|0xusdc',
    address: '0xusdc',
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
    isNative: false,
    networkId: sourceNetworkId,
    logoURI: '',
  },
  amount: '5',
  fiatValueUsd: '5',
  priceUsd: '1',
  isDepositToken: false,
};
let mockHeldTokens: IEarnRouterPayToken[] = [];
let mockPickedTokens = [oldPick];
let mockMarketAddressOverride: string | undefined;
let mockExternalOwner = false;
let mockPayOwner:
  | {
      token: string;
      revision: string;
      isCurrent: () => boolean;
      verifyCurrent: () => Promise<boolean>;
      subscribe: (listener: () => void) => () => void;
    }
  | undefined;
const mockPickerListeners = new Set<() => void>();
const mockRefreshFunding = jest.fn<Promise<unknown>, [string]>();
type IMockReservation = {
  release: jest.Mock<Promise<void>, []>;
  markFunded: jest.Mock<Promise<void>, [string]>;
};
const mockReserveFunding = jest.fn<IMockReservation | undefined, []>(
  () => undefined,
);
const mockGetFunding = jest.fn<unknown, [string]>(() => undefined);
const mockReleaseFunding = jest.fn<Promise<void>, [string, string?]>(
  async () => undefined,
);
const mockToastError = jest.fn<void, [unknown]>();
const mockNativeConfig = jest.fn<
  Promise<{ reserveGas: string } | undefined>,
  [unknown]
>();
const mockPayRefresh = jest.fn(async () => undefined);
const mockGetNetworkSafe = jest.fn<
  Promise<{ logoURI?: string } | undefined>,
  [unknown]
>(async () => undefined);
const mockPushModal = jest.fn<
  void,
  [
    unknown,
    {
      screen?: string;
      params: Record<string, unknown> & {
        heldTokens?: IEarnPayWithToken[];
        selectedPayWithAccountId?: string;
        selectedToken?: {
          address?: string;
          isNative?: boolean;
          networkId?: string;
          payWithAccountId?: string;
        };
        onSelect: (token: IEarnPayWithToken) => void;
      };
    },
  ]
>();
const indexedAccountBySource: Record<string, string> = {
  'source-a': 'wallet-a',
  'source-b': 'wallet-b',
  'source-next': 'wallet-a',
  'source-btc-alternate': 'wallet-a',
  'source-btc-default': 'wallet-a',
};
const mockGetAccountAddressInfo = jest.fn(
  async ({ accountId }: { accountId: string; networkId: string }) => ({
    address: `0x${accountId}`,
    account: {
      id: accountId,
      indexedAccountId: indexedAccountBySource[accountId],
    },
  }),
);

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Toast: { error: (params: unknown) => mockToastError(params) },
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  ...jest.requireActual<typeof import('../../hooks/useEarnLayout')>(
    '../../hooks/useEarnLayout',
  ),
  useIsEarnDesktopDesign: () => true,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccountAddressForApi: async ({ accountId }: { accountId: string }) =>
        mockMarketAddressOverride ?? `0x${accountId}`,
      getAccountAddressInfoForApi: (
        params: Parameters<typeof mockGetAccountAddressInfo>[0],
      ) => mockGetAccountAddressInfo(params),
    },
    serviceNetwork: {
      getNetworkSafe: (params: unknown) => mockGetNetworkSafe(params),
    },
    serviceSwap: {
      fetchSwapNativeTokenConfig: (args: unknown) => mockNativeConfig(args),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    pushModal: mockPushModal,
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const { useEffect, useState } =
    jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: <T,>(read: () => Promise<T>, deps: unknown[]) => {
      const [result, setResult] = useState<T>();
      useEffect(() => {
        let current = true;
        void read().then((value) => {
          if (current) setResult(value);
        });
        return () => {
          current = false;
        };
        // Mirror the dependency-driven promise hook, which retains its last result.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return { result };
    },
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({ navigationToTxConfirm: jest.fn() }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd' } }],
  useTokenSelectorFilterPersistAtom: () => [{ swapShowLpTokensOnly: false }],
}));
jest.mock('@onekeyhq/kit/src/routes/lazyEarnPayWithTokenSelect', () => ({
  preloadEarnPayWithTokenSelect: jest.fn(),
}));
jest.mock('../EarnRouter/earnFundingRegistry', () => {
  const mockedUseEarnFunding = jest.fn();
  return {
    EarnFundingUnavailableError: jest.requireActual<
      typeof import('../EarnRouter/earnFundingRegistry')
    >('../EarnRouter/earnFundingRegistry').EarnFundingUnavailableError,
    useEarnFunding: mockedUseEarnFunding,
    refreshEarnFunding: (scope: string) => mockRefreshFunding(scope),
    reserveEarnFunding: () => mockReserveFunding(),
    getEarnFunding: (scope: string) => mockGetFunding(scope),
    releaseEarnFunding: (scope: string, txId?: string) =>
      mockReleaseFunding(scope, txId),
    recoverEarnSwapFunding: jest.fn(async () => undefined),
    isEarnFundingActive: () => false,
    isEarnFundingHeld: (scope: string) =>
      Boolean(mockGetFunding(scope) ?? mockedUseEarnFunding(scope)),
    readHeldEarnFunding: async (scope: string) => mockRefreshFunding(scope),
  };
});
jest.mock('../EarnRouter/earnPayWithPickerData', () => ({
  readPayWithPickerAccountAddress: jest.fn(),
  readPayWithPickerNetwork: jest.fn(),
  warmPayWithPickerTokens: jest.fn(),
}));
jest.mock('../EarnRouter/EarnRouterPayWith', () => {
  const { useSyncExternalStore } =
    jest.requireActual<typeof import('react')>('react');
  const { mergePickedPayTokens } = jest.requireActual<
    typeof import('../EarnRouter/earnRouter.utils')
  >('../EarnRouter/earnRouter.utils');
  const subscribe = (listener: () => void) => {
    mockPickerListeners.add(listener);
    return () => mockPickerListeners.delete(listener);
  };
  return {
    refreshPickedPayToken: jest.fn(),
    rememberPickedPayTokenIfMissing: (
      _networkId: string,
      item: IEarnRouterPayToken,
    ) => {
      if (!mockPickedTokens.some((pick) => pick.key === item.key)) {
        mockPickedTokens = [...mockPickedTokens, item];
        mockPickerListeners.forEach((listener) => listener());
      }
    },
    rememberPickedPayToken: (
      _networkId: string,
      item: IEarnRouterPayToken,
      expectedItem?: IEarnRouterPayToken,
    ) => {
      if (
        expectedItem &&
        mockPickedTokens.find((pick) => pick.key === item.key) !== expectedItem
      ) {
        return false;
      }
      mockPickedTokens = [
        ...mockPickedTokens.filter((pick) => pick.key !== item.key),
        item,
      ];
      mockPickerListeners.forEach((listener) => listener());
      return true;
    },
    usePayTokens: () => ({
      heldTokens: mockHeldTokens,
      tokens: mergePickedPayTokens(
        mockHeldTokens,
        useSyncExternalStore(subscribe, () => mockPickedTokens),
      ),
      isLoaded: true,
      isExternalOwner: mockExternalOwner,
      owner: mockPayOwner,
      refresh: mockPayRefresh,
    }),
  };
});
jest.mock('../EarnRouter/earnRouterSwap', () => {
  class MockEarnSwapError extends Error {
    reason: string;

    constructor(reason: string, message?: string) {
      super(message ?? reason);
      this.reason = reason;
    }
  }
  return {
    EarnSwapError: MockEarnSwapError,
    fetchEarnSwapQuote: jest.fn(async () => undefined),
    reconcileEarnSwapFunding: jest.fn(async () => undefined),
    prepareEarnSwap: jest.fn(),
    confirmEarnSwap: jest.fn(),
    waitForEarnSwap: jest.fn(),
    waitForEarnSwapBalance: jest.fn(),
    finishUnquantifiedEarnSwap: jest.fn(async () => undefined),
    readEarnSwapCredit: jest.fn(),
    readEarnSwapBalance: jest.fn(),
  };
});
jest.mock('../EarnRouter/earnRouterSwapHistory', () => ({
  createEarnSwapRecovery: jest.fn(() => ({})),
  persistEarnSwapHistory: jest.fn(),
}));
jest.mock('./useLoanRouterFacts', () => ({
  getLoanNetworkAccountId: jest.fn(),
}));

const marketNetworkId = 'evm--1';
const route: ILoanRoute = {
  key: 'market',
  marketLabel: 'Aave',
  market: {
    provider: 'Aave',
    networkId: marketNetworkId,
    name: 'Aave',
    logoURI: '',
    marketAddress: '0xmarket',
    network: {
      networkId: marketNetworkId,
      network: 'Ethereum',
      name: 'Ethereum',
      symbol: 'ETH',
      decimals: 18,
      logoURI: '',
      indexerSupported: true,
      fallbackSupported: true,
      nativeTokenAddress: '',
      coingeckoPlatform: 'ethereum',
      nativeTokenCoingeckoId: 'ethereum',
    },
  },
  collateral: {
    symbol: 'USDC',
    name: 'USD Coin',
    logoURI: '',
    address: '0xusdc',
    decimals: 6,
    networkId: marketNetworkId,
    reserveAddress: '0xusdc',
    supplyApy: 1,
    liquidationLtv: 0.8,
  },
  borrow: {
    symbol: 'USDT',
    name: 'Tether',
    logoURI: '',
    address: '0xusdt',
    decimals: 6,
    networkId: marketNetworkId,
    reserveAddress: '0xusdt',
    borrowApy: 2,
    borrowFactor: 1,
  },
};
const btcToken: ISwapToken = {
  networkId: 'btc--0',
  contractAddress: '',
  symbol: 'BTC',
  decimals: 8,
  isNative: true,
};
const alternateBtc: IEarnRouterPayToken = {
  ...oldPick,
  key: 'btc-alternate-holding',
  networkId: btcToken.networkId,
  accountId: 'source-btc-alternate',
  token: {
    ...oldPick.token,
    $key: 'btc-alternate-holding',
    address: btcToken.contractAddress,
    symbol: btcToken.symbol,
    name: 'Bitcoin',
    decimals: btcToken.decimals,
    isNative: true,
    networkId: btcToken.networkId,
  },
};
beforeEach(() => {
  mockMarketAddressOverride = undefined;
  mockExternalOwner = false;
  mockPayOwner = undefined;
  mockHeldTokens = [];
  mockPickedTokens = [oldPick];
  mockPushModal.mockClear();
  mockPayRefresh.mockClear();
  mockGetNetworkSafe.mockReset().mockResolvedValue(undefined);
  mockGetAccountAddressInfo.mockClear();
  mockRefreshFunding.mockReset();
  mockReserveFunding.mockReset().mockReturnValue(undefined);
  mockGetFunding.mockReset().mockReturnValue(undefined);
  mockReleaseFunding.mockClear();
  mockToastError.mockClear();
  mockNativeConfig.mockReset().mockResolvedValue(undefined);
  jest.mocked(fetchEarnSwapQuote).mockClear();
  jest.mocked(getLoanNetworkAccountId).mockReset();
});

const receiverAccount = { accountId: 'receiver-a' };

it('defaults strictly to the market collateral instead of auto-selecting swap or bridge holdings', async () => {
  const daiOnMarket: IEarnRouterPayToken = {
    ...oldPick,
    key: 'dai-holding',
    networkId: marketNetworkId,
    accountId: 'receiver-a',
    token: {
      ...oldPick.token,
      $key: 'dai-holding',
      networkId: marketNetworkId,
      address: '0xdai',
      symbol: 'DAI',
    },
  };
  mockHeldTokens = [oldPick, daiOnMarket];
  const view = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount: { accountId: '', indexedAccountId: 'wallet-a' },
      networkAccountId: 'receiver-a',
      typedAmount: '1',
      isLocked: false,
      startKey: oldPick.key,
      markets: [],
    }),
  );
  await act(async () => {
    await Promise.resolve();
  });
  expect(view.result.current.payToken).toBeUndefined();
  expect(view.result.current.isSwapping).toBe(false);
  expect(view.result.current.canSwap).toBe(false);
  expect(fetchEarnSwapQuote).not.toHaveBeenCalled();

  const onPicked = jest.fn();
  act(() => view.result.current.openPicker(onPicked));
  const pickerParams = mockPushModal.mock.calls.at(-1)?.[1].params;
  expect(pickerParams?.selectedToken).toEqual({
    address: route.collateral.address,
    isNative: false,
    networkId: marketNetworkId,
  });
});

it.each([
  {
    mode: 'same-chain SWAP',
    pickedToken: {
      networkId: marketNetworkId,
      contractAddress: '0x6b175474e89094c44da98b954eedeac495271d0f',
      symbol: 'DAI',
      name: 'Dai',
      decimals: 18,
      isNative: false,
    },
    expectedTab: ESwapTabSwitchType.SWAP,
  },
  {
    mode: 'cross-chain BRIDGE',
    pickedToken: {
      networkId: sourceNetworkId,
      contractAddress: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
      symbol: 'USDC',
      name: 'USD Coin',
      decimals: 6,
      isNative: false,
    },
    expectedTab: ESwapTabSwitchType.BRIDGE,
  },
])(
  'opens standalone SwapModal for $mode without switching loan collateral and refreshes balances on return',
  async ({ pickedToken, expectedTab }) => {
    mockGetNetworkSafe.mockImplementation(async (params: unknown) => {
      const net = (params as { networkId?: string })?.networkId;
      return { logoURI: `https://logo/${net}.png` };
    });
    const onRefreshCollateralBalance = jest.fn();
    const view = renderHook(() =>
      useLoanPayWith({
        route,
        loanAccount: receiverAccount,
        networkAccountId: 'receiver-a',
        typedAmount: '25',
        isLocked: false,
        markets: [],
        onRefreshCollateralBalance,
      }),
    );

    // Unrelated swap history update before opening SwapModal does nothing
    act(() => {
      appEventBus.emit(EAppEventBusNames.SwapTxHistoryStatusUpdate, {
        status: ESwapTxHistoryStatus.SUCCESS,
      });
    });
    expect(onRefreshCollateralBalance).not.toHaveBeenCalled();
    expect(mockPayRefresh).not.toHaveBeenCalled();

    const onPicked = jest.fn();
    act(() => view.result.current.openPicker(onPicked));
    const pickerParams = mockPushModal.mock.calls.at(-1)?.[1].params;
    await act(async () => {
      pickerParams?.onSelect(pickedToken);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onPicked).not.toHaveBeenCalled();
    expect(view.result.current.pickedKey).toBeUndefined();
    expect(view.result.current.payToken).toBeUndefined();
    expect(view.result.current.isSwapping).toBe(false);

    expect(mockPushModal).toHaveBeenLastCalledWith(EModalRoutes.SwapModal, {
      screen: EModalSwapRoutes.SwapMainLand,
      params: expect.objectContaining({
        importNetworkId: pickedToken.networkId,
        swapTabSwitchType: expectedTab,
        swapSource: ESwapSource.EARN,
        importFromToken: expect.objectContaining({
          networkId: pickedToken.networkId,
          contractAddress: pickedToken.contractAddress,
          symbol: pickedToken.symbol,
        }),
        importToToken: expect.objectContaining({
          networkId: marketNetworkId,
          contractAddress: route.collateral.address,
          symbol: route.collateral.symbol,
        }),
      }),
    });
    const swapParams = mockPushModal.mock.calls.at(-1)?.[1].params as {
      closeModalAfterSwapBroadcast?: boolean;
      onSwapBroadcast?: () => void;
      onSwapModalClose?: () => void;
    };
    expect(swapParams.closeModalAfterSwapBroadcast).toBeUndefined();

    act(() => swapParams.onSwapBroadcast?.());
    expect(onRefreshCollateralBalance).toHaveBeenCalledTimes(1);
    expect(mockPayRefresh).toHaveBeenCalledTimes(1);

    act(() => swapParams.onSwapModalClose?.());
    expect(onRefreshCollateralBalance).toHaveBeenCalledTimes(2);
    expect(mockPayRefresh).toHaveBeenCalledTimes(2);

    act(() => {
      appEventBus.emit(EAppEventBusNames.SwapTxHistoryStatusUpdate, {
        status: ESwapTxHistoryStatus.SUCCESS,
      });
    });
    expect(onRefreshCollateralBalance).toHaveBeenCalledTimes(3);
    expect(mockPayRefresh).toHaveBeenCalledTimes(3);
  },
);

it('does not quote or swap while an external wallet owner is unverified', async () => {
  mockExternalOwner = true;
  const loanAccount = { accountId: '', indexedAccountId: 'wallet-a' };
  const markets: [] = [];
  const view = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount,
      networkAccountId: 'receiver-a',
      typedAmount: '1',
      isLocked: false,
      startKey: oldPick.key,
      markets,
    }),
  );
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(view.result.current.canSwap).toBe(false);
  expect(fetchEarnSwapQuote).not.toHaveBeenCalled();
});

it('restores a fresh pay key only when it is bound to the verified owner scope', async () => {
  mockExternalOwner = true;
  const loanAccount = {
    accountId: 'external--wc--test--0',
    indexedAccountId: undefined,
  };
  const markets: [] = [];
  const view = renderHook(
    ({ startWalletKey }: { startWalletKey?: string }) =>
      useLoanPayWith({
        route,
        loanAccount,
        networkAccountId: loanAccount.accountId,
        typedAmount: '',
        isLocked: false,
        startKey: oldPick.key,
        startWalletKey,
        markets,
      }),
    { initialProps: { startWalletKey: undefined as string | undefined } },
  );
  expect(view.result.current.pickedKey).toBeUndefined();
  mockPayOwner = {
    token: 'owner-a',
    revision: '0|0',
    isCurrent: () => true,
    verifyCurrent: async () => true,
    subscribe: () => () => undefined,
  };
  const scope = JSON.stringify([
    JSON.stringify([loanAccount.accountId, undefined]),
    'owner-a',
  ]);
  view.rerender({ startWalletKey: scope });
  await waitFor(() => expect(view.result.current.pickedKey).toBe(oldPick.key));
});

it('restores a returned payer key only for the matching wallet', async () => {
  const accounts = {
    empty: { accountId: '', indexedAccountId: undefined },
    a: { accountId: '', indexedAccountId: 'wallet-a' },
    b: { accountId: '', indexedAccountId: 'wallet-b' },
  };
  const accountByIndex: Record<string, typeof accounts.a> = {
    'wallet-a': accounts.a,
    'wallet-b': accounts.b,
  };
  const initialProps: { accountId: string; indexedAccountId?: string } = {
    accountId: '',
  };
  const view = renderHook(
    ({
      accountId,
      indexedAccountId,
    }: {
      accountId: string;
      indexedAccountId?: string;
    }) =>
      useLoanPayWith({
        route,
        loanAccount:
          (indexedAccountId && accountByIndex[indexedAccountId]) ||
          accounts.empty,
        networkAccountId: accountId || undefined,
        typedAmount: '',
        isLocked: false,
        startKey: oldPick.key,
        startWalletKey: JSON.stringify(['', 'wallet-a']),
        markets: [],
      }),
    { initialProps },
  );
  expect(view.result.current.pickedKey).toBeUndefined();
  view.rerender({ accountId: '', indexedAccountId: 'wallet-b' });
  expect(view.result.current.pickedKey).toBeUndefined();
  view.rerender({ accountId: '', indexedAccountId: 'wallet-a' });
  expect(view.result.current.pickedKey).toBe(oldPick.key);
  view.unmount();
});

it('blocks opening SwapModal from a stale picker after switching wallets or failing external owner verification', async () => {
  const walletA = { accountId: '', indexedAccountId: 'wallet-a' };
  const walletB = { accountId: '', indexedAccountId: 'wallet-b' };
  const view = renderHook(
    ({ loanAccount, networkAccountId }) =>
      useLoanPayWith({
        route,
        loanAccount,
        networkAccountId,
        typedAmount: '',
        isLocked: false,
        markets: [],
      }),
    { initialProps: { loanAccount: walletA, networkAccountId: 'receiver-a' } },
  );

  const onPicked = jest.fn();
  act(() => view.result.current.openPicker(onPicked));
  const oldPickerSelect = mockPushModal.mock.calls.at(-1)?.[1].params.onSelect;
  expect(oldPickerSelect).toBeDefined();

  view.rerender({ loanAccount: walletB, networkAccountId: 'receiver-b' });
  await act(async () => {
    oldPickerSelect?.({
      networkId: marketNetworkId,
      contractAddress: '0xunused',
      symbol: 'DAI',
      decimals: 18,
      isNative: false,
    });
    await Promise.resolve();
  });
  expect(
    mockPushModal.mock.calls.filter(
      (call) => call[0] === EModalRoutes.SwapModal,
    ),
  ).toHaveLength(0);
  expect(onPicked).not.toHaveBeenCalled();

  // External wallet owner whose verifyCurrent fails also blocks SwapModal
  mockExternalOwner = true;
  mockPayOwner = {
    token: 'owner-ext',
    revision: '0|0',
    isCurrent: () => true,
    verifyCurrent: async () => false,
    subscribe: () => () => undefined,
  };
  const externalView = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount: { accountId: 'external--wc--test--0' },
      networkAccountId: 'external--wc--test--0',
      typedAmount: '',
      isLocked: false,
      markets: [],
    }),
  );
  act(() => externalView.result.current.openPicker(onPicked));
  const extSelect = mockPushModal.mock.calls.at(-1)?.[1].params.onSelect;
  await act(async () => {
    extSelect?.({
      networkId: sourceNetworkId,
      contractAddress: '0xdai',
      symbol: 'DAI',
      decimals: 18,
      isNative: false,
    });
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(
    mockPushModal.mock.calls.filter(
      (call) => call[0] === EModalRoutes.SwapModal,
    ),
  ).toHaveLength(0);
});

it('keeps the selected direct BTC derivation when its wallet balance disappears', async () => {
  const btcRoute: ILoanRoute = {
    ...route,
    key: 'btc-market',
    market: {
      ...route.market,
      networkId: btcToken.networkId,
      network: {
        ...route.market.network,
        networkId: btcToken.networkId,
        symbol: 'BTC',
        decimals: 8,
      },
    },
    collateral: {
      ...route.collateral,
      symbol: 'BTC',
      name: 'Bitcoin',
      address: '',
      reserveAddress: '',
      decimals: 8,
      networkId: btcToken.networkId,
    },
  };
  mockNativeConfig.mockResolvedValue({ reserveGas: '0' });
  jest.mocked(getLoanNetworkAccountId).mockResolvedValue('source-btc-default');
  const nativeSegwit = {
    ...alternateBtc,
    payerLabel: 'Native SegWit',
    amount: '1',
    fiatValueUsd: '1',
  };
  const defaultBtc: IEarnRouterPayToken = {
    ...alternateBtc,
    key: 'btc-default-holding',
    accountId: 'source-btc-default',
    payerLabel: 'Taproot',
    token: { ...alternateBtc.token, $key: 'btc-default-holding' },
    amount: '1',
    fiatValueUsd: '1',
  };
  mockHeldTokens = [nativeSegwit, defaultBtc];
  const loanAccount = { accountId: '', indexedAccountId: 'wallet-a' };
  const useTestPayWith = (
    props: Pick<
      Parameters<typeof useLoanPayWith>[0],
      'startKey' | 'typedAmount'
    >,
  ) =>
    useLoanPayWith({
      ...props,
      route: btcRoute,
      loanAccount,
      networkAccountId: 'source-btc-default',
      isLocked: false,
      markets: [],
    });
  const initialProps: Parameters<typeof useTestPayWith>[0] = {
    startKey: alternateBtc.key,
    typedAmount: '',
  };
  const view = renderHook(useTestPayWith, { initialProps });
  const onPicked = jest.fn();
  act(() => view.result.current.openPicker(onPicked));
  const params = mockPushModal.mock.calls.at(-1)?.[1].params;
  const defaultRow = params?.heldTokens?.[1];
  await act(async () => {
    if (defaultRow) params?.onSelect(defaultRow);
  });
  expect(view.result.current.payToken?.accountId).toBe(defaultBtc.accountId);
  expect(view.result.current.isSwapping).toBe(false);
  expect(onPicked).toHaveBeenCalledWith(true);
  expect(
    mockPushModal.mock.calls.filter(
      (call) => call[0] === EModalRoutes.SwapModal,
    ),
  ).toHaveLength(0);

  const retained = {
    startKey: view.result.current.pickedKey,
    typedAmount: '0.5',
  };
  mockHeldTokens = [nativeSegwit];
  view.rerender(retained);
  await act(async () => {});
  expect(view.result.current.payToken?.accountId).toBe(defaultBtc.accountId);
  expect(view.result.current.payToken?.isHoldingFallback).toBe(true);
  expect(view.result.current.payToken?.amount).toBe('0');
});

describe('a retained WETH to ETH conversion (PR-191-212)', () => {
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  // An Aave native-gateway ETH reserve, with its exact WETH reserve listed
  const ethRoute: ILoanRoute = {
    ...route,
    key: 'eth-market',
    collateral: {
      ...route.collateral,
      symbol: 'ETH',
      name: 'Ether',
      address: '',
      reserveAddress: '',
      decimals: 18,
    },
  };
  const wethMarkets = [
    {
      market: route.market,
      reserves: {
        supply: {
          assets: [
            {
              canBeCollateral: true,
              reserveAddress: wethAddress,
              token: {
                address: wethAddress,
                decimals: 18,
                symbol: 'WETH',
                name: 'Wrapped Ether',
                logoURI: '',
              },
            },
          ],
        },
      },
    },
  ] as unknown as IEarnDesktopMarketReserves[];
  const weth: IEarnRouterPayToken = {
    ...oldPick,
    key: 'weth-holding',
    networkId: marketNetworkId,
    accountId: 'receiver-a',
    token: {
      ...oldPick.token,
      $key: 'weth-holding',
      networkId: marketNetworkId,
      address: wethAddress,
      symbol: 'WETH',
      name: 'Wrapped Ether',
      decimals: 18,
    },
    amount: '1',
    fiatValueUsd: '3000',
  };
  let record: unknown;

  beforeEach(() => {
    mockHeldTokens = [weth];
    mockPickedTokens = [];
    record = undefined;
    jest
      .mocked(useEarnFunding)
      .mockImplementation((key) =>
        key ? (record as ReturnType<typeof useEarnFunding>) : undefined,
      );
  });
  afterEach(() => {
    jest.mocked(useEarnFunding).mockReset();
  });

  const renderWeth = () =>
    renderHook(() =>
      useLoanPayWith({
        route: ethRoute,
        loanAccount: receiverAccount,
        networkAccountId: 'receiver-a',
        typedAmount: '1',
        isLocked: false,
        markets: wethMarkets,
      }),
    );

  it('supplies WETH directly while no conversion is on record', async () => {
    const view = renderWeth();
    await waitFor(() => expect(view.result.current.fundingKey).not.toBe(''));
    expect(view.result.current.payToken?.key).toBe(weth.key);
    expect(view.result.current.wrappedFundingToken?.address).toBe(wethAddress);
    expect(view.result.current.path).toBe('direct');
  });

  it.each([
    [{ status: 'funded', txId: '0xswap', receivedAmount: '1' }],
    [{ status: 'submitted', txId: '0xswap' }],
    [{ status: 'unknown' }],
  ])(
    'keeps the swap path while the conversion is on record (%o)',
    async (state) => {
      record = state;
      const view = renderWeth();
      await waitFor(() => expect(view.result.current.fundingKey).not.toBe(''));
      const { current } = view.result;
      expect(current.wrappedFundingToken).toBeUndefined();
      expect(current.path).toBe('swap');
      expect(current.isSwapping).toBe(true);
      if (state.status === 'funded') {
        expect(current.fundedReceipt).toEqual({
          scope: current.fundingKey,
          txId: '0xswap',
        });
      }
      if (state.status === 'submitted' || state.status === 'unknown') {
        expect(current.isSwapRunning).toBe(true);
      }
    },
  );

  it('returns to direct WETH once the record is gone', async () => {
    record = { status: 'funded', txId: '0xswap', receivedAmount: '1' };
    const view = renderWeth();
    await waitFor(() => expect(view.result.current.fundingKey).not.toBe(''));
    expect(view.result.current.path).toBe('swap');
    record = undefined;
    view.rerender();
    expect(view.result.current.fundedReceipt).toBeUndefined();
    expect(view.result.current.wrappedFundingToken?.address).toBe(wethAddress);
    expect(view.result.current.path).toBe('direct');
  });

  it('targets active wrapped WETH when opening SwapModal and never returns non-direct payTokenFor on sibling routes', async () => {
    const view = renderWeth();
    await waitFor(() =>
      expect(view.result.current.wrappedFundingToken?.address).toBe(
        wethAddress,
      ),
    );

    // Picking a swap token while WETH is active swaps into WETH, not native ETH
    act(() => view.result.current.openPicker(jest.fn()));
    const pickerParams = mockPushModal.mock.calls.at(-1)?.[1].params;
    await act(async () => {
      pickerParams?.onSelect({
        networkId: marketNetworkId,
        contractAddress: '0x6b175474e89094c44da98b954eedeac495271d0f',
        symbol: 'DAI',
        name: 'Dai',
        decimals: 18,
        isNative: false,
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockPushModal).toHaveBeenLastCalledWith(EModalRoutes.SwapModal, {
      screen: EModalSwapRoutes.SwapMainLand,
      params: expect.objectContaining({
        importToToken: expect.objectContaining({
          networkId: marketNetworkId,
          contractAddress: wethAddress,
          symbol: 'WETH',
          isNative: false,
        }),
      }),
    });

    // Cross-chain sibling card does not inherit evm--1 WETH pick
    act(() => view.result.current.setPickedKey(weth.key));
    const arbitrumEthRoute: ILoanRoute = {
      ...ethRoute,
      key: 'arb-eth-market',
      market: {
        ...ethRoute.market,
        networkId: 'evm--42161',
        network: { ...ethRoute.market.network, networkId: 'evm--42161' },
      },
      collateral: { ...ethRoute.collateral, networkId: 'evm--42161' },
    };
    expect(
      view.result.current.payTokenFor('ETH', 'evm--42161', arbitrumEthRoute),
    ).toBeUndefined();

    // Sibling ERC-20 WETH card does not treat native ETH holding as direct collateral
    mockHeldTokens = [
      {
        ...weth,
        key: 'native-eth-holding',
        token: {
          ...weth.token,
          $key: 'native-eth-holding',
          address: '',
          symbol: 'ETH',
          isNative: true,
        },
      },
    ];
    act(() => view.result.current.setPickedKey(undefined));
    const morphoWethRoute: ILoanRoute = {
      ...route,
      key: 'morpho-weth',
      market: { ...route.market, provider: 'Morpho' },
      collateral: {
        ...route.collateral,
        symbol: 'WETH',
        name: 'Wrapped Ether',
        address: wethAddress,
        reserveAddress: wethAddress,
        decimals: 18,
      },
    };
    expect(
      view.result.current.payTokenFor('WETH', marketNetworkId, morphoWethRoute),
    ).toBeUndefined();
  });
});
