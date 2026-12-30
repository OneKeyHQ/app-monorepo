import { EEarnProviderEnum } from '@onekeyhq/shared/types/earn';
import { EBorrowProviderEnum } from '@onekeyhq/shared/types/staking';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

type IMarketNameParts = Pick<IBorrowMarketItem, 'name'>;

const GENERIC_NAME_WORDS = new Set(['market', 'markets', 'instance']);

const dropTrailingGenericWords = (words: string[]) => {
  let end = words.length;
  while (end > 1 && GENERIC_NAME_WORDS.has(words[end - 1].toLowerCase())) {
    end -= 1;
  }
  return words.slice(0, end);
};

export const getBorrowMarketLabel = (market: IMarketNameParts) => {
  const words = dropTrailingGenericWords(
    // "cbBTC / USDC · 86%" reads without its dot
    market.name.split(/\s+/).filter((word) => word && word !== '·'),
  );
  return words.join(' ') || market.name;
};

export const MORPHO_MARKET_PROVIDER = EBorrowProviderEnum.MorphoMarket;

/**
 * A market in a list of offers. Morpho names each market by its pair and LTV
 * ("WETH / USDC · 86%"), which doesn't say whose market it is, so the protocol
 * leads and the pair goes under it, as a vault's name does. Other markets are
 * already named after their protocol ("Aave Core")
 */
export const getMarketOfferLabels = ({
  provider,
  name,
}: Pick<IBorrowMarketItem, 'provider' | 'name'>): {
  marketLabel: string;
  marketPair?: string;
} => {
  if (provider === MORPHO_MARKET_PROVIDER) {
    const label = getBorrowMarketLabel({ name });
    return {
      marketLabel: EEarnProviderEnum.Morpho,
      ...(label.toLowerCase() !== EEarnProviderEnum.Morpho.toLowerCase()
        ? { marketPair: name.replace(' · ', ' ') }
        : {}),
    };
  }
  return { marketLabel: getBorrowMarketLabel({ name }) };
};

/**
 * The protocol a lending market is on, as Earn's positions name theirs: the
 * server calls Morpho "morpho" for its vaults, "morpho-market" for its markets
 */
export const getMarketProtocol = ({
  provider,
}: Pick<IBorrowMarketItem, 'provider'>): { code: string; name: string } =>
  provider === MORPHO_MARKET_PROVIDER
    ? {
        code: EEarnProviderEnum.Morpho.toLowerCase(),
        name: EEarnProviderEnum.Morpho,
      }
    : {
        code: provider.toLowerCase(),
        name: provider.charAt(0).toUpperCase() + provider.slice(1),
      };
