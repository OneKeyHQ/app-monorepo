import { getNetworkIdsMap } from '../config/networkIds';

import { ESearchTextUse, canUseSearchText } from './searchInputUtils';
import {
  ETokenSelectorSyntheticRowType,
  buildCrossNetworkSearchListData,
  extractCrossNetworkSearchQuery,
  getTokenNetworkAliasMap,
  isAddressLikeTokenSearchKeywords,
  isTokenContractAddressKeywords,
  isTokenSelectorSyntheticRow,
  tokenizeTokenSearchKeywords,
} from './tokenSelectorCrossNetworkUtils';

import type { ITokenSelectorListRow } from './tokenSelectorCrossNetworkUtils';
import type { IServerNetwork } from '../../types';
import type { IAccountToken } from '../../types/token';

function buildTestToken(params: Partial<IAccountToken>): IAccountToken {
  return {
    $key: params.$key ?? 'token',
    address: params.address ?? '0x0',
    decimals: params.decimals ?? 6,
    isNative: params.isNative ?? false,
    name: params.name ?? 'USD Coin',
    symbol: params.symbol ?? 'USDC',
    ...params,
  };
}

const CURRENT_NETWORK_ID = 'evm--1';

const ethUsdc = buildTestToken({ $key: 'eth-usdc', networkId: 'evm--1' });
const ethUsdt = buildTestToken({
  $key: 'eth-usdt',
  symbol: 'USDT',
  networkId: 'evm--1',
});
const tronUsdt = buildTestToken({
  $key: 'tron-usdt',
  symbol: 'USDT',
  networkId: 'tron--0x2b6653dc',
});
const solUsdc = buildTestToken({ $key: 'sol-usdc', networkId: 'sol--101' });

function rowTypes(rows: ITokenSelectorListRow[]) {
  return rows.map((row) =>
    isTokenSelectorSyntheticRow(row) ? row.syntheticRowType : row.$key,
  );
}

describe('buildCrossNetworkSearchListData', () => {
  test('both sections populated: current header + tokens, then other header + tokens, input order preserved', () => {
    const rows = buildCrossNetworkSearchListData({
      tokens: [tronUsdt, ethUsdc, solUsdc, ethUsdt],
      currentNetworkId: CURRENT_NETWORK_ID,
    });
    expect(rowTypes(rows)).toEqual([
      ETokenSelectorSyntheticRowType.CurrentNetworkHeader,
      'eth-usdc',
      'eth-usdt',
      ETokenSelectorSyntheticRowType.OtherNetworksHeader,
      'tron-usdt',
      'sol-usdc',
    ]);
  });

  test('current section empty: collapsed no-match row instead of current header', () => {
    const rows = buildCrossNetworkSearchListData({
      tokens: [tronUsdt, solUsdc],
      currentNetworkId: CURRENT_NETWORK_ID,
    });
    expect(rowTypes(rows)).toEqual([
      ETokenSelectorSyntheticRowType.CurrentNetworkNoMatch,
      ETokenSelectorSyntheticRowType.OtherNetworksHeader,
      'tron-usdt',
      'sol-usdc',
    ]);
  });

  test('other section empty without error: current section only, no other header', () => {
    const rows = buildCrossNetworkSearchListData({
      tokens: [ethUsdc, ethUsdt],
      currentNetworkId: CURRENT_NETWORK_ID,
    });
    expect(rowTypes(rows)).toEqual([
      ETokenSelectorSyntheticRowType.CurrentNetworkHeader,
      'eth-usdc',
      'eth-usdt',
    ]);
  });

  test('other section empty with search error: inline error row under other header', () => {
    const rows = buildCrossNetworkSearchListData({
      tokens: [ethUsdc],
      currentNetworkId: CURRENT_NETWORK_ID,
      hasSearchError: true,
    });
    expect(rowTypes(rows)).toEqual([
      ETokenSelectorSyntheticRowType.CurrentNetworkHeader,
      'eth-usdc',
      ETokenSelectorSyntheticRowType.OtherNetworksHeader,
      ETokenSelectorSyntheticRowType.OtherNetworksSearchError,
    ]);
  });

  test('both sections empty: returns [] so ListEmptyComponent owns the state, even on error', () => {
    expect(
      buildCrossNetworkSearchListData({
        tokens: [],
        currentNetworkId: CURRENT_NETWORK_ID,
      }),
    ).toEqual([]);
    expect(
      buildCrossNetworkSearchListData({
        tokens: [],
        currentNetworkId: CURRENT_NETWORK_ID,
        hasSearchError: true,
      }),
    ).toEqual([]);
  });

  test('synthetic row keys are stable, distinct, and type-discriminable from tokens', () => {
    const rows = buildCrossNetworkSearchListData({
      tokens: [ethUsdc, tronUsdt],
      currentNetworkId: CURRENT_NETWORK_ID,
    });
    const syntheticRows = rows.filter(isTokenSelectorSyntheticRow);
    expect(syntheticRows).toHaveLength(2);
    expect(new Set(syntheticRows.map((row) => row.$key)).size).toBe(2);
    const rerun = buildCrossNetworkSearchListData({
      tokens: [ethUsdc, tronUsdt],
      currentNetworkId: CURRENT_NETWORK_ID,
    });
    expect(
      rerun.filter(isTokenSelectorSyntheticRow).map((r) => r.$key),
    ).toEqual(syntheticRows.map((r) => r.$key));
    expect(isTokenSelectorSyntheticRow(ethUsdc)).toBe(false);
  });

  test('tokens without networkId fall into the other-networks section (defensive)', () => {
    const noNetworkToken = buildTestToken({ $key: 'no-network' });
    const rows = buildCrossNetworkSearchListData({
      tokens: [ethUsdc, noNetworkToken],
      currentNetworkId: CURRENT_NETWORK_ID,
    });
    expect(rowTypes(rows)).toEqual([
      ETokenSelectorSyntheticRowType.CurrentNetworkHeader,
      'eth-usdc',
      ETokenSelectorSyntheticRowType.OtherNetworksHeader,
      'no-network',
    ]);
  });
});

