/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnPayWithToken } from '@onekeyhq/shared/src/routes';
import type {
  IFetchQuoteResult,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import {
  EarnFundingUnavailableError,
  recoverEarnSwapFunding,
  useEarnFunding,
} from '../EarnRouter/earnFundingRegistry';
import { refreshPickedPayToken } from '../EarnRouter/EarnRouterPayWith';
import {
  EarnSwapError,
  confirmEarnSwap,
  fetchEarnSwapQuote,
  finishUnquantifiedEarnSwap,
  prepareEarnSwap,
  waitForEarnSwap,
  waitForEarnSwapBalance,
} from '../EarnRouter/earnRouterSwap';

import { useLoanPayWith } from './useLoanPayWith';
import { getLoanNetworkAccountId } from './useLoanRouterFacts';

import type { ILoanRoute } from './loanRouter.utils';
import type { IEarnDesktopMarketReserves } from '../../components/desktopHome/earnDesktopHome.utils';
import type { IEarnRouterPayToken } from '../EarnRouter/earnRouter.utils';
import type { IEarnSwapPrepared } from '../EarnRouter/earnRouterSwap';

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
const mockPushModal = jest.fn<
  void,
  [
    unknown,
    {
      params: {
        heldTokens?: IEarnPayWithToken[];
        selectedPayWithAccountId?: string;
        selectedToken?: { payWithAccountId?: string };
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
    serviceSwap: {
      fetchSwapNativeTokenConfig: (args: unknown) => mockNativeConfig(args),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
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
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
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

it('blocks a new cross-chain loan conversion before reserving or requesting a quote', async () => {
  const loanAccount = { accountId: '', indexedAccountId: 'wallet-a' };
  const view = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount,
      networkAccountId: 'receiver-a',
      typedAmount: '1',
      isLocked: false,
      startKey: oldPick.key,
      markets: [],
    }),
  );
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  expect(view.result.current.isBridging).toBe(true);
  expect(view.result.current.isQuoting).toBe(false);
  await act(async () => {
    await expect(view.result.current.swap({ payAmount: '1' })).resolves.toBe(
      undefined,
    );
  });
  expect(mockRefreshFunding).toHaveBeenCalledWith(
    view.result.current.fundingKey,
  );
  expect(mockReserveFunding).not.toHaveBeenCalled();
  expect(fetchEarnSwapQuote).not.toHaveBeenCalled();
});

// Where the form runs the whole payment across, its quote says what lands;
// still no combined order (12-10)
it('quotes the whole payment across where the form runs it (12-10)', async () => {
  const loanAccount = { accountId: '', indexedAccountId: 'wallet-a' };
  const view = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount,
      networkAccountId: 'receiver-a',
      typedAmount: '1',
      isLocked: false,
      canQuoteBridge: true,
      startKey: oldPick.key,
      markets: [],
    }),
  );
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  expect(view.result.current.isBridging).toBe(true);
  await waitFor(() =>
    expect(fetchEarnSwapQuote).toHaveBeenCalledWith(
      expect.objectContaining({ amount: '1', toAccount: expect.anything() }),
    ),
  );
  await act(async () => {
    await expect(view.result.current.swap({ payAmount: '1' })).resolves.toBe(
      undefined,
    );
  });
  expect(mockReserveFunding).not.toHaveBeenCalled();
});

it('does not use the previous network reserve while a native token changes networks', async () => {
  const later = Promise.withResolvers<{ reserveGas: string } | undefined>();
  mockNativeConfig
    .mockResolvedValueOnce({ reserveGas: '1' })
    .mockReturnValueOnce(later.promise);
  const nativeA = { ...alternateBtc, amount: '10' };
  const nativeB = {
    ...nativeA,
    key: 'btc-other-network',
    networkId: 'btc--1',
    token: { ...nativeA.token, networkId: 'btc--1' },
  };
  const loanAccount = { accountId: '', indexedAccountId: 'wallet-a' };
  const markets: [] = [];
  mockHeldTokens = [nativeA];
  const view = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount,
      networkAccountId: 'receiver-a',
      typedAmount: '1',
      isLocked: false,
      markets,
    }),
  );
  await waitFor(() => expect(view.result.current.payMax).toBe('8'));
  mockHeldTokens = [nativeB];
  view.rerender();
  expect(view.result.current.payMax).toBeUndefined();
  await act(async () => {
    later.resolve({ reserveGas: '2' });
    await later.promise;
  });
  await waitFor(() => expect(view.result.current.payMax).toBe('6'));
});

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

it('does not quote using the previous destination address while the new one resolves', async () => {
  const loanAccount = { accountId: '', indexedAccountId: 'wallet-a' };
  const view = renderHook(
    ({ expectedAccountAddress }: { expectedAccountAddress: string }) =>
      useLoanPayWith({
        route,
        loanAccount,
        networkAccountId: 'receiver-a',
        expectedAccountAddress,
        typedAmount: '1',
        isLocked: false,
        startKey: oldPick.key,
        markets: [],
      }),
    { initialProps: { expectedAccountAddress: '0xreceiver-a' } },
  );
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  mockMarketAddressOverride = '0xnew-owner';
  view.rerender({ expectedAccountAddress: '0xnew-owner' });
  expect(view.result.current.canSwap).toBe(false);
  expect(view.result.current.fundingKey).toBe('');
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  expect(view.result.current.fundingKey).toContain('0xnew-owner');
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

it('retains the default payer identity if its balance disappears during a swap', async () => {
  const pending = Promise.withResolvers<unknown>();
  mockRefreshFunding.mockReturnValueOnce(pending.promise);
  const holding: IEarnRouterPayToken = {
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
  mockHeldTokens = [holding];
  mockPickedTokens = [];
  const view = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount: { accountId: 'receiver-a' },
      networkAccountId: 'receiver-a',
      typedAmount: '5',
      isLocked: false,
      markets: [],
    }),
  );
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  const originalKey = view.result.current.fundingKey;
  let swapResult: Promise<unknown> | undefined;
  act(() => {
    swapResult = view.result.current.swap({ payAmount: '5' });
  });
  await waitFor(() => expect(mockRefreshFunding).toHaveBeenCalledTimes(1));
  mockHeldTokens = [];
  view.rerender();
  expect(view.result.current.payToken?.token.address).toBe('0xdai');
  expect(view.result.current.payToken?.amount).toBe('0');
  expect(view.result.current.fundingKey).toBe(originalKey);
  expect(view.result.current.canSwap).toBe(false);
  mockHeldTokens = [holding];
  view.rerender();
  expect(view.result.current.payToken?.amount).toBe('5');
  expect(view.result.current.fundingKey).toBe(originalKey);
  await act(async () => {
    pending.resolve({ status: 'funded' });
    await swapResult;
  });
  view.unmount();
});

it('restores default payer selection after a confirmed preflight stop', async () => {
  const pending = Promise.withResolvers<unknown>();
  mockRefreshFunding.mockReturnValueOnce(pending.promise);
  const holding: IEarnRouterPayToken = {
    ...oldPick,
    key: 'dai-holding',
    networkId: marketNetworkId,
    accountId: 'receiver-a',
    token: {
      ...oldPick.token,
      networkId: marketNetworkId,
      address: '0xdai',
      symbol: 'DAI',
    },
  };
  const replacement = {
    ...holding,
    key: 'other-holding',
    token: { ...holding.token, $key: 'other-holding', address: '0xother' },
    fiatValueUsd: '20',
  };
  mockHeldTokens = [holding];
  mockPickedTokens = [];
  const loanAccount = { accountId: 'receiver-a' };
  const view = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount,
      networkAccountId: 'receiver-a',
      typedAmount: '5',
      isLocked: false,
      markets: [],
    }),
  );
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  let swapResult: Promise<unknown> | undefined;
  act(() => {
    swapResult = view.result.current.swap({ payAmount: '5' });
  });
  await waitFor(() => expect(mockRefreshFunding).toHaveBeenCalledTimes(1));
  await act(async () => {
    pending.resolve({ status: 'funded' });
    await swapResult;
  });
  expect(view.result.current.pickedKey).toBeUndefined();
  mockHeldTokens = [replacement];
  view.rerender();
  expect(view.result.current.payToken?.token.address).toBe('0xother');
  view.unmount();
});

