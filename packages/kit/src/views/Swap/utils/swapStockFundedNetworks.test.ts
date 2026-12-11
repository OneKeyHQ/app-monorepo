import type { IMarketStockTokenVariant } from '@onekeyhq/shared/types/marketV2';

import {
  buildSwapStockFundedNetworkLookup,
  getSwapStockFundingOwnerKey,
  getTradableStockVariantNetworkIds,
  peekStockFundedNetworkIds,
  refreshStockFundedNetworkIds,
  resetStockFundedNetworksForTest,
  resolveStockFundedNetworkIds,
} from './swapStockFundedNetworks';

// Resolves with the funded networks; the ones whose lookup failed are named
// by mockFailedNetworkIds.
const mockFetch = jest.fn<
  Promise<string[]>,
  [{ stockFunding: { accountKey: string }; networkIds: string[] }]
>();
let mockFailedNetworkIds: string[] = [];
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      getStockFundedPayNetworkIds: (params: Parameters<typeof mockFetch>[0]) =>
        mockFetch(params).then((fundedNetworkIds) => ({
          fundedNetworkIds,
          failedNetworkIds: mockFailedNetworkIds,
        })),
    },
  },
}));

const account = { accountKey: 'wallet|account', indexedAccountId: 'account' };
const networkIds = ['evm--56', 'evm--1'];

beforeEach(() => {
  jest.useFakeTimers();
  resetStockFundedNetworksForTest();
  mockFetch.mockReset().mockResolvedValue(['evm--1']);
  mockFailedNetworkIds = [];
});
afterEach(() => {
  jest.useRealTimers();
});

it('names who pays without the derive type of the selected network', () => {
  expect(getSwapStockFundingOwnerKey(account)).toBe('account');
  expect(
    getSwapStockFundingOwnerKey({
      ...account,
      accountKey: 'wallet|account|taproot',
    }),
  ).toBe('account');
  expect(
    getSwapStockFundingOwnerKey({
      accountKey: 'watching|imported',
      otherWalletTypeAccountId: 'imported',
    }),
  ).toBe('imported');
  expect(getSwapStockFundingOwnerKey({ accountKey: '' })).toBe('');
});

it('lists each tradable variant network once, in a stable order', () => {
  const variant = (networkId: string, tradingEnabled = true) =>
    ({
      tokenId: `${networkId}-${String(tradingEnabled)}`,
      networkId,
      status: 'active',
      tradingEnabled,
    }) as IMarketStockTokenVariant;
  expect(
    getTradableStockVariantNetworkIds([
      variant('sol--101'),
      variant('evm--56'),
      variant('evm--56'),
      variant('evm--1', false),
    ]),
  ).toEqual(['evm--56', 'sol--101']);
});

it('knows nothing until asked, then answers from memory', async () => {
  expect(peekStockFundedNetworkIds({ account, networkIds })).toBeUndefined();
  await refreshStockFundedNetworkIds({ account, networkIds });
  // One request per network.
  expect(mockFetch.mock.calls).toEqual([
    [{ stockFunding: account, networkIds: ['evm--1'] }],
    [{ stockFunding: account, networkIds: ['evm--56'] }],
  ]);
  expect(peekStockFundedNetworkIds({ account, networkIds })).toEqual(
    new Set(['evm--1']),
  );
  // One unknown network leaves the whole unknown.
  expect(
    peekStockFundedNetworkIds({
      account,
      networkIds: [...networkIds, 'sol--101'],
    }),
  ).toBeUndefined();
});

it('treats a missing account as final: nothing is funded', async () => {
  const noAccount = { accountKey: '' };
  expect(peekStockFundedNetworkIds({ account: noAccount, networkIds })).toEqual(
    new Set(),
  );
  await expect(
    resolveStockFundedNetworkIds({ account: noAccount, networkIds }),
  ).resolves.toEqual(new Set());
  expect(mockFetch).not.toHaveBeenCalled();
});

it('shares a network request between concurrent callers and asks only what is missing', async () => {
  await Promise.all([
    refreshStockFundedNetworkIds({ account, networkIds }),
    refreshStockFundedNetworkIds({ account, networkIds }),
  ]);
  expect(mockFetch).toHaveBeenCalledTimes(2);
  await refreshStockFundedNetworkIds({
    account,
    networkIds: [...networkIds, 'sol--101'],
  });
  expect(mockFetch).toHaveBeenCalledTimes(3);
  expect(mockFetch).toHaveBeenLastCalledWith({
    stockFunding: account,
    networkIds: ['sol--101'],
  });
});

it('decides with the networks that answered when another is late', async () => {
  let finish: (ids: string[]) => void = () => undefined;
  mockFetch.mockImplementation(({ networkIds: [id] }) =>
    id === 'evm--56'
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : Promise.resolve(['evm--1']),
  );
  const pending = resolveStockFundedNetworkIds({ account, networkIds });
  await jest.advanceTimersByTimeAsync(3000);
  // The late network counts as not funded for this choice only.
  await expect(pending).resolves.toEqual(new Set(['evm--1']));
  expect(peekStockFundedNetworkIds({ account, networkIds })).toBeUndefined();

  finish(['evm--56']);
  await jest.advanceTimersByTimeAsync(0);
  expect(peekStockFundedNetworkIds({ account, networkIds })).toEqual(
    new Set(['evm--1', 'evm--56']),
  );
});

