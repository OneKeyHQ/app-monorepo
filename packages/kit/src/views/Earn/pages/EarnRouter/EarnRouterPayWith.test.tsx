/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  canFundEarnDepositOnNetwork,
  resolvePayMode,
  toPickedPayToken,
} from './earnRouter.utils';
import {
  refreshPickedPayToken,
  rememberPickedPayToken,
  usePayTokens,
} from './EarnRouterPayWith';

import type { IEarnDesktopWalletNetworkGroup } from '../../components/desktopHome/earnDesktopHome.utils';

const networkId = 'evm--1';
const contractAddress = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const mockFetchSwapTokenDetails = jest.fn<Promise<ISwapToken[]>, [unknown]>();
const mockRefreshWallet = jest.fn(async () => undefined);
let mockWalletAccounts: { accountId: string; networkId: string }[] = [];
let mockExternalOwner = false;
let mockOwnerToken: string | undefined;
let mockOwnerVersion = 0;
let mockOwnerAccountId = 'external--wc--pay-owner--0';
let mockWalletHasError = false;
let mockRefreshNetworkIds: string[] = [];
let mockWalletGroups: IEarnDesktopWalletNetworkGroup[] = [];
let mockSwapNetworks: { networkId: string; supportCrossChainSwap?: boolean }[] =
  [];

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccountAddressForApi: async ({ accountId }: { accountId: string }) =>
        `address-${accountId}`,
    },
    serviceSwap: {
      fetchSwapTokenDetails: (params: unknown) =>
        mockFetchSwapTokenDetails(params),
      fetchSwapNetworks: async () => mockSwapNetworks,
    },
  },
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/earn', () => ({
  useEarnAtom: () => [{}],
}));

jest.mock('../../components/desktopHome/useEarnDesktopHomeData', () => ({
  useEarnDesktopWalletHoldings: ({
    refreshNetworkIds,
  }: {
    refreshNetworkIds: string[];
  }) => {
    mockRefreshNetworkIds = refreshNetworkIds;
    const capturedToken = mockOwnerToken;
    const version = mockOwnerVersion;
    const isCurrent = () =>
      Boolean(
        capturedToken &&
        capturedToken === mockOwnerToken &&
        version === mockOwnerVersion,
      );
    return {
      networkGroups: mockWalletGroups,
      accounts: mockWalletAccounts,
      isLoaded:
        !mockWalletHasError && (!mockExternalOwner || Boolean(capturedToken)),
      hasError: mockWalletHasError,
      isExternalOwner: mockExternalOwner,
      ownerAccountId: mockOwnerAccountId,
      ownerToken: capturedToken,
      ownerRevision: String(version),
      isOwnerCurrent: isCurrent,
      verifyOwnerCurrent: async () => isCurrent(),
      subscribeOwner: () => () => undefined,
      refresh: mockRefreshWallet,
    };
  },
}));

function token(balanceParsed: string): ISwapToken {
  return {
    networkId,
    contractAddress,
    decimals: 6,
    symbol: 'USDC',
    balanceParsed,
  };
}

function pick(accountId: string, balance: string) {
  return toPickedPayToken({
    token: token(balance),
    tokens: [],
    accountId,
    depositSymbol: 'ETH',
    depositNetworkId: networkId,
  });
}

beforeEach(() => {
  mockFetchSwapTokenDetails.mockReset();
  mockWalletAccounts = [];
  mockExternalOwner = false;
  mockOwnerToken = undefined;
  mockOwnerVersion = 0;
  mockOwnerAccountId = 'external--wc--pay-owner--0';
  mockWalletHasError = false;
  mockRefreshNetworkIds = [];
  mockWalletGroups = [];
  mockSwapNetworks = [];
  mockRefreshWallet.mockClear();
});

it('does not use the selected wallet owner for a different external form account', () => {
  mockExternalOwner = true;
  mockOwnerAccountId = 'external--wc--another--0';
  mockOwnerToken = 'owner-b';
  mockWalletGroups = [
    {
      accountId: mockOwnerAccountId,
      networkId,
      tokens: [
        {
          $key: 'usdc',
          address: contractAddress,
          symbol: 'USDC',
          name: 'USDC',
          decimals: 6,
          isNative: false,
        },
      ],
      map: {
        usdc: {
          balance: '10',
          balanceParsed: '10',
          fiatValue: '10',
          price: 1,
          currency: 'usd',
        },
      },
    },
  ];
  const { result } = renderHook(() =>
    usePayTokens({
      accountId: 'external--wc--pay-owner--0',
      networkId,
      depositSymbol: 'ETH',
    }),
  );
  expect(result.current.owner).toBeUndefined();
  expect(result.current.tokens).toEqual([]);
  expect(result.current.heldTokens).toEqual([]);
  expect(result.current.defaultToken).toBeUndefined();
  expect(result.current.isLoaded).toBe(false);
});