it('keeps another view’s cached payer balance while this swap uses a zero-balance fallback', async () => {
  const pending = Promise.withResolvers<unknown>();
  mockRefreshFunding.mockReturnValueOnce(pending.promise);
  const holding: IEarnRouterPayToken = {
    ...oldPick,
    key: 'dai-holding',
    networkId: marketNetworkId,
    accountId: 'receiver-a',
    token: {
      ...oldPick.token,
      networkId: marketNetworkId,
      address: '0xdai',
      symbol: 'DAI',
    },
  };
  const cached: IEarnRouterPayToken = {
    ...holding,
    key: 'earn-pay-picked|evm--1|0xdai|receiver-a',
    amount: '9',
  };
  mockHeldTokens = [holding];
  mockPickedTokens = [cached];
  const loanAccount = { accountId: 'receiver-a' };
  const view = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount,
      networkAccountId: 'receiver-a',
      typedAmount: '5',
      isLocked: false,
      markets: [],
    }),
  );
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  let swapResult: Promise<unknown> | undefined;
  act(() => {
    swapResult = view.result.current.swap({ payAmount: '5' });
  });
  await waitFor(() => expect(mockRefreshFunding).toHaveBeenCalledTimes(1));
  expect(mockPickedTokens.find((item) => item.key === cached.key)).toBe(cached);
  mockHeldTokens = [];
  view.rerender();
  expect(view.result.current.payToken?.amount).toBe('0');
  expect(view.result.current.canSwap).toBe(false);
  await act(async () => {
    pending.resolve({ status: 'funded' });
    await swapResult;
  });
  view.unmount();
});

it('does not restore a stale shared payer balance when the loan window reopens', async () => {
  const holding: IEarnRouterPayToken = {
    ...oldPick,
    key: 'reopen-dai-holding',
    networkId: marketNetworkId,
    accountId: 'reopen-receiver',
    token: {
      ...oldPick.token,
      networkId: marketNetworkId,
      address: '0xreopen',
      symbol: 'DAI',
    },
  };
  const cached = {
    ...holding,
    key: 'earn-pay-picked|evm--1|0xreopen|reopen-receiver',
    amount: '9',
  };
  mockHeldTokens = [holding];
  mockPickedTokens = [cached];
  const loanAccount = { accountId: 'reopen-receiver' };
  const useTestPay = ({ startKey }: { startKey?: string }) =>
    useLoanPayWith({
      route,
      loanAccount,
      networkAccountId: 'reopen-receiver',
      typedAmount: '5',
      isLocked: false,
      startKey,
      markets: [],
    });
  const initialProps: { startKey?: string } = {};
  const view = renderHook(useTestPay, { initialProps });
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  act(() => view.result.current.openPicker(jest.fn()));
  const picker = mockPushModal.mock.calls.at(-1)?.[1].params;
  const row = picker?.heldTokens?.[0];
  await act(async () => {
    if (row) picker?.onSelect(row);
  });
  const startKey = view.result.current.pickedKey;
  expect(mockPickedTokens.find((item) => item.key === cached.key)).toBe(cached);
  mockHeldTokens = [];
  view.rerender({ startKey });
  expect(view.result.current.payToken?.amount).toBe('0');
  view.unmount();
  const reopened = renderHook(useTestPay, { initialProps: { startKey } });
  expect(reopened.result.current.payToken?.amount).toBe('0');
  expect(reopened.result.current.canSwap).toBe(false);
  reopened.unmount();
});

it('does not undo a newer payer choice after an older preflight stops', async () => {
  const pending = Promise.withResolvers<unknown>();
  mockRefreshFunding.mockReturnValueOnce(pending.promise);
  const holding: IEarnRouterPayToken = {
    ...oldPick,
    key: 'dai-holding',
    networkId: marketNetworkId,
    accountId: 'receiver-a',
    token: {
      ...oldPick.token,
      networkId: marketNetworkId,
      address: '0xdai',
      symbol: 'DAI',
    },
  };
  mockHeldTokens = [holding];
  mockPickedTokens = [];
  const loanAccount = { accountId: 'receiver-a' };
  const view = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount,
      networkAccountId: 'receiver-a',
      typedAmount: '5',
      isLocked: false,
      markets: [],
    }),
  );
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  let swapResult: Promise<unknown> | undefined;
  act(() => {
    swapResult = view.result.current.swap({ payAmount: '5' });
  });
  await waitFor(() => expect(mockRefreshFunding).toHaveBeenCalledTimes(1));
  act(() => view.result.current.setPickedKey('new-choice'));
  await act(async () => {
    pending.resolve({ status: 'funded' });
    await swapResult;
  });
  expect(view.result.current.pickedKey).toBe('new-choice');
  view.unmount();
});

it('does not use another account holding as the same-network payer', async () => {
  mockHeldTokens = [
    {
      ...oldPick,
      key: 'other-account-holding',
      networkId: marketNetworkId,
      accountId: 'other-account',
      token: {
        ...oldPick.token,
        networkId: marketNetworkId,
        address: '0xdai',
        symbol: 'DAI',
      },
    },
  ];
  mockPickedTokens = [];
  const view = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount: { accountId: 'receiver-a' },
      networkAccountId: 'receiver-a',
      typedAmount: '5',
      isLocked: false,
      markets: [],
    }),
  );
  await waitFor(() =>
    expect(view.result.current.payToken?.accountId).toBe('other-account'),
  );
  await waitFor(() => expect(view.result.current.fundingKey).not.toBe(''));
  expect(view.result.current.canSwap).toBe(false);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 550));
  });
  expect(fetchEarnSwapQuote).not.toHaveBeenCalled();
  await act(async () =>
    expect(await view.result.current.swap({ payAmount: '5' })).toBeUndefined(),
  );
  expect(mockRefreshFunding).not.toHaveBeenCalled();
  view.unmount();
});

it('keeps a cached payer balance when a swap stops before confirmation', async () => {
  const pending = Promise.withResolvers<unknown>();
  mockHeldTokens = [];
  mockPickedTokens = [oldPick];
  mockRefreshFunding.mockReturnValueOnce(pending.promise);
  const loanAccount = { accountId: '', indexedAccountId: 'wallet-a' };
  const view = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount,
      networkAccountId: 'receiver-a',
      typedAmount: '5',
      isLocked: false,
      startKey: oldPick.key,
      markets: [],
    }),
  );
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  let swapResult: Promise<unknown> | undefined;
  act(() => {
    swapResult = view.result.current.swap({ payAmount: '5' });
  });
  await waitFor(() => expect(mockRefreshFunding).toHaveBeenCalledTimes(1));
  expect(view.result.current.payToken?.amount).toBe('5');
  expect(view.result.current.payToken?.isHoldingFallback).not.toBe(true);
  expect(view.result.current.canSwap).toBe(true);
  const completed = jest.fn();
  void swapResult?.then(completed);
  await act(async () => {
    pending.resolve({ status: 'funded' });
    await pending.promise;
  });
  await waitFor(() => expect(completed).toHaveBeenCalledTimes(1));
  view.unmount();
});

