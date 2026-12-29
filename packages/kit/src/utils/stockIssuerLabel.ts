import { normalizeStockIssuer } from '@onekeyhq/shared/src/utils/stockTokenVariant';

// Keyed by normalizeStockIssuer() so every alias shares one label.
const ISSUER_LABELS: Record<string, string> = {
  // cspell:disable-next-line
  bstocks: 'bStocks',
  ondo: 'Ondo',
  // cspell:disable-next-line
  xstocks: 'xStocks',
};

export function getIssuerLabel(issuer: string) {
  const normalizedIssuer = issuer.trim();
  if (!normalizedIssuer) return '--';
  return ISSUER_LABELS[normalizeStockIssuer(issuer)] ?? normalizedIssuer;
}
