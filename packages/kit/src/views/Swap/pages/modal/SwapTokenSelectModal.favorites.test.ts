import { getMarketWatchlistKey } from '@onekeyhq/shared/src/utils/marketWatchlistIdentity';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';
import type {
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { stripSwapTokenAccountFields } from '../../utils/swapBalanceOwnerUtils';

import {
  buildSwapFavoriteAssetListing,
  buildSwapFavoriteListItems,
  buildSwapFavoriteStockListing,
  buildSwapFavoriteSuggestionItem,
  buildSwapFavoriteTokenListing,
  buildSwapFavoriteWatchlistItem,
  filterSwapFavoriteEntries,
  findSwapFavoriteRowFavorite,
  findSwapFavoriteToken,
  findSwapTokenFavorite,
  findSwapTokenFavorites,
  findSwapTokenListingFavorites,
  getSwapFavoriteRowImageUris,
  getSwapFavoriteSuggestions,
  getSwapWatchlistFavorites,
  resolveSwapFavoriteEntries,
  resolveSwapFavoriteWatchlistItem,
  withSwapSavedFromListings,
} from './SwapTokenSelectModal.favorites';

import type {
  ISwapFavoriteEntry,
  ISwapFavoriteListing,
} from './SwapTokenSelectModal.favorites';

const USDC_ADDRESS = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const SOL_USDC_ADDRESS = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const networks = [
  { networkId: 'onekeyall--0', isAllNetworks: true },
  { networkId: 'evm--1', name: 'Ethereum', logoURI: 'eth-network.png' },
  { networkId: 'evm--56', name: 'BNB Chain', logoURI: 'bsc-network.png' },
  { networkId: 'sol--101', name: 'Solana', logoURI: 'sol-network.png' },
] as ISwapNetwork[];

function swapToken(token: Partial<ISwapToken>): ISwapToken {
  return {
    networkId: 'evm--1',
    contractAddress: '',
    symbol: 'TOKEN',
    name: 'Token',
    decimals: 18,
    ...token,
  } as ISwapToken;
}

const eth = swapToken({ symbol: 'ETH', name: 'Ethereum', isNative: true });
const usdc = swapToken({
  contractAddress: USDC_ADDRESS.toLowerCase(),
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
  price: '1',
});
const solUsdc = swapToken({
  networkId: 'sol--101',
  contractAddress: SOL_USDC_ADDRESS,
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
  price: '1',
});

function detailsOf(...tokens: (ISwapToken | [string, null])[]) {
  return new Map<string, ISwapToken | null>(
    tokens.map((token) =>
      Array.isArray(token)
        ? token
        : [getMarketWatchlistKey(buildSwapFavoriteWatchlistItem(token)), token],
    ),
  );
}

function symbolsOf(tokens: ISwapToken[]) {
  return tokens.map((token) => `${token.networkId}:${token.symbol}`);
}

// One line per row: a token, or a group with its tokens.
function rowsOf(entries: ISwapFavoriteEntry[]) {
  return entries.map((entry) =>
    entry.kind === 'token'
      ? `${entry.token.networkId}:${entry.token.symbol}`
      : `${entry.symbol}[${symbolsOf(
          entry.members.map((member) => member.token),
        ).join(', ')}]`,
  );
}

function resolveRows(
  params: Omit<Parameters<typeof resolveSwapFavoriteEntries>[0], 'listings'> & {
    listings?: ReadonlyMap<string, ISwapFavoriteListing | null>;
  },
) {
  const resolved = resolveSwapFavoriteEntries({
    listings: new Map(),
    ...params,
  });
  return {
    ...resolved,
    rows: rowsOf(resolved.entries),
    tokens: resolved.entries.flatMap((entry) =>
      entry.kind === 'token'
        ? [entry.token]
        : entry.members.map((member) => member.token),
    ),
  };
}

const GOOGL_ONDO_ADDRESS = '0x00000000000000000000000000000000000000a1';
const GOOGL_B_STOCK_ADDRESS = '0x00000000000000000000000000000000000000b2';
const GOOGL_X_STOCK_ADDRESS = 'XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN';
const googlOnEth = swapToken({
  contractAddress: GOOGL_ONDO_ADDRESS,
  symbol: 'GOOGLon',
  name: 'Alphabet (Ondo)',
});
const googlOnBsc = swapToken({
  networkId: 'evm--56',
  contractAddress: GOOGL_ONDO_ADDRESS,
  symbol: 'GOOGLon',
  name: 'Alphabet (Ondo)',
});
const googlX = swapToken({
  networkId: 'sol--101',
  contractAddress: GOOGL_X_STOCK_ADDRESS,
  symbol: 'GOOGLx',
  name: 'Alphabet xStock',
});
const googlB = swapToken({
  networkId: 'evm--56',
  contractAddress: GOOGL_B_STOCK_ADDRESS,
  symbol: 'GOOGLB',
  name: 'Alphabet bStock',
});
const googlFavorite: IMarketWatchListItemV2 = {
  chainId: '',
  contractAddress: '',
  stockId: 'GOOGL',
};
const googlListing = buildSwapFavoriteStockListing({
  stock: { symbol: 'GOOGL', name: 'Alphabet', logoUrl: 'googl.png' },
  variants: [
    {
      networkId: 'evm--56',
      contractAddress: GOOGL_ONDO_ADDRESS,
      issuer: 'ondo',
    },
    {
      networkId: 'evm--1',
      contractAddress: GOOGL_ONDO_ADDRESS,
      issuer: 'ondo',
    },
    {
      networkId: 'sol--101',
      contractAddress: GOOGL_X_STOCK_ADDRESS,
      issuer: 'xstock',
    },
    {
      networkId: 'evm--56',
      contractAddress: GOOGL_B_STOCK_ADDRESS,
      issuer: 'bstock',
    },
  ],
});
const ethFavorite: IMarketWatchListItemV2 = {
  chainId: '',
  contractAddress: '',
  assetId: 'eth',
};
const ethMainnetVariant = {
  variantId: 'eth-ethereum',
  networkId: 'evm--1',
  tokenAddress: '',
  networkName: 'Ethereum',
  networkSymbol: 'ETH',
  networkLogoUrl: '',
  isNative: true,
  isDefault: true,
};
const ethBaseVariant = {
  ...ethMainnetVariant,
  variantId: 'eth-base',
  networkId: 'evm--8453',
  isDefault: false,
};
const ethAsset = {
  assetId: 'eth',
  symbol: 'ETH',
  name: 'Ethereum',
  logoUrl: '',
};
const baseEth = swapToken({
  networkId: 'evm--8453',
  symbol: 'ETH',
  name: 'Ethereum',
  isNative: true,
});
const ethListing = buildSwapFavoriteAssetListing({
  asset: ethAsset,
  selectedVariant: ethMainnetVariant,
  variants: [ethMainnetVariant],
});

describe('Swap token selector favorites', () => {
  describe('shared watchlist identity', () => {
    it('reads token, asset and stock favorites of Market in their order', () => {
      const watchList: IMarketWatchListItemV2[] = [
        { chainId: 'sol--101', contractAddress: SOL_USDC_ADDRESS },
        { chainId: '', contractAddress: '', assetId: 'bitcoin' },
        { chainId: '', contractAddress: '', stockId: 'AAPL' },
        { chainId: '', contractAddress: '', perpsCoin: 'BTC' },
        { chainId: 'evm--1', contractAddress: '', isNative: true },
      ];

      // Perps have no Swap token.
      expect(getSwapWatchlistFavorites(watchList)).toEqual([
        watchList[0],
        watchList[1],
        watchList[2],
        watchList[4],
      ]);
    });

    it('writes the item Market writes, so the same token lights Market star', () => {
      const item = buildSwapFavoriteWatchlistItem(
        swapToken({ contractAddress: USDC_ADDRESS }),
      );

      expect(item).toEqual({
        chainId: 'evm--1',
        contractAddress: USDC_ADDRESS,
        isNative: false,
      });
      // Market's star compares watchlist keys.
      expect(getMarketWatchlistKey(item)).toBe(
        getMarketWatchlistKey({
          chainId: 'evm--1',
          contractAddress: USDC_ADDRESS.toLowerCase(),
        }),
      );
      expect(buildSwapFavoriteWatchlistItem(eth)).toEqual({
        chainId: 'evm--1',
        contractAddress: '',
        isNative: true,
      });
    });

    it('reads a favorite made in Market as favorited in Swap', () => {
      const favorites: IMarketWatchListItemV2[] = [
        { chainId: 'evm--1', contractAddress: USDC_ADDRESS },
      ];

      expect(findSwapTokenFavorite(favorites, usdc)).toBe(favorites[0]);
      expect(
        findSwapTokenFavorite(
          favorites,
          swapToken({ networkId: 'evm--56', contractAddress: USDC_ADDRESS }),
        ),
      ).toBeUndefined();
      expect(findSwapTokenFavorite(favorites, eth)).toBeUndefined();
    });

    it('keeps Solana addresses case sensitive', () => {
      const favorites: IMarketWatchListItemV2[] = [
        { chainId: 'sol--101', contractAddress: SOL_USDC_ADDRESS },
      ];

      expect(findSwapTokenFavorite(favorites, solUsdc)).toBe(favorites[0]);
      expect(
        findSwapTokenFavorite(
          favorites,
          swapToken({
            networkId: 'sol--101',
            contractAddress: SOL_USDC_ADDRESS.toLowerCase(),
          }),
        ),
      ).toBeUndefined();
    });

    it.each([
      ['an empty address', { contractAddress: '', isNative: true }],
      [
        'the 0xeee… alias',
        {
          contractAddress: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
          isNative: true,
        },
      ],
      ['a legacy item without the native flag', { contractAddress: '' }],
    ])(
      'matches a native favorite Market saved with %s',
      (_name, savedIdentity) => {
        const favorites: IMarketWatchListItemV2[] = [
          { chainId: 'evm--1', ...savedIdentity },
        ];

        expect(findSwapTokenFavorite(favorites, eth)).toBe(favorites[0]);
        expect(findSwapFavoriteToken([usdc, eth], favorites[0])).toBe(eth);
        // The wrapped token on the same network is another favorite.
        expect(findSwapTokenFavorite(favorites, usdc)).toBeUndefined();
      },
    );

    it('never reads asset, stock or perps favorites as a token favorite', () => {
      const favorites: IMarketWatchListItemV2[] = [
        { chainId: 'evm--1', contractAddress: '', assetId: 'ethereum' },
        { chainId: 'evm--1', contractAddress: USDC_ADDRESS, stockId: 'USDC' },
      ];

      expect(findSwapTokenFavorite(favorites, eth)).toBeUndefined();
      expect(findSwapTokenFavorite(favorites, usdc)).toBeUndefined();
    });
  });

  describe('favorites rows', () => {
    it('lists favorites on offered networks in watchlist order', () => {
      const favorites: IMarketWatchListItemV2[] = [
        { chainId: 'sol--101', contractAddress: SOL_USDC_ADDRESS },
        // Arbitrum is not offered for this direction.
        { chainId: 'evm--42161', contractAddress: '0xarb' },
        { chainId: 'evm--1', contractAddress: '', isNative: true },
        { chainId: 'evm--1', contractAddress: USDC_ADDRESS },
      ];

      const { tokens, pendingLookups } = resolveRows({
        favorites,
        networks,
        walletTokens: [],
        tokenDetails: detailsOf(usdc, eth, solUsdc),
      });

      expect(symbolsOf(tokens)).toEqual([
        'sol--101:USDC',
        'evm--1:ETH',
        'evm--1:USDC',
      ]);
      expect(pendingLookups).toEqual([]);
    });

    it('shows the balances of the account the selector is using', () => {
      const favorites: IMarketWatchListItemV2[] = [
        { chainId: 'evm--1', contractAddress: USDC_ADDRESS },
        { chainId: 'evm--1', contractAddress: '', isNative: true },
      ];
      const tokenDetails = detailsOf(usdc);
      const firstAccount = resolveRows({
        favorites,
        networks,
        walletTokens: [
          { ...usdc, balanceParsed: '25', fiatValue: '25', price: '1' },
          { ...eth, balanceParsed: '2', fiatValue: '6000', price: '3000' },
        ],
        tokenDetails,
      });

      expect(
        firstAccount.tokens.map((token) => [
          token.symbol,
          token.balanceParsed,
          token.fiatValue,
        ]),
      ).toEqual([
        ['USDC', '25', '25'],
        ['ETH', '2', '6000'],
      ]);
      // ETH comes complete from the wallet list, so it needs no lookup.
      expect(firstAccount.pendingLookups).toEqual([]);

      // After an account switch the holdings are the new account's.
      const secondAccount = resolveRows({
        favorites,
        networks,
        walletTokens: [],
        tokenDetails,
      });

      expect(
        secondAccount.tokens.map((token) => [
          token.symbol,
          token.balanceParsed,
          token.fiatValue,
        ]),
      ).toEqual([['USDC', undefined, undefined]]);
      expect(secondAccount.pendingLookups).toEqual([favorites[1]]);
    });

    it('never builds a row from the watchlist item alone', () => {
      const favorites: IMarketWatchListItemV2[] = [
        { chainId: 'evm--1', contractAddress: USDC_ADDRESS },
        { chainId: 'evm--56', contractAddress: '0xunknown' },
      ];

      const { tokens, pendingLookups } = resolveRows({
        favorites,
        networks,
        tokenDetails: new Map(),
      });

      expect(tokens).toEqual([]);
      expect(pendingLookups).toEqual(favorites);
    });

    it('leaves out a favorite Swap cannot resolve', () => {
      const favorites: IMarketWatchListItemV2[] = [
        { chainId: 'evm--56', contractAddress: '0xunknown' },
        { chainId: 'evm--1', contractAddress: USDC_ADDRESS },
      ];

      const { tokens, pendingLookups } = resolveRows({
        favorites,
        networks,
        tokenDetails: detailsOf(usdc, ['evm--56:0xunknown', null]),
      });

      expect(symbolsOf(tokens)).toEqual(['evm--1:USDC']);
      expect(pendingLookups).toEqual([]);
    });

    it('bounds the lookups and still lists what the wallet already holds', () => {
      const favorites: IMarketWatchListItemV2[] = [
        { chainId: 'evm--56', contractAddress: '0x01' },
        { chainId: 'evm--56', contractAddress: '0x02' },
        { chainId: 'evm--56', contractAddress: '0x03' },
        { chainId: 'evm--1', contractAddress: USDC_ADDRESS },
      ];
      const walletTokens = [{ ...usdc, balanceParsed: '25' }];

      expect(
        resolveRows({
          favorites,
          networks,
          walletTokens,
          tokenDetails: new Map(),
          lookupLimit: 2,
        }).pendingLookups,
      ).toEqual([favorites[0], favorites[1]]);

      // The third favorite is past the limit: it is never looked up and
      // does not keep the held token waiting.
      const settled = resolveRows({
        favorites,
        networks,
        walletTokens,
        tokenDetails: detailsOf(['evm--56:0x01', null], ['evm--56:0x02', null]),
        lookupLimit: 2,
      });

      expect(settled.pendingLookups).toEqual([]);
      expect(symbolsOf(settled.tokens)).toEqual(['evm--1:USDC']);
    });

    it('asks before the view is opened only what its first rows need', () => {
      const favorites: IMarketWatchListItemV2[] = [
        googlFavorite,
        { chainId: 'evm--56', contractAddress: '0x01' },
        { chainId: 'evm--56', contractAddress: '0x02' },
        ethFavorite,
      ];
      const first = resolveRows({
        favorites,
        networks,
        tokenDetails: new Map(),
        prefetchRows: 2,
      });

      expect(first.pendingListings).toEqual([googlFavorite, ethFavorite]);
      expect(first.prefetchListings).toEqual([googlFavorite]);
      expect(first.pendingLookups).toEqual([favorites[1], favorites[2]]);
      expect(first.prefetchLookups).toEqual([favorites[1]]);

      // Favorites Swap cannot list do not make the prefetch reach further.
      const settled = resolveRows({
        favorites,
        networks,
        listings: new Map([['stock:GOOGL', null]]),
        tokenDetails: detailsOf(['evm--56:0x01', null]),
        prefetchRows: 2,
      });

      expect(settled.entries).toEqual([]);
      expect(settled.prefetchListings).toEqual([]);
      expect(settled.prefetchLookups).toEqual([]);
      expect(settled.pendingLookups).toEqual([favorites[2]]);
    });

    it('only grows the list at its end while lookups finish', () => {
      const favorites: IMarketWatchListItemV2[] = [
        { chainId: 'evm--1', contractAddress: '', isNative: true },
        { chainId: 'sol--101', contractAddress: SOL_USDC_ADDRESS },
        { chainId: 'evm--1', contractAddress: USDC_ADDRESS },
      ];
      const walletTokens = [
        { ...eth, balanceParsed: '2' },
        { ...usdc, balanceParsed: '25' },
      ];

      const loading = resolveRows({
        favorites,
        networks,
        walletTokens,
        tokenDetails: new Map(),
      });

      // USDC is held, but showing it now would move it down once the
      // Solana row above it arrives.
      expect(symbolsOf(loading.tokens)).toEqual(['evm--1:ETH']);
      expect(loading.pendingLookups).toEqual([favorites[1]]);

      const loaded = resolveRows({
        favorites,
        networks,
        walletTokens,
        tokenDetails: detailsOf(solUsdc),
      });

      expect(symbolsOf(loaded.tokens)).toEqual([
        'evm--1:ETH',
        'sol--101:USDC',
        'evm--1:USDC',
      ]);
    });

    it('lists one row when Market saved two aliases of a native token', () => {
      const { tokens } = resolveRows({
        favorites: [
          { chainId: 'evm--1', contractAddress: '', isNative: true },
          {
            chainId: 'evm--1',
            contractAddress: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
            isNative: true,
          },
        ],
        networks,
        walletTokens: [{ ...eth, balanceParsed: '2' }],
        tokenDetails: new Map(),
      });

      expect(symbolsOf(tokens)).toEqual(['evm--1:ETH']);
    });

    it('finds both aliases, for one press of the star to remove', () => {
      const favorites: IMarketWatchListItemV2[] = [
        { chainId: 'evm--1', contractAddress: '', isNative: true },
        { chainId: 'evm--1', contractAddress: USDC_ADDRESS },
        {
          chainId: 'evm--1',
          contractAddress: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
          isNative: true,
        },
      ];

      expect(findSwapTokenFavorites(favorites, eth)).toEqual([
        favorites[0],
        favorites[2],
      ]);
      expect(findSwapTokenFavorites(favorites, usdc)).toEqual([favorites[1]]);
      expect(findSwapTokenFavorites(favorites, solUsdc)).toEqual([]);
    });

    it('uses the network logo the selector shows for that network', () => {
      const { tokens } = resolveRows({
        favorites: [{ chainId: 'evm--1', contractAddress: USDC_ADDRESS }],
        networks,
        tokenDetails: detailsOf(usdc),
      });

      expect(tokens[0].networkLogoURI).toBe('eth-network.png');
    });

    it('keeps a remembered token free of the account it was seen with', () => {
      expect(
        stripSwapTokenAccountFields({
          ...usdc,
          balanceParsed: '25',
          fiatValue: '25',
          accountAddress: '0xaccount',
          reservationValue: '0.1',
        }),
      ).toEqual(usdc);
    });
  });

  describe('favorites on networks that are not offered', () => {
    const twapNetworks = [
      { networkId: 'onekeyall--0', isAllNetworks: true },
      { networkId: 'evm--1', name: 'Ethereum' },
      { networkId: 'evm--42161', name: 'Arbitrum' },
      { networkId: 'evm--8453', name: 'Base' },
    ] as ISwapNetwork[];
    const solUsdcFavorite = {
      chainId: 'sol--101',
      contractAddress: SOL_USDC_ADDRESS,
    };

    const usdcFavorite = { chainId: 'evm--1', contractAddress: USDC_ADDRESS };

    it('finds all of them elsewhere without a request', () => {
      const { rows, pendingLookups, otherNetworks } = resolveRows({
        favorites: [
          solUsdcFavorite,
          { chainId: 'evm--137', contractAddress: '0xwmatic' },
        ],
        networks: twapNetworks,
        tokenDetails: new Map(),
      });

      expect(rows).toEqual([]);
      expect(pendingLookups).toEqual([]);
      expect(otherNetworks).toBe('all');
    });

    it('finds some of them elsewhere when others can be listed', () => {
      const { rows, otherNetworks } = resolveRows({
        favorites: [solUsdcFavorite, usdcFavorite],
        networks: twapNetworks,
        tokenDetails: detailsOf(usdc),
      });

      expect(rows).toEqual(['evm--1:USDC']);
      expect(otherNetworks).toBe('some');
    });

    it('does not place a favorite Swap cannot resolve on another network', () => {
      const unresolved = detailsOf([
        `evm--1:${USDC_ADDRESS.toLowerCase()}`,
        null,
      ]);
      const resolveWith = (favorites: IMarketWatchListItemV2[]) => {
        const { rows, otherNetworks } = resolveRows({
          favorites,
          networks: twapNetworks,
          tokenDetails: unresolved,
        });
        expect(rows).toEqual([]);
        return otherNetworks;
      };

      expect(resolveWith([usdcFavorite])).toBe('none');
      expect(resolveWith([usdcFavorite, solUsdcFavorite])).toBe('some');
    });

    it('places an asset or stock elsewhere only when none of its tokens is offered', () => {
      const resolveWith = (networkId: string) =>
        resolveRows({
          favorites: [googlFavorite],
          networks: [{ networkId, name: networkId }] as ISwapNetwork[],
          listings: new Map([['stock:GOOGL', googlListing]]),
          tokenDetails: new Map(),
        }).otherNetworks;

      expect(resolveWith('evm--8453')).toBe('all');
      expect(resolveWith('evm--1')).toBe('none');
    });

    it('does not place an asset or stock before its tokens are known', () => {
      const { otherNetworks } = resolveRows({
        favorites: [googlFavorite, ethFavorite],
        networks: twapNetworks,
        listings: new Map([['asset:eth', null]]),
        tokenDetails: new Map(),
      });

      expect(otherNetworks).toBe('none');
    });
  });

  describe('suggestions for a user without favorites', () => {
    const recommended = (
      token: Partial<{
        chainId: string;
        contractAddress: string;
        isNative: boolean;
        assetId: string;
        stockId: string;
        symbol: string;
      }>,
    ) => ({
      chainId: 'evm--1',
      contractAddress: '',
      isNative: false,
      symbol: 'TOKEN',
      ...token,
    });
    const symbols = (tokens: { symbol: string }[]) =>
      tokens.map((token) => token.symbol);

    it('offers the first four recommended tokens of the offered networks', () => {
      expect(
        symbols(
          getSwapFavoriteSuggestions({
            recommendedTokens: [
              recommended({ chainId: 'btc--0', symbol: 'BTC' }),
              recommended({ symbol: 'ETH' }),
              recommended({ chainId: 'sol--101', symbol: 'SOL' }),
              recommended({ chainId: 'evm--56', symbol: 'BNB' }),
              recommended({ contractAddress: USDC_ADDRESS, symbol: 'USDC' }),
              recommended({
                chainId: 'sol--101',
                contractAddress: SOL_USDC_ADDRESS,
                symbol: 'USDC-SOL',
              }),
            ],
            networks,
          }),
        ),
      ).toEqual(['ETH', 'SOL', 'BNB', 'USDC']);
    });

    it('leaves out stocks and repeated tokens', () => {
      expect(
        symbols(
          getSwapFavoriteSuggestions({
            recommendedTokens: [
              recommended({
                contractAddress: '0xstock',
                stockId: 'AAPL',
                symbol: 'AAPL',
              }),
              recommended({ contractAddress: USDC_ADDRESS, symbol: 'USDC' }),
              recommended({
                contractAddress: USDC_ADDRESS.toLowerCase(),
                symbol: 'USDC-AGAIN',
              }),
            ],
            networks,
          }),
        ),
      ).toEqual(['USDC']);
    });

    it('saves a mainstream coin by asset, as Market does', () => {
      const favorite = buildSwapFavoriteSuggestionItem(
        recommended({ assetId: 'eth', symbol: 'ETH' }),
      );
      expect(favorite).toEqual({
        chainId: '',
        contractAddress: '',
        assetId: 'eth',
      });
      expect(getMarketWatchlistKey(favorite)).toBe('asset:eth');
      // Two recommendations of one asset are one card.
      expect(
        symbols(
          getSwapFavoriteSuggestions({
            recommendedTokens: [
              recommended({ assetId: 'eth', symbol: 'ETH' }),
              recommended({
                chainId: 'evm--56',
                assetId: 'eth',
                symbol: 'ETH-BSC',
              }),
            ],
            networks,
          }),
        ),
      ).toEqual(['ETH']);
    });

    it('saves any other recommended token as the favorite of its Swap token', () => {
      // A network's own coin can come without an address or a native flag.
      const favorite = buildSwapFavoriteSuggestionItem(recommended({}));
      expect(favorite).toEqual({
        chainId: 'evm--1',
        contractAddress: '',
        isNative: true,
      });
      expect(findSwapTokenFavorite([favorite], eth)).toBe(favorite);
      expect(
        buildSwapFavoriteSuggestionItem(
          recommended({ contractAddress: USDC_ADDRESS }),
        ),
      ).toEqual({
        chainId: 'evm--1',
        contractAddress: USDC_ADDRESS,
        isNative: false,
      });
    });
  });

  describe('asset and stock favorites', () => {
    const listings = new Map<string, ISwapFavoriteListing | null>([
      ['stock:GOOGL', googlListing],
      ['asset:eth', ethListing],
    ]);
    const googlDetails = detailsOf(googlOnEth, googlOnBsc, googlX, googlB);

    it('lists a stock as one group of the tokens it is traded as', () => {
      const { rows, entries } = resolveRows({
        favorites: [
          googlFavorite,
          { chainId: 'evm--1', contractAddress: USDC_ADDRESS },
        ],
        networks,
        listings,
        tokenDetails: detailsOf(googlOnEth, googlOnBsc, googlX, googlB, usdc),
      });

      expect(rows).toEqual([
        'GOOGL[evm--56:GOOGLon, evm--1:GOOGLon, sol--101:GOOGLx, evm--56:GOOGLB]',
        'evm--1:USDC',
      ]);
      expect(entries[0]).toMatchObject({
        favorite: googlFavorite,
        name: 'Alphabet',
        logoURI: 'googl.png',
      });
    });

    it('puts the held tokens of a group first, by value', () => {
      const { rows } = resolveRows({
        favorites: [googlFavorite],
        networks,
        listings,
        walletTokens: [
          { ...googlX, balanceParsed: '0.1', fiatValue: '30' },
          { ...googlB, balanceParsed: '0.3', fiatValue: '90' },
        ],
        tokenDetails: googlDetails,
      });

      expect(rows).toEqual([
        'GOOGL[evm--56:GOOGLB, sol--101:GOOGLx, evm--56:GOOGLon, evm--1:GOOGLon]',
      ]);
    });

    it('lists an asset with one Swap token as that token', () => {
      const { rows, entries } = resolveRows({
        favorites: [ethFavorite],
        networks,
        listings,
        walletTokens: [{ ...eth, balanceParsed: '2' }],
        tokenDetails: new Map(),
      });

      expect(rows).toEqual(['evm--1:ETH']);
      // The row still belongs to the asset favorite.
      expect(entries[0].favorite).toBe(ethFavorite);
    });

    it('lists the network Market selects for an asset but leaves out of its variants', () => {
      const btcVariant = {
        ...ethMainnetVariant,
        variantId: 'bitcoin-btc--0-native',
        networkId: 'btc--0',
        networkName: 'Bitcoin',
        networkSymbol: 'BTC',
      };
      const listing = buildSwapFavoriteAssetListing({
        asset: {
          assetId: 'bitcoin',
          symbol: 'BTC',
          name: 'Bitcoin',
          logoUrl: '',
        },
        selectedVariant: btcVariant,
        variants: [
          {
            ...btcVariant,
            variantId: 'wbtc',
            networkId: 'evm--1',
            tokenAddress: '0xWBTC',
            isNative: false,
          },
        ],
      });

      expect(listing.tokens.map(({ favorite }) => favorite)).toEqual([
        { chainId: 'btc--0', contractAddress: '', isNative: true },
        { chainId: 'evm--1', contractAddress: '0xWBTC', isNative: false },
      ]);
    });

    it('keeps the order of the variants when they include the selected one', () => {
      const listing = buildSwapFavoriteAssetListing({
        asset: ethAsset,
        selectedVariant: ethMainnetVariant,
        variants: [ethBaseVariant, ethMainnetVariant],
      });

      expect(listing.tokens.map(({ favorite }) => favorite.chainId)).toEqual([
        'evm--8453',
        'evm--1',
      ]);
    });

    it('lists a token once when the user also saved its asset', () => {
      const { rows } = resolveRows({
        favorites: [
          { chainId: 'evm--1', contractAddress: '', isNative: true },
          ethFavorite,
        ],
        networks,
        listings,
        walletTokens: [{ ...eth, balanceParsed: '2' }],
        tokenDetails: new Map(),
      });

      expect(rows).toEqual(['evm--1:ETH']);
    });

    it('lists what is left of a stock as a token when Swap has only one of its tokens', () => {
      const { rows } = resolveRows({
        favorites: [googlFavorite],
        networks: networks.filter((network) => network.networkId !== 'evm--56'),
        listings,
        tokenDetails: detailsOf(googlX, [`evm--1:${GOOGL_ONDO_ADDRESS}`, null]),
      });

      expect(rows).toEqual(['sol--101:GOOGLx']);
    });

    it('asks what a listing is traded as before asking for its tokens', () => {
      const favorites = [
        googlFavorite,
        { chainId: 'evm--1', contractAddress: USDC_ADDRESS },
      ];
      const unknown = resolveRows({
        favorites,
        networks,
        tokenDetails: detailsOf(usdc),
      });

      // USDC is known, but showing it now would move it down once the group
      // above it arrives.
      expect(unknown.rows).toEqual([]);
      expect(unknown.pendingListings).toEqual([googlFavorite]);
      expect(unknown.pendingLookups).toEqual([]);

      const known = resolveRows({
        favorites,
        networks,
        listings,
        tokenDetails: detailsOf(usdc),
      });

      expect(known.rows).toEqual([]);
      expect(known.pendingListings).toEqual([]);
      expect(known.pendingLookups).toEqual(
        googlListing.tokens.map((token) => token.favorite),
      );
    });

    it('leaves out a listing Swap cannot resolve', () => {
      const { rows, pendingListings } = resolveRows({
        favorites: [
          googlFavorite,
          { chainId: 'evm--1', contractAddress: USDC_ADDRESS },
        ],
        networks,
        listings: new Map([['stock:GOOGL', null]]),
        tokenDetails: detailsOf(usdc),
      });

      expect(rows).toEqual(['evm--1:USDC']);
      expect(pendingListings).toEqual([]);
    });

    it('counts a listing and its tokens toward the lookup limit', () => {
      const { pendingListings, pendingLookups } = resolveRows({
        favorites: [googlFavorite, ethFavorite],
        networks,
        listings: new Map([['stock:GOOGL', googlListing]]),
        tokenDetails: new Map(),
        lookupLimit: 3,
      });

      // GOOGL and two of its tokens use the limit up.
      expect(pendingListings).toEqual([]);
      expect(pendingLookups).toEqual(
        googlListing.tokens.slice(0, 2).map((token) => token.favorite),
      );
    });

    it('names the favorite of the row a chosen token was pressed in', () => {
      const googlXFavorite = buildSwapFavoriteWatchlistItem(googlX);
      const googlKey = getMarketWatchlistKey(googlFavorite);
      const { entries, rows } = resolveRows({
        favorites: [googlXFavorite, googlFavorite, ethFavorite],
        networks,
        walletTokens: [{ ...eth, balanceParsed: '2' }],
        listings,
        tokenDetails: googlDetails,
      });

      // GOOGLx is a row of its own and a member of the GOOGL group.
      expect(rows).toHaveLength(3);
      expect(findSwapFavoriteRowFavorite(entries, googlX, googlKey)).toBe(
        googlFavorite,
      );
      expect(findSwapFavoriteRowFavorite(entries, googlX)).toBe(googlXFavorite);
      expect(findSwapFavoriteRowFavorite(entries, eth)).toBe(ethFavorite);
      expect(findSwapFavoriteRowFavorite(entries, usdc)).toBeUndefined();
      // A group that does not list the token names no favorite.
      expect(
        findSwapFavoriteRowFavorite(entries, eth, googlKey),
      ).toBeUndefined();
    });

    describe('the favorites a token stands for', () => {
      const favorites = [googlFavorite, ethFavorite];

      it('is the asset traded as this one token, before Favorites lists it', () => {
        expect(
          findSwapTokenListingFavorites({
            token: eth,
            favorites,
            listings,
            entries: [],
          }),
        ).toEqual([ethFavorite]);
      });

      it('is no favorite until Market says what the asset is traded as', () => {
        expect(
          findSwapTokenListingFavorites({
            token: eth,
            favorites,
            listings: new Map(),
            entries: [],
          }),
        ).toEqual([]);
      });

      it('is the asset of a native coin on any network the asset lists', () => {
        const multiNetworkListings = new Map([
          [
            'asset:eth',
            buildSwapFavoriteAssetListing({
              asset: ethAsset,
              selectedVariant: ethMainnetVariant,
              variants: [ethMainnetVariant, ethBaseVariant],
            }),
          ],
        ]);

        // Swap saves either coin as the asset, so either menu removes it.
        [eth, baseEth].forEach((token) => {
          expect(
            findSwapTokenListingFavorites({
              token,
              favorites: [ethFavorite],
              listings: multiNetworkListings,
              entries: [],
            }),
          ).toEqual([ethFavorite]);
        });
      });

      it('is not an asset a contract token is only one of several tokens of', () => {
        const usdcFavorite = {
          chainId: '',
          contractAddress: '',
          assetId: 'usdc',
        };
        const usdcVariant = {
          ...ethMainnetVariant,
          variantId: 'usdc-ethereum',
          tokenAddress: USDC_ADDRESS,
          isNative: false,
        };

        expect(
          findSwapTokenListingFavorites({
            token: usdc,
            favorites: [usdcFavorite],
            listings: new Map([
              [
                'asset:usdc',
                buildSwapFavoriteAssetListing({
                  asset: {
                    assetId: 'usdc',
                    symbol: 'USDC',
                    name: 'USD Coin',
                    logoUrl: '',
                  },
                  selectedVariant: usdcVariant,
                  variants: [
                    usdcVariant,
                    {
                      ...usdcVariant,
                      variantId: 'usdc-solana',
                      networkId: 'sol--101',
                      tokenAddress: SOL_USDC_ADDRESS,
                    },
                  ],
                }),
              ],
            ]),
            entries: [],
          }),
        ).toEqual([]);
      });

      it('is not a stock the token is only one of several tokens of', () => {
        const { entries } = resolveRows({
          favorites,
          networks,
          listings,
          tokenDetails: googlDetails,
        });

        expect(
          findSwapTokenListingFavorites({
            token: googlX,
            favorites,
            listings,
            entries,
          }),
        ).toEqual([]);
      });

      it('is the stock whose only token Swap offers is this one', () => {
        const { entries } = resolveRows({
          favorites,
          networks: networks.filter(
            (network) => network.networkId === 'sol--101',
          ),
          listings,
          tokenDetails: googlDetails,
        });

        expect(
          findSwapTokenListingFavorites({
            token: googlX,
            favorites,
            listings,
            entries,
          }),
        ).toEqual([googlFavorite]);
      });

      it('is the stock sharing the row its only Swap token was saved for', () => {
        const googlXFavorite = buildSwapFavoriteWatchlistItem(googlX);
        const sharedFavorites = [googlXFavorite, googlFavorite];
        const { entries } = resolveRows({
          favorites: sharedFavorites,
          networks: networks.filter(
            (network) => network.networkId === 'sol--101',
          ),
          listings,
          tokenDetails: googlDetails,
        });

        // The token's own favorite owns the one row; the stock shares it.
        expect(entries).toHaveLength(1);
        expect(
          findSwapTokenListingFavorites({
            token: googlX,
            favorites: sharedFavorites,
            listings,
            entries,
          }),
        ).toEqual([googlFavorite]);
      });
    });

    describe('as list rows', () => {
      const { entries } = resolveRows({
        favorites: [googlFavorite, ethFavorite],
        networks,
        listings,
        walletTokens: [{ ...eth, balanceParsed: '2' }],
        tokenDetails: googlDetails,
      });

      it('keeps a group collapsed until the user expands it', () => {
        const [group, token] = buildSwapFavoriteListItems({
          entries,
          expandedGroupKeys: new Set(),
        });

        expect(group).toMatchObject({
          kind: 'group',
          key: 'stock:GOOGL',
          symbol: 'GOOGL',
          expanded: false,
        });
        expect(token).toMatchObject({ symbol: 'ETH' });
        expect(
          buildSwapFavoriteListItems({
            entries,
            expandedGroupKeys: new Set(['stock:GOOGL']),
          })[0],
        ).toMatchObject({ expanded: true });
      });

      it('tells the tokens of a group apart by issuer and network', () => {
        const [group] = buildSwapFavoriteListItems({
          entries,
          expandedGroupKeys: new Set(),
        });

        expect(
          'members' in group
            ? group.members.map((member) => member.subtitle)
            : [],
        ).toEqual([
          'Ondo · BNB Chain',
          'Ondo · Ethereum',
          'xStocks · Solana',
          'bStocks · BNB Chain',
        ]);
      });
    });
  });

  describe('search inside favorites', () => {
    const { entries } = resolveRows({
      favorites: [
        googlFavorite,
        { chainId: 'evm--1', contractAddress: '', isNative: true },
        { chainId: 'evm--1', contractAddress: USDC_ADDRESS },
        { chainId: 'sol--101', contractAddress: SOL_USDC_ADDRESS },
      ],
      networks,
      listings: new Map([['stock:GOOGL', googlListing]]),
      tokenDetails: detailsOf(
        googlOnEth,
        googlOnBsc,
        googlX,
        googlB,
        eth,
        usdc,
        solUsdc,
      ),
    });

    it('returns every favorite without a keyword', () => {
      expect(filterSwapFavoriteEntries(entries, '  ')).toBe(entries);
    });

    it.each([
      ['symbol', 'usd', ['evm--1:USDC', 'sol--101:USDC']],
      ['name', 'ether', ['evm--1:ETH']],
      ['contract address', USDC_ADDRESS.slice(0, 10), ['evm--1:USDC']],
      [
        'the name of a group, which keeps all its tokens',
        'alphabet',
        [
          'GOOGL[evm--56:GOOGLon, evm--1:GOOGLon, sol--101:GOOGLx, evm--56:GOOGLB]',
        ],
      ],
      [
        'a token of a group, which keeps only its matches',
        'googlon',
        ['GOOGL[evm--56:GOOGLon, evm--1:GOOGLon]'],
      ],
      ['nothing', 'doge', []],
    ])('filters by %s', (_field, keyword, expected) => {
      expect(rowsOf(filterSwapFavoriteEntries(entries, keyword))).toEqual(
        expected,
      );
    });

    it('shows the tokens a search matched inside their group', () => {
      const [group] = buildSwapFavoriteListItems({
        entries: filterSwapFavoriteEntries(entries, 'googlx'),
        expandedGroupKeys: new Set(),
        expandAll: true,
      });

      expect(group).toMatchObject({ kind: 'group', expanded: true });
    });

    it('falls back to selectedVariant when an asset listing omits variants', () => {
      const btcListing = buildSwapFavoriteAssetListing({
        asset: {
          assetId: 'bitcoin',
          symbol: 'BTC',
          name: 'Bitcoin',
          logoUrl: '',
        },
        variants: [],
        selectedVariant: {
          variantId: 'bitcoin-mainnet',
          networkId: 'btc--0',
          tokenAddress: '',
          networkName: 'Bitcoin',
          networkSymbol: 'BTC',
          networkLogoUrl: '',
          isNative: true,
          isDefault: true,
        },
      });

      expect(btcListing.tokens).toEqual([
        {
          favorite: {
            chainId: 'btc--0',
            contractAddress: '',
            isNative: true,
          },
        },
      ]);
    });
  });
});

describe('resolveSwapFavoriteWatchlistItem', () => {
  const topCoinOf = (native: { networkId: string; symbol: string }) =>
    Promise.resolve(
      native.networkId === 'evm--1' && native.symbol === 'ETH'
        ? 'eth'
        : undefined,
    );

  it('saves a native coin of a Top Coins asset as the favorite Market saves for it', async () => {
    const favorite = await resolveSwapFavoriteWatchlistItem(eth, topCoinOf);

    expect(getMarketWatchlistKey(favorite)).toBe(
      getMarketWatchlistKey(ethFavorite),
    );
    // Swap still finds the coin's favorite, so its menu offers to remove it.
    expect(
      findSwapTokenListingFavorites({
        token: eth,
        favorites: [favorite],
        listings: new Map([['asset:eth', ethListing]]),
        entries: [],
      }),
    ).toEqual([favorite]);
    expect(findSwapTokenFavorites([favorite], eth)).toEqual([]);
  });

  it('saves a native coin no Top Coins asset lists as a token of its network', async () => {
    expect(await resolveSwapFavoriteWatchlistItem(baseEth, topCoinOf)).toEqual(
      buildSwapFavoriteWatchlistItem(baseEth),
    );
  });

  it('saves a contract token as a token of its network without a lookup', async () => {
    const lookup = jest.fn(topCoinOf);

    expect(await resolveSwapFavoriteWatchlistItem(usdc, lookup)).toEqual(
      buildSwapFavoriteWatchlistItem(usdc),
    );
    expect(lookup).not.toHaveBeenCalled();
  });

  it('saves a token of its network when the lookup fails', async () => {
    expect(
      await resolveSwapFavoriteWatchlistItem(eth, () =>
        Promise.reject(new Error('offline')),
      ),
    ).toEqual(buildSwapFavoriteWatchlistItem(eth));
  });

  it('saves a token of its network when the lookup takes over 2 seconds', async () => {
    jest.useFakeTimers();
    try {
      const saved = resolveSwapFavoriteWatchlistItem(
        eth,
        () => new Promise<string | undefined>(() => {}),
      );
      await jest.advanceTimersByTimeAsync(2000);
      expect(await saved).toEqual(buildSwapFavoriteWatchlistItem(eth));
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('withSwapSavedFromListings', () => {
  // ETH starred on Ethereum in this session, which Market saved as its asset.
  const savedFromTokens = new Map([
    ['asset:eth', buildSwapFavoriteTokenListing(eth)],
  ]);
  const savedEth = (
    listings: ReadonlyMap<string, ISwapFavoriteListing | null>,
  ) => {
    const { rowListings, knownListings } = withSwapSavedFromListings({
      listings,
      savedFromTokens,
    });
    const resolved = resolveRows({
      favorites: [ethFavorite],
      networks,
      tokenDetails: detailsOf(eth),
      listings: rowListings,
    });
    return {
      ...resolved,
      saved: findSwapTokenListingFavorites({
        token: eth,
        favorites: [ethFavorite],
        listings: knownListings,
        entries: resolved.entries,
      }),
    };
  };

  it("keeps a coin saved as its asset listed and removable when Market's listing fails", () => {
    const failed = new Map([['asset:eth', null]]);
    // Without the coin it was saved from, the favorite has no row and the
    // coin's star would offer to add it again.
    const unresolved = resolveRows({
      favorites: [ethFavorite],
      networks,
      tokenDetails: detailsOf(eth),
      listings: failed,
    });
    expect(unresolved.rows).toEqual([]);
    expect(
      findSwapTokenListingFavorites({
        token: eth,
        favorites: [ethFavorite],
        listings: failed,
        entries: unresolved.entries,
      }),
    ).toEqual([]);

    const { rows, saved } = savedEth(failed);
    expect(rows).toEqual(['evm--1:ETH']);
    expect(saved).toEqual([ethFavorite]);
  });

  it("counts the coin as saved while Market's listing loads, but waits for it to list a row", () => {
    const { rows, pendingListings, saved } = savedEth(new Map());
    expect(rows).toEqual([]);
    expect(pendingListings).toEqual([ethFavorite]);
    expect(saved).toEqual([ethFavorite]);
  });

  it("uses Market's listing once it is known", () => {
    const listings = new Map([['asset:eth', ethListing]]);
    const { rowListings, knownListings } = withSwapSavedFromListings({
      listings,
      savedFromTokens,
    });
    expect(rowListings.get('asset:eth')).toBe(ethListing);
    expect(knownListings.get('asset:eth')).toBe(ethListing);
  });
});

describe('getSwapFavoriteRowImageUris', () => {
  const tokenEntry = (token: ISwapToken): ISwapFavoriteEntry => ({
    kind: 'token',
    favorite: buildSwapFavoriteWatchlistItem(token),
    aliases: [],
    token,
  });
  const entries: ISwapFavoriteEntry[] = [
    tokenEntry({
      ...usdc,
      logoURI: 'usdc.png',
      networkLogoURI: 'eth-network.png',
    }),
    {
      kind: 'group',
      favorite: googlFavorite,
      symbol: 'GOOGL',
      name: 'Alphabet',
      logoURI: 'googl.png',
      members: [{ token: { ...googlX, logoURI: 'googlx.png' } }],
    },
    tokenEntry({
      ...eth,
      logoURI: 'eth.png',
      networkLogoURI: 'eth-network.png',
    }),
    tokenEntry({ ...solUsdc, networkLogoURI: 'sol-network.png' }),
  ];

  it("lists each icon the first rows show once, without a closed group's tokens", () => {
    expect(getSwapFavoriteRowImageUris(entries, 4)).toEqual([
      'usdc.png',
      'eth-network.png',
      'googl.png',
      'eth.png',
      'sol-network.png',
    ]);
  });

  it('stops at the given row', () => {
    expect(getSwapFavoriteRowImageUris(entries, 2)).toEqual([
      'usdc.png',
      'eth-network.png',
      'googl.png',
    ]);
  });
});