it('does not expose legacy picks when an external form outlives its selected wallet', async () => {
  rememberPickedPayToken(networkId, pick('wallet-b', '10'));
  const { result } = renderHook(() =>
    usePayTokens({
      accountId: 'external--wc--pay-owner--0',
      networkId,
      depositSymbol: 'ETH',
    }),
  );
  expect(result.current.isExternalOwner).toBe(true);
  expect(result.current.owner).toBeUndefined();
  expect(result.current.tokens).toEqual([]);
  expect(result.current.isLoaded).toBe(false);
  await act(async () => result.current.refresh());
  expect(mockRefreshWallet).not.toHaveBeenCalled();
});

// Native has no external owner verification yet: an external account's
// Pay with keeps the account's own list there
it('keeps the account list for an external account on native', async () => {
  const wasNative = platformEnv.isNative;
  platformEnv.isNative = true;
  try {
    const { result } = renderHook(() =>
      usePayTokens({
        accountId: 'external--wc--pay-owner--0',
        networkId,
        depositSymbol: 'ETH',
      }),
    );
    expect(result.current.isExternalOwner).toBe(false);
    expect(result.current.isLoaded).toBe(true);
    await act(async () => result.current.refresh());
    expect(mockRefreshWallet).toHaveBeenCalledTimes(1);
  } finally {
    platformEnv.isNative = wasNative;
  }
});

it('does not show legacy picks while an external wallet identity is pending', () => {
  const item = pick('external--wc--pay-owner--0', '10');
  rememberPickedPayToken(networkId, item);
  mockExternalOwner = true;
  const { result } = renderHook(() =>
    usePayTokens({
      accountId: 'external--wc--pay-owner--0',
      networkId,
      depositSymbol: 'ETH',
    }),
  );
  expect(result.current.tokens).toEqual([]);
});

it('lets a matching external account retry owner verification', async () => {
  mockExternalOwner = true;
  const { result } = renderHook(() =>
    usePayTokens({
      accountId: mockOwnerAccountId,
      networkId,
      depositSymbol: 'ETH',
      acrossNetworks: true,
    }),
  );
  await act(async () => result.current.refresh(['evm--10']));
  expect(mockRefreshWallet).toHaveBeenCalledTimes(1);
  expect(mockRefreshNetworkIds).not.toContain('evm--10');
});

it('recovers the payment list after a matching external owner retry succeeds', async () => {
  mockExternalOwner = true;
  mockWalletHasError = true;
  const view = renderHook(() =>
    usePayTokens({
      accountId: mockOwnerAccountId,
      networkId,
      depositSymbol: 'ETH',
    }),
  );
  expect(view.result.current.hasError).toBe(true);
  expect(view.result.current.isLoaded).toBe(false);
  await act(async () => view.result.current.refresh());
  expect(mockRefreshWallet).toHaveBeenCalledTimes(1);
  act(() => {
    mockWalletHasError = false;
    mockOwnerToken = 'owner-a';
    mockOwnerVersion += 1;
  });
  view.rerender();
  expect(view.result.current.hasError).toBe(false);
  expect(view.result.current.isLoaded).toBe(true);
  expect(view.result.current.owner?.token).toBe('owner-a');
});

it('ignores an old external owner refresh before it records extra networks', async () => {
  mockExternalOwner = true;
  mockOwnerToken = 'owner-a';
  const view = renderHook(() =>
    usePayTokens({
      accountId: mockOwnerAccountId,
      networkId,
      depositSymbol: 'ETH',
      acrossNetworks: true,
    }),
  );
  const staleRefresh = view.result.current.refresh;
  mockOwnerToken = 'owner-b';
  mockOwnerVersion += 1;
  await act(async () => staleRefresh(['evm--10']));
  view.rerender();
  expect(mockRefreshWallet).not.toHaveBeenCalled();
  expect(mockRefreshNetworkIds).not.toContain('evm--10');
});