it('does not carry a pinned default payer into another wallet', async () => {
  const pending = Promise.withResolvers<unknown>();
  mockRefreshFunding.mockReturnValueOnce(pending.promise);
  const holdingA: IEarnRouterPayToken = {
    ...oldPick,
    key: 'holding-a',
    accountId: 'receiver-a',
    networkId: marketNetworkId,
    token: {
      ...oldPick.token,
      networkId: marketNetworkId,
      address: '0xdai',
      symbol: 'DAI',
    },
  };
  const holdingB: IEarnRouterPayToken = {
    ...holdingA,
    key: 'holding-b',
    accountId: 'receiver-b',
    token: { ...holdingA.token, $key: 'holding-b', address: '0xother' },
  };
  mockHeldTokens = [holdingA];
  mockPickedTokens = [];
  const view = renderHook(
    ({ accountId }) =>
      useLoanPayWith({
        route,
        loanAccount: { accountId },
        networkAccountId: accountId,
        typedAmount: '5',
        isLocked: false,
        markets: [],
      }),
    { initialProps: { accountId: 'receiver-a' } },
  );
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  let result: Promise<unknown> | undefined;
  act(() => {
    result = view.result.current.swap({ payAmount: '5' });
  });
  await waitFor(() => expect(mockRefreshFunding).toHaveBeenCalledTimes(1));
  mockHeldTokens = [holdingB];
  view.rerender({ accountId: 'receiver-b' });
  await waitFor(() =>
    expect(view.result.current.payToken?.token.address).toBe('0xother'),
  );
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  mockHeldTokens = [];
  view.rerender({ accountId: 'receiver-a' });
  await waitFor(() =>
    expect(view.result.current.payToken?.token.address).toBe('0xdai'),
  );
  expect(view.result.current.payToken?.accountId).toBe('receiver-a');
  await act(async () => {
    pending.resolve({ status: 'funded' });
    await result;
  });
  view.unmount();
});

it('disables bridge funding when a cached choice belongs to the previous wallet', async () => {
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
        startKey: oldPick.key,
        markets: [],
      }),
    { initialProps: { loanAccount: walletA, networkAccountId: 'receiver-a' } },
  );

  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  expect(view.result.current.fundingKey).toContain('source-a');
  const onPicked = jest.fn();
  act(() => view.result.current.openPicker(onPicked));
  const oldPickerSelect = mockPushModal.mock.calls.at(-1)?.[1].params.onSelect;
  expect(oldPickerSelect).toBeDefined();

  view.rerender({ loanAccount: walletB, networkAccountId: 'receiver-b' });
  const afterSwitch = view.result.current;
  await act(async () => {});
  expect(afterSwitch.canSwap).toBe(false);
  expect(afterSwitch.fundingKey).toBe('');
  expect(view.result.current.canSwap).toBe(false);
  expect(view.result.current.fundingKey).toBe('');
  await act(async () => {
    oldPickerSelect?.({
      networkId: marketNetworkId,
      contractAddress: '0xunused',
      symbol: 'DAI',
      decimals: 18,
      isNative: false,
    });
  });
  expect(onPicked).not.toHaveBeenCalled();
  expect(view.result.current.pickedKey).toBeUndefined();

  mockHeldTokens = [
    { ...oldPick, key: 'current-holding', accountId: 'source-b' },
  ];
  view.rerender({ loanAccount: walletB, networkAccountId: 'receiver-b' });
  act(() => view.result.current.setPickedKey('current-holding'));
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  expect(view.result.current.fundingKey).toContain('source-b');
  expect(view.result.current.fundingKey).toContain('receiver-b');
  expect(view.result.current.fundingKey).not.toContain('source-a');
});

it('keeps the new bridge selection while its source is resolving and the picker reopens', async () => {
  const loanAccount = { accountId: '', indexedAccountId: 'wallet-a' };
  const nextSource = Promise.withResolvers<string>();
  const verifiedBalance = Promise.withResolvers<void>();
  const nextToken: ISwapToken = {
    networkId: 'evm--42161',
    contractAddress: '0xdai',
    symbol: 'DAI',
    decimals: 18,
    balanceParsed: '8',
    isNative: false,
  };
  jest.mocked(getLoanNetworkAccountId).mockReturnValue(nextSource.promise);
  jest
    .mocked(refreshPickedPayToken)
    .mockImplementationOnce(async ({ item }) => {
      await verifiedBalance.promise;
      mockPickedTokens = mockPickedTokens.map((cached) =>
        cached === item ? { ...cached, amount: '7' } : cached,
      );
      mockPickerListeners.forEach((listener) => listener());
    });
  const { result } = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount,
      networkAccountId: 'receiver-a',
      typedAmount: '',
      isLocked: false,
      startKey: oldPick.key,
      markets: [],
    }),
  );

  await waitFor(() => expect(result.current.canSwap).toBe(true));
  expect(result.current.fundingKey).toContain('source-a');

  const onPicked = jest.fn();
  act(() => result.current.openPicker(onPicked));
  const select = mockPushModal.mock.calls.at(-1)?.[1].params.onSelect;
  expect(select).toBeDefined();
  act(() => select?.(nextToken));

  expect(onPicked).toHaveBeenCalledWith(true);
  expect(result.current.payToken?.token.address).toBe(
    nextToken.contractAddress,
  );
  expect(result.current.canSwap).toBe(false);
  expect(result.current.fundingKey).toBe('');
  expect(result.current.payToken?.amount).toBe('0');
  expect(mockPickedTokens).toEqual([oldPick]);
  expect(getLoanNetworkAccountId).toHaveBeenCalledWith({
    account: loanAccount,
    networkId: nextToken.networkId,
  });

  const onReopenedPick = jest.fn();
  act(() => result.current.openPicker(onReopenedPick));
  await act(async () => nextSource.resolve('source-next'));
  expect(result.current.payToken?.accountId).toBe('source-next');
  expect(result.current.payToken?.amount).toBe('0');
  expect(result.current.canSwap).toBe(false);
  await act(async () => verifiedBalance.resolve());
  await waitFor(() => expect(result.current.canSwap).toBe(true));
  expect(result.current.payToken?.accountId).toBe('source-next');
  expect(result.current.fundingKey).toContain('source-next');
  expect(result.current.fundingKey).not.toContain('source-a');
  expect(onPicked).toHaveBeenCalledTimes(1);
  expect(onReopenedPick).not.toHaveBeenCalled();
});

it('invalidates the old external payer before the new network owner is verified', async () => {
  const accountId = 'external--wc--test--0';
  const loanAccount = { accountId, indexedAccountId: undefined };
  const verification = Promise.withResolvers<boolean>();
  const verifyCurrent = jest.fn(async () => true);
  mockExternalOwner = true;
  mockPayOwner = {
    token: 'owner-a',
    revision: '0|0',
    isCurrent: () => true,
    verifyCurrent,
    subscribe: () => () => undefined,
  };
  mockHeldTokens = [{ ...oldPick, accountId }];
  const markets: [] = [];
  const { result } = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount,
      networkAccountId: accountId,
      typedAmount: '',
      isLocked: false,
      markets,
    }),
  );
  await waitFor(() => expect(result.current.canSwap).toBe(true));
  const oldSelection = result.current;
  const onPicked = jest.fn();
  act(() => result.current.openPicker(onPicked));
  verifyCurrent.mockReturnValueOnce(verification.promise);
  const select = mockPushModal.mock.calls.at(-1)?.[1].params.onSelect;
  act(() =>
    select?.({
      networkId: 'evm--42161',
      contractAddress: '0xdai',
      decimals: 18,
      symbol: 'DAI',
      balanceParsed: '8',
    }),
  );
  expect(onPicked).toHaveBeenCalledWith(true);
  expect(oldSelection.isPaymentSelectionCurrent()).toBe(false);
  expect(result.current.isPayerSelectionPending).toBe(true);
  expect(result.current.payToken?.amount).toBe('0');
  expect(result.current.canSwap).toBe(false);
  expect(result.current.fundingKey).toBe('');
  await expect(oldSelection.swap({ payAmount: '1' })).resolves.toBeUndefined();
  expect(getLoanNetworkAccountId).not.toHaveBeenCalled();
  await act(async () => verification.resolve(false));
  expect(result.current.canSwap).toBe(false);
});

