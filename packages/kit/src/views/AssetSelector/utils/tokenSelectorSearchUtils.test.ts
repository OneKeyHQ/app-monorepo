import { isWalletSecretSearchInput } from '@onekeyhq/kit-bg/src/utils/walletSecretSearchUtils';
import { extractCrossNetworkSearchQuery } from '@onekeyhq/shared/src/utils/tokenSelectorCrossNetworkUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import {
  buildTokenSelectorSearchParams,
  resolveSearchTokenListForKeywords,
  shouldApplySearchResponse,
} from './tokenSelectorSearchUtils';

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

describe('buildTokenSelectorSearchParams', () => {
  const allNetworksId = 'onekeyall--0';

  test('widens a single-network cross search to all networks', () => {
    expect(
      buildTokenSelectorSearchParams({
        keywords: 'usdt',
        networkId: 'evm--1',
        crossNetworkSearchEnabled: true,
        crossNetworkQuery: undefined,
      }),
    ).toEqual({
      networkId: allNetworksId,
      keywords: 'usdt',
      typedKeywords: 'usdt',
    });
  });

  test('keeps the selected network without cross search', () => {
    expect(
      buildTokenSelectorSearchParams({
        keywords: 'usdt',
        networkId: 'evm--1',
        crossNetworkSearchEnabled: false,
        crossNetworkQuery: undefined,
      }).networkId,
    ).toBe('evm--1');
  });

  // The BIP39 reference phrase, with a mock network named after its last word
  // so that one word of a valid phrase reads as a network name.
  test('hands over the typed text when a network name is stripped from a recovery phrase', () => {
    const phrase =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const network = {
      id: 'evm--8453',
      name: 'About',
      code: 'about',
      shortcode: 'about',
      shortname: 'About',
    } as IServerNetwork;
    const crossNetworkQuery = extractCrossNetworkSearchQuery({
      keywords: phrase,
      networks: [network],
    });
    // What the selector would send: 11 of the 12 words, scoped to the network
    // the twelfth one names.
    expect(crossNetworkQuery).toEqual({
      networkId: network.id,
      keywords: phrase.replace(' about', ''),
    });

    const params = buildTokenSelectorSearchParams({
      keywords: phrase,
      networkId: 'evm--1',
      crossNetworkSearchEnabled: true,
      crossNetworkQuery,
    });

    expect(params).toEqual({ ...crossNetworkQuery, typedKeywords: phrase });
    // The background check passes the 11 words and catches the typed text.
    expect(isWalletSecretSearchInput(params.keywords)).toBe(false);
    expect(isWalletSecretSearchInput(params.typedKeywords)).toBe(true);
  });

  test('scopes an ordinary query to the network it names', () => {
    expect(
      buildTokenSelectorSearchParams({
        keywords: 'usdt base',
        networkId: 'evm--1',
        crossNetworkSearchEnabled: true,
        crossNetworkQuery: { networkId: 'evm--8453', keywords: 'usdt' },
      }),
    ).toEqual({
      networkId: 'evm--8453',
      keywords: 'usdt',
      typedKeywords: 'usdt base',
    });
  });
});