it('separates picks by verified external owner and rejects an old A to B to A refresh', async () => {
  mockExternalOwner = true;
  mockOwnerToken = 'owner-a';
  const item = pick('external--wc--pay-owner--0', '10');
  const pending = Promise.withResolvers<ISwapToken[]>();
  mockFetchSwapTokenDetails.mockReturnValueOnce(pending.promise);
  const view = renderHook(() =>
    usePayTokens({
      accountId: 'external--wc--pay-owner--0',
      networkId,
      depositSymbol: 'ETH',
    }),
  );
  const ownerA = view.result.current.owner;
  expect(ownerA).toBeDefined();
  if (!ownerA) throw new OneKeyLocalError('Expected a verified owner');
  act(() => {
    rememberPickedPayToken(networkId, item, undefined, ownerA);
  });
  const refresh = refreshPickedPayToken({
    accountId: item.accountId ?? '',
    networkId,
    item,
    owner: ownerA,
  });
  await waitFor(() =>
    expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(1),
  );
  act(() => {
    mockOwnerToken = 'owner-b';
    mockOwnerVersion += 1;
  });
  view.rerender();
  expect(view.result.current.tokens).toEqual([]);
  act(() => {
    mockOwnerToken = 'owner-a';
    mockOwnerVersion += 1;
  });
  view.rerender();
  expect(view.result.current.tokens).toEqual([item]);
  await act(async () => {
    pending.resolve([token('99')]);
    await refresh;
  });
  expect(view.result.current.tokens).toEqual([item]);
});

it('keeps a replacement wallet pick when the previous wallet balance arrives late', async () => {
  const previousPick = pick('wallet-a', '10');
  const newPick = pick('wallet-b', '20');
  const previousDetails = Promise.withResolvers<ISwapToken[]>();
  mockFetchSwapTokenDetails.mockReturnValueOnce(previousDetails.promise);
  rememberPickedPayToken(networkId, previousPick);
  const { result } = renderHook(() =>
    usePayTokens({ accountId: 'wallet-b', networkId, depositSymbol: 'ETH' }),
  );

  const refresh = refreshPickedPayToken({
    accountId: 'wallet-a',
    networkId,
    item: previousPick,
  });
  await waitFor(() =>
    expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(1),
  );
  act(() => {
    rememberPickedPayToken(networkId, newPick);
  });
  await act(async () => {
    previousDetails.resolve([token('99')]);
    await refresh;
  });

  expect(result.current.tokens).toEqual([newPick]);
});

it('uses only the exact wallet detail to block a scaled picker-only payer (OK-69814)', async () => {
  const solana = 'sol--101';
  const accountId = 'wallet-picker-sol';
  const payer = {
    ...token('0'),
    networkId: solana,
    contractAddress: 'PickerMint',
    symbol: 'TSLAx',
  };
  const item = toPickedPayToken({
    token: payer,
    tokens: [],
    accountId,
    depositSymbol: 'USDG',
    depositNetworkId: solana,
  });
  rememberPickedPayToken(solana, item);
  const { result } = renderHook(() =>
    usePayTokens({ accountId, networkId: solana, depositSymbol: 'USDG' }),
  );
  const other = { ...payer, balanceParsed: '99', balanceMultiplier: '1' };
  const unrelated = [
    { ...other, networkId: 'evm--1' },
    { ...other, contractAddress: 'pickermint' },
    { ...other, decimals: 18 },
  ];
  const detail = {
    ...payer,
    balanceParsed: '2',
    balanceMultiplier: '1.5',
    fiatValue: '900',
  };
  const refresh = async (details: ISwapToken[]) => {
    mockFetchSwapTokenDetails.mockResolvedValueOnce(details);
    await act(async () => {
      await refreshPickedPayToken({
        accountId,
        networkId: solana,
        item: result.current.tokens[0],
      });
    });
    return result.current.tokens[0];
  };
  expect(await refresh(unrelated)).toBe(item);
  const updated = await refresh([...unrelated, detail]);
  expect(updated).toMatchObject({
    amount: '3',
    fiatValueUsd: '900',
    token: { balanceMultiplier: '1.5' },
  });
  const funding = {
    depositNetworkId: solana,
    depositToken: { address: 'USDGmint', decimals: 6 },
    supportsStandaloneSwap: true,
  };
  expect(canFundEarnDepositOnNetwork(updated, funding)).toBe(false);
  expect(await refresh([detail])).toEqual(updated);
  const restored = await refresh([{ ...detail, balanceMultiplier: '1' }]);
  expect(restored.amount).toBe('2');
  expect(canFundEarnDepositOnNetwork(restored, funding)).toBe(true);
});