it('retries the exact held derivation when the same token is reselected', async () => {
  const loanAccount = { accountId: '', indexedAccountId: 'wallet-a' };
  mockHeldTokens = [alternateBtc];
  mockGetAccountAddressInfo.mockRejectedValueOnce(new Error('Unavailable'));
  jest.mocked(getLoanNetworkAccountId).mockResolvedValue('source-btc-default');

  const { result } = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount,
      networkAccountId: 'receiver-a',
      typedAmount: '',
      isLocked: false,
      startKey: alternateBtc.key,
      markets: [],
    }),
  );
  await act(async () => {});
  expect(mockGetAccountAddressInfo).toHaveBeenCalledTimes(1);
  expect(result.current.canSwap).toBe(false);

  const onPicked = jest.fn();
  act(() => result.current.openPicker(onPicked));
  const params = mockPushModal.mock.calls.at(-1)?.[1].params;
  expect(params?.selectedPayWithAccountId).toBe(alternateBtc.accountId);
  expect(params?.selectedToken?.payWithAccountId).toBeUndefined();
  const select = params?.onSelect;
  expect(select).toBeDefined();
  await act(async () => select?.(btcToken));

  expect(onPicked).toHaveBeenCalledWith(false);
  expect(mockGetAccountAddressInfo).toHaveBeenCalledTimes(2);
  expect(mockGetAccountAddressInfo).toHaveBeenLastCalledWith({
    accountId: alternateBtc.accountId,
    networkId: btcToken.networkId,
  });
  expect(result.current.canSwap).toBe(true);
  expect(result.current.fundingKey).toContain(alternateBtc.accountId);
});

it('keeps the selected BTC derivation when its wallet balance disappears', async () => {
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
      route,
      loanAccount,
      networkAccountId: 'receiver-a',
      isLocked: false,
      markets: [],
    });
  const initialProps: Parameters<typeof useTestPayWith>[0] = {
    startKey: alternateBtc.key,
    typedAmount: '',
  };
  const view = renderHook(useTestPayWith, { initialProps });
  const { result } = view;
  await waitFor(() => expect(result.current.canSwap).toBe(true));
  expect(result.current.fundingKey).toContain(alternateBtc.accountId);

  const onPicked = jest.fn();
  act(() => result.current.openPicker(onPicked));
  const params = mockPushModal.mock.calls.at(-1)?.[1].params;
  expect(
    params?.heldTokens?.map(({ payerLabel, balanceParsed }) => ({
      payerLabel,
      balanceParsed,
    })),
  ).toEqual([
    { payerLabel: 'Native SegWit', balanceParsed: '1' },
    { payerLabel: 'Taproot', balanceParsed: '1' },
  ]);
  const defaultRow = params?.heldTokens?.[1];
  expect(defaultRow?.balanceParsed).toBe('1');
  await act(async () => {
    if (defaultRow) params?.onSelect(defaultRow);
  });

  expect(result.current.payToken?.accountId).toBe(defaultBtc.accountId);
  expect(result.current.payToken?.amount).toBe('1');
  expect(result.current.canSwap).toBe(true);
  expect(result.current.fundingKey).toContain(defaultBtc.accountId);
  expect(result.current.fundingKey).not.toContain(alternateBtc.accountId);
  expect(params?.heldTokens?.map((token) => token.payWithAccountId)).toEqual([
    alternateBtc.accountId,
    defaultBtc.accountId,
  ]);
  expect(onPicked).toHaveBeenCalledWith(true);

  const selectedFundingKey = result.current.fundingKey;
  const retained = { startKey: result.current.pickedKey, typedAmount: '0.5' };
  expect(retained.startKey).toBeDefined();
  view.rerender(retained);
  mockHeldTokens = [nativeSegwit];
  view.rerender(retained);
  const afterRemoval = result.current;
  await act(async () => {});
  expect(afterRemoval.payToken?.accountId).toBe(defaultBtc.accountId);
  expect(afterRemoval.payToken?.isHoldingFallback).toBe(true);
  expect(afterRemoval.payToken?.amount).toBe('0');
  expect(afterRemoval.payMax).toBe('0');
  expect(afterRemoval.canSwap).toBe(false);
  expect(afterRemoval.fundingKey).toBe(selectedFundingKey);

  view.unmount();
  const reopened = renderHook(useTestPayWith, { initialProps: retained });
  await waitFor(() =>
    expect(reopened.result.current.fundingKey).toBe(selectedFundingKey),
  );
  expect(reopened.result.current.payToken?.accountId).toBe(
    defaultBtc.accountId,
  );
  expect(reopened.result.current.payToken?.amount).toBe('0');
  expect(reopened.result.current.canSwap).toBe(false);

  mockHeldTokens = [nativeSegwit, defaultBtc];
  reopened.rerender(retained);
  expect(reopened.result.current.payToken?.amount).toBe('1');
  expect(reopened.result.current.canSwap).toBe(true);
  expect(reopened.result.current.fundingKey).toBe(selectedFundingKey);
});

it('retains a holding chosen on its current market when a later market needs it as a bridge payer', async () => {
  const originalHolding: IEarnRouterPayToken = {
    ...oldPick,
    key: 'base-usdc-holding',
    token: { ...oldPick.token, $key: 'base-usdc-holding' },
  };
  const alternateHolding: IEarnRouterPayToken = {
    ...oldPick,
    key: 'ethereum-usdc-holding',
    accountId: 'receiver-a',
    networkId: marketNetworkId,
    token: {
      ...oldPick.token,
      $key: 'ethereum-usdc-holding',
      networkId: marketNetworkId,
    },
    amount: '8',
    fiatValueUsd: '8',
  };
  const initialRoute: ILoanRoute = {
    ...route,
    key: 'base-market',
    market: {
      ...route.market,
      networkId: sourceNetworkId,
      network: { ...route.market.network, networkId: sourceNetworkId },
    },
    collateral: { ...route.collateral, networkId: sourceNetworkId },
    borrow: { ...route.borrow, networkId: sourceNetworkId },
  };
  mockHeldTokens = [alternateHolding, originalHolding];
  mockPickedTokens = [];
  const loanAccount = { accountId: '', indexedAccountId: 'wallet-a' };
  const view = renderHook(
    ({ activeRoute, typedAmount }) =>
      useLoanPayWith({
        route: activeRoute,
        loanAccount,
        networkAccountId:
          activeRoute.key === initialRoute.key ? 'source-a' : 'receiver-a',
        typedAmount,
        isLocked: false,
        markets: [],
      }),
    { initialProps: { activeRoute: initialRoute, typedAmount: '' } },
  );

  const onPicked = jest.fn();
  act(() => view.result.current.openPicker(onPicked));
  const params = mockPushModal.mock.calls.at(-1)?.[1].params;
  const sourceRow = params?.heldTokens?.find(
    (token) => token.payWithAccountId === originalHolding.accountId,
  );
  expect(sourceRow).toBeDefined();
  await act(async () => {
    if (sourceRow) params?.onSelect(sourceRow);
  });
  expect(view.result.current.payToken?.accountId).toBe(
    originalHolding.accountId,
  );
  expect(view.result.current.isBridging).toBe(false);

  const typedAmount = '1';
  view.rerender({ activeRoute: initialRoute, typedAmount });
  const moved = { activeRoute: route, typedAmount };
  view.rerender(moved);
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  expect(view.result.current.isBridging).toBe(true);
  const fundingKey = view.result.current.fundingKey;

  mockHeldTokens = [alternateHolding];
  view.rerender(moved);
  const afterRemoval = view.result.current;
  await act(async () => {});
  expect(afterRemoval.payToken?.accountId).toBe(originalHolding.accountId);
  expect(afterRemoval.payToken?.networkId).toBe(sourceNetworkId);
  expect(afterRemoval.payMax).toBe('0');
  expect(afterRemoval.canSwap).toBe(false);
  expect(afterRemoval.fundingKey).toBe(fundingKey);
});

