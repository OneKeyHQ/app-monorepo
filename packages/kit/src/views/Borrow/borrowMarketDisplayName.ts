import { EEarnProviderEnum } from '@onekeyhq/shared/types/earn';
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
    market.name.split(/\s+/).filter(Boolean),
  );
  return words.join(' ') || market.name;
};

const MORPHO_MARKET_PROVIDER = 'morpho-market';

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
} =>
  provider === MORPHO_MARKET_PROVIDER
    ? {
        marketLabel: EEarnProviderEnum.Morpho,
        marketPair: name.replace(' · ', ' '),
      }
    : { marketLabel: getBorrowMarketLabel({ name }) };