it('publishes only the latest request for the same cached pick', async () => {
  const item = pick('wallet-a', '10');
  const earlier = Promise.withResolvers<ISwapToken[]>();
  const later = Promise.withResolvers<ISwapToken[]>();
  mockFetchSwapTokenDetails
    .mockReturnValueOnce(earlier.promise)
    .mockReturnValueOnce(later.promise);
  rememberPickedPayToken(networkId, item);
  const { result } = renderHook(() =>
    usePayTokens({ accountId: 'wallet-a', networkId, depositSymbol: 'ETH' }),
  );

  const params = { accountId: 'wallet-a', networkId, item };
  const earlierRefresh = refreshPickedPayToken(params);
  const laterRefresh = refreshPickedPayToken(params);
  await waitFor(() =>
    expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2),
  );
  await act(async () => {
    earlier.resolve([token('90')]);
    await earlierRefresh;
  });
  expect(result.current.tokens).toEqual([item]);

  await act(async () => {
    later.resolve([token('30')]);
    await laterRefresh;
  });
  expect(result.current.tokens).toEqual([{ ...item, amount: '30' }]);
});

it('refreshes cached bridge picks only for the current wallet source accounts', async () => {
  const sourceNetworkId = 'evm--8453';
  const currentSourceAccountId = 'wallet-b-source';
  mockWalletAccounts = [
    { accountId: currentSourceAccountId, networkId: sourceNetworkId },
  ];
  for (const sourceAccountId of [
    'wallet-a-source',
    currentSourceAccountId,
    undefined,
  ]) {
    const item = toPickedPayToken({
      token: {
        ...token('10'),
        networkId: sourceNetworkId,
        payWithAccountId: sourceAccountId,
      },
      tokens: [],
      accountId: sourceAccountId,
      depositSymbol: 'ETH',
      depositNetworkId: networkId,
    });
    rememberPickedPayToken(
      sourceNetworkId,
      item,
      undefined,
      undefined,
      sourceAccountId === 'wallet-a-source' ? 'wallet-a' : 'wallet-b',
    );
  }
  mockFetchSwapTokenDetails.mockResolvedValue([
    { ...token('30'), networkId: sourceNetworkId },
  ]);
  const { result, rerender } = renderHook(() =>
    usePayTokens({
      accountId: 'wallet-b-destination',
      indexedAccountId: 'wallet-b',
      networkId,
      depositSymbol: 'ETH',
      acrossNetworks: true,
    }),
  );

  await act(async () => {
    await result.current.refresh();
  });

  expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(1);
  expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith(
    expect.objectContaining({
      accountId: currentSourceAccountId,
      accountAddress: `address-${currentSourceAccountId}`,
      networkId: sourceNetworkId,
      contractAddress,
    }),
  );
  expect(
    result.current.tokens.some(
      (item) => item.accountId === currentSourceAccountId,
    ),
  ).toBe(true);
  mockWalletAccounts = [{ accountId: 'wallet-b-destination', networkId }];
  rerender();
  expect(
    result.current.tokens.some((item) => item.networkId === sourceNetworkId),
  ).toBe(false);
});

it('keeps a selected holding fallback out of cached token detail refreshes', async () => {
  const accountId = 'holding-account';
  const item = { ...pick(accountId, '0'), isHoldingFallback: true };
  mockWalletAccounts = [{ accountId, networkId }];
  mockFetchSwapTokenDetails.mockResolvedValue([token('30')]);
  rememberPickedPayToken(networkId, item);
  const { result } = renderHook(() =>
    usePayTokens({ accountId, networkId, depositSymbol: 'ETH' }),
  );

  await act(async () => {
    await result.current.refresh();
  });

  expect(mockFetchSwapTokenDetails).not.toHaveBeenCalled();
  expect(result.current.tokens).toContainEqual(item);
});

