import { LazyLoadPage } from '../../../components/LazyLoadPage';

export const PerpSimpleLayout = LazyLoadPage(
  () => import('../layouts/PerpSimpleLayout'),
  undefined,
  // This inline layout inherits its background from the parent Page.
  true,
);

export const MobilePerpSimpleMarketPage = LazyLoadPage(
  () => import('../pages/PerpSimpleMarket'),
);

export const MobilePerpSimpleOrderPage = LazyLoadPage(
  () => import('../pages/PerpSimpleOrder'),
);
