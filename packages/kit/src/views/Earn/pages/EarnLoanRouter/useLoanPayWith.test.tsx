/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import type { IEarnPayWithToken } from '@onekeyhq/shared/src/routes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { refreshPickedPayToken } from '../EarnRouter/EarnRouterPayWith';
import { fetchEarnSwapQuote } from '../EarnRouter/earnRouterSwap';

import { useLoanPayWith } from './useLoanPayWith';
import { getLoanNetworkAccountId } from './useLoanRouterFacts';

import type { ILoanRoute } from './loanRouter.utils';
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
const mockReserveFunding = jest.fn(() => undefined);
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
jest.mock('@onekeyhq/components', () => ({ useMedia: () => ({ gtMd: true }) }));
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
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd' } }],
  useTokenSelectorFilterPersistAtom: () => [{ swapShowLpTokensOnly: false }],
}));
jest.mock('../EarnPayWithTokenSelect/lazyEarnPayWithTokenSelect', () => ({
  preloadEarnPayWithTokenSelect: jest.fn(),
}));
jest.mock('../EarnRouter/earnFundingRegistry', () => ({
  useEarnFunding: jest.fn(),
  refreshEarnFunding: (scope: string) => mockRefreshFunding(scope),
  reserveEarnFunding: () => mockReserveFunding(),
}));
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
jest.mock('../EarnRouter/earnRouterSwap', () => ({
  fetchEarnSwapQuote: jest.fn(async () => undefined),
}));
jest.mock('../EarnRouter/earnRouterSwapHistory', () => ({}));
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
  mockReserveFunding.mockClear();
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
