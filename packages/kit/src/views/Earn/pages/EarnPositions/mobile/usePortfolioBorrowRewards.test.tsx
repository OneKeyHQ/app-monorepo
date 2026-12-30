/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import {
  type IBorrowRewardsBatch,
  parseBorrowRewardsBatch,
} from '@onekeyhq/shared/types/earn/borrowRewardsBatch';

import { lendingRewardsOf } from './earnLendingPositions';
import {
  findPortfolioBorrowRewards,
  sumBorrowRewardSources,
  usePortfolioBorrowRewards,
} from './usePortfolioBorrowRewards';

import type { IEarnLendingMarketRef } from './earnLendingPositions';

const mockRead = jest.fn<Promise<IBorrowRewardsBatch>, [unknown]>();
beforeEach(() => {
  mockRead.mockReset();
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getBorrowRewardsBatch: (params: unknown) => mockRead(params),
    },
  },
}));

const identity = {
  networkId: 'sol--101',
  provider: 'kamino',
  accountAddress: 'Owner',
  marketAddresses: ['Core', 'Other'],
};
const market: IEarnLendingMarketRef = {
  accountId: 'id',
  accountAddress: 'Owner',
  market: {
    ...identity,
    marketAddress: 'Core',
    name: 'Kamino',
    logoURI: '',
    network: { networkId: identity.networkId, name: 'Solana', logoURI: '' },
  },
};
const text = { text: 'Rewards' };
const reward = {
  id: 'farm',
  title: text,
  description: text,
  token: {
    networkId: identity.networkId,
    address: 'Token',
    name: 'Kamino',
    symbol: 'KMNO',
    decimals: 6,
    logoURI: '',
  },
};
const button = {
  type: 'rewardsDetails',
  disabled: false,
  text,
  data: { rewardsDetail: { claimable: [{ items: [reward] }] } },
};
const successful = {
  ...identity,
  rewards: { title: text, description: text, button },
};
const partial = parseBorrowRewardsBatch({
  items: [successful],
  errors: [{ ...identity, code: 70_018, part: 'season5' }],
});
it('totals a multi-market source once, including distinct tokens sharing an id', () => {
  const source = {
    ...successful,
    rewards: {
      ...successful.rewards,
      button: {
        ...button,
        data: {
          rewardsDetail: {
            claimable: [
              {
                items: [
                  { ...reward, fiatValue: '4.23' },
                  {
                    ...reward,
                    token: { ...reward.token, symbol: 'SOL' },
                    fiatValue: '0.01',
                  },
                ],
              },
            ],
          },
        },
      },
    },
  };
  const { items } = parseBorrowRewardsBatch({
    items: [
      source,
      { ...source, marketAddresses: ['Other'] },
      { ...source, accountAddress: 'owner' },
    ],
    errors: [],
  });
  expect(sumBorrowRewardSources(items)).toBe('8.48');
});

const config = {
  enabled: true,
  isFocused: true,
  accountId: 'id',
  indexedAccountId: 'idx',
  accountScope: 'scope',
  currencyId: 'usd',
};

it('matches network, provider, exact Solana owner and each supported market', () => {
  const { items } = partial;
  expect(findPortfolioBorrowRewards(items, market)).toBe(items[0]);
  expect(
    findPortfolioBorrowRewards(items, {
      ...market,
      market: { ...market.market, marketAddress: 'Other' },
    }),
  ).toBe(items[0]);
  expect(
    findPortfolioBorrowRewards(items, { ...market, accountAddress: 'owner' }),
  ).toBeUndefined();
  expect(
    findPortfolioBorrowRewards(items, {
      ...market,
      market: { ...market.market, networkId: 'evm--1' },
    }),
  ).toBeUndefined();
  expect(
    findPortfolioBorrowRewards(items, {
      ...market,
      market: { ...market.market, marketAddress: 'other' },
    }),
  ).toBeUndefined();
  expect(
    parseBorrowRewardsBatch({
      items: [{ ...identity, rewards: {} }, successful],
      errors: [],
    }).items,
  ).toEqual([successful]);
});

it('keeps an external-only reward viewable without enabling a transaction', () => {
  const external = {
    ...reward,
    button: {
      type: 'link',
      text,
      data: { link: 'https://app.kamino.finance/season-5' },
    },
  };
  const externalButton = {
    ...button,
    disabled: true,
    data: {
      rewardsDetail: {
        claimable: [],
        unclaimable: [{ title: text, items: [external] }],
      },
    },
  };
  const { items } = parseBorrowRewardsBatch({
    items: [
      {
        ...identity,
        rewards: { title: text, description: text, button: externalButton },
      },
    ],
    errors: [],
  });
  expect(sumBorrowRewardSources(items)).toBe('0');
  expect(lendingRewardsOf(items[0].rewards)).toBeUndefined();
  expect(lendingRewardsOf(items[0].rewards, true)).toMatchObject({
    viewOnly: true,
    rows: [{ isElsewhere: true }],
  });
});

