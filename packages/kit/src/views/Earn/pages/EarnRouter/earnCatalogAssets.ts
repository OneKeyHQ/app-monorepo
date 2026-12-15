import type { IEarnCatalogItem } from '@onekeyhq/shared/types/earn/desktopCatalog';

import {
  compareCatalogValues,
  isCatalogEntryAvailable,
} from '../../components/desktopHome/desktopCatalog';

import type { IDesktopCatalogRow } from '../../components/desktopHome/desktopCatalog';
import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

// Fixed and flexible rows of one asset share a slot. Only a rate the user
// can actually earn may drive the comparison, never points or paused offers.
export function getCatalogClassHint(
  rows: IDesktopCatalogRow[],
  symbol: string,
  selected?: Pick<IEarnCatalogItem, 'assetId' | 'category'>,
) {
  const asset =
    selected ??
    rows.find(({ item }) => item.symbol.toLowerCase() === symbol.toLowerCase())
      ?.item;
  if (!asset || asset.category === 'other') return undefined;
  const best = new Map<string, { rate: string; logoURI: string }>();
  rows.forEach(({ item }) => {
    if (item.category !== asset.category) return;
    item.offers.forEach((offer) => {
      if (
        !offer.rate ||
        offer.rate.kind === 'points' ||
        !isCatalogEntryAvailable(offer)
      )
        return;
      const rate = offer.rate.value;
      if (
        compareCatalogValues(rate, best.get(item.assetId)?.rate ?? '0', true) <
        0
      ) {
        best.set(item.assetId, { rate, logoURI: item.logoURI });
      }
    });
  });
  if (![...best.keys()].some((id) => id !== asset.assetId)) return undefined;
  const ranked = [...best.values()].toSorted((a, b) =>
    compareCatalogValues(a.rate, b.rate, true),
  );
  return {
    assetClass: asset.category,
    rate: Number(ranked[0].rate),
    logos: ranked
      .map((row) => row.logoURI)
      .filter(Boolean)
      .slice(0, 3),
  };
}

export function compareCatalogOfferRates(
  a: IEarnDesktopHoldOffer,
  b: IEarnDesktopHoldOffer,
) {
  return compareCatalogValues(
    a.catalogOffer?.rate?.value,
    b.catalogOffer?.rate?.value,
    true,
  );
}

// Symbols are display labels. Merge terms by the server's cross-chain
// identity, keeping namesakes distinct even if both are called ETH.
export function groupCatalogDeposits(
  rows: IDesktopCatalogRow[],
  isInScope: (id: string) => boolean,
) {
  const groups = new Map<
    string,
    { item: IEarnCatalogItem; offers: IEarnDesktopHoldOffer[] }
  >();
  for (const { item, offers } of rows) {
    const inScope = offers.filter(
      ({ catalogOffer }) =>
        catalogOffer &&
        isCatalogEntryAvailable(catalogOffer) &&
        isInScope(catalogOffer.networkId),
    );
    if (inScope.length) {
      const group = groups.get(item.assetId);
      if (group) group.offers.push(...inScope);
      else groups.set(item.assetId, { item, offers: inScope });
    }
  }
  groups.forEach((group) => {
    group.offers = group.offers.toSorted(compareCatalogOfferRates);
  });
  return groups;
}
