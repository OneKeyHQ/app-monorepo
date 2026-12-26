import { UniversalSearchTestIDs } from '../testIDs';

export const DesktopSearchTestIDs = {
  field: UniversalSearchTestIDs.searchBar,
  showMore: UniversalSearchTestIDs.showMoreBtn,
  kind: (kind: string) => `universal-search-kind-${kind}`,
  result: (type: string) => `universal-search-result-${type}`,
  lookUp: 'universal-search-look-up',
  retry: 'universal-search-retry',
  sortBy: (column: string) => `universal-search-sort-${column}`,
  trade: 'universal-search-trade',
  star: 'universal-search-star',
  copyContract: 'universal-search-copy-contract',
} as const;
