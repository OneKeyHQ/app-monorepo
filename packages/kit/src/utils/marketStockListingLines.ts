export type IMarketStockListingLines = {
  /** First line: the company name, or the ticker when there is no name. */
  title: string;
  /** Second line: the ticker, left out when the title already is the ticker. */
  subtitle?: string;
};

/**
 * The two text lines of a stock row: the company name leads and the ticker
 * sits under it. Callers decide whether a row is a stock and pass the ticker
 * as they display it.
 *
 * `name` is optional on purpose: some feeds return rows without it (e.g. the
 * banner fallback when the batch enrichment fails), even though the item
 * types declare it as a string.
 */
export function formatMarketStockListingLines({
  name,
  ticker,
}: {
  name?: string | null;
  ticker: string;
}): IMarketStockListingLines {
  const companyName = typeof name === 'string' ? name.trim() : '';
  return companyName
    ? { title: companyName, subtitle: ticker }
    : { title: ticker };
}
