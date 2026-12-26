import type { IModalFlowNavigatorConfig } from '@onekeyhq/components';
import type { ITestModalPagesParam } from '@onekeyhq/shared/src/routes';
import { EUniversalSearchPages } from '@onekeyhq/shared/src/routes/universalSearch';

import { LazyLoadPage } from '../../../components/LazyLoadPage';

// The search opens a window of its own, so the route's one is out of sight from
// the start (searchCss.ts), not only once the page has loaded.
const UniversalSearchPage = LazyLoadPage(
  () => import('../desktop/SearchPage'),
  undefined,
  true,
  <div data-ws-search="" />,
);

const MarketDetail = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Market/LegacyMarketDetailRoute'),
);

export const UniversalSearchRouter: IModalFlowNavigatorConfig<
  EUniversalSearchPages,
  ITestModalPagesParam
>[] = [
  {
    name: EUniversalSearchPages.UniversalSearch,
    component: UniversalSearchPage,
  },
  {
    name: EUniversalSearchPages.MarketDetail,
    component: MarketDetail,
  },
];