describe('extractCrossNetworkSearchQuery', () => {
  // Field values mirror packages/shared/src/config/presetNetworks.ts — in
  // particular Base carries symbol 'ETH', which is what makes "eth base"
  // resolvable (see the alias-collision test below).
  const networks = [
    {
      id: 'evm--1',
      name: 'Ethereum',
      symbol: 'ETH',
      code: 'eth',
      shortcode: 'eth',
      shortname: 'ETH',
    },
    {
      id: 'evm--8453',
      name: 'Base',
      symbol: 'ETH',
      code: 'base',
      shortcode: 'base',
      shortname: 'Base',
    },
    {
      id: 'tron--0x2b6653dc',
      name: 'Tron',
      symbol: 'TRX',
      code: 'trx',
      shortcode: 'trx',
      shortname: 'TRX',
    },
    {
      id: 'btc--0',
      name: 'Bitcoin',
      symbol: 'BTC',
      code: 'btc',
      shortcode: 'btc',
      shortname: 'BTC',
    },
    // Multi-word display name whose first word is itself another network.
    {
      id: 'bch--0',
      name: 'Bitcoin Cash',
      symbol: 'BCH',
      code: 'bch',
      shortcode: 'bch',
      shortname: 'BCH',
    },
    {
      id: 'sol--101',
      name: 'Solana',
      symbol: 'SOL',
      code: 'sol',
      shortcode: 'sol',
      shortname: 'SOL',
    },
    {
      id: 'evm--56',
      name: 'BNB Chain',
      symbol: 'BNB',
      code: 'bsc',
      shortcode: 'bsc',
      shortname: 'BSC',
    },
    // Mirrors presetNetworks bifrostDot: code/shortcode contain a hyphen, which
    // the tokenizer splits — phrase matching must normalize both sides.
    {
      id: 'dot--bifrost',
      name: 'Bifrost Polkadot',
      symbol: 'BNC',
      code: 'dot-bifrost',
      shortcode: 'dot-bifrost',
      shortname: 'BNC',
    },
    // Custom networks resolve token details via raw RPC contract calls, so
    // scoping a stripped query to one would turn "no results" into an error.
    {
      id: 'evm--98765',
      name: 'Mycustomnet',
      symbol: 'MCN',
      code: 'mycustomnet',
      shortcode: 'mycustomnet',
      shortname: 'Mycustomnet',
      isCustomNetwork: true,
    },
    {
      id: 'onekeyall--0',
      name: 'All Networks',
      code: 'onekeyall',
      shortcode: 'onekeyall',
      shortname: 'All Networks',
      isAllNetworks: true,
    },
  ] as IServerNetwork[];

  test('strips an exact network keyword and scopes to that network', () => {
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'usdt trx', networks }),
    ).toEqual({ networkId: 'tron--0x2b6653dc', keywords: 'usdt' });
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'sol bonk', networks }),
    ).toEqual({ networkId: 'sol--101', keywords: 'bonk' });
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'usdt tron', networks }),
    ).toEqual({ networkId: 'tron--0x2b6653dc', keywords: 'usdt' });
  });

  test('a word list keeps its network name', () => {
    const keywords = 'legal winner base thank year';
    expect(extractCrossNetworkSearchQuery({ keywords, networks })).toEqual({
      keywords,
    });
  });

  test('a long list of network names is not searched for one', () => {
    const keywords = 'ethereum '.repeat(40_000).trim();
    const startedAt = performance.now();
    expect(extractCrossNetworkSearchQuery({ keywords, networks })).toEqual({
      keywords,
    });
    expect(performance.now() - startedAt).toBeLessThan(1000);
  });

  test('a network name is taken from a 32-byte hex or Cardano 33-byte asset only where a contract has that form', () => {
    const hex = 'ab'.repeat(32);
    const search = (keywords: string) => {
      const query = extractCrossNetworkSearchQuery({
        keywords,
        networks: [
          ...networks,
          { id: 'aptos--1', name: 'Aptos', code: 'apt', shortname: 'Aptos' },
          { id: 'near--0', name: 'Near', code: 'near', shortname: 'Near' },
          {
            id: 'ada--0',
            name: 'Cardano',
            symbol: 'ADA',
            code: 'ada',
            shortcode: 'ada',
            shortname: 'Cardano',
          },
        ] as IServerNetwork[],
      });
      return {
        ...query,
        isSent: canUseSearchText(
          query.keywords,
          ESearchTextUse.Token,
          query.networkId ?? getNetworkIdsMap().onekeyall,
        ),
      };
    };
    expect(search(`aptos 0x${hex}`)).toEqual({
      networkId: 'aptos--1',
      keywords: `0x${hex}`,
      isSent: true,
    });
    expect(search(`${hex} near`)).toEqual({
      networkId: 'near--0',
      keywords: hex,
      isSent: true,
    });
    expect(search(`cardano 00${hex}`)).toEqual({
      networkId: 'ada--0',
      keywords: `00${hex}`,
      isSent: true,
    });
    expect(search(`cardano ED${hex}`)).toEqual({
      networkId: 'ada--0',
      keywords: `ed${hex}`,
      isSent: true,
    });
    expect(search(`ada ${hex}`)).toEqual({
      networkId: 'ada--0',
      keywords: hex,
      isSent: true,
    });
    for (const keywords of [
      `0x${hex}`,
      hex,
      `ethereum 0x${hex}`,
      `ethereum ${hex}`,
      `ethereum 00${hex}`,
      `solana ${hex}`,
      `aptos ${hex}`,
      `aptos ed${hex}`,
      `near 0x${hex}`,
      `aptos key 0x${hex}`,
      `cardano key 00${hex}`,
    ]) {
      expect(search(keywords)).toEqual({ keywords, isSent: false });
    }
  });

  test('completes quickly on long repeated network-name inputs without freezing', () => {
    for (const keywords of [
      'Ethereum '.repeat(10_000),
      'Ethereum 123 '.repeat(5000),
    ]) {
      const startedAt = performance.now();
      expect(extractCrossNetworkSearchQuery({ keywords, networks })).toEqual({
        keywords,
      });
      expect(performance.now() - startedAt).toBeLessThan(500);
    }
  });

  test('single-word queries are never extracted', () => {
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'trx', networks }),
    ).toEqual({ keywords: 'trx' });
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'usdt', networks }),
    ).toEqual({ keywords: 'usdt' });
  });

  test('token/network alias collision resolves to the unambiguous network', () => {
    // "eth" names Ethereum but is also Ethereum's own symbol, so it is the
    // TOKEN term; "base" can only be a network (Base's symbol is ETH).
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'eth base', networks }),
    ).toEqual({ networkId: 'evm--8453', keywords: 'eth' });
    // Same shape with the words reversed.
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'base eth', networks }),
    ).toEqual({ networkId: 'evm--8453', keywords: 'eth' });
    // Two aliases of one network: the non-symbol one wins, the other stays as
    // the token term.
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'tron trx', networks }),
    ).toEqual({ networkId: 'tron--0x2b6653dc', keywords: 'trx' });
  });

  test('no extraction when every network word is also a token symbol', () => {
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'eth sol', networks }),
    ).toEqual({ keywords: 'eth sol' });
  });

  test('multi-word network names match as a contiguous phrase, longest first', () => {
    // "bitcoin" alone names Bitcoin, but the longer "bitcoin cash" wins.
    expect(
      extractCrossNetworkSearchQuery({
        keywords: 'usdt bitcoin cash',
        networks,
      }),
    ).toEqual({ networkId: 'bch--0', keywords: 'usdt' });
    // Phrase in leading position, and the single-word alias still works.
    expect(
      extractCrossNetworkSearchQuery({
        keywords: 'bitcoin cash usdt',
        networks,
      }),
    ).toEqual({ networkId: 'bch--0', keywords: 'usdt' });
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'usdt bch', networks }),
    ).toEqual({ networkId: 'bch--0', keywords: 'usdt' });
  });

  test('no extraction when stripping would leave nothing', () => {
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'trx trx', networks }),
    ).toEqual({ keywords: 'trx trx' });
    // The whole query is one network phrase — no token term remains.
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'bitcoin cash', networks }),
    ).toEqual({ keywords: 'bitcoin cash' });
  });

  test('all-networks pseudo network never matches; partial words never match', () => {
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'usdt onekeyall', networks }),
    ).toEqual({ keywords: 'usdt onekeyall' });
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'usdt tro', networks }),
    ).toEqual({ keywords: 'usdt tro' });
  });

  test('case-insensitive and whitespace-tolerant', () => {
    expect(
      extractCrossNetworkSearchQuery({ keywords: '  USDT   TRX  ', networks }),
    ).toEqual({ networkId: 'tron--0x2b6653dc', keywords: 'usdt' });
  });

  test('separator-joined queries are tokenized before extraction', () => {
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'usdt-trc20', networks }),
    ).toEqual({ networkId: 'tron--0x2b6653dc', keywords: 'usdt' });
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'USDT-Trx', networks }),
    ).toEqual({ networkId: 'tron--0x2b6653dc', keywords: 'usdt' });
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'usdt波场', networks }),
    ).toEqual({ networkId: 'tron--0x2b6653dc', keywords: 'usdt' });
  });

  test('network aliases resolve to their preset network, exact-equality only', () => {
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'usdt trc20', networks }),
    ).toEqual({ networkId: 'tron--0x2b6653dc', keywords: 'usdt' });
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'usdt 波场', networks }),
    ).toEqual({ networkId: 'tron--0x2b6653dc', keywords: 'usdt' });
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'usdt erc20', networks }),
    ).toEqual({ networkId: 'evm--1', keywords: 'usdt' });
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'usdt bep20', networks }),
    ).toEqual({ networkId: 'evm--56', keywords: 'usdt' });
    // Aliases never match on prefix/substring.
    expect(
      extractCrossNetworkSearchQuery({ keywords: 'usdt trc', networks }),
    ).toEqual({ keywords: 'usdt trc' });
  });

  test('hyphenated network fields still match after tokenization', () => {
    // code/shortcode 'dot-bifrost' tokenizes to 'dot bifrost' on both sides.
    expect(
      extractCrossNetworkSearchQuery({
        keywords: 'usdt dot-bifrost',
        networks,
      }),
    ).toEqual({ networkId: 'dot--bifrost', keywords: 'usdt' });
    expect(
      extractCrossNetworkSearchQuery({
        keywords: 'usdt dot bifrost',
        networks,
      }),
    ).toEqual({ networkId: 'dot--bifrost', keywords: 'usdt' });
  });

  test('custom networks are never extraction candidates', () => {
    expect(
      extractCrossNetworkSearchQuery({
        keywords: 'usdt mycustomnet',
        networks,
      }),
    ).toEqual({ keywords: 'usdt mycustomnet' });
  });
});

