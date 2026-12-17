import {
  airdropClaim,
  checkClaim,
  investmentClaim,
  position,
  token,
} from '../pages/EarnPositions/mobile/earnPositionModel.fixtures';

import {
  homePositionReadState,
  projectHomePositions,
} from './earnHomePositions';

const networkId = 'evm--1';
const base = {
  networkId,
  chain: 'evm',
  protocol: 'morpho',
  protocolName: 'Morpho',
  category: 'yield' as const,
  name: 'USDC',
  groupId: 'vault',
  earn: {
    vault: '0xA',
    symbol: 'USDC',
    investment: { totalFiatValue: '65', earnings24hFiatValue: '0.5' },
  },
};
const principal = token({ symbol: 'USDC', amount: '10', price: 1 });
const reward = {
  ...token({ symbol: 'MORPHO', amount: '7', price: 5, category: 'reward' }),
  address: '0xreward',
  claim: airdropClaim('7 MORPHO'),
};
const empty = { positions: {}, protocolSummaries: [], errors: [] };

it('sums principal through a split, skips excluded assets, and counts the investment once', () => {
  const excluded = { ...principal, excludedFromTotals: true } as const;
  const first = position({
    ...base,
    assets: [principal, excluded],
    rewards: [reward],
  });
  const second = position({
    ...base,
    groupId: 'withdrawal',
    assets: [{ ...principal, amount: '20', value: 20 }],
  });
  const result = projectHomePositions(
    { ...empty, positions: { [networkId]: [first, second] } },
    new Set(),
  );
  expect(result.earnTotalFiatValue.toFixed()).toBe('30');
  expect(result.earnTotalEarnings24hFiatValue.toFixed()).toBe('0.5');
  expect(
    result.investments
      .flatMap((i) => i.assets)
      .map((asset) => asset.metadata.fiatValue),
  ).toEqual(['30']);
  expect(result.positionClaims).toHaveLength(1);
});

it('keeps a reward after redemption and never offers pending, disabled, check or stale claims', () => {
  const closed = position({
    ...base,
    rewards: [
      reward,
      {
        ...reward,
        symbol: 'KAT',
        address: '0xkat',
        claim: airdropClaim('7 KAT'),
      },
      { ...reward, status: 'pending' },
      { ...reward, claim: investmentClaim('7 MORPHO', '7', true) },
      { ...reward, claim: checkClaim() },
    ],
  });
  const stale = position({ ...base, assets: [principal], rewards: [reward] });
  const result = projectHomePositions(
    { ...empty, positions: { [networkId]: [closed, stale] } },
    new Set([stale]),
  );
  expect(result.earnTotalFiatValue.toFixed()).toBe('0');
  expect(result.investments).toHaveLength(0);
  expect(result.positionClaims.map((row) => row.symbol)).toEqual([
    'MORPHO',
    'KAT',
  ]);
  expect(result.positionClaims[1].action).toMatchObject({
    source: 'airdrop',
    claimSourceIdentity: closed.earn.manage,
    asset: { token: { info: { address: '0xkat' } } },
  });
});

it('excludes a retained vault from principal, earnings and claims while preserving live siblings', () => {
  const stale = position({ ...base, assets: [principal], rewards: [reward] });
  const live = position({
    ...base,
    assets: [principal],
    earn: {
      ...base.earn,
      vault: '0xB',
      investment: { totalFiatValue: '10', earnings24hFiatValue: '0.08' },
    },
  });
  const result = projectHomePositions(
    {
      ...empty,
      positions: { [networkId]: [live, stale] },
      errors: [{ symbol: 'USDC', vault: '0xA', errorCode: 'INTERNAL_ERROR' }],
    },
    new Set([stale]),
  );
  expect(result).toMatchObject({
    hasRetainedPrincipal: true,
    positionClaims: [],
  });
  expect(result.earnTotalFiatValue.toFixed()).toBe('10');
  expect(result.earnTotalEarnings24hFiatValue.toFixed()).toBe('0.08');
  const onlyStale = projectHomePositions(
    { ...empty, positions: { [networkId]: [stale] } },
    new Set([stale]),
  );
  expect(onlyStale).toMatchObject({
    hasRetainedPrincipal: true,
    investments: [],
  });
});

it('requires a successful source before reporting zero deposited and isolates a failed vault', () => {
  const request = {
    key: 'a',
    provider: 'morpho',
    networkId,
    accountId: 'id',
    accountAddress: 'owner',
  };
  const read = {
    requests: [request],
    isLoading: true,
    results: {},
    failures: undefined,
  };
  const args: [string, string, string, string] = [
    'Morpho',
    networkId,
    'USDC',
    '0xa',
  ];
  expect(homePositionReadState(read)(...args)).toBe('pending');
  expect(
    homePositionReadState({ ...read, results: { a: empty } })(...args),
  ).toBe(0);
  const unpriced = position({ ...base, assets: [{ ...principal, value: 0 }] });
  const readUnpriced = homePositionReadState({
    ...read,
    results: { a: { ...empty, positions: { [networkId]: [unpriced] } } },
  });
  expect(readUnpriced(...args)).toBe('failed');
  expect(readUnpriced('Morpho', networkId, 'USDC', '0xB')).toBe(0);
  const errors = [{ symbol: 'USDC', vault: '0xA', errorCode: 'unavailable' }];
  const state = homePositionReadState({
    ...read,
    results: { a: { ...empty, errors } },
  });
  expect(state(...args)).toBe('failed');
  expect(state('Morpho', networkId, 'USDC', '0xB')).toBe(0);
});
