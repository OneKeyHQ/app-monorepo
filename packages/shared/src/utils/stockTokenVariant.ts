import type { IMarketStockTokenVariant } from '@onekeyhq/shared/types/marketV2';

// Backend issuer values come in several spellings; collapse them to one key so
// labels, defaults, Ondo trading hours and the remembered preference agree.
const STOCK_ISSUER_ALIASES: Record<string, string> = {
  // cspell:disable-next-line
  bstock: 'bstocks',
  // Legacy source some Ondo stocks still report.
  coingecko: 'ondo',
  // cspell:disable-next-line
  xstock: 'xstocks',
};

export function normalizeStockIssuer(issuer: string | undefined) {
  const key = issuer?.trim().toLowerCase() ?? '';
  return STOCK_ISSUER_ALIASES[key] ?? key;
}

export function isStockTokenVariantTradable(variant: IMarketStockTokenVariant) {
  return Boolean(
    variant.tradingEnabled &&
    !variant.isPaused &&
    !variant.tradingHours?.isPaused &&
    variant.status.trim().toLowerCase() === 'active',
  );
}

function pickTradableStockTokenVariant(
  candidates: IMarketStockTokenVariant[],
  defaultTokenId?: string,
) {
  return (
    candidates.find(
      (item) =>
        item.tokenId === defaultTokenId && isStockTokenVariantTradable(item),
    ) ?? candidates.find(isStockTokenVariantTradable)
  );
}

function pickStockTokenVariantByIssuerOrder(
  items: IMarketStockTokenVariant[],
  defaultTokenId?: string,
  preferredIssuer?: string,
) {
  // cspell:disable-next-line
  for (const issuer of [normalizeStockIssuer(preferredIssuer), 'bstocks']) {
    const picked = issuer
      ? pickTradableStockTokenVariant(
          items.filter((item) => normalizeStockIssuer(item.issuer) === issuer),
          defaultTokenId,
        )
      : undefined;
    if (picked) return picked;
  }
  return pickTradableStockTokenVariant(items, defaultTokenId);
}

/**
 * Order: the issuer the user last picked by hand, then bStocks, then the
 * backend default or list order. Variants that cannot trade are skipped.
 *
 * `fundedNetworkIds` names the networks where the account already holds
 * enough of a pay token to buy a stock. When any tradable variant
 * lives on one, the same order is applied to those variants alone, so the
 * default lands where the user can buy without bridging first. Leave it out
 * for identities that must not depend on the account, such as a watchlist
 * entry.
 */
export function getDefaultStockTokenVariant(
  items: IMarketStockTokenVariant[],
  defaultTokenId?: string,
  preferredIssuer?: string,
  fundedNetworkIds?: ReadonlySet<string>,
) {
  if (fundedNetworkIds?.size) {
    const picked = pickStockTokenVariantByIssuerOrder(
      items.filter((item) => fundedNetworkIds.has(item.networkId)),
      defaultTokenId,
      preferredIssuer,
    );
    if (picked) return picked;
  }
  return pickStockTokenVariantByIssuerOrder(
    items,
    defaultTokenId,
    preferredIssuer,
  );
}

// The stable coins a stock is bought with. A network counts as funded only
// through these, since they are the only tokens the Pay row offers.
const STOCK_PAY_TOKEN_SYMBOLS = new Set(['USDC', 'USDT']);

export function isStockPayTokenSymbol(symbol: string | undefined) {
  return STOCK_PAY_TOKEN_SYMBOLS.has(symbol?.toUpperCase() ?? '');
}

export function getStockFundingStablecoinFamily(symbol: string) {
  switch (symbol.toUpperCase()) {
    case 'USDT':
    case 'USDT0':
    case 'USD₮0':
      return 'USDT';
    case 'USDC':
    case 'USDC.E':
    case 'USDBC':
      return 'USDC';
    default:
      return undefined;
  }
}

export function isPreferredStockTokenVariant(
  variant: IMarketStockTokenVariant,
) {
  return (
    // cspell:disable-next-line
    normalizeStockIssuer(variant.issuer) === 'bstocks' &&
    isStockTokenVariantTradable(variant)
  );
}
