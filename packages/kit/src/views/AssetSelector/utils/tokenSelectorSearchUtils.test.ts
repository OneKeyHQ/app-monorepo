import { isWalletSecretTokenSearchInput } from '@onekeyhq/kit-bg/src/utils/walletSecretSearchUtils';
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
  // secp256k1 private key 1: the shape of a raw key and of an Aptos address.
  const hexAddress = `0x${'0'.repeat(63)}1`;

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

  // The background sends a 32-byte hex keyword only as a token address of the
  // one network the search is scoped to.
  test('keeps a 32-byte hex token address on its own network', () => {
    const search = (networkId: string) =>
      buildTokenSelectorSearchParams({
        keywords: hexAddress,
        networkId,
        crossNetworkSearchEnabled: true,
        crossNetworkQuery: undefined,
      });
    expect(search('aptos--1').networkId).toBe('aptos--1');
    expect(search('evm--1').networkId).toBe(allNetworksId);
    expect(isWalletSecretTokenSearchInput(search('aptos--1'))).toBe(false);
    expect(isWalletSecretTokenSearchInput(search('evm--1'))).toBe(true);
  });

  // A synthetic valid phrase: the BIP39 reference phrase with one word
  // replaced by a network name, and the checksum word that goes with it.
  test('hands over the typed text when a network name is stripped from a recovery phrase', () => {
    const phrase =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon base abuse';
    const base = {
      id: 'evm--8453',
      name: 'Base',
      code: 'base',
      shortcode: 'base',
      shortname: 'Base',
    } as IServerNetwork;
    const crossNetworkQuery = extractCrossNetworkSearchQuery({
      keywords: phrase,
      networks: [base],
    });
    // What the selector would send: 11 of the 12 words, scoped to the network
    // the twelfth one names.
    expect(crossNetworkQuery).toEqual({
      networkId: base.id,
      keywords: phrase.replace(' base', ''),
    });

    const params = buildTokenSelectorSearchParams({
      keywords: phrase,
      networkId: 'evm--1',
      crossNetworkSearchEnabled: true,
      crossNetworkQuery,
    });

    expect(params).toEqual({ ...crossNetworkQuery, typedKeywords: phrase });
    expect(
      isWalletSecretTokenSearchInput({
        networkId: params.networkId,
        keywords: params.keywords,
      }),
    ).toBe(false);
    expect(isWalletSecretTokenSearchInput(params)).toBe(true);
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
