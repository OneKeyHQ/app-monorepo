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

const mockFetch = jest.fn<
  Promise<string[]>,
  [{ stockFunding: { accountKey: string }; networkIds: string[] }]
>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      getStockFundedPayNetworkIds: (params: Parameters<typeof mockFetch>[0]) =>
        mockFetch(params),
    },
  },
}));

const account = { accountKey: 'wallet|account', indexedAccountId: 'account' };
const networkIds = ['evm--56', 'evm--1'];

beforeEach(() => {
  jest.useFakeTimers();
  resetStockFundedNetworksForTest();
  mockFetch.mockReset().mockResolvedValue(['evm--1']);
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
  expect(mockFetch).toHaveBeenCalledWith({
    stockFunding: account,
    networkIds: ['evm--1', 'evm--56'],
  });
  expect(peekStockFundedNetworkIds({ account, networkIds })).toEqual(
    new Set(['evm--1']),
  );
  // A subset is answered too; one unknown network leaves the whole unknown.
  expect(
    peekStockFundedNetworkIds({ account, networkIds: ['evm--56'] }),
  ).toEqual(new Set());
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

it('shares one request between concurrent callers and asks only what is missing', async () => {
  await Promise.all([
    refreshStockFundedNetworkIds({ account, networkIds }),
    refreshStockFundedNetworkIds({ account, networkIds }),
  ]);
  expect(mockFetch).toHaveBeenCalledTimes(1);
  await refreshStockFundedNetworkIds({
    account,
    networkIds: [...networkIds, 'sol--101'],
  });
  expect(mockFetch).toHaveBeenLastCalledWith({
    stockFunding: account,
    networkIds: ['sol--101'],
  });
});

it('keeps answering with the last answer while a refresh after 60 seconds loads', async () => {
  await refreshStockFundedNetworkIds({ account, networkIds });
  jest.advanceTimersByTime(59_000);
  await refreshStockFundedNetworkIds({ account, networkIds });
  expect(mockFetch).toHaveBeenCalledTimes(1);

  jest.advanceTimersByTime(1000);
  let finish: (ids: string[]) => void = () => undefined;
  mockFetch.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const lookup = buildSwapStockFundedNetworkLookup(account);
  await expect(lookup.resolve(networkIds)).resolves.toEqual(
    new Set(['evm--1']),
  );
  expect(mockFetch).toHaveBeenCalledTimes(2);
  finish(['evm--56']);
  await Promise.resolve();
  await Promise.resolve();
  expect(lookup.peek(networkIds)).toEqual(new Set(['evm--56']));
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
  await refreshStockFundedNetworkIds({ account, networkIds });
  expect(mockFetch).toHaveBeenCalledTimes(2);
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