it('keeps payer-bound balances isolated when wallets switch during refresh', async () => {
  const accountA = 'payer-a';
  const accountB = 'payer-b';
  const sourceNetworkId = 'evm--10';
  const pickOnSource = (accountId?: string) =>
    toPickedPayToken({
      token: { ...token('10'), networkId: sourceNetworkId },
      tokens: [],
      accountId,
      depositSymbol: 'ETH',
      depositNetworkId: networkId,
    });
  const pickA = pickOnSource(accountA);
  const pickB = { ...pickOnSource(accountB), amount: '20' };
  expect(rememberPickedPayToken(sourceNetworkId, pickOnSource())).toBe(false);
  expect(rememberPickedPayToken(sourceNetworkId, pickA)).toBe(true);
  expect(rememberPickedPayToken(sourceNetworkId, pickB)).toBe(true);
  expect(pickA.key).not.toBe(pickB.key);

  mockWalletAccounts = [{ accountId: accountA, networkId: sourceNetworkId }];
  const pendingA = Promise.withResolvers<ISwapToken[]>();
  mockFetchSwapTokenDetails.mockReturnValueOnce(pendingA.promise);
  const { result, rerender } = renderHook(
    ({ accountId }: { accountId: string }) =>
      usePayTokens({
        accountId,
        networkId,
        depositSymbol: 'ETH',
        acrossNetworks: true,
      }),
    { initialProps: { accountId: accountA } },
  );
  let refreshA: Promise<void> | undefined;
  act(() => {
    refreshA = result.current.refresh();
  });
  await waitFor(() => expect(mockFetchSwapTokenDetails).toHaveBeenCalled());

  mockWalletAccounts = [{ accountId: accountB, networkId: sourceNetworkId }];
  rerender({ accountId: accountB });
  expect(result.current.tokens).toEqual([pickB]);
  await act(async () => {
    pendingA.resolve([{ ...token('30'), networkId: sourceNetworkId }]);
    await refreshA;
  });
  expect(result.current.tokens).toEqual([pickB]);
  mockWalletAccounts = [{ accountId: accountA, networkId: sourceNetworkId }];
  rerender({ accountId: accountA });
  expect(result.current.tokens).toEqual([{ ...pickA, amount: '30' }]);
});

it('binds held and remembered same-symbol payments to the active offer contract', () => {
  mockExternalOwner = true;
  mockOwnerToken = 'same-symbol-test-owner';
  const otherContract = '0x0000000000000000000000000000000000000001';
  const cachedContract = '0x0000000000000000000000000000000000000002';
  const held = (address: string) => ({
    $key: address,
    address,
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
    isNative: false,
  });
  const balance = {
    balance: '10',
    balanceParsed: '10',
    fiatValue: '10',
    price: 1,
    currency: 'usd',
  };
  mockWalletGroups = [
    {
      accountId: mockOwnerAccountId,
      networkId,
      tokens: [held(otherContract), held(contractAddress)],
      map: { [otherContract]: balance, [contractAddress]: balance },
    },
  ];
  const { result, rerender } = renderHook(
    ({ target }: { target: string }) =>
      usePayTokens({
        accountId: mockOwnerAccountId,
        networkId,
        depositSymbol: 'USDC',
        depositToken: { address: target },
      }),
    { initialProps: { target: contractAddress.toUpperCase() } },
  );
  const cached = toPickedPayToken({
    token: { ...token('0'), contractAddress: cachedContract },
    tokens: [],
    accountId: mockOwnerAccountId,
    depositToken: { address: cachedContract },
    depositSymbol: 'USDC',
    depositNetworkId: networkId,
  });
  act(() => {
    rememberPickedPayToken(networkId, cached, undefined, result.current.owner);
  });
  const modes = () =>
    Object.fromEntries(
      result.current.tokens.map((item) => [
        item.token.address,
        resolvePayMode({ payToken: item, takesOtherTokens: false }),
      ]),
    );
  expect(modes()).toEqual({
    [contractAddress]: 'direct',
    [otherContract]: 'swapThenDeposit',
    [cachedContract]: 'swapThenDeposit',
  });
  expect(result.current.defaultToken?.token.address).toBe(contractAddress);
  rerender({ target: cachedContract });
  expect(modes()).toEqual({
    [contractAddress]: 'swapThenDeposit',
    [otherContract]: 'swapThenDeposit',
    [cachedContract]: 'direct',
  });
});

