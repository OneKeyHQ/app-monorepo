/** @jest-environment jsdom */

import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  buildPayWithPickerHeldDeFiKey,
  buildPayWithPickerRequestKey,
  payWithPickerHeldDeFiLists,
  payWithPickerTokenLists,
  readPayWithPickerHeldDeFiTokens,
  readPayWithPickerTokens,
  readVerifiedPayWithPickerAccountAddress,
} from './earnPayWithPickerData';

const mockGetAddress = jest.fn<Promise<string>, [unknown]>();
const mockFetchTokens = jest.fn<Promise<ISwapToken[]>, [unknown]>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccountAddressForApi: (args: unknown) => mockGetAddress(args),
    },
    serviceSwap: { fetchSwapTokens: (args: unknown) => mockFetchTokens(args) },
  },
}));

const token: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xtoken',
  decimals: 6,
  symbol: 'USDC',
};

beforeEach(() => {
  mockGetAddress.mockReset();
  mockFetchTokens.mockReset();
  payWithPickerTokenLists.clear();
  payWithPickerHeldDeFiLists.clear();
});

it('does not return an old address after an A to B to A identity change', async () => {
  let version = 0;
  const address = Promise.withResolvers<string>();
  mockGetAddress.mockReturnValueOnce(address.promise);
  const owner = {
    isCurrent: () => version === 0,
    verifyCurrent: async () => version === 0,
  };
  const read = readVerifiedPayWithPickerAccountAddress({
    accountId: 'external--wc--picker--0',
    networkId: 'evm--1',
    owner,
  });
  await Promise.resolve();
  version = 2;
  address.resolve('0xaaa');
  await expect(read).resolves.toBeUndefined();
});

it.each(['tokens', 'defi'] as const)(
  'does not cache a stale %s response and isolates owner revisions',
  async (kind) => {
    let version = 0;
    const pending = Promise.withResolvers<ISwapToken[]>();
    mockFetchTokens.mockReturnValueOnce(pending.promise);
    const request = {
      accountId: 'external--wc--picker--0',
      networkId: 'evm--1',
      accountAddress: '0xaaa',
      currencyId: 'usd',
      keyword: '',
      ownerScope: 'owner-a:0',
      isOwnerCurrent: () => version === 0,
      verifyOwnerCurrent: async () => version === 0,
    };
    const read =
      kind === 'tokens'
        ? readPayWithPickerTokens(request)
        : readPayWithPickerHeldDeFiTokens(request);
    const key =
      kind === 'tokens'
        ? buildPayWithPickerRequestKey(request)
        : buildPayWithPickerHeldDeFiKey(request);
    const laterKey =
      kind === 'tokens'
        ? buildPayWithPickerRequestKey({ ...request, ownerScope: 'owner-a:2' })
        : buildPayWithPickerHeldDeFiKey({
            ...request,
            ownerScope: 'owner-a:2',
          });
    expect(laterKey).not.toBe(key);
    version = 2;
    pending.resolve([token]);
    await read;
    const cache =
      kind === 'tokens' ? payWithPickerTokenLists : payWithPickerHeldDeFiLists;
    expect(cache.has(key)).toBe(false);
    expect(cache.has(laterKey)).toBe(false);
  },
);

it('does not attribute public token response balances to the wallet', async () => {
  mockFetchTokens.mockResolvedValueOnce([
    { ...token, balanceParsed: '999', fiatValue: '999' },
  ]);
  const request = {
    accountId: '',
    networkId: 'evm--1',
    accountAddress: '',
    currencyId: 'usd',
    keyword: '',
    ownerScope: 'owner-public',
    isOwnerCurrent: () => true,
    verifyOwnerCurrent: async () => true,
  };
  const result = await readPayWithPickerTokens(request);
  expect(result[0]?.balanceParsed).toBeUndefined();
  expect(result[0]?.fiatValue).toBeUndefined();
  expect(
    payWithPickerTokenLists.get(buildPayWithPickerRequestKey(request))?.[0]
      ?.balanceParsed,
  ).toBeUndefined();
});