// A same-network swap whose delivered amount its receipt can prove: an
// ERC20 collateral with a well-formed contract
const verifiedAddress = `0x${'a'.repeat(40)}`;
const verifiedRoute: ILoanRoute = {
  ...route,
  key: 'verified-market',
  collateral: {
    ...route.collateral,
    address: verifiedAddress,
    reserveAddress: verifiedAddress,
  },
};
const daiHolding: IEarnRouterPayToken = {
  ...oldPick,
  key: 'dai-verified',
  networkId: marketNetworkId,
  accountId: 'receiver-a',
  token: {
    ...oldPick.token,
    $key: 'dai-verified',
    networkId: marketNetworkId,
    address: `0x${'d'.repeat(40)}`,
    symbol: 'DAI',
    name: 'Dai',
    decimals: 18,
  },
  amount: '100',
  fiatValueUsd: '100',
};
const receiverAccount = { accountId: 'receiver-a' };
const swapQuote = (toAmount: string) => ({ toAmount }) as IFetchQuoteResult;

describe('standalone bridge into Aave ETH (OK-70213)', () => {
  const weth = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const nativeRoute = {
    ...route,
    collateral: {
      ...route.collateral,
      symbol: 'ETH',
      address: '',
      reserveAddress: '',
      decimals: 18,
    },
  };
  const loanAccount = { accountId: '', indexedAccountId: 'wallet-a' };

  it.each([
    { reserve: weth, market: '0xmarket', builds: 0 },
    { reserve: '', market: '0xmarket', builds: 0 },
    { reserve: weth, market: '0xother', builds: 1 },
  ])(
    'checks the receiver for a supply under "$reserve" in $market after risk review',
    async ({ reserve, market, builds }) => {
      const view = renderHook(() =>
        useLoanPayWith({
          route: nativeRoute,
          loanAccount,
          networkAccountId: 'receiver-a',
          typedAmount: '1',
          isLocked: false,
          startKey: oldPick.key,
          markets: [],
        }),
      );
      await waitFor(() => expect(view.result.current.canSwap).toBe(true));
      expect(view.result.current.isBridging).toBe(true);
      jest.mocked(fetchEarnSwapQuote).mockResolvedValueOnce(swapQuote('0.1'));
      jest
        .mocked(prepareEarnSwap)
        .mockReset()
        .mockRejectedValue(new EarnSwapError('cancelled'));
      const beforeSend = jest.fn(async () => {
        // The form could not see this receipt when the button was pressed.
        const scope = JSON.stringify([
          'loan-operation',
          'supply',
          'receiver-a',
          'evm--1',
          '0xreceiver-a',
          'aave',
          market,
          reserve,
        ]);
        mockRefreshFunding.mockImplementation(async (key) =>
          key === scope
            ? { status: 'submitted', txId: 'prior-supply' }
            : undefined,
        );
        return true;
      });
      await act(async () => {
        await view.result.current.sendTransfer(
          { key: 'bridge', kind: 'bridge', source: oldPick, fromAmount: '1' },
          { onBroadcast: jest.fn() },
          { beforeSend },
        );
      });
      expect(beforeSend).toHaveBeenCalledWith('0.1', '0.1');
      expect(prepareEarnSwap).toHaveBeenCalledTimes(builds);
      expect(mockReserveFunding).not.toHaveBeenCalled();
    },
  );
});

it('disallows a scaled payer on a standalone loan bridge (OK-69814)', async () => {
  const scaled = {
    ...oldPick,
    token: { ...oldPick.token, balanceMultiplier: '1.5' },
  };
  mockPickedTokens = [scaled];
  const loanAccount = { accountId: '', indexedAccountId: 'wallet-a' };
  const view = renderHook(() =>
    useLoanPayWith({
      route,
      loanAccount,
      networkAccountId: 'receiver-a',
      typedAmount: '1',
      isLocked: false,
      startKey: scaled.key,
      markets: [],
    }),
  );
  await waitFor(() => expect(view.result.current.canSwap).toBe(true));
  expect(view.result.current.isBridging).toBe(true);
  expect(view.result.current.isSwapFundingUnavailable).toBe(true);
  await act(async () => {
    await view.result.current.sendTransfer(
      { key: 'bridge', kind: 'bridge', source: scaled, fromAmount: '1' },
      { onBroadcast: jest.fn() },
    );
  });
  expect(fetchEarnSwapQuote).not.toHaveBeenCalled();
});

function renderSwapPayWith({
  activeRoute = verifiedRoute,
  typedAmount = '10',
  startKey,
}: {
  activeRoute?: ILoanRoute;
  typedAmount?: string;
  startKey?: string;
} = {}) {
  return renderHook(
    (props: { activeRoute: ILoanRoute; typedAmount: string }) =>
      useLoanPayWith({
        route: props.activeRoute,
        loanAccount: receiverAccount,
        networkAccountId: 'receiver-a',
        typedAmount: props.typedAmount,
        isLocked: false,
        startKey,
        markets: [],
      }),
    { initialProps: { activeRoute, typedAmount } },
  );
}

// Everything up to the wallet: the claim, a quote and a prepared swap
function prepareSendableSwap() {
  const reservation: IMockReservation = {
    release: jest.fn(async () => undefined),
    markFunded: jest.fn<Promise<void>, [string]>(async () => undefined),
  };
  mockReserveFunding.mockReturnValue(reservation);
  jest.mocked(fetchEarnSwapQuote).mockResolvedValue(swapQuote('9.9'));
  jest.mocked(prepareEarnSwap).mockResolvedValue({} as IEarnSwapPrepared);
  jest.mocked(confirmEarnSwap).mockResolvedValue({
    signedTx: { txid: '0xswap' },
  } as ISendTxOnSuccessData);
  jest.mocked(waitForEarnSwap).mockResolvedValue({ receivedAmount: '9.9' });
  jest.mocked(waitForEarnSwapBalance).mockResolvedValue('9.9');
  return reservation;
}

