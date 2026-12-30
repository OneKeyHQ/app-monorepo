/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import type { useEarnPortfolioPositionsAtom } from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import type { IEarnCatalogOffer } from '@onekeyhq/shared/types/earn/desktopCatalog';
import type {
  IEarnPortfolioPositionsResponse,
  IEarnPositionAsset,
} from '@onekeyhq/shared/types/earn/portfolioPositions';

import { projectCatalog } from '../../components/desktopHome/desktopCatalog';
import {
  position,
  token,
} from '../EarnPositions/mobile/earnPositionModel.fixtures';

import { useEarnOfferDeposit } from './useEarnOfferDeposit';

type ICache = ReturnType<typeof useEarnPortfolioPositionsAtom>[0];
let mockCache: ICache;
let mockCurrency = 'usd';
let mockAddress = 'owner';
let mockWallet = 'wallet';
const mockReadMarket = jest.fn<unknown, [string, string?]>();
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ id: mockCurrency }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      account: {
        id: 'account',
        indexedAccountId: 'index',
        address: mockAddress,
      },
    },
  }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/earn', () => ({
  useEarnPortfolioPositionsAtom: () => [mockCache],
}));
jest.mock('../../hooks/useEarnAccountKey', () => ({
  useEarnAccountKey: () => mockWallet,
}));
jest.mock('../../components/desktopHome/useEarnDesktopHomeData', () => ({
  useRememberedAccountMarket: (key: string, currency?: string) =>
    mockReadMarket(key, currency),
}));

const networkId = 'evm--1';
const provider = 'morpho';
const entry: IEarnCatalogOffer = {
  kind: 'protocol',
  offerId: 'wrapped',
  networkId,
  provider,
  symbol: 'WETH',
  vault: '0xB',
  token: { address: '0xB', decimals: 18 },
  logoURI: '',
  rate: null,
  tvlFiatValue: null,
  withdrawal: [],
  actions: ['deposit'],
};
const ref = { networkId, provider, symbol: 'ETH', vault: '0xa' };
function row(offer: IEarnCatalogOffer) {
  return projectCatalog(
    {
      assetId: 'wrapped',
      category: 'eth',
      symbol: 'WETH',
      logoURI: '',
      productType: 'flexible',
      tvlFiatValue: null,
      rateRange: null,
      offers: [offer],
    },
    new Map(),
    'USD',
  );
}
const catalog = row({ ...entry, positionRef: ref });
const offer = catalog.offers[0];
const principal = token({ symbol: 'ETH', amount: '4.2', price: 1 });
const excluded: IEarnPositionAsset = { ...principal, excludedFromTotals: true };
const holding = position({
  networkId,
  chain: 'evm',
  protocol: provider,
  protocolName: 'Morpho',
  category: 'yield',
  groupId: 'vault',
  name: 'ETH',
  earn: { symbol: 'ETH', vault: '0xA' },
  assets: [principal, { ...principal, category: 'reward' }, excluded],
});
const live: IEarnPortfolioPositionsResponse = {
  positions: { [networkId]: [holding] },
  protocolSummaries: [],
  errors: [],
};
const scope = { key: 'one', networkId, provider };
function publish(overrides: Partial<ICache[string]> = {}) {
  const owner = stableStringify(['account', 'index', '', 'owner', undefined]);
  mockCache = {
    [stableStringify(['wallet', 'usd'])]: {
      accountScope: stableStringify([owner, 'usd']),
      requestedScopes: [scope],
      scopes: { one: live },
      ...overrides,
    },
  };
}

beforeEach(() => {
  mockCurrency = 'usd';
  mockWallet = 'wallet';
  mockAddress = 'owner';
  mockReadMarket.mockReset();
  publish();
});

it('reads the canonical vault, waits for every owner and distinguishes a verified empty balance', () => {
  const requestedScopes = [scope, { ...scope, key: 'two' }];
  const other = {
    ...holding,
    earn: { ...holding.earn, manage: { ...ref, vault: '0xB' } },
  };
  const { result, rerender } = renderHook(() => useEarnOfferDeposit(offer));
  expect(result.current).toBe(4.2);
  publish({ requestedScopes });
  rerender();
  expect(result.current).toBe('pending');
  publish({
    requestedScopes,
    scopes: {
      one: live,
      two: {
        ...live,
        positions: { [networkId]: [{ ...holding, owner: 'another' }, other] },
      },
    },
  });
  rerender();
  expect(result.current).toBe(8.4);
  publish({ scopes: { one: { ...live, positions: {} } } });
  rerender();
  expect(result.current).toBe(0);
  publish({ requestedScopes: undefined });
  rerender();
  expect(result.current).toBeUndefined();
});

it('never shows retained principal for a failed scope or vault, and keeps a healthy sibling visible', () => {
  const error = { symbol: 'ETH', vault: '0xA', errorCode: 'INTERNAL_ERROR' };
  publish({ failures: { discovery: true, scopes: [] } });
  const { result, rerender } = renderHook(() => useEarnOfferDeposit(offer));
  expect(result.current).toBeUndefined();
  publish({ failures: { discovery: false, scopes: ['one'] } });
  rerender();
  expect(result.current).toBeUndefined();
  publish({ scopes: { one: { ...live, errors: [error] } } });
  rerender();
  expect(result.current).toBeUndefined();
  publish({
    scopes: { one: { ...live, errors: [{ ...error, vault: '0xB' }] } },
  });
  rerender();
  expect(result.current).toBe(4.2);
});