describe('tokenizeTokenSearchKeywords', () => {
  test('splits on hyphen, underscore, slash, and plus', () => {
    expect(tokenizeTokenSearchKeywords('USDT-Trc20')).toEqual([
      'usdt',
      'trc20',
    ]);
    expect(tokenizeTokenSearchKeywords('usdt_trc20')).toEqual([
      'usdt',
      'trc20',
    ]);
    expect(tokenizeTokenSearchKeywords('usdt/trc20')).toEqual([
      'usdt',
      'trc20',
    ]);
    expect(tokenizeTokenSearchKeywords('usdt+trc20')).toEqual([
      'usdt',
      'trc20',
    ]);
  });

  test('splits on the boundary between ASCII and CJK runs', () => {
    expect(tokenizeTokenSearchKeywords('usdt波场')).toEqual(['usdt', '波场']);
    expect(tokenizeTokenSearchKeywords('波场usdt')).toEqual(['波场', 'usdt']);
    expect(tokenizeTokenSearchKeywords('波场')).toEqual(['波场']);
  });

  test('collapses runs of whitespace and mixed separators', () => {
    expect(tokenizeTokenSearchKeywords('  USDT   Trc20 ')).toEqual([
      'usdt',
      'trc20',
    ]);
    expect(tokenizeTokenSearchKeywords('usdt - trc20')).toEqual([
      'usdt',
      'trc20',
    ]);
    expect(tokenizeTokenSearchKeywords('')).toEqual([]);
    expect(tokenizeTokenSearchKeywords('  ')).toEqual([]);
  });

  test('separator-free strings stay one verbatim lowercased token', () => {
    expect(
      tokenizeTokenSearchKeywords('0xdAC17F958D2ee523a2206206994597C13D831ec7'),
    ).toEqual(['0xdac17f958d2ee523a2206206994597c13d831ec7']);
    // Dots and colons are not separators — they stay inside the token.
    expect(tokenizeTokenSearchKeywords('0x1::aptos_coin::AptosCoin')).toEqual([
      '0x1::aptos',
      'coin::aptoscoin',
    ]);
    expect(tokenizeTokenSearchKeywords('usdt.tether-token.near')).toEqual([
      'usdt.tether',
      'token.near',
    ]);
  });
});