it('starts Pay with on a token Swap can bridge, never on a chain Swap does not list', async () => {
  mockSwapNetworks = [
    { networkId, supportCrossChainSwap: true },
    { networkId: 'aptos--1', supportCrossChainSwap: true },
  ];
  mockWalletGroups = [
    {
      accountId: 'hd-1--zec',
      networkId: 'zec--0',
      tokens: [
        {
          $key: 'zec',
          address: '',
          symbol: 'ZEC',
          name: 'Zcash',
          decimals: 8,
          isNative: true,
        },
      ],
      map: {
        zec: {
          balance: '1',
          balanceParsed: '1',
          fiatValue: '500',
          price: 500,
          currency: 'usd',
        },
      },
    },
    {
      accountId: 'hd-1--evm',
      networkId,
      tokens: [
        {
          $key: 'usdc',
          address: contractAddress,
          symbol: 'USDC',
          name: 'USDC',
          decimals: 6,
          isNative: false,
        },
      ],
      map: {
        usdc: {
          balance: '3',
          balanceParsed: '3',
          fiatValue: '3',
          price: 1,
          currency: 'usd',
        },
      },
    },
  ];
  const { result } = renderHook(() =>
    usePayTokens({
      accountId: 'hd-1--aptos',
      networkId: 'aptos--1',
      depositSymbol: 'APT',
      acrossNetworks: true,
    }),
  );
  await waitFor(() =>
    expect(result.current.defaultToken?.networkId).toBe(networkId),
  );
  expect(result.current.heldTokens.map((item) => item.networkId)).toEqual([
    networkId,
  ]);
});

it('lists every network in Pay with, for a protocol that deposits itself too', async () => {
  const solNetworkId = 'sol--101';
  const solUsdc = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const usdt = '0xdac17f958d2ee523a2206206994597c13d831ec7';
  mockSwapNetworks = [
    { networkId, supportCrossChainSwap: true },
    { networkId: solNetworkId, supportCrossChainSwap: true },
  ];
  const holding = (balance: string) => ({
    balance,
    balanceParsed: balance,
    fiatValue: balance,
    price: 1,
    currency: 'usd',
  });
  mockWalletGroups = [
    {
      accountId: 'hd-1--evm',
      networkId,
      tokens: [
        {
          $key: 'usdc',
          address: contractAddress,
          symbol: 'USDC',
          name: 'USDC',
          decimals: 6,
          isNative: false,
        },
        {
          $key: 'usdt',
          address: usdt,
          symbol: 'USDT',
          name: 'USDT',
          decimals: 6,
          isNative: false,
        },
      ],
      map: { usdc: holding('500'), usdt: holding('900') },
    },
    {
      accountId: 'hd-1--sol',
      networkId: solNetworkId,
      tokens: [
        {
          $key: 'sol-usdc',
          address: solUsdc,
          symbol: 'USDC',
          name: 'USDC',
          decimals: 6,
          isNative: false,
        },
        {
          $key: 'sol',
          address: '',
          symbol: 'SOL',
          name: 'Solana',
          decimals: 9,
          isNative: true,
        },
      ],
      map: { 'sol-usdc': holding('3'), sol: holding('40') },
    },
  ];
  // Solana: no swap there whose output the form can check, yet every other
  // network's token stays a pick, bridged over first
  const solana = renderHook(() =>
    usePayTokens({
      accountId: 'hd-1--sol',
      networkId: solNetworkId,
      depositSymbol: 'USDC',
      depositToken: { address: solUsdc, isNative: false, decimals: 6 },
      acrossNetworks: true,
    }),
  );
  await waitFor(() => expect(solana.result.current.heldTokens).toHaveLength(4));
  expect(solana.result.current.defaultToken?.key).toBe('sol-usdc');
  expect(solana.result.current.canPickOtherTokens).toBe(true);
  // A protocol that runs the deposit itself (Unitas): still a picker, every
  // other token paid in two steps through Swap, and the form starts on the
  // token here (12-10)
  const ownTokenOnly = renderHook(() =>
    usePayTokens({
      accountId: 'hd-1--evm',
      networkId,
      depositSymbol: 'USDC',
      depositToken: { address: contractAddress, isNative: false, decimals: 6 },
      acrossNetworks: true,
      supportsSwapFunding: false,
    }),
  );
  await waitFor(() =>
    expect(ownTokenOnly.result.current.heldTokens).toHaveLength(4),
  );
  expect(ownTokenOnly.result.current.defaultToken?.key).toBe('usdc');
  expect(ownTokenOnly.result.current.canPickOtherTokens).toBe(true);
});