it('keeps case-sensitive vault addresses separate and never treats unpriced principal as zero', () => {
  const target = { ...ref, networkId: 'sol--101', vault: 'Vault' };
  const sol = row({
    ...entry,
    networkId: target.networkId,
    positionRef: target,
  });
  const account = {
    ...holding,
    networkId: target.networkId,
    earn: { ...holding.earn, manage: target },
  };
  const sibling = {
    ...account,
    earn: { ...account.earn, manage: { ...target, vault: 'vault' } },
  };
  const requestedScopes = [{ ...scope, networkId: target.networkId }];
  const read = (value: number) =>
    publish({
      requestedScopes,
      scopes: {
        one: {
          ...live,
          positions: {
            [target.networkId]: [
              sibling,
              { ...account, assets: [{ ...principal, value }] },
            ],
          },
        },
      },
    });
  read(1);
  const { result, rerender } = renderHook(() =>
    useEarnOfferDeposit(sol.offers[0]),
  );
  expect(result.current).toBe(1);
  read(0);
  rerender();
  expect(result.current).toBeUndefined();
});

it('uses the directory for a holding candidate and drops the amount immediately on owner, wallet or currency changes', () => {
  const candidate = { ...offer, catalogOffer: { ...entry, disable: false } };
  const other = row({
    ...entry,
    kind: 'protocol',
    symbol: 'WETH',
    vault: '0xC',
    positionRef: ref,
  });
  const mismatch = renderHook(() => useEarnOfferDeposit(candidate, [other]));
  expect(mismatch.result.current).toBeUndefined();
  const { result, rerender } = renderHook(
    (loaded: boolean) =>
      useEarnOfferDeposit(candidate, loaded ? [catalog] : []),
    { initialProps: false },
  );
  expect(result.current).toBeUndefined();
  rerender(true);
  expect(result.current).toBe(4.2);
  mockAddress = 'other';
  rerender(true);
  expect(result.current).toBeUndefined();
  mockAddress = 'owner';
  mockWallet = 'other';
  rerender(true);
  expect(result.current).toBeUndefined();
  mockWallet = 'wallet';
  mockCurrency = 'eur';
  rerender(true);
  expect(result.current).toBeUndefined();
});

it('reads only the canonical market and native reserve, excluding unavailable remembered balances', () => {
  const market = { networkId, provider: 'aave', marketAddress: '0xAB' };
  const lending = row({
    ...entry,
    ...market,
    kind: 'lending',
    marketName: 'Aave',
    reserveAddress: '0xB',
    positionRef: { ...market, reserveAddress: '' },
  }).offers[0];
  const reserves = {
    supplied: {
      assets: [
        { reserveAddress: '0xB', suppliedAmount: { fiatValue: '98' } },
        { reserveAddress: '', suppliedAmount: { fiatValue: '3.5' } },
      ],
    },
  };
  const { result, rerender } = renderHook(() => useEarnOfferDeposit(lending));
  expect(mockReadMarket).toHaveBeenCalledWith('aave:evm--1:0xab', 'usd');
  expect(result.current).toBeUndefined();
  mockReadMarket.mockReturnValue({ reserves });
  rerender();
  expect(result.current).toBe(3.5);
  mockReadMarket.mockReturnValue({ reserves, accountIdentityUnverified: true });
  rerender();
  expect(result.current).toBeUndefined();
  mockReadMarket.mockReturnValue({ reserves, accountDataUnavailable: true });
  rerender();
  expect(result.current).toBeUndefined();
});

it('reads a narrow Desktop protocol offer without a catalog id from the current account only', () => {
  const plain = {
    ...row({ ...entry, symbol: 'ETH', vault: '0xA' }).offers[0],
    catalogOffer: undefined,
  };
  const { result, rerender } = renderHook(() =>
    useEarnOfferDeposit(plain, undefined, 'ETH'),
  );
  expect(result.current).toBe(4.2);
  mockCurrency = 'eur';
  rerender();
  expect(result.current).toBeUndefined();
  mockCurrency = 'usd';
  mockAddress = 'another';
  rerender();
  expect(result.current).toBeUndefined();
  mockAddress = 'owner';
  publish({ failures: { discovery: false, scopes: ['one'] } });
  rerender();
  expect(result.current).toBeUndefined();
});

it('only permits a missing vault on the phone list and never sums a different named vault into a selected one', () => {
  const listOffer = (vault?: string) => ({
    ...row({ ...entry, symbol: 'ETH', vault }).offers[0],
    catalogOffer: undefined,
  });
  const positionAt = (vault?: string) => ({
    ...holding,
    earn: { ...holding.earn, manage: { ...ref, vault } },
  });
  publish({
    scopes: {
      one: {
        ...live,
        positions: { [networkId]: [positionAt(), positionAt('0xB')] },
      },
    },
  });
  const initialProps: { vault?: string } = { vault: '0xA' };
  const { result, rerender } = renderHook(
    ({ vault }: { vault?: string }) =>
      useEarnOfferDeposit(listOffer(vault), undefined, 'ETH'),
    { initialProps },
  );
  expect(result.current).toBe(0);
  rerender({});
  expect(result.current).toBe(8.4);
  publish({
    scopes: { one: { ...live, positions: { [networkId]: [positionAt()] } } },
  });
  rerender({ vault: '0xA' });
  expect(result.current).toBe(4.2);
  const exact = renderHook(() => useEarnOfferDeposit(offer));
  expect(exact.result.current).toBe(0);
});