describe('getTokenNetworkAliasMap', () => {
  test('first-batch aliases are keyed by preset network ids', () => {
    const map = getTokenNetworkAliasMap();
    const networkIds = getNetworkIdsMap();
    expect(map[networkIds.trx]).toEqual(['trc20', '波场', '波場']);
    expect(map[networkIds.eth]).toEqual(['erc20']);
    expect(map[networkIds.bsc]).toEqual(['bep20']);
  });
});

describe('isAddressLikeTokenSearchKeywords', () => {
  it('detects pasted contract addresses', () => {
    expect(
      isAddressLikeTokenSearchKeywords(
        '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
      ),
    ).toBe(true);
    expect(
      isAddressLikeTokenSearchKeywords(
        ' EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v ',
      ),
    ).toBe(true);
  });

  it('ignores names, symbols and multi-word queries', () => {
    expect(isAddressLikeTokenSearchKeywords(undefined)).toBe(false);
    expect(isAddressLikeTokenSearchKeywords('USDC')).toBe(false);
    expect(isAddressLikeTokenSearchKeywords('usd coin on arbitrum one')).toBe(
      false,
    );
  });
});

describe('isTokenContractAddressKeywords', () => {
  it('detects contract addresses of supported chains', () => {
    [
      '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', // EVM
      ' 0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1 ',
      '0x2::sui::SUI', // Sui coin type
      '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
      'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // Solana
      'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', // Tron
      // Digit-free base58 that still decodes to a 32-byte Solana key.
      'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstu',
      'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs', // TON
      '17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1', // NEAR implicit
      'usdt.tether-token.near', // NEAR named
      'a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48.factory.bridge.near',
    ].forEach((address) => {
      expect(isTokenContractAddressKeywords(address)).toBe(true);
    });
  });

  it('keeps long single-word token names and symbols out', () => {
    [
      undefined,
      'USDC',
      'WrappedStakedEthereumToken',
      'SuperLongMemeTokenNameForTesting',
      '0x123',
      'usd coin on arbitrum one',
    ].forEach((keywords) => {
      expect(isTokenContractAddressKeywords(keywords)).toBe(false);
    });
  });
});