describe('a same-network swap that funds the collateral', () => {
  beforeEach(() => {
    mockHeldTokens = [daiHolding];
    mockPickedTokens = [];
    jest.mocked(finishUnquantifiedEarnSwap).mockClear();
    jest.mocked(confirmEarnSwap).mockReset();
    jest.mocked(prepareEarnSwap).mockReset();
    jest.mocked(waitForEarnSwap).mockReset();
    jest.mocked(waitForEarnSwapBalance).mockReset();
    // A claimed send stays on record unless the test lets it go
    mockGetFunding.mockReturnValue({ status: 'submitted', txId: '0xswap' });
  });

  it.each([
    [
      'the balance read',
      () => {
        jest
          .mocked(waitForEarnSwapBalance)
          .mockRejectedValueOnce(new Error('rpc down'));
      },
    ],
    [
      'the funded mark',
      (reservation: IMockReservation) => {
        reservation.markFunded.mockRejectedValueOnce(new Error('disk full'));
      },
    ],
  ])(
    'keeps a sent swap on record when %s fails after the broadcast',
    async (_step, failStep) => {
      const reservation = prepareSendableSwap();
      failStep(reservation);
      const view = renderSwapPayWith();
      await waitFor(() => expect(view.result.current.canSwap).toBe(true));
      await act(async () => {
        await expect(
          view.result.current.swap({ payAmount: '10' }),
        ).resolves.toBeUndefined();
      });
      expect(confirmEarnSwap).toHaveBeenCalledTimes(1);
      // What it delivered is unknown: only a proven failure lets it go
      expect(mockReleaseFunding).not.toHaveBeenCalled();
      expect(reservation.release).not.toHaveBeenCalled();
      expect(mockToastError).not.toHaveBeenCalled();
    },
  );

  it('does not swap again while an older WETH supply is pending (OK-70213)', async () => {
    prepareSendableSwap();
    const address = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
    const scope = JSON.stringify([
      'loan-operation',
      'supply',
      'receiver-a',
      'evm--1',
      '0xreceiver-a',
      'aave',
      '0xmarket',
      address,
    ]);
    mockRefreshFunding.mockImplementation(async (key) =>
      key === scope ? { status: 'submitted', txId: 'prior-supply' } : undefined,
    );
    const view = renderSwapPayWith({
      activeRoute: {
        ...verifiedRoute,
        collateral: {
          ...verifiedRoute.collateral,
          symbol: 'WETH',
          address,
          reserveAddress: address,
          decimals: 18,
        },
      },
    });
    await waitFor(() => expect(view.result.current.canSwap).toBe(true));
    await act(async () => {
      await view.result.current.swap({ payAmount: '10' });
    });
    expect(mockRefreshFunding).toHaveBeenCalledWith(scope);
    expect(mockReserveFunding).not.toHaveBeenCalled();
    expect(confirmEarnSwap).not.toHaveBeenCalled();
  });

  it('blocks a new payment and allows recovery for a swap without a hash', async () => {
    prepareSendableSwap();
    const unknown = { status: 'unknown' as const, swapTxUuid: 'swap-uuid' };
    mockGetFunding.mockReturnValue(unknown);
    jest
      .mocked(useEarnFunding)
      .mockImplementation((key) => (key ? unknown : undefined));
    try {
      const view = renderSwapPayWith();
      await waitFor(() => expect(view.result.current.canSwap).toBe(true));
      const { fundingKey } = view.result.current;
      mockRefreshFunding.mockImplementation(async (scope) =>
        scope === fundingKey ? unknown : undefined,
      );
      expect(view.result.current.isSwapRunning).toBe(true);
      expect(view.result.current.canReconcileFunding).toBe(true);
      // Its uuid is looked up once, in case the swap did go out
      expect(recoverEarnSwapFunding).toHaveBeenCalledWith(fundingKey);
      await act(async () => {
        await expect(
          view.result.current.swap({ payAmount: '10' }),
        ).resolves.toBeUndefined();
      });
      expect(mockReserveFunding).not.toHaveBeenCalled();
      expect(confirmEarnSwap).not.toHaveBeenCalled();
      expect(mockToastError).not.toHaveBeenCalled();
    } finally {
      jest.mocked(useEarnFunding).mockReset();
    }
  });

  it('lets a sent swap go only once it is proven failed', async () => {
    prepareSendableSwap();
    jest
      .mocked(waitForEarnSwap)
      .mockRejectedValueOnce(new EarnSwapError('failed'));
    const view = renderSwapPayWith();
    await waitFor(() => expect(view.result.current.canSwap).toBe(true));
    const { fundingKey } = view.result.current;
    await act(async () => {
      await view.result.current.swap({ payAmount: '10' });
    });
    expect(mockReleaseFunding).toHaveBeenCalledWith(fundingKey, '0xswap');
    expect(mockToastError).toHaveBeenCalledWith({
      title: ETranslations.swap_page_toast_swap_failed,
      message: undefined,
    });
  });

  // The confirmation kept the claim, so the wallet may have sent the swap
  it('does not call a swap failed when its confirmation kept the claim', async () => {
    prepareSendableSwap();
    jest
      .mocked(confirmEarnSwap)
      .mockRejectedValueOnce(new OneKeyLocalError('bridge lost'));
    const view = renderSwapPayWith();
    await waitFor(() => expect(view.result.current.canSwap).toBe(true));
    await act(async () => {
      await view.result.current.swap({ payAmount: '10' });
    });
    expect(mockToastError).not.toHaveBeenCalled();
    expect(mockReleaseFunding).not.toHaveBeenCalled();
  });

  // LOANS-33: the store turns the claim down while another send of this
  // market is pending, which is not a failed swap
  it('reads the send already on its way when the store turns the claim down, with no error', async () => {
    prepareSendableSwap();
    mockGetFunding.mockReturnValue(undefined);
    mockRefreshFunding.mockResolvedValue(undefined);
    jest
      .mocked(confirmEarnSwap)
      .mockRejectedValueOnce(
        new EarnFundingUnavailableError(
          'Earn funding is already pending or unavailable',
        ),
      );
    const view = renderSwapPayWith();
    await waitFor(() => expect(view.result.current.canSwap).toBe(true));
    const { fundingKey } = view.result.current;
    mockRefreshFunding.mockClear();
    await act(async () => {
      await view.result.current.swap({ payAmount: '10' });
    });
    expect(mockToastError).not.toHaveBeenCalled();
    expect(mockRefreshFunding).toHaveBeenCalledWith(fundingKey);
    expect(mockReleaseFunding).not.toHaveBeenCalled();
    expect(view.result.current.swapPhase).toBe('idle');
  });

  it('finishes a landed swap that has no amount to carry on with, showing no window', async () => {
    prepareSendableSwap();
    jest.mocked(waitForEarnSwap).mockResolvedValueOnce({});
    const view = renderSwapPayWith();
    await waitFor(() => expect(view.result.current.canSwap).toBe(true));
    const { fundingKey } = view.result.current;
    await act(async () => {
      await expect(
        view.result.current.swap({ payAmount: '10' }),
      ).resolves.toBeUndefined();
    });
    expect(finishUnquantifiedEarnSwap).toHaveBeenCalledTimes(1);
    expect(finishUnquantifiedEarnSwap).toHaveBeenCalledWith(
      expect.objectContaining({ scope: fundingKey, txId: '0xswap' }),
    );
    expect(mockToastError).not.toHaveBeenCalled();
    expect(mockReleaseFunding).not.toHaveBeenCalled();
    expect(view.result.current.swapPhase).toBe('idle');
  });

  it.each([
    [
      'the wallet sends nothing',
      () => {
        jest.mocked(confirmEarnSwap).mockResolvedValueOnce(undefined);
      },
    ],
    [
      'the user rejects it',
      () => {
        jest
          .mocked(confirmEarnSwap)
          .mockRejectedValueOnce(new EarnSwapError('cancelled'));
      },
    ],
  ])('gives the default payer back when %s', async (_case, stopSend) => {
    prepareSendableSwap();
    stopSend();
    // Nothing went out, so nothing is on record
    mockGetFunding.mockReturnValue(undefined);
    const view = renderSwapPayWith();
    await waitFor(() => expect(view.result.current.canSwap).toBe(true));
    expect(view.result.current.pickedKey).toBeUndefined();
    await act(async () => {
      await view.result.current.swap({ payAmount: '10' });
    });
    expect(confirmEarnSwap).toHaveBeenCalledTimes(1);
    expect(view.result.current.pickedKey).toBeUndefined();
    expect(view.result.current.payToken?.key).toBe(daiHolding.key);
  });

  it('keeps the payer the user picked after a rejected swap', async () => {
    prepareSendableSwap();
    jest
      .mocked(confirmEarnSwap)
      .mockRejectedValueOnce(new EarnSwapError('cancelled'));
    mockGetFunding.mockReturnValue(undefined);
    mockPickedTokens = [daiHolding];
    const view = renderSwapPayWith({ startKey: daiHolding.key });
    await waitFor(() => expect(view.result.current.canSwap).toBe(true));
    expect(view.result.current.pickedKey).toBeDefined();
    await act(async () => {
      await view.result.current.swap({ payAmount: '10' });
    });
    // Still the user's pick, held as the same token
    expect(view.result.current.pickedKey).toBeDefined();
    expect(view.result.current.payToken?.token.address).toBe(
      daiHolding.token.address,
    );
  });

  it('offers no same-network swap whose delivered amount it cannot prove', async () => {
    prepareSendableSwap();
    // The fixture's collateral has no well-formed ERC20 contract
    const view = renderSwapPayWith({ activeRoute: route });
    await waitFor(() => expect(view.result.current.canSwap).toBe(true));
    expect(view.result.current.isSwapping).toBe(true);
    expect(view.result.current.isSwapFundingUnavailable).toBe(true);
    expect(view.result.current.isQuoting).toBe(false);
    await act(async () => {
      await expect(
        view.result.current.swap({ payAmount: '10' }),
      ).resolves.toBeUndefined();
    });
    expect(mockReserveFunding).not.toHaveBeenCalled();
    expect(fetchEarnSwapQuote).not.toHaveBeenCalled();
    view.rerender({ activeRoute: verifiedRoute, typedAmount: '10' });
    expect(view.result.current.isSwapFundingUnavailable).toBe(false);
  });

  it('cancels preparation when a refreshed payer multiplier blocks the swap (OK-69814)', async () => {
    const claim = prepareSendableSwap();
    const quote = Promise.withResolvers<IFetchQuoteResult>();
    jest.mocked(fetchEarnSwapQuote).mockReturnValueOnce(quote.promise);
    const view = renderSwapPayWith({ typedAmount: '' });
    await waitFor(() => expect(view.result.current.canSwap).toBe(true));
    const { fundingKey, swap } = view.result.current;
    let pending: ReturnType<typeof swap> | undefined;
    await act(async () => {
      pending = swap({ payAmount: '10' });
    });
    expect(view.result.current.swapPhase).toBe('preparing');
    mockHeldTokens = [
      {
        ...daiHolding,
        token: { ...daiHolding.token, balanceMultiplier: '1.25' },
      },
    ];
    view.rerender({ activeRoute: verifiedRoute, typedAmount: '' });
    await act(async () => {
      quote.resolve(swapQuote('9.9'));
      await pending;
    });
    expect(view.result.current.fundingKey).toBe(fundingKey);
    expect(view.result.current.isSwapFundingUnavailable).toBe(true);
    expect(prepareEarnSwap).not.toHaveBeenCalled();
    expect(claim.release).toHaveBeenCalledTimes(1);
    expect(view.result.current.swapPhase).toBe('idle');
  });

  function solLoanFixture() {
    const solNetworkId = 'sol--101';
    const usdgAddress = '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH';
    const pyusdAddress = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo';
    const solHolding: IEarnRouterPayToken = {
      ...daiHolding,
      key: 'sol--101|SOL',
      networkId: solNetworkId,
      accountId: 'receiver-a',
      amount: '0.2649',
      fiatValueUsd: '16.34',
      priceUsd: '61.68',
      token: {
        ...daiHolding.token,
        $key: 'sol--101|SOL',
        networkId: solNetworkId,
        address: '',
        symbol: 'SOL',
        name: 'Solana',
        decimals: 9,
        isNative: true,
      },
    };
    const kaminoUsdgRoute: ILoanRoute = {
      ...route,
      key: 'kamino-usdg-pyusd',
      market: { ...route.market, provider: 'kamino', networkId: solNetworkId },
      collateral: {
        ...route.collateral,
        symbol: 'USDG',
        name: 'Global Dollar',
        address: usdgAddress,
        reserveAddress: 'ESCkPWKHmgNE7Msf77n9yzqJd5kQVWWGy3o5Mgxhvavp',
        decimals: 6,
        networkId: solNetworkId,
      },
      borrow: {
        ...route.borrow,
        symbol: 'PYUSD',
        name: 'PayPal USD',
        address: pyusdAddress,
        reserveAddress: '2gc9Dm1eB6UgVYFBUN9bWks6Kes9PbWSaPaa9DqyvEiN',
        decimals: 6,
        networkId: solNetworkId,
      },
    };
    return { solHolding, solNetworkId, usdgAddress, kaminoUsdgRoute };
  }

  it('blocks scaled collateral in the executable Solana path, including an earlier quote (OK-69814)', async () => {
    const { solHolding, usdgAddress, kaminoUsdgRoute } = solLoanFixture();
    const scaledOutput = {
      ...solHolding,
      key: 'scaled-output',
      token: {
        ...solHolding.token,
        $key: 'scaled-output',
        symbol: 'USDG',
        isNative: false,
        address: usdgAddress,
        decimals: 6,
        balanceMultiplier: '1.25',
      },
    };
    const unrelated = [
      { ...scaledOutput, key: 'other-account', accountId: 'receiver-b' },
      { ...scaledOutput, key: 'other-chain', networkId: 'evm--1' },
      {
        ...scaledOutput,
        key: 'other-mint',
        token: { ...scaledOutput.token, address: usdgAddress.toLowerCase() },
      },
    ];
    mockHeldTokens = [solHolding, ...unrelated];
    jest.mocked(fetchEarnSwapQuote).mockResolvedValueOnce(swapQuote('2.41'));
    const view = renderHook(() =>
      useLoanPayWith({
        route: kaminoUsdgRoute,
        loanAccount: receiverAccount,
        networkAccountId: 'receiver-a',
        typedAmount: '0.03901829',
        isLocked: false,
        startKey: solHolding.key,
        canQuoteBridge: true,
        markets: [],
      }),
    );
    await waitFor(
      () => expect(view.result.current.estimatedSupply).toBe('2.41'),
      { timeout: 3000 },
    );
    const original = view.result.current;
    expect(original.isStandaloneSwap).toBe(true);
    mockHeldTokens = [...mockHeldTokens, scaledOutput];
    view.rerender();
    expect(view.result.current.payToken?.key).toBe(solHolding.key);
    expect(view.result.current.isStandaloneSwap).toBe(false);
    expect(view.result.current.isSwapFundingUnavailable).toBe(true);
    expect(view.result.current.estimatedSupply).toBeUndefined();
    expect(view.result.current.quoteFor('0.03901829')).toBeUndefined();
    expect(view.result.current.fundingKey).toBe(original.fundingKey);
    for (const handler of [
      original.sendTransfer,
      view.result.current.sendTransfer,
    ]) {
      await act(async () => {
        await expect(
          handler(
            {
              key: 'swap',
              kind: 'swap',
              source: solHolding,
              fromAmount: '0.03901829',
            },
            { onBroadcast: jest.fn() },
          ),
        ).resolves.toBe(false);
      });
    }
    expect(fetchEarnSwapQuote).toHaveBeenCalledTimes(1);
    mockHeldTokens = [
      solHolding,
      {
        ...scaledOutput,
        token: { ...scaledOutput.token, balanceMultiplier: '1' },
      },
    ];
    view.rerender();
    expect(view.result.current.isStandaloneSwap).toBe(true);
    expect(view.result.current.isSwapFundingUnavailable).toBe(false);
  });

  it('quotes a Solana Kamino contract collateral swap as a standalone two-step transfer when ways are active, while still refusing a one-press combined swap (OK-69814)', async () => {
    jest.mocked(fetchEarnSwapQuote).mockResolvedValueOnce(swapQuote('2.41'));
    const { solHolding, solNetworkId, usdgAddress, kaminoUsdgRoute } =
      solLoanFixture();
    mockHeldTokens = [solHolding];
    const view = renderHook(
      (props: { activeRoute: ILoanRoute; canQuoteBridge: boolean }) =>
        useLoanPayWith({
          route: props.activeRoute,
          loanAccount: receiverAccount,
          networkAccountId: 'receiver-a',
          typedAmount: '0.03901829',
          isLocked: false,
          canQuoteBridge: props.canQuoteBridge,
          markets: [],
        }),
      { initialProps: { activeRoute: kaminoUsdgRoute, canQuoteBridge: true } },
    );
    await waitFor(() => expect(view.result.current.canSwap).toBe(true));
    expect(view.result.current.isSwapping).toBe(true);
    expect(view.result.current.isBridging).toBe(false);
    expect(view.result.current.isStandaloneSwap).toBe(true);
    expect(view.result.current.isSwapFundingUnavailable).toBe(false);
    await waitFor(
      () => expect(view.result.current.estimatedSupply).toBe('2.41'),
      { timeout: 3000 },
    );
    expect(fetchEarnSwapQuote).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: '0.03901829',
        standalone: true,
        fromToken: expect.objectContaining({
          networkId: solNetworkId,
          isNative: true,
        }),
        toToken: expect.objectContaining({
          networkId: solNetworkId,
          contractAddress: usdgAddress,
        }),
      }),
    );
    await act(async () => {
      await expect(
        view.result.current.swap({ payAmount: '0.03901829' }),
      ).resolves.toBeUndefined();
    });
    expect(mockReserveFunding).not.toHaveBeenCalled();

    // Native SOL collateral paid with SPL USDC still cannot verify output via balance growth
    mockHeldTokens = [
      {
        ...solHolding,
        key: 'sol--101|USDC',
        token: {
          ...solHolding.token,
          $key: 'sol--101|USDC',
          address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          symbol: 'USDC',
          decimals: 6,
          isNative: false,
        },
      },
    ];
    const kaminoNativeSolRoute: ILoanRoute = {
      ...kaminoUsdgRoute,
      key: 'kamino-sol-pyusd',
      collateral: {
        ...kaminoUsdgRoute.collateral,
        symbol: 'SOL',
        name: 'Solana',
        address: '',
        decimals: 9,
      },
    };
    view.rerender({
      activeRoute: kaminoNativeSolRoute,
      canQuoteBridge: true,
    });
    expect(view.result.current.isStandaloneSwap).toBe(false);
    expect(view.result.current.isSwapFundingUnavailable).toBe(true);
  });

  it('estimates the supply only from a quote for this amount and this pair', async () => {
    jest.mocked(fetchEarnSwapQuote).mockResolvedValueOnce(swapQuote('9.9'));
    const view = renderSwapPayWith();
    await waitFor(
      () => expect(view.result.current.estimatedSupply).toBe('9.9'),
      { timeout: 3000 },
    );

    const bigger = Promise.withResolvers<IFetchQuoteResult>();
    jest.mocked(fetchEarnSwapQuote).mockReturnValueOnce(bigger.promise);
    view.rerender({ activeRoute: verifiedRoute, typedAmount: '1000' });
    await waitFor(() => expect(fetchEarnSwapQuote).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });
    // The last amount's quote stays on screen, never as this one's estimate
    expect(view.result.current.estimatedSupply).toBeUndefined();
    expect(view.result.current.shownSupply).toBe('9.9');
    expect(view.result.current.isQuoting).toBe(true);
    await act(async () => {
      bigger.resolve(swapQuote('990'));
    });
    expect(view.result.current.estimatedSupply).toBe('990');

    const otherAddress = `0x${'b'.repeat(40)}`;
    const otherMarket: ILoanRoute = {
      ...verifiedRoute,
      key: 'other-market',
      collateral: {
        ...verifiedRoute.collateral,
        address: otherAddress,
        reserveAddress: otherAddress,
      },
    };
    const switched = Promise.withResolvers<IFetchQuoteResult>();
    jest.mocked(fetchEarnSwapQuote).mockReturnValueOnce(switched.promise);
    view.rerender({ activeRoute: otherMarket, typedAmount: '1000' });
    await waitFor(() => expect(fetchEarnSwapQuote).toHaveBeenCalledTimes(3), {
      timeout: 3000,
    });
    // Another pair's quote says nothing about this one
    expect(view.result.current.estimatedSupply).toBeUndefined();
    expect(view.result.current.shownSupply).toBeUndefined();
    await act(async () => {
      switched.resolve(swapQuote('980'));
    });
    expect(view.result.current.estimatedSupply).toBe('980');
  });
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

  it('supplies native ETH directly for an Aave WETH directory route while no conversion is on record', async () => {
    const wethRoute: ILoanRoute = {
      ...ethRoute,
      collateral: {
        ...ethRoute.collateral,
        address: wethAddress,
        reserveAddress: wethAddress,
        symbol: 'WETH',
        name: 'Wrapped Ether',
      },
    };
    const nativeEth: IEarnRouterPayToken = {
      ...weth,
      key: 'eth-holding',
      token: {
        ...weth.token,
        $key: 'eth-holding',
        address: '',
        symbol: 'ETH',
        name: 'Ether',
        isNative: true,
      },
    };
    mockHeldTokens = [nativeEth];
    const wethGatewayMarkets = [
      {
        market: wethMarkets[0]?.market,
        reserves: {
          supply: {
            assets: [
              {
                reserveAddress: '',
                canBeCollateral: true,
                token: {
                  symbol: 'ETH',
                  address: '',
                  decimals: 18,
                  name: 'Ether',
                  logoURI: '',
                },
              },
              ...(wethMarkets[0]?.reserves?.supply?.assets ?? []),
            ],
          },
        },
      },
    ] as unknown as IEarnDesktopMarketReserves[];
    const view = renderHook(() =>
      useLoanPayWith({
        route: wethRoute,
        loanAccount: receiverAccount,
        networkAccountId: 'receiver-a',
        typedAmount: '0.00124965',
        isLocked: false,
        markets: wethGatewayMarkets,
      }),
    );
    await waitFor(() => expect(view.result.current.fundingKey).not.toBe(''));
    expect(view.result.current.payToken?.key).toBe(nativeEth.key);
    expect(view.result.current.wrappedFundingToken).toEqual(
      expect.objectContaining({
        symbol: 'ETH',
        address: '',
        reserveAddress: '',
      }),
    );
    expect(view.result.current.path).toBe('direct');
    expect(view.result.current.isSwapping).toBe(false);

    record = { status: 'funded', txId: '0xswap', receivedAmount: '0.00124965' };
    view.rerender();
    expect(view.result.current.wrappedFundingToken).toBeUndefined();
    expect(view.result.current.path).toBe('swap');
  });
});