it('waits for a fresh answer once the last one is 60 seconds old', async () => {
  await refreshStockFundedNetworkIds({ account, networkIds });
  jest.advanceTimersByTime(59_000);
  await refreshStockFundedNetworkIds({ account, networkIds });
  expect(mockFetch).toHaveBeenCalledTimes(2);
  expect(peekStockFundedNetworkIds({ account, networkIds })).toEqual(
    new Set(['evm--1']),
  );

  jest.advanceTimersByTime(1000);
  // The aged answer no longer decides on its own.
  expect(peekStockFundedNetworkIds({ account, networkIds })).toBeUndefined();
  mockFetch.mockResolvedValue(['evm--56']);
  await expect(
    resolveStockFundedNetworkIds({ account, networkIds }),
  ).resolves.toEqual(new Set(['evm--56']));
  expect(mockFetch).toHaveBeenCalledTimes(4);
});

it('falls back to the aged answer when the fresh one is late or fails', async () => {
  await refreshStockFundedNetworkIds({ account, networkIds });
  jest.advanceTimersByTime(60_000);
  let finish: (ids: string[]) => void = () => undefined;
  mockFetch.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const lookup = buildSwapStockFundedNetworkLookup(account);
  const pending = lookup.resolve(networkIds);
  await jest.advanceTimersByTimeAsync(3000);
  await expect(pending).resolves.toEqual(new Set(['evm--1']));
  expect(lookup.peek(networkIds)).toBeUndefined();

  // The late answer still lands for the next entry.
  finish(['evm--56']);
  await jest.advanceTimersByTimeAsync(0);
  expect(lookup.peek(networkIds)).toEqual(new Set(['evm--56']));

  jest.advanceTimersByTime(60_000);
  mockFetch.mockRejectedValue(new Error('offline'));
  await expect(lookup.resolve(networkIds)).resolves.toEqual(
    new Set(['evm--56']),
  );
});

it('keeps a network known to be funded when its lookup fails', async () => {
  await refreshStockFundedNetworkIds({ account, networkIds });
  jest.advanceTimersByTime(60_000);
  // Only the other network answers this time.
  mockFailedNetworkIds = ['evm--1'];
  mockFetch.mockResolvedValue([]);
  await expect(
    resolveStockFundedNetworkIds({ account, networkIds }),
  ).resolves.toEqual(new Set(['evm--1']));
  // Still an aged answer: the next entry asks about it again.
  expect(peekStockFundedNetworkIds({ account, networkIds })).toBeUndefined();
  mockFailedNetworkIds = [];
  mockFetch.mockResolvedValue(['evm--1']);
  await refreshStockFundedNetworkIds({ account, networkIds });
  expect(mockFetch).toHaveBeenLastCalledWith({
    stockFunding: account,
    networkIds: ['evm--1'],
  });
  expect(peekStockFundedNetworkIds({ account, networkIds })).toEqual(
    new Set(['evm--1']),
  );
});

it('reads a network never seen funded as not funded when its lookup fails', async () => {
  mockFailedNetworkIds = ['evm--56'];
  await expect(
    resolveStockFundedNetworkIds({ account, networkIds }),
  ).resolves.toEqual(new Set(['evm--1']));
  expect(peekStockFundedNetworkIds({ account, networkIds })).toEqual(
    new Set(['evm--1']),
  );
});

it('asks nothing when the variants share one network', async () => {
  // Balances cannot change a pick that has a single network to land on.
  expect(
    peekStockFundedNetworkIds({ account, networkIds: ['evm--56'] }),
  ).toEqual(new Set());
  await expect(
    resolveStockFundedNetworkIds({
      account,
      networkIds: ['evm--56', 'evm--56'],
    }),
  ).resolves.toEqual(new Set());
  expect(mockFetch).not.toHaveBeenCalled();
});

it('waits a bounded time for a first answer, then decides without it', async () => {
  let finish: (ids: string[]) => void = () => undefined;
  mockFetch.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const pending = resolveStockFundedNetworkIds({ account, networkIds });
  await jest.advanceTimersByTimeAsync(3000);
  await expect(pending).resolves.toBeUndefined();

  // The late answer still lands for the next entry.
  finish(['evm--56']);
  await jest.advanceTimersByTimeAsync(0);
  await expect(
    resolveStockFundedNetworkIds({ account, networkIds }),
  ).resolves.toEqual(new Set(['evm--56']));
});

it('returns the first answer as soon as it arrives', async () => {
  await expect(
    resolveStockFundedNetworkIds({ account, networkIds }),
  ).resolves.toEqual(new Set(['evm--1']));
});

it('leaves the question open after a failed request', async () => {
  mockFetch.mockRejectedValueOnce(new Error('offline'));
  await refreshStockFundedNetworkIds({ account, networkIds });
  expect(peekStockFundedNetworkIds({ account, networkIds })).toBeUndefined();
  // Only the network whose request failed is asked again.
  await refreshStockFundedNetworkIds({ account, networkIds });
  expect(mockFetch).toHaveBeenCalledTimes(3);
  expect(peekStockFundedNetworkIds({ account, networkIds })).toEqual(
    new Set(['evm--1']),
  );
});

it('keeps accounts apart and forgets the least recently answered beyond five', async () => {
  await refreshStockFundedNetworkIds({ account, networkIds });
  for (let index = 0; index < 5; index += 1) {
    const other = { accountKey: `other-${index}`, indexedAccountId: 'other' };
    expect(
      peekStockFundedNetworkIds({ account: other, networkIds }),
    ).toBeUndefined();
    // eslint-disable-next-line no-await-in-loop
    await refreshStockFundedNetworkIds({ account: other, networkIds });
  }
  expect(peekStockFundedNetworkIds({ account, networkIds })).toBeUndefined();
});