it('keeps Morpho pending unclaimable rewards without titles or link buttons, skips malformed reward entries, and excludes them from claimable total (OK-70670)', () => {
  const morphoSource = {
    networkId: 'evm--8453',
    provider: 'morpho-market',
    accountAddress: '0x7bee8d37fba61a6251a08b957d502c56e2a50fab',
    marketAddresses: ['0xpair'],
    rewards: {
      title: text,
      description: { text: '$47,346.23' },
      button: {
        type: 'rewardsDetails',
        disabled: false,
        text: { text: 'Claim' },
        data: {
          rewardsDetail: {
            claimable: [
              {
                items: [
                  {
                    ...reward,
                    id: '0xusde',
                    fiatValue: '47346.23',
                    title: { text: '47,346.23 USDe' },
                  },
                  { invalid: true },
                ],
              },
            ],
            unclaimable: [
              {
                items: [
                  {
                    ...reward,
                    id: '0xusde-pending',
                    fiatValue: '1200.50',
                    title: { text: '1,200.50 USDe' },
                  },
                ],
              },
            ],
            button: { type: 'claim', disabled: false, text: { text: 'Claim' } },
          },
        },
      },
    },
  };
  const aaveSource = {
    networkId: 'evm--1',
    provider: 'aave',
    accountAddress: '0x7bee8d37fba61a6251a08b957d502c56e2a50fab',
    marketAddresses: ['0xaave'],
    rewards: {
      title: text,
      description: { text: '$10.00' },
      button: {
        ...button,
        data: {
          rewardsDetail: {
            claimable: [{ items: [{ ...reward, fiatValue: '10' }] }],
          },
        },
      },
    },
  };
  const parsed = parseBorrowRewardsBatch({
    items: [morphoSource, aaveSource],
    errors: [],
  });
  expect(parsed.items).toHaveLength(2);
  expect(sumBorrowRewardSources(parsed.items)).toBe('47356.23');
  const section = lendingRewardsOf(parsed.items[0].rewards, true);
  expect(section?.viewOnly).toBeUndefined();
  expect(section?.rows).toMatchObject([
    { claimId: '0xusde', isElsewhere: false },
    { claimId: '0xusde-pending', isElsewhere: false, isAccruing: true },
  ]);
});

it.each(['partial', 'failed'])(
  'rechecks a %s batch on refocus without polling',
  async (status) => {
    if (status === 'partial') mockRead.mockResolvedValueOnce(partial);
    else mockRead.mockRejectedValueOnce(new Error('offline'));
    mockRead.mockResolvedValue({ ...partial, errors: [] });
    const { result, rerender } = renderHook(usePortfolioBorrowRewards, {
      initialProps: config,
    });
    await waitFor(() => expect(result.current?.hasError).toBe(true));
    if (status === 'partial')
      expect(result.current?.get(market)).toEqual(partial.items[0]);
    expect(mockRead).toHaveBeenCalledTimes(1);
    rerender({ ...config, isFocused: false });
    rerender(config);
    await waitFor(() => expect(result.current?.hasError).toBe(false));
    expect(mockRead).toHaveBeenCalledTimes(2);
  },
);

it('defers hidden settlement refreshes and reads once on return', async () => {
  mockRead.mockResolvedValue({ ...partial, errors: [] });
  const { result, rerender } = renderHook(usePortfolioBorrowRewards, {
    initialProps: config,
  });
  await waitFor(() =>
    expect(result.current?.get(market)).toEqual(partial.items[0]),
  );
  const retained = result.current?.refresh;
  rerender({ ...config, isFocused: false });
  await act(async () => {
    await retained?.();
    await result.current?.refresh();
  });
  expect(mockRead).toHaveBeenCalledTimes(1);
  rerender(config);
  await waitFor(() => expect(mockRead).toHaveBeenCalledTimes(2));
  rerender({ ...config, isFocused: false });
  rerender(config);
  expect(mockRead).toHaveBeenCalledTimes(2);
  result.current?.invalidate();
  rerender({ ...config, isFocused: false });
  rerender(config);
  await waitFor(() => expect(mockRead).toHaveBeenCalledTimes(3));
});

it('retains Farms on a partial response, retries once, ignores a late account and isolates currency', async () => {
  let resolveOld: ((value: IBorrowRewardsBatch) => void) | undefined;
  mockRead
    .mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
    )
    .mockResolvedValueOnce(partial)
    .mockResolvedValue({ items: [], errors: [] });
  const { result, rerender } = renderHook(
    (params) => usePortfolioBorrowRewards(params),
    { initialProps: { ...config, enabled: false } },
  );
  expect(mockRead).not.toHaveBeenCalled();
  rerender(config);
  expect(mockRead).toHaveBeenCalledTimes(1);
  const changed = { ...config, indexedAccountId: 'idx2' };
  rerender(changed);
  await waitFor(() => expect(result.current?.hasError).toBe(true));
  expect(result.current?.get(market)).toEqual(partial.items[0]);
  await act(async () => resolveOld?.({ items: [], errors: [] }));
  expect(result.current?.get(market)).toEqual(partial.items[0]);
  await act(async () => result.current?.refresh());
  expect(mockRead).toHaveBeenCalledTimes(3);
  expect(result.current?.hasError).toBe(false);
  expect(result.current?.get(market)).toBeUndefined();
  rerender({ ...changed, currencyId: 'eur' });
  await waitFor(() => expect(mockRead).toHaveBeenCalledTimes(4));
});
