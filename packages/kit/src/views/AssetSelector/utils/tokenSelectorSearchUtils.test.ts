import {
  ESearchTextUse,
  canUseSearchText,
} from '@onekeyhq/shared/src/utils/searchInputUtils';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import {
  resolveSearchTokenListForKeywords,
  resolveTokenSelectorSearchRequest,
  shouldApplySearchResponse,
} from './tokenSelectorSearchUtils';

/*
yarn jest packages/kit/src/views/AssetSelector/utils/tokenSelectorSearchUtils.test.ts
*/

function buildToken($key: string): IAccountToken {
  return {
    $key,
    address: '0x0',
    decimals: 6,
    isNative: false,
    name: 'Tether USD',
    symbol: 'USDT',
    networkId: 'evm--1',
  };
}

describe('resolveSearchTokenListForKeywords', () => {
  const usdtList = {
    tokens: [buildToken('evm--1_0x0')],
    searchKey: 'usdt',
    filterContext: 'all-token',
  };

  test('keeps the list that already belongs to the keywords and filter context', () => {
    expect(
      resolveSearchTokenListForKeywords({
        prev: usdtList,
        keywords: 'usdt',
        filterContext: 'all-token',
      }),
    ).toBe(usdtList);
  });

  test('clears the list when the keywords changed', () => {
    expect(
      resolveSearchTokenListForKeywords({
        prev: usdtList,
        keywords: 'sol',
        filterContext: 'all-token',
      }),
    ).toEqual({ tokens: [], searchKey: '', filterContext: 'all-token' });
  });

  test('clears the list when the filter context changed', () => {
    expect(
      resolveSearchTokenListForKeywords({
        prev: usdtList,
        keywords: 'usdt',
        filterContext: 'dapp-token',
      }),
    ).toEqual({ tokens: [], searchKey: '', filterContext: 'dapp-token' });
  });
});

describe('shouldApplySearchResponse', () => {
  const requestContext = 'acc__net__all-token__all-cross__usd';

  test('applies when the request is the latest and the input still reads its keywords', () => {
    expect(
      shouldApplySearchResponse({
        requestContext,
        latestRequestContext: requestContext,
        keywords: 'usd',
        liveSearchKey: 'usd',
      }),
    ).toBe(true);
  });

  test('drops a response superseded by a newer request', () => {
    expect(
      shouldApplySearchResponse({
        requestContext,
        latestRequestContext: 'acc__net__all-token__all-cross__sol',
        keywords: 'usd',
        liveSearchKey: 'usd',
      }),
    ).toBe(false);
  });

  test('drops a response whose keywords the input no longer reads (OK-61484)', () => {
    // The "usd" request was the latest one fired, but the user has already
    // typed "sol" and the next request is still waiting on the debounce.
    expect(
      shouldApplySearchResponse({
        requestContext,
        latestRequestContext: requestContext,
        keywords: 'usd',
        liveSearchKey: 'sol',
      }),
    ).toBe(false);
  });
});

describe('resolveTokenSelectorSearchRequest', () => {
  const ALL_NETWORKS_ID = 'onekeyall--0';
  const HEX_32 = 'ab'.repeat(32);

  it('blocks bare and 0x 32-byte hex under All Networks and widened ETH/BTC/SOL scopes', () => {
    for (const [networkId, crossNetworkSearchEnabled] of [
      [ALL_NETWORKS_ID, false],
      ['evm--1', true],
      ['btc--0', true],
      ['sol--101', true],
    ] as const) {
      for (const keywords of [`0x${HEX_32}`, HEX_32]) {
        const resolved = resolveTokenSelectorSearchRequest({
          keywords,
          networkId,
          crossNetworkSearchEnabled,
          allNetworksId: ALL_NETWORKS_ID,
        });
        expect(resolved.networkId).toBe(ALL_NETWORKS_ID);
        expect(
          canUseSearchText(
            resolved.keywords,
            ESearchTextUse.Token,
            resolved.networkId,
          ),
        ).toBe(false);
      }
    }
  });

  it.each([
    ['aptos--1', `0x${HEX_32}`],
    ['starknet--mainnet', `0x${HEX_32}`],
    ['nervos--mainnet', `0x${HEX_32}`],
    ['near--0', HEX_32],
    ['ada--0', HEX_32],
    ['ada--0', `00${HEX_32}`],
    ['ada--0', `ed${HEX_32}`],
  ])(
    'keeps single-chain scope on %s for network-specific contract %s even when cross-network search is enabled',
    (networkId, keywords) => {
      const resolved = resolveTokenSelectorSearchRequest({
        keywords,
        networkId,
        crossNetworkSearchEnabled: true,
        allNetworksId: ALL_NETWORKS_ID,
      });
      expect(resolved).toEqual({ networkId, keywords });
      expect(
        canUseSearchText(
          resolved.keywords,
          ESearchTextUse.Token,
          resolved.networkId,
        ),
      ).toBe(true);
    },
  );

  it('preserves explicit <network name> <contract> queries extracted by crossNetworkQuery', () => {
    const resolved = resolveTokenSelectorSearchRequest({
      keywords: `cardano 00${HEX_32}`,
      networkId: 'evm--1',
      crossNetworkSearchEnabled: true,
      crossNetworkQuery: { networkId: 'ada--0', keywords: `00${HEX_32}` },
      allNetworksId: ALL_NETWORKS_ID,
    });
    expect(resolved).toEqual({
      networkId: 'ada--0',
      keywords: `00${HEX_32}`,
    });
    expect(
      canUseSearchText(
        resolved.keywords,
        ESearchTextUse.Token,
        resolved.networkId,
      ),
    ).toBe(true);
  });

  it('still widens ordinary keywords and 20-byte EVM contracts across networks', () => {
    for (const keywords of [
      'usdc',
      '0xDeadDeAddeAddEAddeadDEaDDEAdDeaDDeAD0000',
    ]) {
      const resolved = resolveTokenSelectorSearchRequest({
        keywords,
        networkId: 'evm--1',
        crossNetworkSearchEnabled: true,
        allNetworksId: ALL_NETWORKS_ID,
      });
      expect(resolved).toEqual({ networkId: ALL_NETWORKS_ID, keywords });
      expect(
        canUseSearchText(
          resolved.keywords,
          ESearchTextUse.Token,
          resolved.networkId,
        ),
      ).toBe(true);
    }
  });
});
